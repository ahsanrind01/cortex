import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initDb } from '../src/db/init.js';
import { userService } from '../src/services/user-service.js';
import { vectorStore } from '../src/rag/vector-store.js';
import { chatService } from '../src/services/chat-service.js';

describe('Multi-User Support, Project Ownership & Chat Isolation', () => {
  let userAId = '';
  let userBApiKey = '';
  let userBId = '';
  let projectAId = '';
  let demoProjectId = '';

  beforeAll(async () => {
    await initDb();

    // Create User A
    const userA = await userService.getOrCreateUser('alice@example.com', 'Alice');
    userAId = userA.id;

    // Create User B
    const userB = await userService.getOrCreateUser('bob@example.com', 'Bob');
    userBId = userB.id;
    userBApiKey = userB.api_key;

    // Create project owned by User A
    const projectA = await vectorStore.createProject(
      "Alice's Secret Project",
      'file',
      'secret.txt',
      userAId
    );
    projectAId = projectA.id;

    // Create a demo-owned project
    const demoUser = await userService.getOrCreateDemoUser();
    const demoProj = await vectorStore.createProject(
      "Demo Unowned Project",
      'file',
      'demo.txt',
      demoUser.id
    );
    demoProjectId = demoProj.id;
  });

  afterAll(async () => {
    if (projectAId) await vectorStore.deleteProject(projectAId);
    if (demoProjectId) await vectorStore.deleteProject(demoProjectId);
  });

  it('should generate valid ctx_ API keys for registered users', async () => {
    expect(userBApiKey).toMatch(/^ctx_[a-f0-9]{48}$/);

    const lookedUp = await userService.getUserByApiKey(userBApiKey);
    expect(lookedUp).not.toBeNull();
    expect(lookedUp?.email).toBe('bob@example.com');
  });

  it('should list projects for the owning user', async () => {
    const aliceProjects = await vectorStore.getProjects(userAId);
    expect(aliceProjects.some((p) => p.id === projectAId)).toBe(true);
  });

  it('CRITICAL: must not leak projects across users in listings or getProjectById', async () => {
    const bobProjects = await vectorStore.getProjects(userBId);
    expect(bobProjects.some((p) => p.id === projectAId)).toBe(false);

    // Direct fetch of Alice's project scoped to Bob's ID must return null
    const crossFetch = await vectorStore.getProjectById(projectAId, userBId);
    expect(crossFetch).toBeNull();
  });

  it('CRITICAL: User B cannot delete User A project', async () => {
    const deleted = await vectorStore.deleteProject(projectAId, userBId);
    expect(deleted).toBe(false);

    // Verify Alice's project still exists
    const stillExists = await vectorStore.getProjectById(projectAId, userAId);
    expect(stillExists).not.toBeNull();
  });

  it('CRITICAL: Chat path rejects foreign project access (User B cannot chat on User A project)', async () => {
    // User B tries to chat against Alice's project ID
    await expect(
      chatService.chat(projectAId, 'What is the secret operational code?', [], userBId)
    ).rejects.toThrow(/not found/i);

    // User B tries to streamChat against Alice's project ID
    await expect(
      chatService.streamChat(projectAId, 'What is the secret operational code?', [], userBId)
    ).rejects.toThrow(/not found/i);
  });

  it('CRITICAL: Registered users (Alice/Bob) cannot see or delete Demo user projects', async () => {
    const aliceProjects = await vectorStore.getProjects(userAId);
    expect(aliceProjects.some((p) => p.id === demoProjectId)).toBe(false);

    const bobProjects = await vectorStore.getProjects(userBId);
    expect(bobProjects.some((p) => p.id === demoProjectId)).toBe(false);

    const crossFetch = await vectorStore.getProjectById(demoProjectId, userAId);
    expect(crossFetch).toBeNull();

    const crossDelete = await vectorStore.deleteProject(demoProjectId, userAId);
    expect(crossDelete).toBe(false);
  });

  it('should fallback to demo user for dev/demo access key', async () => {
    const demoUser = await userService.getOrCreateDemoUser();
    expect(demoUser.email).toBe('demo@cortex.internal');
    expect(demoUser.api_key).toBeTruthy();
  });
});
