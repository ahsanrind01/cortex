export interface ExtractedDocument {
  text: string;
  sourceName: string;
  metadata?: Record<string, any>;
}

export interface IngestionSource {
  extract(): Promise<ExtractedDocument[]>;
}

export type IngestionSourceType = 'file' | 'url' | 'github';

export interface IngestRequestPayload {
  name: string;
  sourceType: IngestionSourceType;
  sourceUrl?: string; // For URL or GitHub repo
  file?: Express.Multer.File; // For file upload
}

export interface IngestResponse {
  projectId: string;
  ingestionId?: string;
  name: string;
  sourceType: IngestionSourceType;
  sourceInfo: string;
  chunkCount: number;
  extractedFiles: string[];
}
