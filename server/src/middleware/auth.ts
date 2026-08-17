import { Request, Response, NextFunction } from 'express';
import { CONFIG } from '../config.js';
import { userService, UserRecord } from '../services/user-service.js';

// Extend Express Request to include user
declare global {
  namespace Express {
    interface Request {
      user?: UserRecord;
    }
  }
}

export async function authMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers['authorization'] || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const apiKeyHeader = (req.headers['x-api-key'] as string) || '';
    const demoKeyHeader = (req.headers['x-demo-access-key'] as string) || (req.query.accessKey as string) || '';

    const candidateApiKey = apiKeyHeader || (bearerToken.startsWith('ctx_') ? bearerToken : '');

    // 1. Check user API key
    if (candidateApiKey) {
      const user = await userService.getUserByApiKey(candidateApiKey);
      if (user) {
        req.user = user;
        return next();
      }
      res.status(401).json({ error: 'Unauthorized: Invalid API key.' });
      return;
    }

    // 2. Check Demo Access Key
    if (CONFIG.DEMO_ACCESS_KEY) {
      const providedKey = demoKeyHeader || (bearerToken && !bearerToken.startsWith('ctx_') ? bearerToken : '');
      if (providedKey === CONFIG.DEMO_ACCESS_KEY) {
        req.user = await userService.getOrCreateDemoUser();
        return next();
      }

      res.status(401).json({
        error: 'Unauthorized: A valid API key or demo access key is required to access Cortex API.',
      });
      return;
    }

    // 3. Fallback: No demo key configured (open local dev/testing)
    req.user = await userService.getOrCreateDemoUser();
    next();
  } catch (err) {
    next(err);
  }
}
