import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initDb } from '../src/db/init.js';
import { userService } from '../src/services/user-service.js';
import { vectorStore } from '../src/rag/vector-store.js';

describe('Multi-User Support & Scoping', () => {
  let userAId = '';
  let userBApiKey = '';
  let userBId = '';
  let projectAId = '';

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
  });

  afterAll(async () => {
    if (projectAId) await vectorStore.deleteProject(projectAId);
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

  it('CRITICAL: must not leak projects across users', async () => {
    const bobProjects = await vectorStore.getProjects(userBId);
    expect(bobProjects.some((p) => p.id === projectAId)).toBe(false);

    // Direct fetch of Alice's project scoped to Bob's ID should return null
    const crossFetch = await vectorStore.getProjectById(projectAId, userBId);
    expect(crossFetch).toBeNull();
  });

  it('should fallback to demo user for dev/demo access key', async () => {
    const demoUser = await userService.getOrCreateDemoUser();
    expect(demoUser.email).toBe('demo@cortex.internal');
    expect(demoUser.api_key).toBeTruthy();
  });
});
