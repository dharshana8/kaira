import { Router } from 'express';
import {
  createSupplierHandler,
  getSupplierByIdHandler,
  listSuppliersHandler,
  updateSupplierHandler,
  updateSupplierStatusHandler,
} from '../controllers/supplier.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), createSupplierHandler);
router.get(
  '/',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  listSuppliersHandler
);
router.get(
  '/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  getSupplierByIdHandler
);
router.put('/:id', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), updateSupplierHandler);
router.patch(
  '/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateSupplierStatusHandler
);

export default router;
