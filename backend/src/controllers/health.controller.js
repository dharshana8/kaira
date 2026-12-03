import { getDatabaseStatus } from '../config/db.js';

/**
 * Returns the service and live MongoDB connection health status.
 *
 * @param {import('express').Request} _req
 * @param {import('express').Response} res
 */
export function getHealth(_req, res) {
  const database = getDatabaseStatus();
  const isConnected = database === 'connected';

  res.status(isConnected ? 200 : 503).json({
    success: isConnected,
    message: 'Kottravai Backend is running',
    database,
  });
}
