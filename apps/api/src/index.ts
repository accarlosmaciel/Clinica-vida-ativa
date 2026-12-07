import { createAppServer } from './app.js';
import { createDatabase } from './db.js';

const PORT = Number(process.env.PORT || 3001);

async function main() {
  const db = await createDatabase();
  const { server } = createAppServer(db);

  server.listen(PORT, () => {
    console.log(`[Clínica Vida Ativa API] rodando em http://localhost:${PORT} (DB: ${db.dialect})`);
  });

  const shutdown = async () => {
    console.log('Encerrando servidor...');
    server.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Falha ao iniciar servidor:', err);
  process.exit(1);
});
