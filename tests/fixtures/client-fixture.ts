import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, afterAll } from 'vitest';

/**
 * Creates a throwaway dist/client fixture so HTTP tests never depend on a
 * real `npm run build` having run. Injected via DIST_CLIENT_DIR.
 */
export interface ClientFixture {
  htmlPath: string;
  assetPath: string;
  assetName: string;
}

export function useClientFixture(): ClientFixture {
  let root = '';
  let prev = '';

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'scam-gym-client-'));
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(
      join(root, 'index.html'),
      `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Scam Gym</title>
    <script type="module" src="/assets/app-shell-test.js"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`,
    );
    writeFileSync(
      join(root, 'assets', 'app-shell-test.js'),
      'document.getElementById("root").innerHTML = "<h1>Scam Gym</h1>";\n',
    );
    prev = process.env.DIST_CLIENT_DIR ?? '';
    process.env.DIST_CLIENT_DIR = root;
  });

  afterAll(() => {
    if (prev) process.env.DIST_CLIENT_DIR = prev;
    else delete process.env.DIST_CLIENT_DIR;
  });

  return {
    htmlPath: join(root, 'index.html'),
    assetPath: '/assets/app-shell-test.js',
    assetName: 'app-shell-test.js',
  };
}
