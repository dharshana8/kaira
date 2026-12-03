import jwt from 'jsonwebtoken';

/**
 * Signs a JWT access token containing the user ID (sub) and role.
 *
 * @param {{ _id: { toString(): string }, role: string }} user
 * @param {{ jwtSecret: string, jwtExpiresIn?: string }} options
 * @returns {string}
 */
export function signAccessToken(user, { jwtSecret, jwtExpiresIn = '1d' }) {
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is not configured.');
  }

  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
    },
    jwtSecret,
    {
      expiresIn: jwtExpiresIn,
    }
  );
}

/**
 * Verifies a JWT access token and returns its decoded payload.
 *
 * @param {string} token
 * @param {string} jwtSecret
 * @returns {import('jsonwebtoken').JwtPayload}
 */
export function verifyAccessToken(token, jwtSecret) {
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is not configured.');
  }

  return jwt.verify(token, jwtSecret);
}
