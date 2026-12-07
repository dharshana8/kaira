import rateLimit from 'express-rate-limit';

/**
 * Creates a rate-limiting middleware for login attempts.
 *
 * @param {{ windowMs?: number, max?: number }} [options]
 * @returns {import('express').RequestHandler}
 */
export function createLoginRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 10,
} = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Too many login attempts. Please try again later.',
    },
  });
}

/**
 * Rate-limits repeated incorrect daily attendance code attempts.
 */
export function createAttendanceCodeRateLimiter({
  windowMs = 10 * 60 * 1000,
  max = 20,
} = {}) {
  return rateLimit({
    windowMs,
    max,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Too many incorrect attendance code attempts. Please try again later.',
    },
  });
}
