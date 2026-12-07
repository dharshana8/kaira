import { Router } from 'express';
import {
  getOrderDeliveryEligibilityHandler,
  listOrdersWithDeliveryEligibilityHandler,
} from '../controllers/deliveryEligibility.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();
router.use(authenticate);

const ELIGIBILITY_READERS = [
  'SUPER_ADMIN',
  'CLUSTER_MANAGER',
  'FINANCE_MANAGER',
  'QUALITY_INSPECTOR',
];

router.get('/', authorizeRoles(...ELIGIBILITY_READERS), listOrdersWithDeliveryEligibilityHandler);
router.get(
  '/:orderId',
  authorizeRoles(...ELIGIBILITY_READERS),
  getOrderDeliveryEligibilityHandler
);

export default router;
