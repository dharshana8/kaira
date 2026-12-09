import { Router } from 'express';
import {
  adjustInventoryHandler,
  checkOrderMaterialAvailabilityHandler,
  consumeOrderReservationsHandler,
  createInventoryHandler,
  getClusterInventorySummaryHandler,
  getInventoryByClusterHandler,
  getInventoryByIdHandler,
  getLowStockAlertsHandler,
  getProcurementSuggestionsHandler,
  listInventoryHandler,
  listInventoryMovementsHandler,
  listOrderReservationsHandler,
  releaseOrderReservationsHandler,
  reserveOrderInventoryHandler,
} from '../controllers/inventory.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

// Static & alert routes before parameterized /:id
router.get('/low-stock', getLowStockAlertsHandler);
router.get('/alerts/low-stock', getLowStockAlertsHandler);
router.get('/procurement-suggestions', getProcurementSuggestionsHandler);
router.get('/movements', listInventoryMovementsHandler);

router.get('/cluster/:clusterId', getInventoryByClusterHandler);
router.get('/cluster/:clusterId/summary', getClusterInventorySummaryHandler);

router.get('/order/:orderId/material-check', checkOrderMaterialAvailabilityHandler);
router.get('/orders/:orderId/reservations', listOrderReservationsHandler);
router.post(
  '/orders/:orderId/reserve',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  reserveOrderInventoryHandler
);
router.post(
  '/orders/:orderId/release',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  releaseOrderReservationsHandler
);
router.post(
  '/orders/:orderId/consume',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  consumeOrderReservationsHandler
);

router.post('/', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), createInventoryHandler);
router.get('/', listInventoryHandler);
router.get('/:id', getInventoryByIdHandler);
router.patch(
  '/:id/adjust',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  adjustInventoryHandler
);

export default router;
