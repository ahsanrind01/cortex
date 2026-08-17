import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from './pool.js';
import { CONFIG } from '../config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Runs ALTER TABLE migrations for existing tables so new columns/indexes
 * are added cleanly and idempotently before complex indexes are created.
 */
async function runMigrations(client: import('pg').PoolClient): Promise<void> {
  // Ensure extensions exist
  await client.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);
  await client.query(`CREATE EXTENSION IF NOT EXISTS vector;`);

  // --- users table ---
  await client.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      email TEXT UNIQUE NOT NULL,
      api_key TEXT UNIQUE NOT NULL,
      name TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_users_api_key ON users(api_key);
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
  `);

  // --- projects table ---
  await client.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_info TEXT,
      chunk_count INTEGER DEFAULT 0,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `);

  // Add user_id column to projects if it does not exist
  const hasUserId = await client.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'projects' AND column_name = 'user_id';
  `);
  if (hasUserId.rowCount === 0) {
    await client.query(`
      ALTER TABLE projects ADD COLUMN user_id UUID REFERENCES users(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);
    `);
  }

  // Ensure default demo user exists and backfill any legacy unowned projects (NULL user_id)
  const demoUserRes = await client.query(`
    INSERT INTO users (email, api_key, name)
    VALUES ('demo@cortex.internal', 'ctx_demo_internal_key_default', 'Demo User')
    ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
    RETURNING id;
  `);
  const demoUserId = demoUserRes.rows[0]?.id;
  if (demoUserId) {
    await client.query(`
      UPDATE projects SET user_id = $1 WHERE user_id IS NULL;
    `, [demoUserId]);
  }

  // --- ingestions table ---
  await client.query(`
    CREATE TABLE IF NOT EXISTS ingestions (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL,
      source_info TEXT NOT NULL,
      content_hash TEXT,
      chunk_count INTEGER DEFAULT 0,
      status TEXT DEFAULT 'completed',
      auto_sync BOOLEAN DEFAULT FALSE,
      last_synced_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ingestions_project_id ON ingestions(project_id);
  `);

  // --- chunks table base ---
  await client.query(`
    CREATE TABLE IF NOT EXISTS chunks (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      text TEXT NOT NULL,
      source_name TEXT NOT NULL,
      embedding vector(${CONFIG.EMBEDDING_DIMENSION}) NOT NULL,
      metadata JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_chunks_project_id ON chunks(project_id);
  `);

  // Add ingestion_id to chunks if missing
  const hasIngestionId = await client.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'chunks' AND column_name = 'ingestion_id';
  `);
  if (hasIngestionId.rowCount === 0) {
    await client.query(`
      ALTER TABLE chunks ADD COLUMN ingestion_id UUID REFERENCES ingestions(id) ON DELETE CASCADE;
      CREATE INDEX IF NOT EXISTS idx_chunks_ingestion_id ON chunks(ingestion_id);
    `);
  }

  // Add content_hash to chunks if missing
  const hasContentHash = await client.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'chunks' AND column_name = 'content_hash';
  `);
  if (hasContentHash.rowCount === 0) {
    await client.query(`ALTER TABLE chunks ADD COLUMN content_hash TEXT;`);
  }
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chunks_dedup
    ON chunks(project_id, content_hash) WHERE content_hash IS NOT NULL;
  `);

  // Add search_tsv generated column to chunks if missing
  const hasTsv = await client.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'chunks' AND column_name = 'search_tsv';
  `);
  if (hasTsv.rowCount === 0) {
    await client.query(`
      ALTER TABLE chunks ADD COLUMN search_tsv tsvector
      GENERATED ALWAYS AS (to_tsvector('english', text)) STORED;
    `);
  }
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_chunks_tsv ON chunks USING GIN(search_tsv);
  `);

  // Ensure cosine HNSW index
  await client.query(`
    CREATE INDEX IF NOT EXISTS idx_chunks_embedding_cosine ON chunks
    USING hnsw (embedding vector_cosine_ops);
  `);

  // --- conversations table ---
  await client.query(`
    CREATE TABLE IF NOT EXISTS conversations (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT DEFAULT 'New Conversation',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_conversations_project_id ON conversations(project_id);
  `);

  // --- messages table ---
  await client.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      sources JSONB DEFAULT '[]'::jsonb,
      confidence TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_messages_project_id ON messages(project_id);
  `);
}

/**
 * Validates that existing chunk embeddings match the configured dimension.
 */
async function validateEmbeddingDimension(client: import('pg').PoolClient): Promise<void> {
  const tableExists = await client.query(`
    SELECT 1 FROM information_schema.tables WHERE table_name = 'chunks';
  `);
  if (tableExists.rowCount === 0) return;

  const sampleRow = await client.query(`
    SELECT vector_dims(embedding) AS dim FROM chunks LIMIT 1;
  `);
  if (sampleRow.rowCount === 0) return;

  const existingDim = sampleRow.rows[0].dim;
  if (existingDim !== CONFIG.EMBEDDING_DIMENSION) {
    throw new Error(
      `⚠️ EMBEDDING DIMENSION MISMATCH: Existing chunks have ${existingDim}-dim vectors, ` +
      `but CONFIG.EMBEDDING_DIMENSION is ${CONFIG.EMBEDDING_DIMENSION}.`
    );
  }
}

export async function initDb(retries = 10, delayMs = 2000): Promise<void> {
  let attempt = 0;
  while (attempt < retries) {
    try {
      const client = await pool.connect();
      try {
        await runMigrations(client);
        await validateEmbeddingDimension(client);

        const pgvector = (await import('pgvector/pg')).default;
        await pgvector.registerType(client);
        console.log('✅ PostgreSQL + pgvector database initialized successfully.');
        return;
      } finally {
        client.release();
      }
    } catch (err: any) {
      attempt++;
      console.warn(`⏳ Waiting for database connection (attempt ${attempt}/${retries}): ${err.message}`);
      if (attempt >= retries) {
        throw new Error(`Failed to connect to database after ${retries} attempts: ${err.message}`);
      }
      await new Promise((res) => setTimeout(res, delayMs));
    }
  }
}
