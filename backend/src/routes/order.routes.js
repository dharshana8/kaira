import { Router } from 'express';
import {
  cancelOrderHandler,
  createOrderHandler,
  getOrderByIdHandler,
  getOrderMaterialRequirementsHandler,
  listOrdersHandler,
  updateOrderHandler,
  updateOrderStatusHandler,
} from '../controllers/order.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), createOrderHandler);
router.get(
  '/',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  listOrdersHandler
);
router.get(
  '/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  getOrderByIdHandler
);
router.put('/:id', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), updateOrderHandler);
router.patch(
  '/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateOrderStatusHandler
);
router.patch(
  '/:id/cancel',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  cancelOrderHandler
);
router.get(
  '/:id/material-requirements',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  getOrderMaterialRequirementsHandler
);

export default router;
