import { Router } from 'express';
import {
  approvePaymentHandler,
  bulkGeneratePaymentsHandler,
  cancelPaymentHandler,
  calculatePaymentHandler,
  createWageRateHandler,
  getPaymentSummaryHandler,
  listPaymentsHandler,
  listWageRatesHandler,
  markPaidHandler,
  exportPaymentsCsvHandler,
} from '../controllers/payments.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();
router.use(authenticate);

const FINANCE_ROLES = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'];
const READERS = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'ARTISAN'];

router.get('/summary', authorizeRoles(...READERS), getPaymentSummaryHandler);
router.get('/export.csv', authorizeRoles(...READERS), exportPaymentsCsvHandler);
router.get('/wage-rates', authorizeRoles(...FINANCE_ROLES), listWageRatesHandler);
router.post('/wage-rates', authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'), createWageRateHandler);
router.get('/', authorizeRoles(...READERS), listPaymentsHandler);
router.post('/bulk', authorizeRoles(...FINANCE_ROLES), bulkGeneratePaymentsHandler);
router.post('/', authorizeRoles(...FINANCE_ROLES), calculatePaymentHandler);
router.patch('/:id/approve', authorizeRoles(...FINANCE_ROLES), approvePaymentHandler);
router.patch('/:id/paid', authorizeRoles(...FINANCE_ROLES), markPaidHandler);
router.patch('/:id/cancel', authorizeRoles(...FINANCE_ROLES), cancelPaymentHandler);

export default router;
