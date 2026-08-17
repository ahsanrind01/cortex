import pdfParse from 'pdf-parse';
import { ExtractedDocument, IngestionSource } from './types.js';

export class FileAdapter implements IngestionSource {
  private buffer: Buffer;
  private filename: string;
  private mimetype: string;

  constructor(file: { buffer: Buffer; originalname: string; mimetype: string }) {
    this.buffer = file.buffer;
    this.filename = file.originalname;
    this.mimetype = file.mimetype;
  }

  async extract(): Promise<ExtractedDocument[]> {
    if (!this.buffer || this.buffer.length === 0) {
      throw new Error(`Uploaded file '${this.filename}' is empty.`);
    }

    const isPdf =
      this.mimetype === 'application/pdf' ||
      this.filename.toLowerCase().endsWith('.pdf');

    let textContent = '';

    if (isPdf) {
      try {
        const parsed = await pdfParse(this.buffer);
        textContent = parsed.text;
      } catch (err: any) {
        throw new Error(
          `Failed to parse PDF file '${this.filename}': ${err.message || err}`
        );
      }
    } else {
      // Plain text, Markdown, JSON, CSV, code files, etc.
      try {
        textContent = this.buffer.toString('utf-8');
      } catch (err: any) {
        throw new Error(
          `Failed to read text file '${this.filename}': ${err.message || err}`
        );
      }
    }

    // Clean whitespace and normalization
    const cleanedText = textContent.replace(/\r\n/g, '\n').trim();

    if (!cleanedText) {
      throw new Error(
        `File '${this.filename}' contained no readable text content.`
      );
    }

    return [
      {
        text: cleanedText,
        sourceName: this.filename,
        metadata: {
          fileType: isPdf ? 'pdf' : 'text',
          sizeBytes: this.buffer.length,
        },
      },
    ];
  }
}
