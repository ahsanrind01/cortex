import { Router, Request, Response, NextFunction } from 'express';
import { userService } from '../services/user-service.js';

export const authRouter = Router();

// POST /api/auth/register - Register a user and get API key
authRouter.post('/register', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, name } = req.body;
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }

    const user = await userService.getOrCreateUser(email, name);
    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        apiKey: user.api_key,
        createdAt: user.created_at,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me - Get current authenticated user
authRouter.get('/me', async (req: Request, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'Unauthenticated' });
    return;
  }
  res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
      name: req.user.name,
      apiKey: req.user.api_key,
      createdAt: req.user.created_at,
    },
  });
});
