import { Router } from 'express';
import {
  completeMyArtisanProfileHandler,
  createArtisanHandler,
  getArtisanByIdHandler,
  getArtisanProfileHandler,
  getMyArtisanProfileHandler,
  listArtisansHandler,
  updateArtisanHandler,
  updateArtisanStatusHandler,
} from '../controllers/artisan.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), createArtisanHandler);
router.get('/', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), listArtisansHandler);
router.get(
  '/me',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'ARTISAN', 'QUALITY_INSPECTOR', 'FINANCE_MANAGER'),
  getMyArtisanProfileHandler
);
router.post('/me', authorizeRoles('ARTISAN'), completeMyArtisanProfileHandler);
router.get(
  '/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'ARTISAN'),
  getArtisanByIdHandler
);
router.put(
  '/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'ARTISAN'),
  updateArtisanHandler
);
router.patch(
  '/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateArtisanStatusHandler
);
router.get(
  '/:id/profile',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'ARTISAN'),
  getArtisanProfileHandler
);

export default router;
