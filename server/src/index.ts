import { createApp } from './app.js';
import { closeDatabase, initDatabase } from './db.js';
import { env, validateProductionEnv } from './env.js';
import { ensureDemoData } from './seed.js';

async function bootstrap() {
  validateProductionEnv();
  await initDatabase();
  if (env.NODE_ENV !== 'production' || env.SEED_DEMO_DATA) {
    await ensureDemoData();
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`MenuBase API running on http://localhost:${env.PORT}`);
    console.log(`Demo login: demo@menubase.app / demo1234`);
  });

  const shutdown = () => {
    server.close(() => {
      closeDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('Failed to start MenuBase server:', err);
  process.exit(1);
});
