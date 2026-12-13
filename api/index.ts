import type { IncomingMessage, ServerResponse } from 'node:http';
import { createAppServer } from '../apps/api/src/app.js';
import { createDatabase, type Database } from '../apps/api/src/db.js';

let cachedApp: ReturnType<typeof createAppServer>['app'] | null = null;
let cachedDbPromise: Promise<Database> | null = null;

async function getHandler() {
  if (!cachedApp) {
    if (!cachedDbPromise) {
      cachedDbPromise = createDatabase();
    }
    const db = await cachedDbPromise;
    cachedApp = createAppServer(db).app;
  }
  return cachedApp;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await getHandler();
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
