import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production' || !process.env.NODE_ENV || process.env.NODE_ENV !== 'development';

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(express.json({limit: '100kb'}));

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok'});
  });

  // Legacy disk upload paths are deprecated; return clean 404 so stale listing URLs fall back cleanly
  app.get('/uploads/*', (_req, res) => {
    res.status(404).send('Not found');
  });

  if (!IS_PRODUCTION) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({error: 'Not found'});
      }
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Приложение ещё не собрано');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MyBazar server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MyBazar server:', err);
  process.exit(1);
});
