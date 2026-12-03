import mongoose from 'mongoose';

export function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round4(value) {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function isTransactionUnsupportedError(error) {
  const message = error?.message || '';
  return (
    error?.code === 20 ||
    error?.codeName === 'IllegalOperation' ||
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(message) ||
    /does not support retryable writes/i.test(message)
  );
}

/**
 * Executes `work(session)` inside a MongoDB transaction when supported,
 * falling back to `standaloneFallback()` on standalone MongoDB instances.
 *
 * @template T
 * @param {(session: import('mongoose').ClientSession) => Promise<T>} work
 * @param {() => Promise<T>} standaloneFallback
 * @returns {Promise<T>}
 */
export async function runWithTransactionFallback(work, standaloneFallback) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    if (!isTransactionUnsupportedError(error)) {
      throw error;
    }
    return standaloneFallback();
  } finally {
    await session.endSession();
  }
}
