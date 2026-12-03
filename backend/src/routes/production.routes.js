import { Router } from 'express';
import {
  allocateBatchMaterialsHandler,
  allocatePlanMaterialsHandler,
  consumeBatchMaterialsHandler,
  createArtisanAssignmentHandler,
  createProductionBatchHandler,
  createProductionPlanHandler,
  createProductionTaskHandler,
  getArtisanAssignmentByIdHandler,
  getBatchProgressHistoryHandler,
  getProductionBatchByIdHandler,
  getProductionPlanByIdHandler,
  getProductionSummaryReportHandler,
  getProductionTaskByIdHandler,
  listArtisanAssignmentsHandler,
  listProductionBatchesHandler,
  listProductionPlansHandler,
  listProductionTasksHandler,
  reassignArtisanAssignmentHandler,
  recordBatchProgressHandler,
  reviseProductionPlanQuantityHandler,
  updateArtisanAssignmentStatusHandler,
  updateProductionBatchHandler,
  updateProductionBatchStatusHandler,
  updateProductionPlanHandler,
  updateProductionPlanStatusHandler,
  updateProductionTaskStatusHandler,
} from '../controllers/production.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';

const router = Router();

router.use(authenticate);

// Production Reports
router.get(
  '/reports/summary',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'QUALITY_INSPECTOR'),
  getProductionSummaryReportHandler
);

// Production Plans
router.post(
  '/plans',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  createProductionPlanHandler
);
router.get(
  '/plans',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'QUALITY_INSPECTOR'),
  listProductionPlansHandler
);
router.get(
  '/plans/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'QUALITY_INSPECTOR'),
  getProductionPlanByIdHandler
);
router.put(
  '/plans/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateProductionPlanHandler
);
router.patch(
  '/plans/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateProductionPlanStatusHandler
);
router.patch(
  '/plans/:id/revise-quantity',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  reviseProductionPlanQuantityHandler
);
router.post(
  '/plans/:id/allocate-materials',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  allocatePlanMaterialsHandler
);

// Production Batches
router.post(
  '/batches',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  createProductionBatchHandler
);
router.get(
  '/batches',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  listProductionBatchesHandler
);
router.get(
  '/batches/:id',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  getProductionBatchByIdHandler
);
router.put(
  '/batches/:id',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateProductionBatchHandler
);
router.patch(
  '/batches/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  updateProductionBatchStatusHandler
);
router.post(
  '/batches/:id/allocate-materials',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  allocateBatchMaterialsHandler
);
router.post(
  '/batches/:id/consume-materials',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  consumeBatchMaterialsHandler
);

// Production Progress (Append-Only Ledger)
router.post(
  '/batches/:id/progress',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'ARTISAN'),
  recordBatchProgressHandler
);
router.get(
  '/batches/:id/progress',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'QUALITY_INSPECTOR',
    'FINANCE_MANAGER'
  ),
  getBatchProgressHistoryHandler
);

// Artisan Assignments
router.post(
  '/assignments',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  createArtisanAssignmentHandler
);
router.get(
  '/assignments',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  listArtisanAssignmentsHandler
);
router.get(
  '/assignments/:id',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  getArtisanAssignmentByIdHandler
);
router.patch(
  '/assignments/:id/reassign',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  reassignArtisanAssignmentHandler
);
router.patch(
  '/assignments/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'ARTISAN'),
  updateArtisanAssignmentStatusHandler
);

// Production Tasks
router.post(
  '/tasks',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  createProductionTaskHandler
);
router.get(
  '/tasks',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  listProductionTasksHandler
);
router.get(
  '/tasks/:id',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  getProductionTaskByIdHandler
);
router.patch(
  '/tasks/:id/status',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'ARTISAN'),
  updateProductionTaskStatusHandler
);

export default router;
