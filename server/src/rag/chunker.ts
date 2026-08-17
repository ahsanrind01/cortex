import { CONFIG } from '../config.js';
import { ExtractedDocument } from '../ingestion/types.js';

export interface TextChunk {
  chunkIndex: number;
  text: string;
  sourceName: string;
  metadata: Record<string, any>;
  approxTokens: number;
}

/**
 * File extensions recognized as code for code-aware chunking.
 */
const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.java', '.rb',
  '.cpp', '.c', '.h', '.hpp', '.cs',
  '.swift', '.kt', '.scala', '.php',
]);

/**
 * Regex patterns for splitting code into logical blocks per language family.
 * Evaluated line-by-line.
 */
const CODE_SPLIT_PATTERNS: Record<string, RegExp> = {
  // TypeScript / JavaScript: export, function, class, interface, type, const/let func
  ts: /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\b|class\b|interface\b|type\b|enum\b|const\s+\w+\s*=\s*(?:\(|async)|let\s+\w+\s*=\s*(?:\(|async))/m,
  // Python: def, class, decorators
  py: /^\s*(?:(?:async\s+)?def\b|class\b|@\w+)/m,
  // Go: func, type
  go: /^\s*(?:func\b|type\b)/m,
  // Rust: fn, struct, impl, enum, trait, pub
  rs: /^\s*(?:pub\s+)?(?:fn\b|struct\b|impl\b|enum\b|trait\b|mod\b)/m,
  // Java / C# / Kotlin: class, interface, method signatures
  java: /^\s*(?:(?:public|private|protected|static|final|abstract)\s+)*(?:class\b|interface\b|enum\b|\w+\s+\w+\s*\()/m,
  // C/C++: function definitions, class, struct
  cpp: /^\s*(?:(?:static|inline|virtual|extern)\s+)*(?:\w+(?:\s*[*&])?\s+\w+\s*\(|class\b|struct\b|namespace\b)/m,
};

export class Chunker {
  private chunkSizeTokens: number;
  private chunkOverlapTokens: number;
  private minChunkSizeChars: number;

  constructor(
    chunkSizeTokens: number = CONFIG.CHUNK_SIZE_TOKENS,
    chunkOverlapTokens: number = CONFIG.CHUNK_OVERLAP_TOKENS,
    minChunkSizeChars: number = CONFIG.MIN_CHUNK_SIZE_CHARS
  ) {
    this.chunkSizeTokens = chunkSizeTokens;
    this.chunkOverlapTokens = chunkOverlapTokens;
    this.minChunkSizeChars = minChunkSizeChars;
  }

  /**
   * Approximate token estimation: ~4 chars per token for English text
   */
  private estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  /**
   * Checks if a source file should use code-aware chunking based on extension.
   */
  isCodeFile(sourceName: string): boolean {
    const dotIdx = sourceName.lastIndexOf('.');
    if (dotIdx === -1) return false;
    return CODE_EXTENSIONS.has(sourceName.slice(dotIdx).toLowerCase());
  }

  /**
   * Determines which code split pattern to use based on file extension.
   */
  private getCodePattern(sourceName: string): RegExp | null {
    const ext = sourceName.slice(sourceName.lastIndexOf('.')).toLowerCase();
    switch (ext) {
      case '.ts': case '.tsx': case '.js': case '.jsx': case '.mjs': case '.cjs':
        return CODE_SPLIT_PATTERNS.ts;
      case '.py':
        return CODE_SPLIT_PATTERNS.py;
      case '.go':
        return CODE_SPLIT_PATTERNS.go;
      case '.rs':
        return CODE_SPLIT_PATTERNS.rs;
      case '.java': case '.kt': case '.scala': case '.cs':
        return CODE_SPLIT_PATTERNS.java;
      case '.cpp': case '.c': case '.h': case '.hpp':
        return CODE_SPLIT_PATTERNS.cpp;
      default:
        return null;
    }
  }

  /**
   * Helper to build chunk metadata including deep links and section headings
   */
  private buildChunkMetadata(
    baseMetadata: Record<string, any> | undefined,
    startLine?: number,
    endLine?: number,
    sectionHeading?: string,
    chunkType?: string
  ): Record<string, any> {
    const metadata: Record<string, any> = { ...(baseMetadata || {}) };

    if (startLine !== undefined) metadata.startLine = startLine;
    if (endLine !== undefined) metadata.endLine = endLine;
    if (sectionHeading) metadata.sectionHeading = sectionHeading;
    if (chunkType) metadata.chunkType = chunkType;

    // Build GitHub deep link if repo & path are present
    if (metadata.repo && (metadata.path || metadata.filePath)) {
      const filePath = metadata.path || metadata.filePath;
      const branch = metadata.branch || 'main';
      const lineAnchor = startLine && endLine ? `#L${startLine}-L${endLine}` : startLine ? `#L${startLine}` : '';
      metadata.githubUrl = `https://github.com/${metadata.repo}/blob/${branch}/${filePath}${lineAnchor}`;
    }

    return metadata;
  }

  /**
   * Code-aware chunking: splits source code on function/class boundaries,
   * tracks exact line numbers, and falls back to standard chunking if no
   * meaningful code boundaries are found.
   */
  chunkCodeDocument(doc: ExtractedDocument, startingIndex: number = 0): TextChunk[] {
    const text = doc.text.trim();
    if (!text || text.length < this.minChunkSizeChars) {
      return [];
    }

    const pattern = this.getCodePattern(doc.sourceName);
    if (!pattern) {
      return this.chunkDocument(doc, startingIndex);
    }

    const maxChars = this.chunkSizeTokens * 4;
    const lines = text.split('\n');

    interface CodeBlock {
      lines: string[];
      startLine: number;
      endLine: number;
    }

    const blocks: CodeBlock[] = [];
    let currentLines: string[] = [];
    let currentStartLine = 1;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNumber = i + 1;

      if (currentLines.length > 0 && pattern.test(line)) {
        blocks.push({
          lines: currentLines,
          startLine: currentStartLine,
          endLine: lineNumber - 1,
        });
        currentLines = [line];
        currentStartLine = lineNumber;
      } else {
        currentLines.push(line);
      }
    }

    if (currentLines.length > 0) {
      blocks.push({
        lines: currentLines,
        startLine: currentStartLine,
        endLine: lines.length,
      });
    }

    if (blocks.length <= 1) {
      return this.chunkDocument(doc, startingIndex);
    }

    const chunks: TextChunk[] = [];
    let currentIndex = startingIndex;
    let accumulatedLines: string[] = [];
    let chunkStartLine = blocks[0].startLine;

    for (const block of blocks) {
      const blockText = block.lines.join('\n');
      const accumulatedText = accumulatedLines.join('\n');

      if (accumulatedLines.length > 0 && accumulatedText.length + blockText.length > maxChars) {
        if (accumulatedText.trim().length >= this.minChunkSizeChars) {
          const chunkEndLine = chunkStartLine + accumulatedLines.length - 1;
          chunks.push({
            chunkIndex: currentIndex++,
            text: accumulatedText.trim(),
            sourceName: doc.sourceName,
            metadata: this.buildChunkMetadata(
              doc.metadata,
              chunkStartLine,
              chunkEndLine,
              undefined,
              'code'
            ),
            approxTokens: this.estimateTokens(accumulatedText),
          });
        }
        accumulatedLines = [...block.lines];
        chunkStartLine = block.startLine;
      } else {
        if (accumulatedLines.length === 0) {
          chunkStartLine = block.startLine;
        }
        accumulatedLines.push(...block.lines);
      }

      // If a single block exceeds maxChars, split it into smaller line chunks
      if (accumulatedLines.join('\n').length > maxChars) {
        const subLines = accumulatedLines;
        let subAcc: string[] = [];
        let subStartLine = chunkStartLine;

        for (let j = 0; j < subLines.length; j++) {
          const sl = subLines[j];
          if (subAcc.length > 0 && subAcc.join('\n').length + sl.length + 1 > maxChars) {
            const subText = subAcc.join('\n');
            if (subText.trim().length >= this.minChunkSizeChars) {
              const subEndLine = subStartLine + subAcc.length - 1;
              chunks.push({
                chunkIndex: currentIndex++,
                text: subText.trim(),
                sourceName: doc.sourceName,
                metadata: this.buildChunkMetadata(
                  doc.metadata,
                  subStartLine,
                  subEndLine,
                  undefined,
                  'code'
                ),
                approxTokens: this.estimateTokens(subText),
              });
            }
            subStartLine = subStartLine + subAcc.length;
            subAcc = [sl];
          } else {
            subAcc.push(sl);
          }
        }
        accumulatedLines = subAcc;
        chunkStartLine = subStartLine;
      }
    }

    if (accumulatedLines.join('\n').trim().length >= this.minChunkSizeChars) {
      const finalAccText = accumulatedLines.join('\n');
      const chunkEndLine = chunkStartLine + accumulatedLines.length - 1;
      chunks.push({
        chunkIndex: currentIndex++,
        text: finalAccText.trim(),
        sourceName: doc.sourceName,
        metadata: this.buildChunkMetadata(
          doc.metadata,
          chunkStartLine,
          chunkEndLine,
          undefined,
          'code'
        ),
        approxTokens: this.estimateTokens(finalAccText),
      });
    }

    return chunks;
  }

  /**
   * Chunks an individual document text into overlapping segments,
   * respecting natural boundaries (paragraphs, sentences, markdown sections),
   * and capturing section headings and line ranges.
   */
  chunkDocument(doc: ExtractedDocument, startingIndex: number = 0): TextChunk[] {
    const text = doc.text.trim();
    if (!text || text.length < this.minChunkSizeChars) {
      return [];
    }

    const maxChars = this.chunkSizeTokens * 4;
    const overlapChars = this.chunkOverlapTokens * 4;
    const chunks: TextChunk[] = [];

    // Split initially by double newlines (paragraphs / markdown blocks)
    const paragraphs = text.split(/\n\s*\n/);
    let currentChunkText = '';
    let currentIndex = startingIndex;
    let currentHeading = doc.metadata?.title || '';

    // Helper to find the latest markdown heading in text
    const findHeading = (t: string): string => {
      const match = t.match(/^(?:#{1,4})\s+(.+)$/m);
      return match ? match[1].trim() : '';
    };

    for (let i = 0; i < paragraphs.length; i++) {
      const paragraph = paragraphs[i].trim();
      if (!paragraph) continue;

      const headingInParagraph = findHeading(paragraph);
      if (headingInParagraph) {
        currentHeading = headingInParagraph;
      }

      // If adding this paragraph exceeds maxChars
      if (currentChunkText && (currentChunkText.length + paragraph.length + 2 > maxChars)) {
        chunks.push({
          chunkIndex: currentIndex++,
          text: currentChunkText.trim(),
          sourceName: doc.sourceName,
          metadata: this.buildChunkMetadata(
            doc.metadata,
            undefined,
            undefined,
            currentHeading || doc.metadata?.sectionHeading
          ),
          approxTokens: this.estimateTokens(currentChunkText),
        });

        // Compute overlap from end of currentChunkText
        if (overlapChars > 0 && currentChunkText.length > overlapChars) {
          const overlapSlice = currentChunkText.slice(-overlapChars);
          const firstSpace = overlapSlice.indexOf(' ');
          const cleanOverlap = firstSpace !== -1 ? overlapSlice.slice(firstSpace + 1) : overlapSlice;
          currentChunkText = cleanOverlap + '\n\n' + paragraph;
        } else {
          currentChunkText = paragraph;
        }
      } else {
        currentChunkText = currentChunkText
          ? `${currentChunkText}\n\n${paragraph}`
          : paragraph;
      }

      // If a single paragraph is enormous, subdivide it by sentences
      if (currentChunkText.length > maxChars) {
        const sentences = currentChunkText.split(/(?<=[.?!])\s+/);
        let subChunk = '';

        for (const sentence of sentences) {
          if (subChunk && (subChunk.length + sentence.length + 1 > maxChars)) {
            chunks.push({
              chunkIndex: currentIndex++,
              text: subChunk.trim(),
              sourceName: doc.sourceName,
              metadata: this.buildChunkMetadata(
                doc.metadata,
                undefined,
                undefined,
                currentHeading || doc.metadata?.sectionHeading
              ),
              approxTokens: this.estimateTokens(subChunk),
            });
            subChunk = sentence;
          } else {
            subChunk = subChunk ? `${subChunk} ${sentence}` : sentence;
          }
        }
        currentChunkText = subChunk;
      }
    }

    // Push the remaining text
    if (currentChunkText.trim().length >= this.minChunkSizeChars) {
      chunks.push({
        chunkIndex: currentIndex++,
        text: currentChunkText.trim(),
        sourceName: doc.sourceName,
        metadata: this.buildChunkMetadata(
          doc.metadata,
          undefined,
          undefined,
          currentHeading || doc.metadata?.sectionHeading
        ),
        approxTokens: this.estimateTokens(currentChunkText),
      });
    }

    return chunks;
  }

  /**
   * Chunks multiple extracted documents from an ingestion session.
   * Automatically uses code-aware chunking for recognized code files.
   */
  chunkDocuments(docs: ExtractedDocument[]): TextChunk[] {
    const allChunks: TextChunk[] = [];
    let globalIndex = 0;

    for (const doc of docs) {
      let docChunks: TextChunk[];
      if (this.isCodeFile(doc.sourceName)) {
        docChunks = this.chunkCodeDocument(doc, globalIndex);
      } else {
        docChunks = this.chunkDocument(doc, globalIndex);
      }
      allChunks.push(...docChunks);
      globalIndex += docChunks.length;
    }

    return allChunks;
  }
}
