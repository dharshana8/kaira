import { Router } from 'express';
import {
  createRawMaterialHandler,
  getRawMaterialByIdHandler,
  listRawMaterialsHandler,
  updateRawMaterialHandler,
} from '../controllers/rawMaterial.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), createRawMaterialHandler);
router.get('/', listRawMaterialsHandler);
router.get('/:id', getRawMaterialByIdHandler);
router.put(
  '/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateRawMaterialHandler
);

export default router;
