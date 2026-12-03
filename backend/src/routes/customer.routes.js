import { Router } from 'express';
import {
  createCustomerHandler,
  getCustomerByIdHandler,
  getCustomerOrdersHandler,
  listCustomersHandler,
  updateCustomerHandler,
  updateCustomerStatusHandler,
} from '../controllers/customer.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

router.post('/', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), createCustomerHandler);
router.get(
  '/',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  listCustomersHandler
);
router.get(
  '/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  getCustomerByIdHandler
);
router.put('/:id', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), updateCustomerHandler);
router.patch(
  '/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateCustomerStatusHandler
);
router.get(
  '/:id/orders',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'),
  getCustomerOrdersHandler
);

export default router;
