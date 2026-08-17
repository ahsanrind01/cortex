import crypto from 'crypto';
import { query } from '../db/pool.js';

export interface UserRecord {
  id: string;
  email: string;
  api_key: string;
  name: string | null;
  created_at: string;
}

export class UserService {
  /**
   * Generates a secure, prefixed API key
   */
  private generateApiKey(): string {
    return `ctx_${crypto.randomBytes(24).toString('hex')}`;
  }

  /**
   * Register or get an existing user by email
   */
  async getOrCreateUser(email: string, name?: string): Promise<UserRecord> {
    const cleanEmail = email.trim().toLowerCase();
    const existing = await this.getUserByEmail(cleanEmail);
    if (existing) return existing;

    const apiKey = this.generateApiKey();
    const res = await query<UserRecord>(
      `INSERT INTO users (email, api_key, name)
       VALUES ($1, $2, $3)
       RETURNING *;`,
      [cleanEmail, apiKey, name || null]
    );
    return res.rows[0];
  }

  /**
   * Find a user by API key
   */
  async getUserByApiKey(apiKey: string): Promise<UserRecord | null> {
    const cleanKey = apiKey.trim();
    if (!cleanKey) return null;

    const res = await query<UserRecord>(
      `SELECT * FROM users WHERE api_key = $1;`,
      [cleanKey]
    );
    return res.rows[0] || null;
  }

  /**
   * Find a user by email
   */
  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const cleanEmail = email.trim().toLowerCase();
    const res = await query<UserRecord>(
      `SELECT * FROM users WHERE email = $1;`,
      [cleanEmail]
    );
    return res.rows[0] || null;
  }

  /**
   * Get or create a default demo/system user for local dev / demo access key fallback
   */
  async getOrCreateDemoUser(): Promise<UserRecord> {
    return this.getOrCreateUser('demo@cortex.internal', 'Demo User');
  }
}

export const userService = new UserService();
