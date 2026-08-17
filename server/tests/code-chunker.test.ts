import { describe, it, expect } from 'vitest';
import { Chunker } from '../src/rag/chunker.js';
import { ExtractedDocument } from '../src/ingestion/types.js';

describe('Code-Aware Chunker', () => {
  it('should detect code files by extension', () => {
    const chunker = new Chunker(600, 100, 50);
    expect(chunker.isCodeFile('utils.ts')).toBe(true);
    expect(chunker.isCodeFile('server.tsx')).toBe(true);
    expect(chunker.isCodeFile('main.py')).toBe(true);
    expect(chunker.isCodeFile('handler.go')).toBe(true);
    expect(chunker.isCodeFile('app.rs')).toBe(true);
    expect(chunker.isCodeFile('Service.java')).toBe(true);
    expect(chunker.isCodeFile('readme.md')).toBe(false);
    expect(chunker.isCodeFile('data.json')).toBe(false);
    expect(chunker.isCodeFile('notes.txt')).toBe(false);
  });

  it('should split TypeScript code on function/class boundaries', () => {
    const chunker = new Chunker(100, 0, 20); // Small chunks for testing

    const tsCode: ExtractedDocument = {
      sourceName: 'example.ts',
      text: `import { Router } from 'express';

export function handleGet(req: Request, res: Response) {
  const data = fetchData();
  res.json({ data });
}

export async function handlePost(req: Request, res: Response) {
  const body = req.body;
  await processBody(body);
  res.status(201).json({ ok: true });
}

export class UserService {
  private db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  async getUser(id: string) {
    return this.db.findById(id);
  }
}`,
    };

    const chunks = chunker.chunkCodeDocument(tsCode);

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const chunk of chunks) {
      expect(chunk.sourceName).toBe('example.ts');
      expect(chunk.metadata.chunkType).toBe('code');
      expect(chunk.text.length).toBeGreaterThanOrEqual(20);
    }
  });

  it('should split Python code on def/class boundaries', () => {
    const chunker = new Chunker(25, 0, 20);

    const pyCode: ExtractedDocument = {
      sourceName: 'app.py',
      text: `import os
from flask import Flask

def create_app():
    app = Flask(__name__)
    return app

class UserRepository:
    def __init__(self, db):
        self.db = db

    def find_by_id(self, user_id):
        return self.db.query(user_id)

def main():
    app = create_app()
    app.run(port=8080)`,
    };

    const chunks = chunker.chunkCodeDocument(pyCode);

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const chunk of chunks) {
      expect(chunk.sourceName).toBe('app.py');
      expect(chunk.metadata.chunkType).toBe('code');
    }
  });

  it('should use code chunking automatically via chunkDocuments for code files', () => {
    const chunker = new Chunker(100, 0, 20);

    const docs: ExtractedDocument[] = [
      {
        sourceName: 'handler.ts',
        text: `export function hello() { return "hello"; }\n\nexport function world() { return "world"; }`,
      },
      {
        sourceName: 'readme.md',
        text: 'This is a readme file with enough text to form a chunk that is at least 20 characters long.',
      },
    ];

    const chunks = chunker.chunkDocuments(docs);

    // Should have chunks from both files
    const codeChunks = chunks.filter((c) => c.sourceName === 'handler.ts');
    const textChunks = chunks.filter((c) => c.sourceName === 'readme.md');

    expect(codeChunks.length).toBeGreaterThanOrEqual(1);
    expect(textChunks.length).toBeGreaterThanOrEqual(1);
  });

  it('should fall back to standard chunking for code files with no detected boundaries', () => {
    const chunker = new Chunker(100, 0, 20);

    const codeWithNoBoundaries: ExtractedDocument = {
      sourceName: 'data.ts',
      text: `// This is a configuration file with lots of constants and no function/class boundaries
const CONFIG_A = "valueA";
const CONFIG_B = "valueB";
const CONFIG_C = "valueC";
const CONFIG_D = "valueD";
const CONFIG_E = "valueE";`,
    };

    // Should not throw, should produce at least one chunk
    const chunks = chunker.chunkCodeDocument(codeWithNoBoundaries);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
  });
});
