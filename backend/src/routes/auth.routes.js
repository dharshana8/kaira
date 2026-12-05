import { Router } from 'express';
import {
  createGoogleLoginHandler,
  getGoogleConfig,
  getMe,
  listUsersHandler,
  login,
  register,
  reviewUserByEmailHandler,
  updateUserStatusHandler,
} from '../controllers/auth.controller.js';
import {
  authenticate,
  authorizeRoles,
  optionalAuthenticate,
} from '../middleware/auth.middleware.js';
import { createLoginRateLimiter } from '../middleware/rateLimit.middleware.js';

/**
 * Creates the authentication router.
 *
 * @param {{ loginRateLimitMax?: number, verifyGoogleFn?: Function }} [options]
 * @returns {import('express').Router}
 */
export function createAuthRouter({ loginRateLimitMax, verifyGoogleFn } = {}) {
  const router = Router();
  const loginRateLimiter = createLoginRateLimiter({ max: loginRateLimitMax });
  const googleLogin = createGoogleLoginHandler(verifyGoogleFn);

  router.post('/register', optionalAuthenticate, register);
  router.post('/login', loginRateLimiter, login);
  router.get('/google/config', getGoogleConfig);
  router.post('/google', loginRateLimiter, googleLogin);
  router.get('/me', authenticate, getMe);
  router.get('/users', authenticate, authorizeRoles('SUPER_ADMIN'), listUsersHandler);
  router.post(
    '/users/review-email',
    authenticate,
    authorizeRoles('SUPER_ADMIN'),
    reviewUserByEmailHandler
  );
  router.patch(
    '/users/:id/status',
    authenticate,
    authorizeRoles('SUPER_ADMIN'),
    updateUserStatusHandler
  );

  return router;
}
