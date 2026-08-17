import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { CONFIG } from './config.js';
import { authMiddleware } from './middleware/auth.js';
import { authRouter } from './routes/auth.js';
import { projectsRouter } from './routes/projects.js';
import { chatRouter } from './routes/chat.js';
import { conversationsRouter } from './routes/conversations.js';
import { syncService } from './services/sync-service.js';

export function createApp() {
  const app = express();

  // Trust reverse proxies if deployed
  app.set('trust proxy', 1);

  // Standard middleware
  app.use(
    cors({
      origin: (origin, callback) => {
        // Permit non-browser clients without an Origin header, while limiting
        // browser requests to explicitly configured frontend origins.
        if (!origin || CONFIG.CORS_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin is not allowed by CORS policy.'));
      },
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-demo-access-key', 'x-api-key'],
    })
  );

  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  // Rate limiter for API protection
  const limiter = rateLimit({
    windowMs: CONFIG.RATE_LIMIT_WINDOW_MS,
    max: CONFIG.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: `Rate limit exceeded. Maximum ${CONFIG.RATE_LIMIT_MAX_REQUESTS} requests per ${
        CONFIG.RATE_LIMIT_WINDOW_MS / 60000
      } minutes.`,
    },
  });

  // Health check endpoint (exempt from rate limit/auth)
  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      embeddings: CONFIG.EMBEDDING_MODEL_NAME,
      chatModel: CONFIG.GROQ_CHAT_MODEL,
      timestamp: new Date().toISOString(),
    });
  });

  // Auth routes (public register/login)
  app.use('/api/auth', limiter, authRouter);

  // Protected API routes with rate limit and multi-user / demo auth
  app.use('/api', limiter, authMiddleware);

  // Mount API routes
  app.use('/api/projects', projectsRouter);
  app.use('/api/projects', chatRouter);
  app.use('/api/projects', conversationsRouter);

  // Global Error Handler
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err);
    const statusCode = err.status || err.statusCode || 500;
    res.status(statusCode).json({
      error: err.message || 'An unexpected internal server error occurred.',
    });
  });

  // Start background sync service if not in test environment
  if (process.env.NODE_ENV !== 'test') {
    syncService.start();
  }

  return app;
}
