import { pipeline, FeatureExtractionPipeline } from '@xenova/transformers';
import { CONFIG } from '../config.js';

export class Embedder {
  private static instance: Embedder | null = null;
  private extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

  private constructor() {}

  public static getInstance(): Embedder {
    if (!Embedder.instance) {
      Embedder.instance = new Embedder();
    }
    return Embedder.instance;
  }

  private async getExtractor(): Promise<FeatureExtractionPipeline> {
    if (!this.extractorPromise) {
      console.log(`🤖 Initializing local embedding pipeline (${CONFIG.EMBEDDING_MODEL_NAME})...`);
      this.extractorPromise = pipeline(
        'feature-extraction',
        CONFIG.EMBEDDING_MODEL_NAME,
        {
          quantized: true,
        }
      );
    }
    return this.extractorPromise;
  }

  /**
   * Generates a 384-dimensional normalized vector embedding for a given text string.
   */
  async embed(text: string): Promise<number[]> {
    const extractor = await this.getExtractor();
    const cleanText = text.replace(/\n+/g, ' ').trim();
    
    const output = await extractor(cleanText, {
      pooling: 'mean',
      normalize: true,
    });

    return Array.from(output.data);
  }

  /**
   * Batch embeddings for efficient ingestion
   */
  async embedBatch(texts: string[], batchSize: number = 8): Promise<number[][]> {
    const results: number[][] = [];
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const batchPromises = batch.map((t) => this.embed(t));
      const batchEmbeddings = await Promise.all(batchPromises);
      results.push(...batchEmbeddings);
    }
    return results;
  }
}

export const embedder = Embedder.getInstance();
