import crypto from 'crypto';
import pgvector from 'pgvector/pg';
import { query } from '../db/pool.js';
import { TextChunk } from './chunker.js';
import { CONFIG } from '../config.js';

export interface ProjectRecord {
  id: string;
  user_id?: string | null;
  name: string;
  source_type: string;
  source_info: string;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

export interface IngestionRecord {
  id: string;
  project_id: string;
  source_type: 'file' | 'url' | 'github';
  source_info: string;
  content_hash?: string | null;
  chunk_count: number;
  status: 'completed' | 'syncing' | 'failed';
  auto_sync: boolean;
  last_synced_at: string;
  created_at: string;
}

export interface ScoredChunk {
  id: string;
  projectId: string;
  ingestionId?: string | null;
  chunkIndex: number;
  text: string;
  sourceName: string;
  similarity: number;
  metadata: Record<string, any>;
}

export class VectorStore {
  /**
   * Create a new project record, optionally associated with a user
   */
  async createProject(
    name: string,
    sourceType: string,
    sourceInfo: string,
    userId?: string | null
  ): Promise<ProjectRecord> {
    const res = await query<ProjectRecord>(
      `INSERT INTO projects (name, source_type, source_info, chunk_count, user_id)
       VALUES ($1, $2, $3, 0, $4)
       RETURNING *;`,
      [name, sourceType, sourceInfo, userId || null]
    );
    return res.rows[0];
  }

  /**
   * Create or update an ingestion record for a project
   */
  async createIngestion(
    projectId: string,
    sourceType: 'file' | 'url' | 'github',
    sourceInfo: string,
    contentHash?: string | null,
    autoSync: boolean = false
  ): Promise<IngestionRecord> {
    const res = await query<IngestionRecord>(
      `INSERT INTO ingestions (project_id, source_type, source_info, content_hash, auto_sync, status)
       VALUES ($1, $2, $3, $4, $5, 'completed')
       RETURNING *;`,
      [projectId, sourceType, sourceInfo, contentHash || null, autoSync]
    );
    return res.rows[0];
  }

  /**
   * List all sources / ingestions for a project
   */
  async getIngestions(projectId: string): Promise<IngestionRecord[]> {
    const res = await query<IngestionRecord>(
      `SELECT * FROM ingestions
       WHERE project_id = $1
       ORDER BY created_at DESC;`,
      [projectId]
    );
    return res.rows;
  }

  /**
   * Get single ingestion record by ID
   */
  async getIngestionById(ingestionId: string, projectId: string): Promise<IngestionRecord | null> {
    const res = await query<IngestionRecord>(
      `SELECT * FROM ingestions
       WHERE id = $1 AND project_id = $2;`,
      [ingestionId, projectId]
    );
    return res.rows[0] || null;
  }

  /**
   * Delete an ingestion and its associated chunks from a project.
   * Updates project total chunk count.
   */
  async deleteIngestion(ingestionId: string, projectId: string): Promise<boolean> {
    // Delete chunks associated with this ingestion
    await query(
      `DELETE FROM chunks WHERE ingestion_id = $1 AND project_id = $2;`,
      [ingestionId, projectId]
    );

    // Delete ingestion record
    const res = await query(
      `DELETE FROM ingestions WHERE id = $1 AND project_id = $2;`,
      [ingestionId, projectId]
    );

    // Recalculate project total chunk count
    const countRes = await query(
      `SELECT COUNT(*)::int AS cnt FROM chunks WHERE project_id = $1;`,
      [projectId]
    );
    const actualCount = countRes.rows[0]?.cnt || 0;

    await query(
      `UPDATE projects SET chunk_count = $1, updated_at = NOW() WHERE id = $2;`,
      [actualCount, projectId]
    );

    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Compute SHA-256 hash of chunk text for deduplication
   */
  public hashContent(text: string): string {
    return crypto.createHash('sha256').update(text).digest('hex');
  }

  /**
   * Store chunks with their vector embeddings for a given project.
   * Optionally links to a specific ingestion_id.
   * Uses content hashing for deduplication — identical chunks are upserted.
   */
  async storeChunks(
    projectId: string,
    chunks: TextChunk[],
    embeddings: number[][],
    ingestionId?: string | null
  ): Promise<{ inserted: number; updated: number }> {
    if (chunks.length === 0) return { inserted: 0, updated: 0 };
    if (chunks.length !== embeddings.length) {
      throw new Error('Chunks count and embeddings count must match.');
    }

    let inserted = 0;
    let updated = 0;

    // Insert/upsert chunks in batches
    const batchSize = 50;
    for (let i = 0; i < chunks.length; i += batchSize) {
      const chunkBatch = chunks.slice(i, i + batchSize);
      const embeddingBatch = embeddings.slice(i, i + batchSize);

      for (let j = 0; j < chunkBatch.length; j++) {
        const chunk = chunkBatch[j];
        const embedding = embeddingBatch[j];
        const formattedVector = pgvector.toSql(embedding);
        const contentHash = this.hashContent(chunk.text);

        const res = await query(
          `INSERT INTO chunks (project_id, ingestion_id, chunk_index, text, source_name, embedding, content_hash, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (project_id, content_hash) WHERE content_hash IS NOT NULL
           DO UPDATE SET
             chunk_index = EXCLUDED.chunk_index,
             embedding = EXCLUDED.embedding,
             source_name = EXCLUDED.source_name,
             metadata = EXCLUDED.metadata,
             ingestion_id = COALESCE(EXCLUDED.ingestion_id, chunks.ingestion_id)
           RETURNING (xmax = 0) AS is_insert;`,
          [
            projectId,
            ingestionId || null,
            chunk.chunkIndex,
            chunk.text,
            chunk.sourceName,
            formattedVector,
            contentHash,
            JSON.stringify(chunk.metadata || {}),
          ]
        );

        if (res.rows[0]?.is_insert) {
          inserted++;
        } else {
          updated++;
        }
      }
    }

    // Update ingestion chunk count if ingestionId is provided
    if (ingestionId) {
      const ingCountRes = await query(
        `SELECT COUNT(*)::int AS cnt FROM chunks WHERE ingestion_id = $1;`,
        [ingestionId]
      );
      await query(
        `UPDATE ingestions SET chunk_count = $1, last_synced_at = NOW(), status = 'completed' WHERE id = $2;`,
        [ingCountRes.rows[0]?.cnt || 0, ingestionId]
      );
    }

    // Update project total chunk_count
    const countRes = await query(
      `SELECT COUNT(*)::int AS cnt FROM chunks WHERE project_id = $1;`,
      [projectId]
    );
    const actualCount = countRes.rows[0]?.cnt || 0;

    await query(
      `UPDATE projects SET chunk_count = $1, updated_at = NOW() WHERE id = $2;`,
      [actualCount, projectId]
    );

    return { inserted, updated };
  }

  /**
   * Vector search top-k chunks strictly scoped to a single projectId.
   */
  async searchSimilarChunks(
    projectId: string,
    queryEmbedding: number[],
    topK: number = CONFIG.TOP_K_DEFAULT
  ): Promise<ScoredChunk[]> {
    const formattedVector = pgvector.toSql(queryEmbedding);

    const res = await query(
      `SELECT 
         id,
         project_id,
         ingestion_id,
         chunk_index,
         text,
         source_name,
         metadata,
         1 - (embedding <=> $1) AS similarity
       FROM chunks
       WHERE project_id = $2
       ORDER BY embedding <=> $1 ASC
       LIMIT $3;`,
      [formattedVector, projectId, topK]
    );

    return res.rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      ingestionId: row.ingestion_id,
      chunkIndex: row.chunk_index,
      text: row.text,
      sourceName: row.source_name,
      similarity: parseFloat(row.similarity),
      metadata: row.metadata || {},
    }));
  }

  /**
   * Full-text search using tsvector/GIN index, strictly scoped to projectId.
   */
  async fullTextSearch(
    projectId: string,
    queryText: string,
    limit: number = CONFIG.TOP_K_DEFAULT
  ): Promise<ScoredChunk[]> {
    const res = await query(
      `SELECT
         id,
         project_id,
         ingestion_id,
         chunk_index,
         text,
         source_name,
         metadata,
         ts_rank(search_tsv, plainto_tsquery('english', $1)) AS similarity
       FROM chunks
       WHERE project_id = $2
         AND search_tsv @@ plainto_tsquery('english', $1)
       ORDER BY similarity DESC
       LIMIT $3;`,
      [queryText, projectId, limit]
    );

    return res.rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      ingestionId: row.ingestion_id,
      chunkIndex: row.chunk_index,
      text: row.text,
      sourceName: row.source_name,
      similarity: parseFloat(row.similarity),
      metadata: row.metadata || {},
    }));
  }

  /**
   * Hybrid search combining vector similarity + full-text search via RRF.
   * Strictly scoped to projectId.
   */
  async hybridSearch(
    projectId: string,
    queryEmbedding: number[],
    queryText: string,
    topK: number = CONFIG.TOP_K_DEFAULT
  ): Promise<ScoredChunk[]> {
    const K = CONFIG.RRF_K;
    const fetchSize = topK * 3;

    const [vectorResults, ftsResults] = await Promise.all([
      this.searchSimilarChunks(projectId, queryEmbedding, fetchSize),
      this.fullTextSearch(projectId, queryText, fetchSize),
    ]);

    const scoreMap = new Map<string, { chunk: ScoredChunk; rrfScore: number; vectorSim: number }>();

    vectorResults.forEach((chunk, rank) => {
      const rrfScore = 1 / (K + rank + 1);
      scoreMap.set(chunk.id, {
        chunk,
        rrfScore,
        vectorSim: chunk.similarity,
      });
    });

    ftsResults.forEach((chunk, rank) => {
      const rrfScore = 1 / (K + rank + 1);
      const existing = scoreMap.get(chunk.id);
      if (existing) {
        existing.rrfScore += rrfScore;
      } else {
        scoreMap.set(chunk.id, {
          chunk,
          rrfScore,
          vectorSim: chunk.similarity,
        });
      }
    });

    const fused = Array.from(scoreMap.values())
      .sort((a, b) => b.rrfScore - a.rrfScore)
      .slice(0, topK);

    return fused.map((entry) => ({
      ...entry.chunk,
      similarity: entry.vectorSim,
    }));
  }

  /**
   * List all projects, optionally filtered by user_id
   */
  async getProjects(userId?: string | null): Promise<ProjectRecord[]> {
    if (userId) {
      const res = await query<ProjectRecord>(
        `SELECT * FROM projects WHERE user_id = $1 OR user_id IS NULL ORDER BY created_at DESC;`,
        [userId]
      );
      return res.rows;
    }
    const res = await query<ProjectRecord>(
      `SELECT * FROM projects ORDER BY created_at DESC;`
    );
    return res.rows;
  }

  /**
   * Get single project by ID, optionally verifying userId
   */
  async getProjectById(projectId: string, userId?: string | null): Promise<ProjectRecord | null> {
    if (userId) {
      const res = await query<ProjectRecord>(
        `SELECT * FROM projects WHERE id = $1 AND (user_id = $2 OR user_id IS NULL);`,
        [projectId, userId]
      );
      return res.rows[0] || null;
    }
    const res = await query<ProjectRecord>(
      `SELECT * FROM projects WHERE id = $1;`,
      [projectId]
    );
    return res.rows[0] || null;
  }

  /**
   * Delete project (cascades chunk, ingestion, conversation, message deletion)
   */
  async deleteProject(projectId: string, userId?: string | null): Promise<boolean> {
    if (userId) {
      const res = await query(
        `DELETE FROM projects WHERE id = $1 AND (user_id = $2 OR user_id IS NULL);`,
        [projectId, userId]
      );
      return (res.rowCount ?? 0) > 0;
    }
    const res = await query(`DELETE FROM projects WHERE id = $1;`, [projectId]);
    return (res.rowCount ?? 0) > 0;
  }
}

export const vectorStore = new VectorStore();
