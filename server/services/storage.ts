/**
 * JSON file store under data/recipes with built-in sample recipe seeding.
 * User recipes are persisted as <id>.user.json; edits to sample recipes are
 * saved as override copies (same id) that shadow the built-in sample.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RecipeCard } from '../../shared/types';
import { SAMPLE_RECIPES } from '../data/sampleRecipes';

const DATA_DIR = path.resolve('data');
const RECIPES_DIR = path.resolve('data/recipes');
const UPLOADS_DIR = path.resolve('data/uploads');

/** id -> recipe (user-authored, or user overrides of samples) */
const store = new Map<string, RecipeCard>();

let initialized: Promise<void> | null = null;

function userFileFor(id: string): string {
  return path.join(RECIPES_DIR, `${id.replace(/[^a-zA-Z0-9_-]/g, '')}.user.json`);
}

async function loadFromDisk(): Promise<void> {
  if (store.size > 0) return;
  let files: string[] = [];
  try {
    files = await readdir(RECIPES_DIR);
  } catch {
    return;
  }
  await Promise.all(
    files
      .filter((f) => f.endsWith('.user.json'))
      .map(async (f) => {
        try {
          const raw = await readFile(path.join(RECIPES_DIR, f), 'utf8');
          const recipe = JSON.parse(raw) as RecipeCard;
          if (recipe?.id) store.set(recipe.id, recipe);
        } catch (err) {
          console.warn(`[storage] skipping corrupt recipe file ${f}: ${(err as Error).message}`);
        }
      })
  );
}

export function initStorage(): Promise<void> {
  if (!initialized) {
    initialized = (async () => {
      await mkdir(RECIPES_DIR, { recursive: true });
      await mkdir(UPLOADS_DIR, { recursive: true });
      await loadFromDisk();
      console.log(`[storage] ready — ${store.size} saved recipe(s), ${SAMPLE_RECIPES.length} sample(s)`);
    })();
  }
  return initialized;
}

function sampleById(id: string): RecipeCard | undefined {
  return SAMPLE_RECIPES.find((r) => r.id === id);
}

function sortedUserRecipes(): RecipeCard[] {
  return Array.from(store.values()).sort((a, b) => {
    const ta = Date.parse(a.createdAt) || 0;
    const tb = Date.parse(b.createdAt) || 0;
    return tb - ta; // newest first
  });
}

export async function listRecipes(): Promise<RecipeCard[]> {
  await initStorage();
  // User/override recipes first (newest-first), then samples not shadowed by an override.
  const overriddenIds = new Set(store.keys());
  const samples = SAMPLE_RECIPES.filter((r) => !overriddenIds.has(r.id));
  return [...sortedUserRecipes(), ...samples];
}

export async function getRecipe(id: string): Promise<RecipeCard | undefined> {
  await initStorage();
  const userRecipe = store.get(id);
  if (userRecipe) return userRecipe;
  return sampleById(id);
}

export async function saveRecipe(recipe: RecipeCard): Promise<RecipeCard> {
  await initStorage();
  const toSave: RecipeCard = { ...recipe, isSample: recipe.isSample ?? sampleById(recipe.id) !== undefined };
  store.set(recipe.id, toSave);
  await writeFile(userFileFor(recipe.id), JSON.stringify(toSave, null, 2), 'utf8');
  return toSave;
}

export async function updateRecipe(
  id: string,
  patch: Partial<Pick<RecipeCard, 'title' | 'cookName' | 'familyStory' | 'ingredients' | 'steps'>>
): Promise<RecipeCard | undefined> {
  await initStorage();
  const existing = store.get(id) ?? sampleById(id);
  if (!existing) return undefined;

  // Edit of a sample recipe → save an override copy shadowing the sample.
  const updated: RecipeCard = {
    ...existing,
    ...patch,
    isSample: existing.isSample ?? sampleById(id) !== undefined,
  };
  store.set(id, updated);
  await writeFile(userFileFor(id), JSON.stringify(updated, null, 2), 'utf8');
  return updated;
}

export function uploadsDir(): string {
  return UPLOADS_DIR;
}

export function dataDirExists(): boolean {
  return existsSync(DATA_DIR);
}