import { query } from '../db/pool.js';
import { ingestionPipeline } from '../ingestion/pipeline.js';

export class SyncService {
  private timer: NodeJS.Timeout | null = null;
  private isRunning: boolean = false;

  /**
   * Start periodic background sync for live sources with auto_sync enabled
   */
  start(intervalMs: number = 15 * 60 * 1000): void {
    if (this.timer) return;
    console.log(`⏰ [SyncService] Background live-source sync worker started (interval: ${intervalMs / 1000}s).`);

    this.timer = setInterval(() => {
      this.syncAllAutoSources().catch((err) => {
        console.error('❌ [SyncService] Error during periodic sync:', err);
      });
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      console.log('🛑 [SyncService] Background live-source sync worker stopped.');
    }
  }

  /**
   * Check and sync all ingestions that have auto_sync enabled
   */
  async syncAllAutoSources(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;

    try {
      const res = await query<{ id: string; project_id: string; source_type: string; source_info: string }>(
        `SELECT id, project_id, source_type, source_info
         FROM ingestions
         WHERE auto_sync = TRUE
           AND status != 'syncing'
           AND (last_synced_at IS NULL OR last_synced_at < NOW() - INTERVAL '10 minutes')
         LIMIT 10;`
      );

      for (const row of res.rows) {
        try {
          console.log(`🔄 [SyncService] Auto-syncing source '${row.source_info}' for project ${row.project_id}...`);
          await ingestionPipeline.syncSource(row.project_id, row.id);
        } catch (err: any) {
          console.error(`❌ [SyncService] Failed to auto-sync source ${row.id}:`, err.message);
        }
      }
    } finally {
      this.isRunning = false;
    }
  }
}

export const syncService = new SyncService();
