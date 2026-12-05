/**
 * REST API routes mounted at /api.
 */
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { nanoid } from 'nanoid';
import path from 'node:path';
import type { RecipeCard, HealthResponse } from '../../shared/types';
import {
  analyzeCookingVideo,
  analyzeYouTubeCookingVideo,
  askAboutRecipe,
  getConfiguredModel,
  hasGeminiApiKey,
  normalizeYouTubeUrl,
} from '../services/gemini';
import { checkFfmpeg, extractStepMedia, probeVideoDuration } from '../services/media';
import { synthesizeRecipeSpeech } from '../services/tts';
import { getRecipe, listRecipes, saveRecipe, updateRecipe } from '../services/storage';

type AsyncHandler = (req: Request, res: Response) => Promise<void>;
const wrap = (fn: AsyncHandler) => (req: Request, res: Response, next: (err?: unknown) => void) =>
  fn(req, res).catch(next);

const UPLOAD_DIR = path.resolve('data/uploads');

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || '.webm';
      cb(null, `${nanoid(10)}${ext}`);
    },
  }),
  limits: { fileSize: 150 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('video/') || file.mimetype.startsWith('audio/')) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported media type "${file.mimetype}" — upload a video or audio file.`));
    }
  },
});

export const router = Router();

// ---------------------------------------------------------------------------
// GET /api/health
// ---------------------------------------------------------------------------
router.get(
  '/health',
  wrap(async (_req, res) => {
    const recipes = await listRecipes();
    const body: HealthResponse = {
      ok: true,
      hasGeminiApiKey: hasGeminiApiKey(),
      configuredModel: getConfiguredModel(),
      hasFfmpeg: await checkFfmpeg(),
      recipeCount: recipes.length,
    };
    res.json(body);
  })
);

// ---------------------------------------------------------------------------
// GET /api/recipes
// ---------------------------------------------------------------------------
router.get(
  '/recipes',
  wrap(async (_req, res) => {
    res.json({ recipes: await listRecipes() });
  })
);

// ---------------------------------------------------------------------------
// GET /api/recipes/:id
// ---------------------------------------------------------------------------
router.get(
  '/recipes/:id',
  wrap(async (req, res) => {
    const recipe = await getRecipe(req.params.id);
    if (!recipe) {
      res.status(404).json({ error: `Recipe "${req.params.id}" not found` });
      return;
    }
    res.json(recipe);
  })
);

// ---------------------------------------------------------------------------
// POST /api/recipes/analyze — multipart video upload → Gemini 4 calibration
// ---------------------------------------------------------------------------
router.post(
  '/recipes/analyze',
  upload.single('video'),
  wrap(async (req, res) => {
    const file = (req as Request & { file?: Express.Multer.File }).file;
    if (!file) {
      res.status(400).json({ error: 'No video file uploaded — attach a "video" field (video/* or audio/*).' });
      return;
    }
    if (!hasGeminiApiKey()) {
      res.status(503).json({
        error:
          'Gemini video analysis needs an API key. Set GEMINI_API_KEY in your environment (e.g. in .env) and restart the server, then try again. Meanwhile, the sample recipes below demonstrate the full calibrated card experience.',
      });
      return;
    }

    const cookName = typeof req.body?.cookName === 'string' ? req.body.cookName : undefined;
    const dishHint = typeof req.body?.dishHint === 'string' ? req.body.dishHint : undefined;
    const languageHint = typeof req.body?.languageHint === 'string' ? req.body.languageHint : undefined;

    const videoDurationSec = await probeVideoDuration(file.path);

    const analyzed = await analyzeCookingVideo({
      filePath: file.path,
      mimeType: file.mimetype,
      cookName,
      dishHint,
      languageHint,
      videoDurationSec,
    });

    const recipe: RecipeCard = {
      ...analyzed,
      id: nanoid(10),
      videoUrl: `/uploads/${file.filename}`,
      videoDurationSec,
      createdAt: new Date().toISOString(),
      isSample: false,
    };

    recipe.steps = await extractStepMedia(file.path, recipe.id, recipe.steps);

    const saved = await saveRecipe(recipe);
    res.status(201).json(saved);
  })
);

// ---------------------------------------------------------------------------
// POST /api/recipes/analyze-youtube — direct YouTube URL → Gemini 4 calibration
// ---------------------------------------------------------------------------
router.post(
  '/recipes/analyze-youtube',
  wrap(async (req, res) => {
    const rawUrl = typeof req.body?.youtubeUrl === 'string' ? req.body.youtubeUrl.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'A "youtubeUrl" string is required.' });
      return;
    }

    const normalized = normalizeYouTubeUrl(rawUrl);
    if (!normalized) {
      res.status(400).json({
        error:
          `Could not read a video id from "${rawUrl}". Paste a YouTube watch, shorts or youtu.be link (e.g. https://www.youtube.com/watch?v=dQw4w9WgXcQ).`,
      });
      return;
    }

    if (!hasGeminiApiKey()) {
      res.status(503).json({
        error:
          'Gemini video analysis needs an API key. Set GEMINI_API_KEY in your environment (e.g. in .env) and restart the server, then try again. Meanwhile, the sample recipes below demonstrate the full calibrated card experience.',
      });
      return;
    }

    const cookName = typeof req.body?.cookName === 'string' ? req.body.cookName : undefined;
    const dishHint = typeof req.body?.dishHint === 'string' ? req.body.dishHint : undefined;
    const languageHint = typeof req.body?.languageHint === 'string' ? req.body.languageHint : undefined;

    const analyzed = await analyzeYouTubeCookingVideo({
      youtubeUrl: normalized.canonicalUrl,
      cookName,
      dishHint,
      languageHint,
    });

    const recipe: RecipeCard = {
      ...analyzed,
      id: nanoid(10),
      youtubeUrl: normalized.canonicalUrl,
      createdAt: new Date().toISOString(),
      isSample: false,
    };

    const saved = await saveRecipe(recipe);
    res.status(201).json(saved);
  })
);

// ---------------------------------------------------------------------------
// PATCH /api/recipes/:id — calibration overrides / heirloom notes
// ---------------------------------------------------------------------------
router.patch(
  '/recipes/:id',
  wrap(async (req, res) => {
    const existing = await getRecipe(req.params.id);
    if (!existing) {
      res.status(404).json({ error: `Recipe "${req.params.id}" not found` });
      return;
    }

    const patch: Partial<Pick<RecipeCard, 'title' | 'cookName' | 'familyStory' | 'ingredients' | 'steps'>> = {};

    if (typeof req.body?.title === 'string' && req.body.title.trim()) patch.title = req.body.title.trim();
    if (typeof req.body?.cookName === 'string' && req.body.cookName.trim()) patch.cookName = req.body.cookName.trim();
    if (typeof req.body?.familyStory === 'string') patch.familyStory = req.body.familyStory;

    if (Array.isArray(req.body?.ingredients)) {
      const seen = new Set<string>();
      patch.ingredients = req.body.ingredients.map((ing: Record<string, unknown>, i: number) => {
        let id = String(ing?.id ?? `ing-${i + 1}`).trim() || `ing-${i + 1}`;
        while (seen.has(id)) id = `${id}-x`;
        seen.add(id);
        return { ...(existing.ingredients[i] ?? {}), ...ing, id } as RecipeCard['ingredients'][number];
      });
    }

    if (Array.isArray(req.body?.steps)) {
      patch.steps = req.body.steps.map((step: Record<string, unknown>, i: number) => ({
        ...(existing.steps[i] ?? {}),
        ...step,
        stepNumber: i + 1,
      })) as RecipeCard['steps'];
    }

    const updated = await updateRecipe(req.params.id, patch);
    res.json(updated);
  })
);

// ---------------------------------------------------------------------------
// POST /api/recipes/:id/ask — grounded "Ask Ah Ma" Q&A
// ---------------------------------------------------------------------------
router.post(
  '/recipes/:id/ask',
  wrap(async (req, res) => {
    const recipe = await getRecipe(req.params.id);
    if (!recipe) {
      res.status(404).json({ error: `Recipe "${req.params.id}" not found` });
      return;
    }
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'A "question" string is required.' });
      return;
    }
    const answer = await askAboutRecipe(recipe, question);
    res.json(answer);
  })
);

// ---------------------------------------------------------------------------
// POST /api/tts — Gemini Audio TTS readout
// ---------------------------------------------------------------------------
router.post(
  '/tts',
  wrap(async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    const language = ['en', 'zh', 'ms', 'singlish'].includes(req.body?.language)
      ? req.body.language
      : 'en';
    const voiceName = typeof req.body?.voiceName === 'string' ? req.body.voiceName : undefined;

    if (!text.trim()) {
      res.status(400).json({ error: 'A non-empty "text" string is required.' });
      return;
    }

    try {
      const { buffer, mimeType, translatedText } = await synthesizeRecipeSpeech({
        text,
        language,
        voiceName,
      });
      res.setHeader('X-Translated-Text', encodeURIComponent(translatedText));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Length', String(buffer.length));
      res.type(mimeType).send(buffer);
    } catch (err) {
      res.status(503).json({
        error: `Gemini TTS unavailable: ${(err as Error).message}`,
        fallbackToBrowser: true,
      });
    }
  })
);