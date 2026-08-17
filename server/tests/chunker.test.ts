import { describe, it, expect } from 'vitest';
import { Chunker } from '../src/rag/chunker.js';
import { ExtractedDocument } from '../src/ingestion/types.js';

describe('Chunker', () => {
  it('should chunk a medium-sized document into expected chunks with metadata', () => {
    // 600 tokens approx 2400 chars. Let's create a chunker with 100 tokens target (~400 chars) for deterministic testing.
    const chunker = new Chunker(100, 20, 20);

    const sampleDoc: ExtractedDocument = {
      sourceName: 'test-policy.txt',
      text: `Section 1: Risk Management Guidelines.
All prop traders must maintain a maximum risk of 1.5% per trade.
Any violation of this rule results in a 14-day mandatory suspension.

Section 2: Daily Drawdown Limits.
The daily drawdown limit is set strictly at 4.0%.
Reaching this threshold activates an automated kill switch closing all open positions.

Section 3: Overnight and Weekend Positions.
All high-leverage Forex positions must be liquidated before Friday 20:45 UTC.
Weekend gap risk is unacceptably high for leveraged accounts.`,
      metadata: { author: 'Risk Dept', version: '1.0' },
    };

    const chunks = chunker.chunkDocument(sampleDoc);

    expect(chunks.length).toBeGreaterThanOrEqual(1);
    for (const chunk of chunks) {
      expect(chunk.sourceName).toBe('test-policy.txt');
      expect(chunk.metadata.author).toBe('Risk Dept');
      expect(chunk.text.length).toBeGreaterThanOrEqual(20);
      expect(chunk.approxTokens).toBeGreaterThan(0);
    }
  });

  it('should ignore empty or whitespace-only documents', () => {
    const chunker = new Chunker(600, 100, 50);
    const emptyDoc: ExtractedDocument = {
      sourceName: 'empty.txt',
      text: '   \n\n   \t  ',
    };

    const chunks = chunker.chunkDocument(emptyDoc);
    expect(chunks).toHaveLength(0);
  });

  it('should preserve global indexing across multiple documents', () => {
    const chunker = new Chunker(50, 10, 20);
    const docs: ExtractedDocument[] = [
      {
        sourceName: 'doc1.md',
        text: 'Document 1 has some relevant text that should be chunked properly.',
      },
      {
        sourceName: 'doc2.md',
        text: 'Document 2 also has distinct content with enough characters to form chunks.',
      },
    ];

    const allChunks = chunker.chunkDocuments(docs);
    expect(allChunks.length).toBe(2);
    expect(allChunks[0].chunkIndex).toBe(0);
    expect(allChunks[0].sourceName).toBe('doc1.md');
    expect(allChunks[1].chunkIndex).toBe(1);
    expect(allChunks[1].sourceName).toBe('doc2.md');
  });
});
