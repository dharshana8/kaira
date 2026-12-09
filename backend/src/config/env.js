import dotenv from 'dotenv';

dotenv.config();

const VALID_NODE_ENVS = new Set(['development', 'test', 'production']);

/**
 * Validates and normalizes environment configuration.
 * Throws a descriptive error if required values are missing or invalid.
 *
 * @param {Record<string, string | undefined>} sourceEnv
 * @returns {Readonly<{
 *   nodeEnv: string,
 *   port: number,
 *   mongodbUri: string,
 *   corsOrigin: string | string[],
 *   jwtSecret: string,
 *   jwtExpiresIn: string,
 *   mlServiceUrl: string
 * }>}
 */
export function validateEnv(sourceEnv = process.env) {
  const nodeEnv = sourceEnv.NODE_ENV || 'development';
  if (!VALID_NODE_ENVS.has(nodeEnv)) {
    throw new Error(
      `Invalid NODE_ENV "${nodeEnv}". Expected one of: ${Array.from(VALID_NODE_ENVS).join(', ')}.`
    );
  }

  const rawPort = sourceEnv.PORT ?? '5000';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${rawPort}". Expected an integer between 1 and 65535.`);
  }

  const mongodbUri = sourceEnv.MONGODB_URI?.trim();
  if (!mongodbUri) {
    throw new Error('Missing required environment variable: MONGODB_URI.');
  }
  if (!mongodbUri.startsWith('mongodb://') && !mongodbUri.startsWith('mongodb+srv://')) {
    throw new Error('Invalid MONGODB_URI format. Must start with "mongodb://" or "mongodb+srv://".');
  }

  const rawCorsOrigin = sourceEnv.CORS_ORIGIN?.trim();
  let corsOrigin = '*';
  if (rawCorsOrigin && rawCorsOrigin !== '*') {
    const origins = rawCorsOrigin
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (origins.length === 0) {
      throw new Error('Invalid CORS_ORIGIN. Provide "*" or a comma-separated list of origins.');
    }
    corsOrigin = origins.length === 1 ? origins[0] : origins;
  }

  const jwtSecret = sourceEnv.JWT_SECRET?.trim();
  if (!jwtSecret) {
    throw new Error('Missing required environment variable: JWT_SECRET.');
  }
  if (jwtSecret.length < 32) {
    throw new Error('Invalid JWT_SECRET. Must be at least 32 characters long.');
  }

  const jwtExpiresIn = sourceEnv.JWT_EXPIRES_IN?.trim() || '1d';

  const googleClientId = sourceEnv.GOOGLE_CLIENT_ID?.trim() || '';
  const googleClientSecret = sourceEnv.GOOGLE_CLIENT_SECRET?.trim() || '';
  const googleRedirectUri = sourceEnv.GOOGLE_REDIRECT_URI?.trim() || '';
  const googleAllowedDomains = (sourceEnv.GOOGLE_ALLOWED_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const geminiApiKey = sourceEnv.GEMINI_API_KEY?.trim() || '';
  const geminiModel = sourceEnv.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(geminiModel)) {
    throw new Error('Invalid GEMINI_MODEL format.');
  }

  const rawMlServiceUrl =
    sourceEnv.ML_SERVICE_URL?.trim() || 'http://127.0.0.1:8000';
  let mlServiceUrl;
  try {
    const parsedUrl = new URL(rawMlServiceUrl);
    if (
      !['http:', 'https:'].includes(parsedUrl.protocol) ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.pathname !== '/' ||
      parsedUrl.search ||
      parsedUrl.hash
    ) {
      throw new Error();
    }
    mlServiceUrl = parsedUrl.origin;
  } catch {
    throw new Error(
      'Invalid ML_SERVICE_URL. Provide an HTTP(S) service origin without credentials or a path.'
    );
  }

  return Object.freeze({
    nodeEnv,
    port,
    mongodbUri,
    corsOrigin,
    jwtSecret,
    jwtExpiresIn,
    googleClientId,
    googleClientSecret,
    googleRedirectUri,
    googleAllowedDomains,
    geminiApiKey,
    geminiModel,
    mlServiceUrl,
  });
}

/**
 * Loads .env (already triggered on import) and returns validated config.
 *
 * @returns {ReturnType<typeof validateEnv>}
 */
export function loadEnv() {
  return validateEnv(process.env);
}
