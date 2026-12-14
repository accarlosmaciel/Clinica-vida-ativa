import type { IncomingMessage, ServerResponse } from 'node:http';
import { createAppServer } from './app.js';
import { createDatabase, type Database } from './db.js';

let cachedApp: ReturnType<typeof createAppServer>['app'] | null = null;
let cachedDbPromise: Promise<Database> | null = null;

async function getHandler() {
  if (!cachedApp) {
    if (!cachedDbPromise) {
      cachedDbPromise = createDatabase().catch((err) => {
        cachedDbPromise = null;
        throw err;
      });
    }
    const db = await cachedDbPromise;
    cachedApp = createAppServer(db).app;
  }
  return cachedApp;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (req.url && req.url.includes('__path=')) {
      const urlObj = new URL(req.url, 'http://localhost');
      const subPath = urlObj.searchParams.get('__path') || '';
      urlObj.searchParams.delete('__path');
      const qs = urlObj.searchParams.toString();
      const normalized = subPath.replace(/^\/+/, '');
      req.url = `/api${normalized ? `/${normalized}` : ''}${qs ? `?${qs}` : ''}`;
    }

    const app = await getHandler();
    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    console.error('[Vercel API Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Erro interno ao inicializar a API.',
        })
      );
    }
  }
}
