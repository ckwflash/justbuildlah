import type {
  AskCookResponse,
  HealthResponse,
  RecipeCard,
  TTSRequest,
} from '../../shared/types';

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    let message = `Request failed with status ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (typeof body.error === 'string' && body.error.length > 0) {
        message = body.error;
      }
    } catch {
      // Non-JSON error body — keep the generic status message.
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  return http<HealthResponse>('/api/health');
}

export async function fetchRecipes(): Promise<RecipeCard[]> {
  const data = await http<{ recipes: RecipeCard[] } | RecipeCard[]>('/api/recipes');
  return Array.isArray(data) ? data : data.recipes;
}

export async function fetchRecipe(id: string): Promise<RecipeCard> {
  return http<RecipeCard>(`/api/recipes/${encodeURIComponent(id)}`);
}

export async function analyzeVideo(formData: FormData): Promise<RecipeCard> {
  return http<RecipeCard>('/api/recipes/analyze', {
    method: 'POST',
    body: formData,
  });
}

export interface AnalyzeYouTubePayload {
  youtubeUrl: string;
  cookName?: string;
  dishHint?: string;
  languageHint?: string;
}

/**
 * Calibrates a recipe straight from a public YouTube link via Gemini 4's
 * native YouTube ingestion (no download, no upload).
 */
export async function analyzeYouTube(
  payload: AnalyzeYouTubePayload,
): Promise<RecipeCard> {
  return http<RecipeCard>('/api/recipes/analyze-youtube', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function patchRecipe(
  id: string,
  patch: Partial<RecipeCard>,
): Promise<RecipeCard> {
  return http<RecipeCard>(`/api/recipes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export async function askCook(
  id: string,
  question: string,
): Promise<AskCookResponse> {
  return http<AskCookResponse>(`/api/recipes/${encodeURIComponent(id)}/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question }),
  });
}

export type TTSResponse =
  | { audioUrl: string; translatedText: string }
  | { fallbackToBrowser: true; error?: string };

interface RawTTSResponse {
  audioUrl?: string;
  translatedText?: string;
  fallbackToBrowser?: boolean;
  error?: string;
}

export async function requestTTS(req: TTSRequest): Promise<TTSResponse> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  const contentType = res.headers.get('content-type') ?? '';
  if (res.ok && contentType.startsWith('audio/')) {
    const blob = await res.blob();
    const audioUrl = URL.createObjectURL(blob);
    const rawTranslated = res.headers.get('x-translated-text') ?? '';
    let translatedText = '';
    try {
      translatedText = rawTranslated ? decodeURIComponent(rawTranslated) : '';
    } catch {
      translatedText = rawTranslated;
    }
    return { audioUrl, translatedText };
  }
  const body = (await res.json().catch(() => ({}))) as RawTTSResponse;
  if (body.fallbackToBrowser === true || res.status === 503) {
    return {
      fallbackToBrowser: true,
      ...(typeof body.error === 'string' ? { error: body.error } : {}),
    };
  }
  throw new Error(
    typeof body.error === 'string' && body.error.length > 0
      ? body.error
      : `TTS request failed with status ${res.status}`,
  );
}