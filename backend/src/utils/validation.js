import mongoose from 'mongoose';
import { AppError } from './appError.js';

export const STRONG_PASSWORD_REGEX =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$/;

/**
 * Validates password strength requirements.
 *
 * @param {unknown} password
 */
export function validatePasswordStrength(password) {
  if (typeof password !== 'string' || !STRONG_PASSWORD_REGEX.test(password)) {
    throw new AppError(
      'Password must be 8-128 characters long and include uppercase, lowercase, number, and special character.',
      400
    );
  }
}

/**
 * Validates that a value is a valid MongoDB ObjectId string.
 *
 * @param {unknown} id
 * @param {string} [label='ID']
 */
export function validateObjectId(id, label = 'ID') {
  if (!id || typeof id !== 'string' || !mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`Invalid ${label} format.`, 400);
  }
}

/**
 * Parses and bounds pagination query parameters.
 *
 * @param {Record<string, unknown>} query
 * @returns {{ page: number, limit: number, skip: number }}
 */
export function parsePagination(query = {}) {
  const rawPage = Number(query.page ?? 1);
  const rawLimit = Number(query.limit ?? 10);

  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 100) : 10;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

/**
 * Escapes special regular-expression characters in user search input.
 *
 * @param {string} value
 * @returns {string}
 */
export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
