import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

export function distClientRoot(): string {
  // Tests and alternative deployments can override the static root.
  return process.env.DIST_CLIENT_DIR ?? join(import.meta.dirname, '..', '..', 'dist', 'client');
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

async function serveStatic(res: import('node:http').ServerResponse, pathInDist: string): Promise<boolean> {
  const safe = normalize(pathInDist).replace(/^(\.\.[/\\])+/, '');
  if (safe.startsWith('..')) return false;
  try {
    const data = await readFile(join(distClientRoot(), safe));
    res.writeHead(200, { 'content-type': MIME[extname(safe)] ?? 'application/octet-stream' });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

export function createServer(): import('node:http').Server {
  const server = createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/api/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    // Static assets, then SPA fallback to the app shell.
    const filePath = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (await serveStatic(res, filePath)) return;
    if (await serveStatic(res, 'index.html')) return;
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  });
  return server;
}

export function main(): void {
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '0.0.0.0';
  createServer().listen(port, host, () => {
    console.log(`scam-gym server listening on ${host}:${port}`);
  });
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop() ?? '')) {
  main();
}
