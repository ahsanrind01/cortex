-- ==============================================================================
-- CORTEX DATABASE SCHEMA REFERENCE DUMP
-- ==============================================================================
-- NOTE: This file is a static reference snapshot of the PostgreSQL schema.
-- At runtime, dynamic migrations and embedding dimension configurations are
-- executed programmatically via `server/src/db/init.ts`.
-- ==============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS vector;

-- ------------------------------------------------------------------------------
-- 1. Users Table (Multi-User API Key & Authentication)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email TEXT UNIQUE NOT NULL,
  api_key TEXT UNIQUE NOT NULL,
  name TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_api_key ON users(api_key);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- ------------------------------------------------------------------------------
-- 2. Projects Table (Isolated Knowledge Bases)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL, -- 'file' | 'url' | 'github' | 'multi'
  source_info TEXT,          -- filename, URL, repo identifier, or summary
  chunk_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);

-- ------------------------------------------------------------------------------
-- 3. Ingestions Table (Multi-Source Tracking & Differential Re-sync)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ingestions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL, -- 'file' | 'url' | 'github'
  source_info TEXT NOT NULL, -- filename, URL, or repo identifier
  content_hash TEXT,
  chunk_count INTEGER DEFAULT 0,
  status TEXT DEFAULT 'completed', -- 'completed' | 'syncing' | 'failed'
  auto_sync BOOLEAN DEFAULT FALSE,
  last_synced_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ingestions_project_id ON ingestions(project_id);

-- ------------------------------------------------------------------------------
-- 4. Chunks Table (Vector Embeddings, Lexical TSV, Deduplication & Line Metadata)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chunks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  ingestion_id UUID REFERENCES ingestions(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  source_name TEXT NOT NULL,
  embedding vector(384) NOT NULL,
  content_hash TEXT,
  search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Index for project isolation scoping
CREATE INDEX IF NOT EXISTS idx_chunks_project_id ON chunks(project_id);
CREATE INDEX IF NOT EXISTS idx_chunks_ingestion_id ON chunks(ingestion_id);

-- Cosine distance index for pgvector similarity search
CREATE INDEX IF NOT EXISTS idx_chunks_embedding_cosine ON chunks
USING hnsw (embedding vector_cosine_ops);

-- Full-text search GIN index for hybrid retrieval
CREATE INDEX IF NOT EXISTS idx_chunks_tsv ON chunks USING GIN(search_tsv);

-- Unique index for ingestion deduplication (content_hash per project)
CREATE UNIQUE INDEX IF NOT EXISTS idx_chunks_dedup ON chunks(project_id, content_hash)
WHERE content_hash IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 5. Conversations Table (Multi-Turn Conversational Memory)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT DEFAULT 'New Conversation',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_project_id ON conversations(project_id);

-- ------------------------------------------------------------------------------
-- 6. Messages Table (Message History & Grounded Citations)
-- ------------------------------------------------------------------------------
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
