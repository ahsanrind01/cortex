import { query } from '../db/pool.js';
import { ChatSourceCitation, ConfidenceLevel } from './chat-service.js';

export interface ConversationRecord {
  id: string;
  project_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface MessageRecord {
  id: string;
  conversation_id: string;
  project_id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: ChatSourceCitation[];
  confidence: ConfidenceLevel | null;
  created_at: string;
}

export class ConversationService {
  /**
   * Create a new conversation scoped to a project.
   */
  async createConversation(
    projectId: string,
    title: string = 'New Conversation'
  ): Promise<ConversationRecord> {
    const res = await query<ConversationRecord>(
      `INSERT INTO conversations (project_id, title)
       VALUES ($1, $2)
       RETURNING *;`,
      [projectId, title]
    );
    return res.rows[0];
  }

  /**
   * List all conversations for a project, newest first.
   */
  async getConversations(projectId: string): Promise<ConversationRecord[]> {
    const res = await query<ConversationRecord>(
      `SELECT * FROM conversations
       WHERE project_id = $1
       ORDER BY updated_at DESC;`,
      [projectId]
    );
    return res.rows;
  }

  /**
   * Get a single conversation by ID, verifying project scope.
   */
  async getConversation(
    conversationId: string,
    projectId: string
  ): Promise<ConversationRecord | null> {
    const res = await query<ConversationRecord>(
      `SELECT * FROM conversations
       WHERE id = $1 AND project_id = $2;`,
      [conversationId, projectId]
    );
    return res.rows[0] || null;
  }

  /**
   * Get all messages for a conversation, scoped to project.
   * Ordered chronologically (oldest first).
   */
  async getMessages(
    conversationId: string,
    projectId: string
  ): Promise<MessageRecord[]> {
    const res = await query<MessageRecord>(
      `SELECT * FROM messages
       WHERE conversation_id = $1 AND project_id = $2
       ORDER BY created_at ASC;`,
      [conversationId, projectId]
    );
    return res.rows;
  }

  /**
   * Get the most recent N messages from a conversation for context condensation.
   */
  async getRecentHistory(
    conversationId: string,
    limit: number = 6
  ): Promise<{ role: 'user' | 'assistant'; content: string }[]> {
    const res = await query<{ role: 'user' | 'assistant'; content: string }>(
      `SELECT role, content FROM messages
       WHERE conversation_id = $1
       ORDER BY created_at DESC
       LIMIT $2;`,
      [conversationId, limit]
    );
    // Reverse to chronological order
    return res.rows.reverse();
  }

  /**
   * Add a message to a conversation.
   */
  async addMessage(
    conversationId: string,
    projectId: string,
    role: 'user' | 'assistant',
    content: string,
    sources: ChatSourceCitation[] = [],
    confidence: ConfidenceLevel | null = null
  ): Promise<MessageRecord> {
    const res = await query<MessageRecord>(
      `INSERT INTO messages (conversation_id, project_id, role, content, sources, confidence)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *;`,
      [conversationId, projectId, role, content, JSON.stringify(sources), confidence]
    );

    // Update conversation's updated_at and auto-title from first user message
    await query(
      `UPDATE conversations SET updated_at = NOW() WHERE id = $1;`,
      [conversationId]
    );

    // Auto-set title from first user message (if still "New Conversation")
    if (role === 'user') {
      await query(
        `UPDATE conversations
         SET title = $1
         WHERE id = $2 AND title = 'New Conversation';`,
        [content.slice(0, 100), conversationId]
      );
    }

    return res.rows[0];
  }

  /**
   * Delete a conversation and all its messages (cascade).
   */
  async deleteConversation(
    conversationId: string,
    projectId: string
  ): Promise<boolean> {
    const res = await query(
      `DELETE FROM conversations WHERE id = $1 AND project_id = $2;`,
      [conversationId, projectId]
    );
    return (res.rowCount ?? 0) > 0;
  }
}

export const conversationService = new ConversationService();
