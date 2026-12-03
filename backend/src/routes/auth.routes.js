import { Router } from 'express';
import { getMe, login, register } from '../controllers/auth.controller.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.middleware.js';
import { createLoginRateLimiter } from '../middleware/rateLimit.middleware.js';

/**
 * Creates the authentication router.
 *
 * @param {{ loginRateLimitMax?: number }} [options]
 * @returns {import('express').Router}
 */
export function createAuthRouter({ loginRateLimitMax } = {}) {
  const router = Router();
  const loginRateLimiter = createLoginRateLimiter({ max: loginRateLimitMax });

  router.post('/register', optionalAuthenticate, register);
  router.post('/login', loginRateLimiter, login);
  router.get('/me', authenticate, getMe);

  return router;
}
