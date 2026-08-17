import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initDb } from '../src/db/init.js';
import { vectorStore } from '../src/rag/vector-store.js';
import { embedder } from '../src/rag/embedder.js';
import { TextChunk } from '../src/rag/chunker.js';

describe('Ingestion Deduplication', () => {
  let projectId = '';

  beforeAll(async () => {
    await initDb();

    const project = await vectorStore.createProject(
      'Dedup Test Project',
      'file',
      'dedup-test.txt'
    );
    projectId = project.id;
  });

  afterAll(async () => {
    if (projectId) await vectorStore.deleteProject(projectId);
  });

  it('should insert chunks on first ingestion', async () => {
    const chunks: TextChunk[] = [
      {
        chunkIndex: 0,
        text: 'The maximum capital risk per trade is strictly limited to 1.5% of total account equity.',
        sourceName: 'dedup-test.txt',
        metadata: {},
        approxTokens: 20,
      },
      {
        chunkIndex: 1,
        text: 'All positions must be closed before the weekend to avoid gap risk.',
        sourceName: 'dedup-test.txt',
        metadata: {},
        approxTokens: 15,
      },
    ];

    const embeddings = await embedder.embedBatch(chunks.map((c) => c.text));
    const result = await vectorStore.storeChunks(projectId, chunks, embeddings);

    expect(result.inserted).toBe(2);
    expect(result.updated).toBe(0);
  });

  it('should NOT create duplicates when re-ingesting identical content', async () => {
    const chunks: TextChunk[] = [
      {
        chunkIndex: 0,
        text: 'The maximum capital risk per trade is strictly limited to 1.5% of total account equity.',
        sourceName: 'dedup-test.txt',
        metadata: {},
        approxTokens: 20,
      },
      {
        chunkIndex: 1,
        text: 'All positions must be closed before the weekend to avoid gap risk.',
        sourceName: 'dedup-test.txt',
        metadata: {},
        approxTokens: 15,
      },
    ];

    const embeddings = await embedder.embedBatch(chunks.map((c) => c.text));
    const result = await vectorStore.storeChunks(projectId, chunks, embeddings);

    // Both should be updates (upserts), not new inserts
    expect(result.inserted).toBe(0);
    expect(result.updated).toBe(2);

    // Verify total chunk count is still 2, not 4
    const project = await vectorStore.getProjectById(projectId);
    expect(project?.chunk_count).toBe(2);
  });

  it('should insert new chunks alongside existing deduplicated ones', async () => {
    const chunks: TextChunk[] = [
      {
        chunkIndex: 0,
        text: 'The maximum capital risk per trade is strictly limited to 1.5% of total account equity.',
        sourceName: 'dedup-test.txt',
        metadata: {},
        approxTokens: 20,
      },
      {
        chunkIndex: 2,
        text: 'This is brand new content that has never been ingested before in this project.',
        sourceName: 'dedup-test.txt',
        metadata: {},
        approxTokens: 18,
      },
    ];

    const embeddings = await embedder.embedBatch(chunks.map((c) => c.text));
    const result = await vectorStore.storeChunks(projectId, chunks, embeddings);

    expect(result.inserted).toBe(1);
    expect(result.updated).toBe(1);

    // Total should now be 3
    const project = await vectorStore.getProjectById(projectId);
    expect(project?.chunk_count).toBe(3);
  });
});
