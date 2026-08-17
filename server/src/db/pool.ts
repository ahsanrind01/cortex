import pg from 'pg';
import pgvector from 'pgvector/pg';
import { CONFIG } from '../config.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: CONFIG.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('connect', async (client) => {
  try {
    await pgvector.registerType(client);
  } catch {
    // If extension is not yet initialized on first connect, initDb will handle it
  }
});

export async function query<T extends pg.QueryResultRow = any>(text: string, params?: any[]): Promise<pg.QueryResult<T>> {
  return pool.query<T>(text, params);
}
