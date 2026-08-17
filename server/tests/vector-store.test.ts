import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initDb } from '../src/db/init.js';
import { vectorStore } from '../src/rag/vector-store.js';
import { embedder } from '../src/rag/embedder.js';
import { TextChunk } from '../src/rag/chunker.js';

describe('Vector Store & Project Isolation', () => {
  let projectAId = '';
  let projectBId = '';

  beforeAll(async () => {
    await initDb();

    // Create Project A (Forex Academy)
    const projectA = await vectorStore.createProject(
      'Test Forex Academy',
      'file',
      'forex-policy.txt'
    );
    projectAId = projectA.id;

    const chunksA: TextChunk[] = [
      {
        chunkIndex: 0,
        text: 'The maximum capital risk per trade at Forex Academy is 1.5% with an 8.0% trailing drawdown.',
        sourceName: 'forex-policy.txt',
        metadata: { category: 'forex' },
        approxTokens: 30,
      },
    ];
    const embeddingsA = await embedder.embedBatch(chunksA.map((c) => c.text));
    await vectorStore.storeChunks(projectAId, chunksA, embeddingsA);

    // Create Project B (NexusTrade Engine)
    const projectB = await vectorStore.createProject(
      'Test NexusTrade Engine',
      'file',
      'nexustrade-spec.md'
    );
    projectBId = projectB.id;

    const chunksB: TextChunk[] = [
      {
        chunkIndex: 0,
        text: 'NexusTrade matching engine is written in Go and processes FIFO orders using ring-buffers with Kafka topic orders.inbound.',
        sourceName: 'nexustrade-spec.md',
        metadata: { category: 'nexustrade' },
        approxTokens: 35,
      },
    ];
    const embeddingsB = await embedder.embedBatch(chunksB.map((c) => c.text));
    await vectorStore.storeChunks(projectBId, chunksB, embeddingsB);
  });

  afterAll(async () => {
    if (projectAId) await vectorStore.deleteProject(projectAId);
    if (projectBId) await vectorStore.deleteProject(projectBId);
  });

  it('should retrieve relevant chunks when querying within Project A', async () => {
    const queryEmbedding = await embedder.embed('What is the maximum risk per trade?');
    const results = await vectorStore.searchSimilarChunks(projectAId, queryEmbedding, 3);

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].projectId).toBe(projectAId);
    expect(results[0].sourceName).toBe('forex-policy.txt');
    expect(results[0].text).toContain('1.5%');
  });

  it('CRITICAL: must never leak chunks across projects (Project A vs Project B isolation)', async () => {
    // Search with a query specifically asking about NexusTrade, BUT scoped to Project A
    const queryEmbedding = await embedder.embed('Tell me about the NexusTrade matching engine written in Go');
    const results = await vectorStore.searchSimilarChunks(projectAId, queryEmbedding, 5);

    // Assert: Even though the query is about NexusTrade, ALL results must strictly belong to Project A
    for (const result of results) {
      expect(result.projectId).toBe(projectAId);
      expect(result.projectId).not.toBe(projectBId);
      expect(result.sourceName).not.toBe('nexustrade-spec.md');
      expect(result.text).not.toContain('Kafka topic');
    }
  });

  it('should retrieve NexusTrade chunks when querying Project B', async () => {
    const queryEmbedding = await embedder.embed('What language is the matching engine written in?');
    const results = await vectorStore.searchSimilarChunks(projectBId, queryEmbedding, 3);

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].projectId).toBe(projectBId);
    expect(results[0].sourceName).toBe('nexustrade-spec.md');
    expect(results[0].text).toContain('written in Go');
  });
});
