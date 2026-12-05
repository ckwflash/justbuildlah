export const APP_SHELL_TITLE = 'Scam Gym';

export function AppShell() {
  return (
    <div className="app-shell">
      <header>
        <h1>{APP_SHELL_TITLE}</h1>
      </header>
      <p className="disclosure">
        Training simulation — all people and organisations are fictional.
      </p>
      <main id="workspace">
        <p>Application shell loaded. Gameplay arrives in later tickets.</p>
      </main>
    </div>
  );
}
