import { User } from '../models/user.model.js';
import { AppError } from '../utils/appError.js';
import { verifyAccessToken } from '../utils/jwt.js';

/**
 * Extracts a Bearer token from an Authorization header.
 *
 * @param {string | undefined} authHeader
 * @returns {string | null}
 */
function extractBearerToken(authHeader) {
  if (!authHeader || typeof authHeader !== 'string') {
    return null;
  }
  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || !token?.trim()) {
    return null;
  }
  return token.trim();
}

/**
 * Resolves and verifies the Bearer token, attaching the active user to req.user.
 *
 * @param {import('express').Request} req
 * @param {string} token
 */
async function attachUserFromToken(req, token) {
  const jwtSecret = req.app.get('jwtSecret') || process.env.JWT_SECRET;

  let decoded;
  try {
    decoded = verifyAccessToken(token, jwtSecret);
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new AppError('Authentication token has expired.', 401);
    }
    throw new AppError('Invalid authentication token.', 401);
  }

  const user = await User.findById(decoded.sub);
  if (!user) {
    throw new AppError('Authenticated user no longer exists.', 401);
  }

  if (!user.isActive) {
    throw new AppError('Account is inactive. Please contact an administrator.', 403);
  }

  req.user = user;
}

/**
 * Middleware that requires a valid Bearer JWT and active user.
 */
export async function authenticate(req, _res, next) {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    return next(new AppError('Authentication required. Provide a valid Bearer token.', 401));
  }

  await attachUserFromToken(req, token);
  return next();
}

/**
 * Middleware that attaches req.user if an Authorization header is present,
 * allowing public requests without a header while still rejecting invalid tokens.
 */
export async function optionalAuthenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return next();
  }

  const token = extractBearerToken(authHeader);
  if (!token) {
    return next(new AppError('Invalid Authorization header format. Expected Bearer token.', 401));
  }

  await attachUserFromToken(req, token);
  return next();
}

/**
 * Role-based authorization middleware factory.
 * Restricts route access to users whose role is included in `roles`.
 *
 * @param {...string} roles
 * @returns {import('express').RequestHandler}
 */
export function authorizeRoles(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401));
    }

    if (!roles.includes(req.user.role)) {
      return next(new AppError('Access denied. Insufficient permissions.', 403));
    }

    return next();
  };
}
