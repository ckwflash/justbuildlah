import { useCallback, useEffect, useState } from 'react';
import type { HealthResponse, RecipeCard as RecipeData } from '../shared/types';
import Header from './components/Header';
import CaptureStudio from './components/CaptureStudio';
import RecipeCard from './components/RecipeCard';
import { CookAlongModal } from './components/CookAlongModal';
import { fetchHealth, fetchRecipe, fetchRecipes } from './utils/api';

type Route = { name: 'home' } | { name: 'recipe'; id: string };

interface CookAlongState {
  recipe: RecipeData;
  initialStepIndex: number;
}

function parseRoute(): Route {
  const match = window.location.pathname.match(/^\/r\/([^/]+)/);
  return match
    ? { name: 'recipe', id: decodeURIComponent(match[1]) }
    : { name: 'home' };
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseRoute);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [recipes, setRecipes] = useState<RecipeData[]>([]);
  const [currentRecipe, setCurrentRecipe] = useState<RecipeData | null>(null);
  const [recipeLoadError, setRecipeLoadError] = useState<string | null>(null);
  const [cookAlong, setCookAlong] = useState<CookAlongState | null>(null);

  /* ---------------- Initial data load ---------------- */
  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
    fetchRecipes()
      .then(setRecipes)
      .catch(() => setRecipes([]));
  }, []);

  /* ---------------- Browser back / forward ---------------- */
  useEffect(() => {
    const onPopState = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  /* ---------------- Load the viewed recipe ---------------- */
  useEffect(() => {
    if (route.name !== 'recipe') return;
    const cached = recipes.find((r) => r.id === route.id);
    if (cached) {
      setCurrentRecipe(cached);
      setRecipeLoadError(null);
      return;
    }
    let cancelled = false;
    setRecipeLoadError(null);
    fetchRecipe(route.id)
      .then((recipe) => {
        if (cancelled) return;
        setCurrentRecipe(recipe);
        setRecipes((prev) =>
          prev.some((r) => r.id === recipe.id) ? prev : [recipe, ...prev],
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setCurrentRecipe(null);
        setRecipeLoadError(
          err instanceof Error
            ? err.message
            : 'This heirloom card could not be found in the archive.',
        );
      });
    return () => {
      cancelled = true;
    };
  }, [route, recipes]);

  /* ---------------- Document title ---------------- */
  useEffect(() => {
    document.title =
      route.name === 'recipe' && currentRecipe
        ? `${currentRecipe.title} — Agak-Agak`
        : 'Agak-Agak — Family Recipe Preserver';
  }, [route, currentRecipe]);

  /* ---------------- Navigation ---------------- */
  const navigate = useCallback((path: string) => {
    window.history.pushState(null, '', path);
    setRoute(parseRoute());
  }, []);

  const goHome = useCallback(() => {
    if (window.location.pathname !== '/') {
      navigate('/');
    } else {
      setRoute({ name: 'home' });
    }
    setCookAlong(null);
  }, [navigate]);

  const openRecipe = useCallback(
    (id: string) => {
      navigate(`/r/${encodeURIComponent(id)}`);
    },
    [navigate],
  );

  /* ---------------- Recipe lifecycle callbacks ---------------- */
  const handleRecipeAnalyzed = useCallback(
    (recipe: RecipeData) => {
      setRecipes((prev) => [recipe, ...prev.filter((r) => r.id !== recipe.id)]);
      navigate(`/r/${encodeURIComponent(recipe.id)}`);
    },
    [navigate],
  );

  const handleRecipeUpdated = useCallback((updated: RecipeData) => {
    setRecipes((prev) =>
      prev.map((r) => (r.id === updated.id ? updated : r)),
    );
    setCurrentRecipe((prev) => (prev?.id === updated.id ? updated : prev));
  }, []);

  const handleStartCookAlong = useCallback(
    (initialStepIndex: number) => {
      if (currentRecipe) {
        setCookAlong({ recipe: currentRecipe, initialStepIndex });
      }
    },
    [currentRecipe],
  );

  return (
    <div className="min-h-screen bg-parchment">
      <Header
        health={health}
        viewingRecipe={route.name === 'recipe'}
        onBackToStudio={goHome}
      />

      <main>
        {route.name === 'home' && (
          <CaptureStudio
            recipes={recipes}
            onRecipeAnalyzed={handleRecipeAnalyzed}
            onOpenRecipe={openRecipe}
          />
        )}

        {route.name === 'recipe' && currentRecipe && (
          <RecipeCard
            recipe={currentRecipe}
            onRecipeUpdated={handleRecipeUpdated}
            onStartCookAlong={handleStartCookAlong}
          />
        )}

        {route.name === 'recipe' && !currentRecipe && !recipeLoadError && (
          <div className="mx-auto max-w-3xl px-6 py-24 text-center">
            <span className="inline-block h-8 w-8 animate-spin rounded-full border-2 border-linen border-t-terracotta" />
            <p className="mt-4 text-sm text-ink-soft">
              Unrolling the heirloom card…
            </p>
          </div>
        )}

        {route.name === 'recipe' && recipeLoadError && (
          <div className="mx-auto max-w-3xl px-6 py-24 text-center">
            <p className="font-display text-2xl text-ink">
              This recipe card is not in the archive.
            </p>
            <p className="mt-2 text-sm text-ink-soft">{recipeLoadError}</p>
            <button
              type="button"
              onClick={goHome}
              className="mt-6 rounded-full bg-terracotta px-6 py-2.5 text-sm text-[#FFFDF9] transition-colors hover:bg-terracotta/90"
            >
              Back to Kitchen Studio
            </button>
          </div>
        )}
      </main>

      {cookAlong && (
        <CookAlongModal
          recipe={cookAlong.recipe}
          initialStepIndex={cookAlong.initialStepIndex}
          onClose={() => setCookAlong(null)}
        />
      )}
    </div>
  );
}