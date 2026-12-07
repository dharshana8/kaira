import { Router } from 'express';
import {
  approveBatchHandler,
  approvePlanHandler,
  getQcStatsHandler,
  listQcQueueHandler,
  rejectBatchHandler,
} from '../controllers/qualityControl.controller.js';
import {
  createQCInspectionHandler,
  getBatchInspectionHistoryHandler,
  getQCInspectionByIdHandler,
  listQCInspectionsHandler,
} from '../controllers/qcInspection.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();
router.use(authenticate);

const QC_READERS = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'QUALITY_INSPECTOR', 'FINANCE_MANAGER'];
const QC_WRITERS = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'QUALITY_INSPECTOR'];

router.get('/queue', authorizeRoles(...QC_READERS), listQcQueueHandler);
router.get('/stats', authorizeRoles(...QC_READERS), getQcStatsHandler);
router.patch('/batches/:id/approve', authorizeRoles(...QC_WRITERS), approveBatchHandler);
router.patch('/batches/:id/reject', authorizeRoles(...QC_WRITERS), rejectBatchHandler);
router.patch('/plans/:id/approve', authorizeRoles(...QC_WRITERS), approvePlanHandler);

// QC Inspection History
router.post('/inspections', authorizeRoles(...QC_WRITERS), createQCInspectionHandler);
router.get('/inspections', authorizeRoles(...QC_READERS), listQCInspectionsHandler);
router.get('/inspections/:id', authorizeRoles(...QC_READERS), getQCInspectionByIdHandler);
router.get(
  '/batches/:batchId/inspections',
  authorizeRoles(...QC_READERS),
  getBatchInspectionHistoryHandler
);

export default router;
