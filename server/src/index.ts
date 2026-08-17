import { createApp } from './app.js';
import { CONFIG, validateConfig } from './config.js';
import { initDb } from './db/init.js';

async function bootstrap() {
  console.log('🚀 Bootstrapping Cortex Server...');

  // Validate required configuration (fails fast with actionable message if misconfigured)
  validateConfig();

  // Initialize PostgreSQL + pgvector schema
  await initDb();

  const app = createApp();

  app.listen(CONFIG.PORT, () => {
    console.log(`✨ Cortex Backend running on http://localhost:${CONFIG.PORT}`);
    console.log(`🧠 Local Embeddings: ${CONFIG.EMBEDDING_MODEL_NAME} (in-process, 0 cost)`);
    console.log(`🤖 Groq LLM: ${CONFIG.GROQ_CHAT_MODEL}`);
    if (CONFIG.DEMO_ACCESS_KEY) {
      console.log(`🔒 Demo Access Key: ENABLED`);
    }
  });
}

bootstrap().catch((err) => {
  console.error('💥 Failed to start Cortex server:', err);
  process.exit(1);
});
