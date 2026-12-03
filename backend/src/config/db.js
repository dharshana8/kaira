import mongoose from 'mongoose';

const READY_STATE_MAP = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

/**
 * Returns the live MongoDB connection state from Mongoose.
 *
 * @returns {'disconnected' | 'connected' | 'connecting' | 'disconnecting' | 'unknown'}
 */
export function getDatabaseStatus() {
  return READY_STATE_MAP[mongoose.connection.readyState] ?? 'unknown';
}

/**
 * Connects to MongoDB using Mongoose with a bounded server selection timeout.
 *
 * @param {string} uri - MongoDB connection string.
 * @param {import('mongoose').ConnectOptions} [options] - Optional Mongoose connect overrides.
 * @returns {Promise<import('mongoose').Connection>}
 */
export async function connectDB(uri, options = {}) {
  if (!uri || typeof uri !== 'string') {
    throw new Error('A valid MongoDB connection URI is required.');
  }

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
      ...options,
    });
    return mongoose.connection;
  } catch (error) {
    throw new Error(`MongoDB connection failed: ${error.message}`);
  }
}

/**
 * Gracefully closes the active Mongoose connection.
 *
 * @returns {Promise<void>}
 */
export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
