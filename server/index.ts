import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { GameServer } from './gameServer.ts';

const PORT = Number(process.env.PORT) || 3000;

async function main() {
  const app = express();
  app.disable('x-powered-by');
  const server = http.createServer(app);
  const game = new GameServer(server);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ...game.stats() });
  });

  if (process.env.NODE_ENV === 'production') {
    const dist = path.resolve(process.cwd(), 'dist');
    if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('dist/ is missing. Run "npm run build" first.');
    app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
    app.use(express.static(dist, { maxAge: '1h', setHeaders: (res, p) => {
      if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    } }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => console.log(`G7 brawl listening on http://localhost:${PORT}`));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
