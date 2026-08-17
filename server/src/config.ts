import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from server directory or root workspace
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const CONFIG = {
  PORT: parseInt(process.env.PORT || '3001', 10),
  CORS_ORIGINS: (process.env.CORS_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  DATABASE_URL:
    process.env.DATABASE_URL ||
    'postgres://postgres:postgrespassword@localhost:5434/cortex',
  GROQ_API_KEY: process.env.GROQ_API_KEY || '',
  GITHUB_TOKEN: process.env.GITHUB_TOKEN || '',

  // Demo Protection & Access Control
  DEMO_ACCESS_KEY: process.env.DEMO_ACCESS_KEY || '',
  RATE_LIMIT_WINDOW_MS: parseInt(
    process.env.RATE_LIMIT_WINDOW_MS || String(15 * 60 * 1000),
    10
  ), // 15 minutes
  RATE_LIMIT_MAX_REQUESTS: parseInt(
    process.env.RATE_LIMIT_MAX_REQUESTS || '30',
    10
  ), // 30 requests per window

  // LLM Generation
  GROQ_CHAT_MODEL: process.env.GROQ_CHAT_MODEL || 'openai/gpt-oss-120b',

  /**
   * EMBEDDING MODEL NOTE:
   * Groq does not offer an embedding API endpoint. To provide an entirely free,
   * fast, reproducible, and zero-cost embedding solution without forcing a paid third-party key,
   * we use @xenova/transformers running Xenova/all-MiniLM-L6-v2 locally in Node.js.
   * Vector dimension: 384.
   */
  EMBEDDING_MODEL_NAME: 'Xenova/all-MiniLM-L6-v2',
  EMBEDDING_DIMENSION: 384,

  // Configurable RAG chunking parameters
  CHUNK_SIZE_TOKENS: 600, // Default chunk target ~600 tokens (~2400 chars)
  CHUNK_OVERLAP_TOKENS: 100, // Default overlap ~100 tokens (~400 chars)
  MIN_CHUNK_SIZE_CHARS: 50, // Skip tiny noisy chunks

  // Vector search parameters
  TOP_K_DEFAULT: 5,
  SIMILARITY_THRESHOLD: 0.15,

  // Hybrid search (vector + full-text) with Reciprocal Rank Fusion
  HYBRID_SEARCH_ENABLED: process.env.HYBRID_SEARCH_ENABLED !== 'false', // enabled by default
  RRF_K: parseInt(process.env.RRF_K || '60', 10), // RRF constant

  // Query condensation model (used for multi-turn context rewriting)
  CONDENSE_MODEL: process.env.CONDENSE_MODEL || 'openai/gpt-oss-20b',

  // Retrieval confidence thresholds
  CONFIDENCE_HIGH_THRESHOLD: 0.7,
  CONFIDENCE_MEDIUM_THRESHOLD: 0.4,
} as const;

/**
 * Validates required configuration before server boot
 */
export function validateConfig(): void {
  const errors: string[] = [];

  if (!CONFIG.DATABASE_URL) {
    errors.push('DATABASE_URL is required (e.g. postgres://user:pass@localhost:5434/cortex)');
  }

  if (!CONFIG.GROQ_API_KEY && process.env.NODE_ENV !== 'test') {
    errors.push('GROQ_API_KEY is required for chat generation. Please set it in your .env file.');
  }

  if (errors.length > 0) {
    console.error('\n❌ Configuration Validation Failed:');
    errors.forEach((err) => console.error(`  - ${err}`));
    console.error('\nPlease copy .env.example to .env and configure the required variables.\n');
    if (process.env.NODE_ENV !== 'test') {
      process.exit(1);
    }
  }
}
