import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getCopilotInsightsHandler,
  postCopilotChatHandler,
} from '../controllers/copilot.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);
router.get('/insights', getCopilotInsightsHandler);
router.post(
  '/chat',
  rateLimit({
    windowMs: 60 * 1000,
    limit: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Too many Copilot requests. Please try again in a minute.',
    },
  }),
  postCopilotChatHandler
);

export default router;
