/**
 * Gemini TTS readout with automatic PCM→WAV framing.
 *
 * Gemini audio models often return raw 16-bit signed LE mono PCM wrapped in a
 * mimeType like "audio/L16;codec=pcm;rate=24000" or "audio/pcm;rate=24000".
 * Browsers cannot play raw PCM, so we wrap it in a 44-byte RIFF/WAVE header.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';
import type { TTSRequest } from '../../shared/types';

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return cachedClient;
}

export function getTtsModelChain(): string[] {
  return Array.from(
    new Set([
      process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts',
      'gemini-3.8-flash-tts',
      'gemini-2.5-flash-preview-tts',
    ])
  );
}

function getModelChain(): string[] {
  return Array.from(
    new Set([
      process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-2.5-flash',
    ])
  );
}

function isModelUnavailable(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    status === 404 ||
    /404/.test(msg) ||
    /model.*(not found|not supported|unsupported|does not exist)/i.test(msg)
  );
}

/** Translate/adapt narration text into natural spoken target language via Gemini text generation. */
async function adaptLanguage(text: string, language: TTSRequest['language']): Promise<string> {
  const styleByLang: Record<Exclude<TTSRequest['language'], 'en'>, string> = {
    zh: 'natural spoken Mandarin (普通话口语), warm and conversational, like a grandma telling a story in the kitchen. Keep all numbers, units and measurements.',
    ms: 'natural spoken Malay (Bahasa Malaysia), warm kitchen-storytone, keeping English cooking terms like "tbsp" and ingredient names commonly used in Singapore. Keep all numbers and units.',
    singlish:
      'warm Singaporean Singlish kitchen narration — the beloved uncle/auntie cooking style with natural "leh", "lor", "one two three", "agian", mixed naturally but still clearly understandable. Keep all numbers, units and dish names.',
  };
  const style = styleByLang[language as Exclude<TTSRequest['language'], 'en'>];
  const prompt = `Rewrite the following cooking narration for a text-to-speech readout in ${style}\nDo not add new information. Output ONLY the rewritten narration.\n\nNarration:\n${text}`;

  let lastErr: unknown;
  for (const model of getModelChain()) {
    try {
      const res = await getClient().models.generateContent({ model, contents: prompt, config: { temperature: 0.7 } });
      const parts: string[] = (res.candidates?.[0]?.content?.parts ?? [])
        .map((p) => (typeof p.text === 'string' ? p.text : ''))
        .filter(Boolean);
      const adapted = parts.join('').trim();
      if (adapted) return adapted;
      throw new Error('Empty translation response');
    } catch (err) {
      lastErr = err;
      if (isModelUnavailable(err)) continue;
      throw err;
    }
  }
  // Translation is a nice-to-have; degrade gracefully to original text.
  console.warn(`[tts] language adaptation failed, using original text: ${(lastErr as Error)?.message}`);
  return text;
}

/** Build a 44-byte RIFF/WAVE header for 16-bit signed LE mono PCM. */
function pcmToWav(pcm: Buffer, sampleRate: number): Buffer {
  const channels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const dataSize = pcm.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4); // file size - 8
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // fmt chunk size (PCM)
  header.writeUInt16LE(1, 20); // audio format = PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcm]);
}

function extractInlineAudioPart(res: GenerateContentResponse): { data: string; mimeType: string } | undefined {
  const parts = res.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    const inline = part.inlineData;
    if (inline?.data) {
      return { data: inline.data, mimeType: inline.mimeType ?? 'audio/L16;codec=pcm;rate=24000' };
    }
  }
  return undefined;
}

export interface TTSResult {
  buffer: Buffer;
  mimeType: string;
  translatedText: string;
}

// ---------------------------------------------------------------------------
// Deterministic SHA-256 disk cache — identical narration costs $0 to replay.
// ---------------------------------------------------------------------------

const TTS_CACHE_DIR = path.resolve('data/uploads/tts');

function ttsCacheKey(req: TTSRequest): string {
  return createHash('sha256')
    .update(`${req.language}|${req.voiceName || 'Aoede'}|${req.text.trim()}`)
    .digest('hex');
}

interface TtsCacheMeta {
  mimeType: string;
  translatedText: string;
}

/** Best-effort cache read: returns null on any miss or I/O problem. */
async function readTtsCache(key: string): Promise<TTSResult | null> {
  try {
    const wavPath = path.join(TTS_CACHE_DIR, `${key}.wav`);
    const jsonPath = path.join(TTS_CACHE_DIR, `${key}.json`);
    const [buffer, metaRaw] = await Promise.all([
      fs.readFile(wavPath),
      fs.readFile(jsonPath, 'utf8'),
    ]);
    const meta = JSON.parse(metaRaw) as TtsCacheMeta;
    if (!buffer.length || !meta.mimeType) return null;
    return {
      buffer,
      mimeType: meta.mimeType,
      translatedText: typeof meta.translatedText === 'string' ? meta.translatedText : '',
    };
  } catch {
    return null; // cache miss / corrupt entry — fall through to synthesis
  }
}

/** Best-effort cache write: never fails the request. */
async function writeTtsCache(key: string, result: TTSResult): Promise<void> {
  try {
    await fs.mkdir(TTS_CACHE_DIR, { recursive: true });
    const meta: TtsCacheMeta = {
      mimeType: result.mimeType,
      translatedText: result.translatedText,
    };
    await Promise.all([
      fs.writeFile(path.join(TTS_CACHE_DIR, `${key}.wav`), result.buffer),
      fs.writeFile(path.join(TTS_CACHE_DIR, `${key}.json`), JSON.stringify(meta), 'utf8'),
    ]);
    console.log(`[tts] cached ${key.slice(0, 12)}… (${(result.buffer.length / 1024).toFixed(0)}KB)`);
  } catch (err) {
    console.warn(`[tts] cache write skipped: ${(err as Error).message}`);
  }
}

export async function synthesizeRecipeSpeech(req: TTSRequest): Promise<TTSResult> {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    throw new Error('GEMINI_API_KEY is not set — cannot synthesize speech.');
  }

  const key = ttsCacheKey(req);
  const cached = await readTtsCache(key);
  if (cached) {
    console.log(`[tts] cache hit ${key.slice(0, 12)}… — $0, no API call`);
    return cached;
  }

  const translatedText =
    req.language === 'en' ? req.text : await adaptLanguage(req.text, req.language);
  const voiceName = req.voiceName || 'Aoede';

  let lastErr: unknown;
  for (const model of getTtsModelChain()) {
    try {
      const res = await getClient().models.generateContent({
        model,
        contents: `Read the following kitchen narration aloud in a warm, expressive storytelling voice:\n\n${translatedText}`,
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const audio = extractInlineAudioPart(res);
      if (!audio) {
        throw new Error(`TTS model "${model}" returned no inline audio part.`);
      }
      const raw = Buffer.from(audio.data, 'base64');
      const mime = audio.mimeType.toLowerCase();

      // PCM→WAV wrapper for raw 16-bit PCM responses.
      if (mime.includes('pcm') || mime.includes('l16')) {
        const rateMatch = /rate=(\d{4,6})/i.exec(audio.mimeType);
        const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
        const wav: TTSResult = { buffer: pcmToWav(raw, sampleRate), mimeType: 'audio/wav', translatedText };
        await writeTtsCache(key, wav);
        return wav;
      }
      const native: TTSResult = { buffer: raw, mimeType: audio.mimeType, translatedText };
      await writeTtsCache(key, native);
      return native;
    } catch (err) {
      lastErr = err;
      if (isModelUnavailable(err)) {
        console.warn(`[tts] model "${model}" unavailable, trying next...`);
        continue;
      }
      throw err;
    }
  }
  throw new Error(`No Gemini TTS model available: ${(lastErr as Error)?.message}`);
}