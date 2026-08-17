import { Router, Request, Response, NextFunction } from 'express';
import { conversationService } from '../services/conversation-service.js';
import { vectorStore } from '../rag/vector-store.js';

export const conversationsRouter = Router();

// POST /api/projects/:projectId/conversations — create a new conversation
conversationsRouter.post(
  '/:projectId/conversations',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectId } = req.params;
      const { title } = req.body;

      const project = await vectorStore.getProjectById(projectId, req.user?.id);
      if (!project) {
        res.status(404).json({ error: `Project '${projectId}' not found` });
        return;
      }

      const conversation = await conversationService.createConversation(
        projectId,
        title || 'New Conversation'
      );
      res.status(201).json({ conversation });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/projects/:projectId/conversations — list conversations for a project
conversationsRouter.get(
  '/:projectId/conversations',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectId } = req.params;
      const project = await vectorStore.getProjectById(projectId, req.user?.id);
      if (!project) {
        res.status(404).json({ error: `Project '${projectId}' not found` });
        return;
      }

      const conversations = await conversationService.getConversations(projectId);
      res.json({ conversations });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/projects/:projectId/conversations/:conversationId/messages — get all messages
conversationsRouter.get(
  '/:projectId/conversations/:conversationId/messages',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectId, conversationId } = req.params;

      const project = await vectorStore.getProjectById(projectId, req.user?.id);
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const conversation = await conversationService.getConversation(
        conversationId,
        projectId
      );
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found' });
        return;
      }

      const messages = await conversationService.getMessages(conversationId, projectId);
      res.json({ messages });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/projects/:projectId/conversations/:conversationId/export — export conversation as Markdown
conversationsRouter.get(
  '/:projectId/conversations/:conversationId/export',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectId, conversationId } = req.params;

      const project = await vectorStore.getProjectById(projectId, req.user?.id);
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const conversation = await conversationService.getConversation(conversationId, projectId);
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found' });
        return;
      }

      const messages = await conversationService.getMessages(conversationId, projectId);

      // Build export markdown
      let md = `# Cortex Q&A Export: ${conversation.title}\n\n`;
      md += `**Knowledge Base:** ${project.name}\n`;
      md += `**Exported At:** ${new Date().toISOString()}\n`;
      md += `**Total Turns:** ${Math.floor(messages.length / 2)}\n\n`;
      md += `---\n\n`;

      for (const msg of messages) {
        const role = msg.role === 'user' ? '👤 User' : '🤖 Cortex Assistant';
        md += `### ${role}\n*${new Date(msg.created_at).toLocaleString()}*\n\n`;
        md += `${msg.content}\n\n`;

        if (msg.role === 'assistant' && msg.sources && msg.sources.length > 0) {
          md += `#### Citations & Grounding Sources\n`;
          for (let i = 0; i < msg.sources.length; i++) {
            const s = msg.sources[i];
            const linkText = s.githubUrl
              ? `[${s.sourceName}${s.startLine ? ` (L${s.startLine}-L${s.endLine})` : ''}](${s.githubUrl})`
              : `**${s.sourceName}**`;

            md += `${i + 1}. ${linkText}${s.sectionHeading ? ` — *${s.sectionHeading}*` : ''}\n`;
            md += `   > ${s.snippet.replace(/\n/g, ' ')}\n\n`;
          }
        }
        md += `---\n\n`;
      }

      const filename = `${conversation.title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50)}.md`;
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(md);
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/projects/:projectId/conversations/:conversationId — delete a conversation
conversationsRouter.delete(
  '/:projectId/conversations/:conversationId',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { projectId, conversationId } = req.params;

      const project = await vectorStore.getProjectById(projectId, req.user?.id);
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      const deleted = await conversationService.deleteConversation(conversationId, projectId);
      if (!deleted) {
        res.status(404).json({ error: 'Conversation not found' });
        return;
      }
      res.json({ success: true, message: 'Conversation deleted' });
    } catch (err) {
      next(err);
    }
  }
);
