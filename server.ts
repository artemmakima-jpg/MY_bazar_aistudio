import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

interface RateRecord {
  timestamps: number[];
}
const uploadRateMap = new Map<string, RateRecord>();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 8;
const MIN_COOLDOWN_MS = 5 * 1000;

function checkRateLimit(ip: string): {allowed: boolean; retryAfterSec?: number} {
  const now = Date.now();
  const record = uploadRateMap.get(ip) ?? {timestamps: []};
  record.timestamps = record.timestamps.filter((ts) => now - ts < RATE_WINDOW_MS);

  const lastTs = record.timestamps[record.timestamps.length - 1];
  if (lastTs && now - lastTs < MIN_COOLDOWN_MS) {
    uploadRateMap.set(ip, record);
    return {
      allowed: false,
      retryAfterSec: Math.ceil((MIN_COOLDOWN_MS - (now - lastTs)) / 1000),
    };
  }

  if (record.timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldest = record.timestamps[0];
    uploadRateMap.set(ip, record);
    return {
      allowed: false,
      retryAfterSec: Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000),
    };
  }

  record.timestamps.push(now);
  uploadRateMap.set(ip, record);
  return {allowed: true};
}

function detectImageExtension(buffer: Buffer): 'jpg' | 'png' | 'webp' | 'gif' | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return 'gif';
  }
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'webp';
  }
  return null;
}

async function startServer() {
  await fsPromises.mkdir(UPLOADS_DIR, {recursive: true});

  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(express.json({limit: '100kb'}));

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok'});
  });

  // Safely serve uploaded listing images
  app.get('/uploads/:filename', async (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-f0-9-]+\.(jpg|png|webp|gif)$/.test(filename)) {
      res.status(400).send('Invalid file name');
      return;
    }
    const resolvedPath = path.resolve(UPLOADS_DIR, filename);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).send('Forbidden');
      return;
    }
    if (!fs.existsSync(resolvedPath)) {
      res.status(404).send('Not found');
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolvedPath);
  });

  // Rate-limited, magic-byte-verified image upload endpoint (up to 5 MB)
  app.post('/api/uploads', (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rateCheck = checkRateLimit(clientIp);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Слишком частая загрузка фото. Повторите через ${rateCheck.retryAfterSec ?? 5} сек.`,
      });
      return;
    }

    imageUpload.single('photo')(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({error: 'Размер изображения не должен превышать 5 МБ'});
          return;
        }
        res.status(400).json({error: 'Не удалось обработать загруженное изображение'});
        return;
      }

      try {
        const file = req.file;
        if (!file || !file.buffer || file.buffer.length === 0) {
          res.status(400).json({error: 'Выберите фотографию товара (до 5 МБ)'});
          return;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
          res.status(400).json({error: 'Размер изображения не должен превышать 5 МБ'});
          return;
        }
        if (!file.mimetype.startsWith('image/')) {
          res.status(400).json({error: 'Разрешена загрузка только изображений'});
          return;
        }
        const ext = detectImageExtension(file.buffer);
        if (!ext) {
          res.status(400).json({
            error: 'Неподдерживаемый формат файла. Используйте JPG, PNG, WEBP или GIF.',
          });
          return;
        }

        const fileName = `${crypto.randomUUID()}.${ext}`;
        const destPath = path.resolve(UPLOADS_DIR, fileName);
        if (!destPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({error: 'Некорректный путь сохранения'});
          return;
        }

        await fsPromises.writeFile(destPath, file.buffer);
        res.status(201).json({imageUrl: `/uploads/${fileName}`});
      } catch (err) {
        console.error('Upload failed:', err);
        res.status(500).json({error: 'Ошибка сохранения изображения'});
      }
    });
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
    app.get('*', (_req, res) => {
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
