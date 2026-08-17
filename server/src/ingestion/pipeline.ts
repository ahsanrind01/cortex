import { Chunker, TextChunk } from '../rag/chunker.js';
import { embedder } from '../rag/embedder.js';
import { vectorStore, ProjectRecord, IngestionRecord } from '../rag/vector-store.js';
import { IngestionSource, IngestResponse, IngestionSourceType } from './types.js';
import { query } from '../db/pool.js';
import { FileAdapter } from './file-adapter.js';
import { UrlAdapter } from './url-adapter.js';
import { GitHubAdapter } from './github-adapter.js';

export class IngestionPipeline {
  private chunker: Chunker;

  constructor() {
    this.chunker = new Chunker();
  }

  /**
   * Run initial ingestion for a new project
   */
  async run(
    source: IngestionSource,
    name: string,
    sourceType: IngestionSourceType,
    sourceInfo: string,
    userId?: string | null,
    autoSync: boolean = false
  ): Promise<IngestResponse> {
    console.log(`🚀 [Ingestion] Starting initial ingestion for project '${name}' (${sourceType}: ${sourceInfo})...`);

    // Step 1: Extract raw text from source
    const extractedDocs = await source.extract();
    if (!extractedDocs || extractedDocs.length === 0) {
      throw new Error('No content could be extracted from the specified source.');
    }

    console.log(`📄 [Ingestion] Extracted ${extractedDocs.length} document(s) from source.`);

    // Step 2: Chunk the documents
    const chunks: TextChunk[] = this.chunker.chunkDocuments(extractedDocs);
    if (chunks.length === 0) {
      throw new Error('The extracted content was too short or empty after processing to form valid chunks.');
    }

    console.log(`🧩 [Ingestion] Generated ${chunks.length} chunks.`);

    // Step 3: Embed each chunk
    console.log(`🧠 [Ingestion] Generating vector embeddings for ${chunks.length} chunks...`);
    const chunkTexts = chunks.map((c) => c.text);
    const embeddings = await embedder.embedBatch(chunkTexts);

    // Step 4: Create project & ingestion record in DB
    const project: ProjectRecord = await vectorStore.createProject(
      name,
      sourceType,
      sourceInfo,
      userId
    );

    const ingestion: IngestionRecord = await vectorStore.createIngestion(
      project.id,
      sourceType,
      sourceInfo,
      undefined,
      autoSync
    );

    const { inserted, updated } = await vectorStore.storeChunks(
      project.id,
      chunks,
      embeddings,
      ingestion.id
    );

    if (updated > 0) {
      console.log(`♻️ [Ingestion] Dedup: ${inserted} new chunks inserted, ${updated} existing chunks updated.`);
    }

    console.log(`✅ [Ingestion] Ingestion completed successfully for project ${project.id}.`);

    return {
      projectId: project.id,
      ingestionId: ingestion.id,
      name: project.name,
      sourceType: project.source_type as IngestionSourceType,
      sourceInfo: project.source_info,
      chunkCount: chunks.length,
      extractedFiles: extractedDocs.map((d) => d.sourceName),
    };
  }

  /**
   * Ingest an additional source into an EXISTING project
   */
  async addSourceToProject(
    projectId: string,
    source: IngestionSource,
    sourceType: IngestionSourceType,
    sourceInfo: string,
    autoSync: boolean = false
  ): Promise<IngestionRecord> {
    console.log(`➕ [Ingestion] Adding new source to project '${projectId}' (${sourceType}: ${sourceInfo})...`);

    const project = await vectorStore.getProjectById(projectId);
    if (!project) {
      throw new Error(`Project with ID '${projectId}' was not found.`);
    }

    const extractedDocs = await source.extract();
    if (!extractedDocs || extractedDocs.length === 0) {
      throw new Error('No content could be extracted from the specified source.');
    }

    const chunks: TextChunk[] = this.chunker.chunkDocuments(extractedDocs);
    if (chunks.length === 0) {
      throw new Error('The extracted content was too short or empty to form valid chunks.');
    }

    const chunkTexts = chunks.map((c) => c.text);
    const embeddings = await embedder.embedBatch(chunkTexts);

    const ingestion: IngestionRecord = await vectorStore.createIngestion(
      projectId,
      sourceType,
      sourceInfo,
      undefined,
      autoSync
    );

    await vectorStore.storeChunks(projectId, chunks, embeddings, ingestion.id);

    console.log(`✅ [Ingestion] Added source '${sourceInfo}' (${chunks.length} chunks) to project ${projectId}.`);
    return ingestion;
  }

  /**
   * Re-sync an existing live source (GitHub or URL) differentially.
   * Compares chunk content hashes to only re-embed changed content.
   */
  async syncSource(projectId: string, ingestionId: string): Promise<{ added: number; updated: number; removed: number; total: number }> {
    console.log(`🔄 [Ingestion] Starting differential re-sync for ingestion ${ingestionId} in project ${projectId}...`);

    const ingestion = await vectorStore.getIngestionById(ingestionId, projectId);
    if (!ingestion) {
      throw new Error(`Ingestion '${ingestionId}' not found in project '${projectId}'.`);
    }

    if (ingestion.source_type === 'file') {
      throw new Error('Static uploaded files cannot be automatically re-synced from remote.');
    }

    // Mark status as syncing
    await query(`UPDATE ingestions SET status = 'syncing' WHERE id = $1;`, [ingestionId]);

    try {
      let adapter: IngestionSource;
      if (ingestion.source_type === 'url') {
        adapter = new UrlAdapter(ingestion.source_info);
      } else if (ingestion.source_type === 'github') {
        adapter = new GitHubAdapter(ingestion.source_info);
      } else {
        throw new Error(`Unsupported live sync source type: ${ingestion.source_type}`);
      }

      const extractedDocs = await adapter.extract();
      const newChunks = this.chunker.chunkDocuments(extractedDocs);

      // Fetch existing chunk content hashes for this ingestion
      const existingChunksRes = await query<{ id: string; content_hash: string }>(
        `SELECT id, content_hash FROM chunks WHERE ingestion_id = $1;`,
        [ingestionId]
      );
      const existingMap = new Map<string, string>();
      existingChunksRes.rows.forEach((r) => {
        if (r.content_hash) existingMap.set(r.content_hash, r.id);
      });

      const newHashMap = new Set<string>();
      const chunksToEmbed: TextChunk[] = [];

      for (const chunk of newChunks) {
        const hash = vectorStore.hashContent(chunk.text);
        newHashMap.add(hash);
        if (!existingMap.has(hash)) {
          chunksToEmbed.push(chunk);
        }
      }

      // Identify chunks that were removed from the source
      const chunksToDelete: string[] = [];
      existingMap.forEach((chunkId, hash) => {
        if (!newHashMap.has(hash)) {
          chunksToDelete.push(chunkId);
        }
      });

      // Delete removed chunks
      if (chunksToDelete.length > 0) {
        await query(`DELETE FROM chunks WHERE id = ANY($1::uuid[]);`, [chunksToDelete]);
      }

      // Embed and store only new/modified chunks
      let inserted = 0;
      if (chunksToEmbed.length > 0) {
        const embeddings = await embedder.embedBatch(chunksToEmbed.map((c) => c.text));
        const storeRes = await vectorStore.storeChunks(projectId, chunksToEmbed, embeddings, ingestionId);
        inserted = storeRes.inserted;
      }

      // Update ingestion and project counts
      const countRes = await query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM chunks WHERE ingestion_id = $1;`,
        [ingestionId]
      );
      const totalIngestionChunks = countRes.rows[0]?.cnt || 0;

      await query(
        `UPDATE ingestions SET chunk_count = $1, last_synced_at = NOW(), status = 'completed' WHERE id = $2;`,
        [totalIngestionChunks, ingestionId]
      );

      const projCountRes = await query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM chunks WHERE project_id = $1;`,
        [projectId]
      );
      await query(
        `UPDATE projects SET chunk_count = $1, updated_at = NOW() WHERE id = $2;`,
        [projCountRes.rows[0]?.cnt || 0, projectId]
      );

      console.log(
        `✅ [Ingestion] Re-sync complete for ingestion ${ingestionId}: +${inserted} new, -${chunksToDelete.length} removed, total ${totalIngestionChunks} chunks.`
      );

      return {
        added: inserted,
        updated: newChunks.length - chunksToEmbed.length,
        removed: chunksToDelete.length,
        total: totalIngestionChunks,
      };
    } catch (err: any) {
      await query(`UPDATE ingestions SET status = 'failed' WHERE id = $1;`, [ingestionId]);
      throw err;
    }
  }
}

export const ingestionPipeline = new IngestionPipeline();
