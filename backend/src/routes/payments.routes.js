import { Router } from 'express';
import {
  approvePaymentHandler,
  calculatePaymentHandler,
  createWageRateHandler,
  getPaymentSummaryHandler,
  listPaymentsHandler,
  listWageRatesHandler,
  markPaidHandler,
} from '../controllers/payments.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();
router.use(authenticate);

const FINANCE_ROLES = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'];
const READERS = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'ARTISAN'];

router.get('/summary', authorizeRoles(...READERS), getPaymentSummaryHandler);
router.get('/wage-rates', authorizeRoles(...FINANCE_ROLES), listWageRatesHandler);
router.post('/wage-rates', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), createWageRateHandler);
router.get('/', authorizeRoles(...READERS), listPaymentsHandler);
router.post('/', authorizeRoles(...FINANCE_ROLES), calculatePaymentHandler);
router.patch('/:id/approve', authorizeRoles(...FINANCE_ROLES), approvePaymentHandler);
router.patch('/:id/paid', authorizeRoles(...FINANCE_ROLES), markPaidHandler);

export default router;
