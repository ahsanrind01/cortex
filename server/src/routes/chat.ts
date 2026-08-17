import { Router, Request, Response, NextFunction } from 'express';
import { chatService } from '../services/chat-service.js';
import { conversationService } from '../services/conversation-service.js';

export const chatRouter = Router();

// Handle streaming or JSON chat responses
async function handleChatRequest(req: Request, res: Response, next: NextFunction) {
  try {
    const { projectId } = req.params;
    const { question, conversationId } = req.body;

    if (!question || typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'A non-empty question string is required in the request body.' });
      return;
    }

    // Load conversation history if conversationId is provided
    let conversationHistory: { role: 'user' | 'assistant'; content: string }[] = [];
    if (conversationId) {
      conversationHistory = await conversationService.getRecentHistory(conversationId, 6);
    }

    const wantsStream =
      req.query.stream === 'true' ||
      req.path.endsWith('/stream') ||
      req.headers.accept?.includes('text/event-stream');

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const { textStream, sources, confidence } = await chatService.streamChat(
        projectId,
        question,
        conversationHistory
      );

      // Send initial event with retrieved grounded source citations
      res.write(`event: sources\ndata: ${JSON.stringify(sources)}\n\n`);

      // Send confidence signal
      res.write(`event: confidence\ndata: ${JSON.stringify(confidence)}\n\n`);

      // Stream text tokens and accumulate for message persistence
      let fullResponse = '';
      for await (const textChunk of textStream) {
        fullResponse += textChunk;
        res.write(`event: delta\ndata: ${JSON.stringify({ text: textChunk })}\n\n`);
      }

      // Persist messages to conversation if conversationId provided
      if (conversationId) {
        await conversationService.addMessage(conversationId, projectId, 'user', question.trim());
        await conversationService.addMessage(
          conversationId,
          projectId,
          'assistant',
          fullResponse,
          sources,
          confidence.level
        );
      }

      // Send completion event
      res.write(`event: done\ndata: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
      return;
    }

    // Standard JSON response
    const response = await chatService.chat(projectId, question, conversationHistory);

    // Persist messages to conversation if conversationId provided
    if (conversationId) {
      await conversationService.addMessage(conversationId, projectId, 'user', question.trim());
      await conversationService.addMessage(
        conversationId,
        projectId,
        'assistant',
        response.answer,
        response.sources,
        response.confidence.level
      );
    }

    res.json(response);
  } catch (err: any) {
    if (res.headersSent) {
      res.write(`event: error\ndata: ${JSON.stringify({ error: err.message || 'Streaming failed' })}\n\n`);
      res.end();
    } else {
      next(err);
    }
  }
}

// POST /projects/:projectId/chat
chatRouter.post('/:projectId/chat', handleChatRequest);

// POST /projects/:projectId/chat/stream
chatRouter.post('/:projectId/chat/stream', handleChatRequest);
