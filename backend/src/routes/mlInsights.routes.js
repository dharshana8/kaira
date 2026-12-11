import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  authenticate,
  authorizeRoles,
} from '../middleware/auth.middleware.js';
import { getMlInsightsHandler } from '../controllers/mlInsights.controller.js';

const router = Router();

router.use(authenticate);
router.get(
  '/',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'QUALITY_INSPECTOR',
    'FINANCE_MANAGER'
  ),
  rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Too many ML insight requests. Please try again in a minute.',
    },
  }),
  getMlInsightsHandler
);

export default router;
