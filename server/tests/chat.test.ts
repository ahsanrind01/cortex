import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initDb } from '../src/db/init.js';
import { vectorStore } from '../src/rag/vector-store.js';
import { embedder } from '../src/rag/embedder.js';
import { chatService } from '../src/services/chat-service.js';
import { CONFIG } from '../src/config.js';

describe('Chat Service & Grounded Responses', () => {
  let projectId = '';

  beforeAll(async () => {
    await initDb();

    const project = await vectorStore.createProject(
      'Grounding Test Project',
      'file',
      'test-data.txt'
    );
    projectId = project.id;

    const chunks = [
      {
        chunkIndex: 0,
        text: 'The secret operational code for Project Blue is ALPHA-9942. The project was founded in 2021 by Dr. Elena Rostova.',
        sourceName: 'test-data.txt',
        metadata: {},
        approxTokens: 30,
      },
    ];

    const embeddings = await embedder.embedBatch(chunks.map((c) => c.text));
    await vectorStore.storeChunks(projectId, chunks, embeddings);
  });

  afterAll(async () => {
    if (projectId) {
      await vectorStore.deleteProject(projectId);
    }
  });

  it('should return answers citing sources for in-domain questions (when API key configured)', async () => {
    if (!CONFIG.GROQ_API_KEY) {
      console.warn('⚠️ GROQ_API_KEY is not configured in this environment; skipping LLM generation call.');
      return;
    }

    const response = await chatService.chat(projectId, 'What is the secret operational code for Project Blue?');
    expect(response.answer).toBeTruthy();
    expect(response.answer).toMatch(/ALPHA[-‑]?9942/i);
    expect(response.sources.length).toBeGreaterThan(0);
    expect(response.sources[0].sourceName).toBe('test-data.txt');
    expect(response.sources[0].snippet).toContain('ALPHA-9942');
  });

  it('should decline or state lack of information when asked out-of-domain questions (when API key configured)', async () => {
    if (!CONFIG.GROQ_API_KEY) {
      return;
    }

    const response = await chatService.chat(
      projectId,
      'What is the recipe for baking a chocolate croissant?'
    );

    expect(response.answer).toBeTruthy();
    const lower = response.answer.toLowerCase();
    const indicatesNoKnowledge =
      lower.includes("don't know") ||
      lower.includes('does not provide') ||
      lower.includes('not mentioned') ||
      lower.includes('not contain') ||
      lower.includes('insufficient') ||
      lower.includes('no information') ||
      lower.includes('not available');

    expect(indicatesNoKnowledge).toBe(true);
  });
});
