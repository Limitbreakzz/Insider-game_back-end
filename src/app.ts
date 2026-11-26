import cors from 'cors';
import express from 'express';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createApiRouter } from './routes/apiRoutes.js';
import type { RoomService } from './services/RoomService.js';

export function resolveCorsOrigin(): boolean | string[] {
  const raw = (process.env.CLIENT_ORIGIN || '*').trim();
  if (!raw || raw === '*') return true;
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function createApp(roomService: RoomService) {
  const app = express();

  app.use(
    cors({
      origin: resolveCorsOrigin(),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '64kb' }));

  app.get('/', (_req, res) => {
    res.json({ ok: true, service: 'insider-online-backend', health: '/health' });
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'insider-online-backend', status: 'healthy', timestamp: Date.now() });
  });

  // Cached Thai TTS audio fallback for browsers without a local th-TH voice (e.g. Windows Chrome)
  const ttsCache = new Map<string, Buffer>();
  app.get('/api/tts', async (req, res) => {
    try {
      const text = String(req.query.text ?? '').trim().slice(0, 180);
      if (!text) {
        res.status(400).end();
        return;
      }
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');

      const cached = ttsCache.get(text);
      if (cached) {
        res.send(cached);
        return;
      }

      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=th&q=${encodeURIComponent(text)}`;
      const upstream = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      if (!upstream.ok) {
        res.status(502).end();
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      if (ttsCache.size > 40) ttsCache.clear();
      ttsCache.set(text, buf);
      res.send(buf);
    } catch {
      res.status(500).end();
    }
  });

  app.use('/api', createApiRouter(roomService));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
