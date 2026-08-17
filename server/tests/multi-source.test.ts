import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initDb } from '../src/db/init.js';
import { vectorStore } from '../src/rag/vector-store.js';
import { embedder } from '../src/rag/embedder.js';
import { TextChunk } from '../src/rag/chunker.js';

describe('Multi-Source & Incremental Projects', () => {
  let projectId = '';
  let sourceAId = '';
  let sourceBId = '';

  beforeAll(async () => {
    await initDb();

    // Create base project
    const project = await vectorStore.createProject(
      'Multi-Source Test Project',
      'multi',
      'Initial setup'
    );
    projectId = project.id;
  });

  afterAll(async () => {
    if (projectId) await vectorStore.deleteProject(projectId);
  });

  it('should add initial source to project', async () => {
    const sourceA = await vectorStore.createIngestion(
      projectId,
      'file',
      'handbook.pdf'
    );
    sourceAId = sourceA.id;

    const chunksA: TextChunk[] = [
      {
        chunkIndex: 0,
        text: 'The employee handbook states work hours are 9am to 5pm UTC.',
        sourceName: 'handbook.pdf',
        metadata: {},
        approxTokens: 15,
      },
    ];

    const embeddingsA = await embedder.embedBatch(chunksA.map((c) => c.text));
    await vectorStore.storeChunks(projectId, chunksA, embeddingsA, sourceAId);

    const project = await vectorStore.getProjectById(projectId);
    expect(project?.chunk_count).toBe(1);

    const sources = await vectorStore.getIngestions(projectId);
    expect(sources.length).toBe(1);
    expect(sources[0].source_info).toBe('handbook.pdf');
  });

  it('should incrementally add a second source (e.g. GitHub repo) to the SAME project', async () => {
    const sourceB = await vectorStore.createIngestion(
      projectId,
      'github',
      'https://github.com/company/backend-api'
    );
    sourceBId = sourceB.id;

    const chunksB: TextChunk[] = [
      {
        chunkIndex: 0,
        text: 'The backend API service is deployed on Kubernetes with 3 replicas.',
        sourceName: 'company/backend-api/README.md',
        metadata: { repo: 'company/backend-api' },
        approxTokens: 15,
      },
      {
        chunkIndex: 1,
        text: 'Database connection strings are injected via Kubernetes secrets.',
        sourceName: 'company/backend-api/k8s/deployment.yaml',
        metadata: { repo: 'company/backend-api' },
        approxTokens: 12,
      },
    ];

    const embeddingsB = await embedder.embedBatch(chunksB.map((c) => c.text));
    await vectorStore.storeChunks(projectId, chunksB, embeddingsB, sourceBId);

    // Total chunks in project should now be 1 + 2 = 3
    const project = await vectorStore.getProjectById(projectId);
    expect(project?.chunk_count).toBe(3);

    const sources = await vectorStore.getIngestions(projectId);
    expect(sources.length).toBe(2);
  });

  it('should retrieve chunks from both sources when querying the project', async () => {
    const qEmbedding = await embedder.embed('employee hours and kubernetes replicas');
    const results = await vectorStore.searchSimilarChunks(projectId, qEmbedding, 5);

    expect(results.length).toBe(3);
    const sourceNames = results.map((r) => r.sourceName);
    expect(sourceNames).toContain('handbook.pdf');
    expect(sourceNames.some((s) => s.includes('backend-api'))).toBe(true);
  });

  it('should remove a single source without deleting the whole project', async () => {
    // Delete source A (handbook.pdf)
    const deleted = await vectorStore.deleteIngestion(sourceAId, projectId);
    expect(deleted).toBe(true);

    // Sources list should now only contain source B
    const sources = await vectorStore.getIngestions(projectId);
    expect(sources.length).toBe(1);
    expect(sources[0].source_info).toBe('https://github.com/company/backend-api');

    // Project chunk count should now be 2
    const project = await vectorStore.getProjectById(projectId);
    expect(project?.chunk_count).toBe(2);

    // Handbook chunks should no longer be returned
    const qEmbedding = await embedder.embed('employee hours handbook');
    const results = await vectorStore.searchSimilarChunks(projectId, qEmbedding, 5);
    for (const r of results) {
      expect(r.sourceName).not.toBe('handbook.pdf');
    }
  });
});
