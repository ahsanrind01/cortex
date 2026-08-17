import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initDb } from '../src/db/init.js';
import { vectorStore } from '../src/rag/vector-store.js';
import { embedder } from '../src/rag/embedder.js';
import { TextChunk } from '../src/rag/chunker.js';

describe('Hybrid Search (Vector + FTS with RRF)', () => {
  let projectId = '';

  beforeAll(async () => {
    await initDb();

    const project = await vectorStore.createProject(
      'Hybrid Search Test',
      'file',
      'hybrid-test.txt'
    );
    projectId = project.id;

    const chunks: TextChunk[] = [
      {
        chunkIndex: 0,
        text: 'The PostgreSQL database uses pgvector extension for storing and searching vector embeddings with cosine similarity.',
        sourceName: 'hybrid-test.txt',
        metadata: {},
        approxTokens: 25,
      },
      {
        chunkIndex: 1,
        text: 'TypeScript is a strongly typed programming language that builds on JavaScript, giving better tooling at any scale.',
        sourceName: 'hybrid-test.txt',
        metadata: {},
        approxTokens: 25,
      },
      {
        chunkIndex: 2,
        text: 'The pgvector extension enables nearest neighbor search using HNSW indexes for fast approximate vector similarity.',
        sourceName: 'hybrid-test.txt',
        metadata: {},
        approxTokens: 22,
      },
      {
        chunkIndex: 3,
        text: 'Express.js is a minimal and flexible Node.js web application framework that provides robust features for building APIs.',
        sourceName: 'hybrid-test.txt',
        metadata: {},
        approxTokens: 25,
      },
    ];

    const embeddings = await embedder.embedBatch(chunks.map((c) => c.text));
    await vectorStore.storeChunks(projectId, chunks, embeddings);
  });

  afterAll(async () => {
    if (projectId) await vectorStore.deleteProject(projectId);
  });

  it('should return results from vector search', async () => {
    const embedding = await embedder.embed('pgvector cosine similarity');
    const results = await vectorStore.searchSimilarChunks(projectId, embedding, 3);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].projectId).toBe(projectId);
  });

  it('should return results from full-text search', async () => {
    const results = await vectorStore.fullTextSearch(projectId, 'pgvector extension vector', 3);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].projectId).toBe(projectId);
    // FTS should find documents containing "pgvector"
    expect(results.some((r) => r.text.includes('pgvector'))).toBe(true);
  });

  it('should return results from hybrid search with RRF', async () => {
    const embedding = await embedder.embed('pgvector cosine similarity');
    const results = await vectorStore.hybridSearch(
      projectId,
      embedding,
      'pgvector extension vector',
      3
    );

    expect(results.length).toBeGreaterThan(0);
    // Top result should be about pgvector (boosted by both vector + FTS)
    expect(results[0].text).toContain('pgvector');
    // All results must be project-scoped
    for (const r of results) {
      expect(r.projectId).toBe(projectId);
    }
  });

  it('hybrid search must maintain project isolation', async () => {
    // Create a second project
    const projectB = await vectorStore.createProject(
      'Hybrid Isolation Test',
      'file',
      'other.txt'
    );

    const chunks: TextChunk[] = [
      {
        chunkIndex: 0,
        text: 'This document is about pgvector and HNSW indexes in a completely different project.',
        sourceName: 'other.txt',
        metadata: {},
        approxTokens: 18,
      },
    ];

    const embeddings = await embedder.embedBatch(chunks.map((c) => c.text));
    await vectorStore.storeChunks(projectB.id, chunks, embeddings);

    // Search project A — should NOT return project B's chunks
    const embedding = await embedder.embed('pgvector HNSW');
    const results = await vectorStore.hybridSearch(
      projectId,
      embedding,
      'pgvector HNSW',
      5
    );

    for (const r of results) {
      expect(r.projectId).toBe(projectId);
      expect(r.projectId).not.toBe(projectB.id);
    }

    await vectorStore.deleteProject(projectB.id);
  });
});
