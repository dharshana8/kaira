/**
 * Voice Assistant Routes
 *
 * All routes require a valid authenticated session.
 * No role guard at the router level — the voice.service handles per-intent
 * role checks internally (e.g. production progress is ARTISAN-only).
 */

import { Router } from 'express';
import { processMessageHandler, ttsHandler } from '../controllers/voice.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';

const router = Router();

// All voice endpoints require an authenticated user
router.use(authenticate);

/**
 * POST /api/voice/message
 * Process one conversation turn.
 * Body: { text: string, conversationState?: object, language?: 'ta'|'en' }
 */
router.post('/message', processMessageHandler);

/**
 * POST /api/voice/tts
 * Synthesize text to Tamil/English speech via Google Cloud TTS.
 * Returns base64 MP3 or null (triggers Web Speech API fallback on client).
 * Body: { text: string, language?: 'ta-IN'|'en-IN' }
 */
router.post('/tts', ttsHandler);

export default router;
