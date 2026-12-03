import { Router } from 'express';
import {
  createClusterHandler,
  getClusterArtisansHandler,
  getClusterByIdHandler,
  listClustersHandler,
  updateClusterHandler,
  updateClusterStatusHandler,
} from '../controllers/cluster.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/', authorizeRoles('SUPER_ADMIN'), createClusterHandler);
router.get('/', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), listClustersHandler);
router.get('/:id', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), getClusterByIdHandler);
router.put('/:id', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), updateClusterHandler);
router.patch('/:id/status', authorizeRoles('SUPER_ADMIN'), updateClusterStatusHandler);
router.get(
  '/:id/artisans',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  getClusterArtisansHandler
);

export default router;
