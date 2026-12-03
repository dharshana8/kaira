import { Router } from 'express';
import {
  approvePurchaseOrderHandler,
  cancelPurchaseOrderHandler,
  createPurchaseOrderHandler,
  getPurchaseOrderByIdHandler,
  listPurchaseOrdersHandler,
  receivePurchaseOrderGoodsHandler,
  updatePurchaseOrderHandler,
  updatePurchaseOrderStatusHandler,
} from '../controllers/purchaseOrder.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post(
  '/',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  createPurchaseOrderHandler
);
router.get(
  '/',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  listPurchaseOrdersHandler
);
router.get(
  '/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  getPurchaseOrderByIdHandler
);
router.put(
  '/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updatePurchaseOrderHandler
);
router.patch(
  '/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updatePurchaseOrderStatusHandler
);
router.patch(
  '/:id/approve',
  authorizeRoles('SUPER_ADMIN', 'FINANCE_MANAGER'),
  approvePurchaseOrderHandler
);
router.patch(
  '/:id/cancel',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  cancelPurchaseOrderHandler
);
router.post(
  '/:id/receive',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  receivePurchaseOrderGoodsHandler
);

export default router;
