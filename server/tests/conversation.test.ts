import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initDb } from '../src/db/init.js';
import { vectorStore } from '../src/rag/vector-store.js';
import { conversationService } from '../src/services/conversation-service.js';

describe('Conversation Memory & Project Isolation', () => {
  let projectAId = '';
  let projectBId = '';
  let conversationId = '';

  beforeAll(async () => {
    await initDb();

    const projectA = await vectorStore.createProject(
      'Conversation Test A',
      'file',
      'conv-test-a.txt'
    );
    projectAId = projectA.id;

    const projectB = await vectorStore.createProject(
      'Conversation Test B',
      'file',
      'conv-test-b.txt'
    );
    projectBId = projectB.id;
  });

  afterAll(async () => {
    if (projectAId) await vectorStore.deleteProject(projectAId);
    if (projectBId) await vectorStore.deleteProject(projectBId);
  });

  it('should create a conversation scoped to a project', async () => {
    const conversation = await conversationService.createConversation(projectAId, 'Test Chat');
    conversationId = conversation.id;

    expect(conversation.project_id).toBe(projectAId);
    expect(conversation.title).toBe('Test Chat');
    expect(conversation.id).toBeTruthy();
  });

  it('should list conversations for a project', async () => {
    const conversations = await conversationService.getConversations(projectAId);
    expect(conversations.length).toBeGreaterThan(0);
    expect(conversations.some((c) => c.id === conversationId)).toBe(true);
  });

  it('should add and retrieve messages', async () => {
    await conversationService.addMessage(
      conversationId,
      projectAId,
      'user',
      'What is the risk limit?'
    );
    await conversationService.addMessage(
      conversationId,
      projectAId,
      'assistant',
      'The risk limit is 1.5% per trade.',
      [{ sourceName: 'policy.txt', snippet: '1.5% risk limit' }],
      'high'
    );

    const messages = await conversationService.getMessages(conversationId, projectAId);
    expect(messages.length).toBe(2);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toBe('What is the risk limit?');
    expect(messages[1].role).toBe('assistant');
    expect(messages[1].content).toBe('The risk limit is 1.5% per trade.');
    expect(messages[1].confidence).toBe('high');
  });

  it('should auto-update conversation title from first user message', async () => {
    const conv = await conversationService.createConversation(projectAId);
    expect(conv.title).toBe('New Conversation');

    await conversationService.addMessage(conv.id, projectAId, 'user', 'Tell me about drawdown');

    const updated = await conversationService.getConversation(conv.id, projectAId);
    expect(updated?.title).toBe('Tell me about drawdown');

    await conversationService.deleteConversation(conv.id, projectAId);
  });

  it('should retrieve recent history in chronological order', async () => {
    const history = await conversationService.getRecentHistory(conversationId, 6);
    expect(history.length).toBe(2);
    expect(history[0].role).toBe('user');
    expect(history[1].role).toBe('assistant');
  });

  it('CRITICAL: conversations must not leak across projects', async () => {
    // Project B should have zero conversations
    const projectBConvs = await conversationService.getConversations(projectBId);
    expect(projectBConvs.length).toBe(0);

    // Trying to access Project A's conversation via Project B should return null
    const crossAccess = await conversationService.getConversation(conversationId, projectBId);
    expect(crossAccess).toBeNull();

    // Messages should not be accessible cross-project
    const crossMessages = await conversationService.getMessages(conversationId, projectBId);
    expect(crossMessages.length).toBe(0);
  });

  it('should delete a conversation and cascade messages', async () => {
    const deleted = await conversationService.deleteConversation(conversationId, projectAId);
    expect(deleted).toBe(true);

    const messages = await conversationService.getMessages(conversationId, projectAId);
    expect(messages.length).toBe(0);
  });
});
