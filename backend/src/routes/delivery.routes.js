import { Router } from 'express';
import {
  assignDetailsHandler,
  createDeliveryHandler,
  deliveredHandler,
  dispatchHandler,
  failedHandler,
  getDeliveryHandler,
  historyHandler,
  listDeliveriesHandler,
  rescheduleHandler,
  statusHandler,
} from '../controllers/delivery.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();
router.use(authenticate);

const WRITERS = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'];
const READERS = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'QUALITY_INSPECTOR'];

router.get('/', authorizeRoles(...READERS), listDeliveriesHandler);
router.post('/', authorizeRoles(...WRITERS), createDeliveryHandler);
router.post('/from-order/:orderId', authorizeRoles(...WRITERS), (req, _res, next) => {
  req.body = { ...(req.body || {}), orderId: req.params.orderId };
  next();
}, createDeliveryHandler);
router.get('/:id/history', authorizeRoles(...READERS), historyHandler);
router.get('/:id', authorizeRoles(...READERS), getDeliveryHandler);
router.patch('/:id/details', authorizeRoles(...WRITERS), assignDetailsHandler);
router.patch('/:id/dispatch', authorizeRoles(...WRITERS), dispatchHandler);
router.patch('/:id/status', authorizeRoles(...WRITERS), statusHandler);
router.patch('/:id/delivered', authorizeRoles(...WRITERS), deliveredHandler);
router.patch('/:id/failed', authorizeRoles(...WRITERS), failedHandler);
router.patch('/:id/reschedule', authorizeRoles(...WRITERS), rescheduleHandler);

export default router;
