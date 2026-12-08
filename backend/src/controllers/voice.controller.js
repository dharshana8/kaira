/**
 * Voice Assistant Controller
 *
 * Handles POST /api/voice/message  — conversation turn processing
 * Handles POST /api/voice/tts      — text-to-speech synthesis (proxies Google TTS)
 *
 * Security: all routes require authenticate middleware.
 * The processVoiceMessage service enforces its own role checks.
 * Input validation is strict: text must be a non-empty string under 500 chars;
 * conversationState is sanitized — only known fields are forwarded.
 */

import { processVoiceMessage, synthesizeSpeech } from '../services/voice.service.js';
import { AppError } from '../utils/appError.js';

const MAX_TEXT_LENGTH = 500;
const ALLOWED_STATUSES = new Set([
  'IDLE',
  'LISTENING',
  'PROCESSING',
  'IDENTIFYING_INTENT',
  'COLLECTING_INFORMATION',
  'VALIDATING',
  'WAITING_FOR_CONFIRMATION',
  'EXECUTING',
  'SUCCESS',
  'FAILED',
  'CANCELLED',
]);

/**
 * Sanitizes the conversationState from the request so the service only ever
 * receives known, schema-validated fields — never arbitrary user-supplied objects.
 */
function sanitizeConversationState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { status: 'IDLE', intent: null, collected: {} };
  }

  const status = ALLOWED_STATUSES.has(raw.status) ? raw.status : 'IDLE';
  const intent = typeof raw.intent === 'string' ? raw.intent.slice(0, 100) : null;

  // collected: only allow plain object with primitive or array values
  let collected = {};
  if (raw.collected && typeof raw.collected === 'object' && !Array.isArray(raw.collected)) {
    for (const [k, v] of Object.entries(raw.collected)) {
      if (typeof k !== 'string' || k.length > 100) continue;
      if (
        typeof v === 'string' ||
        typeof v === 'number' ||
        typeof v === 'boolean' ||
        v === null
      ) {
        collected[k] = v;
      }
      // Allow simple arrays of primitives (e.g. batchIds)
      if (Array.isArray(v) && v.every((e) => typeof e === 'string' || typeof e === 'number')) {
        collected[k] = v;
      }
    }
  }

  return { status, intent, collected };
}

/**
 * POST /api/voice/message
 * Body: { text: string, conversationState?: object, language?: 'ta'|'en' }
 * Response: { data: { response, conversationState, actionTaken, intent } }
 */
export async function processMessageHandler(req, res, next) {
  try {
    const { text, conversationState, language } = req.body;

    if (!text || typeof text !== 'string' || !text.trim()) {
      return next(new AppError('text is required and must be a non-empty string.', 400));
    }

    if (text.length > MAX_TEXT_LENGTH) {
      return next(
        new AppError(`text must not exceed ${MAX_TEXT_LENGTH} characters.`, 400)
      );
    }

    const lang = language === 'en' ? 'en' : 'ta';
    const safeState = sanitizeConversationState(conversationState);

    const result = await processVoiceMessage(
      { text: text.trim(), conversationState: safeState, language: lang },
      req.user
    );

    return res.status(200).json({
      success: true,
      data: {
        response: result.response,
        conversationState: result.conversationState,
        actionTaken: result.actionTaken || null,
        intent: result.intent || null,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/voice/tts
 * Body: { text: string, language?: 'ta-IN'|'en-IN' }
 * Response: { data: { audioContent: string|null } }
 * audioContent is a base64-encoded MP3, or null if TTS is unavailable.
 * The frontend should fall back to Web Speech API when null.
 */
export async function ttsHandler(req, res, next) {
  try {
    const { text, language } = req.body;

    if (!text || typeof text !== 'string' || !text.trim()) {
      return next(new AppError('text is required for TTS.', 400));
    }

    if (text.length > 1000) {
      return next(new AppError('TTS text must not exceed 1000 characters.', 400));
    }

    const lang = language === 'en-IN' ? 'en-IN' : 'ta-IN';
    const audioContent = await synthesizeSpeech(text.trim(), lang);

    return res.status(200).json({
      success: true,
      data: { audioContent: audioContent || null },
    });
  } catch (err) {
    return next(err);
  }
}
