import 'dotenv/config';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { router } from './routes/recipes';
import { initStorage } from './services/storage';

const app = express();

app.use(cors());
app.use(express.json({ limit: '15mb' }));

// User-uploaded videos & extracted keyframes/voice clips.
// express.static serves Accept-Ranges: bytes out of the box, enabling HTML5 <video> seeking.
app.use('/uploads', express.static(path.resolve('data/uploads')));
app.use('/samples', express.static(path.resolve('public/samples')));

// Cloud Run healthcheck standard: cheap, dependency-free liveness probe.
app.get('/healthz', (_req: Request, res: Response) => {
  res.status(200).json({ ok: true });
});

// REST API
app.use('/api', router);

// In production (or when a built client exists), serve the SPA with deep-link fallback.
const distIndex = path.resolve('dist/index.html');
const isProduction = process.env.NODE_ENV === 'production';
if (isProduction || existsSync(distIndex)) {
  app.use(express.static(path.resolve('dist')));
  app.get('*', (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/') || req.path.startsWith('/samples/')) {
      next();
      return;
    }
    res.sendFile(distIndex);
  });
}

// Central error handler (multer errors land here too)
app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  const status = err.status ?? (err.message.includes('Unsupported media type') ? 400 : 500);
  if (status >= 500) console.error('[server]', err);
  res.status(status).json({ error: err.message || 'Internal server error' });
});

const port = Number(process.env.PORT) || 8080;

initStorage()
  .then(() => {
    app.listen(port, '0.0.0.0', () => {
      console.log(`🍳 Agak-Agak server listening on http://0.0.0.0:${port}`);
      console.log(`   API:    http://localhost:${port}/api/health`);
      console.log(`   Uploads: ${path.resolve('data/uploads')}`);
    });
  })
  .catch((err: unknown) => {
    console.error('[server] failed to initialize storage:', err);
    process.exit(1);
  });