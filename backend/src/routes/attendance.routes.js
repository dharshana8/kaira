import { Router } from 'express';
import {
  checkInHandler,
  checkOutHandler,
  endBreakHandler,
  getAttendanceByIdHandler,
  getShiftPolicyHandler,
  listAttendanceHandler,
  listMyAttendanceHandler,
  startBreakHandler,
  upsertShiftPolicyHandler,
} from '../controllers/attendance.controller.js';
import {
  approveCorrectionHandler,
  cancelCorrectionHandler,
  getAttendanceCorrectionHistoryHandler,
  getCorrectionByIdHandler,
  listCorrectionsHandler,
  listMyCorrectionsHandler,
  reconcileCorrectionHandler,
  rejectCorrectionHandler,
  resolveConflictHandler,
  submitCorrectionHandler,
} from '../controllers/attendanceCorrection.controller.js';
import {
  getArtisanTodayHandler,
  getDailyCodeHandler,
  getDailyCodeHistoryHandler,
  submitDailyCodeHandler,
  upsertDailyCodeHandler,
} from '../controllers/dailyAttendanceCode.controller.js';
import { authenticate, authorizeRoles } from '../middleware/auth.middleware.js';
import { createAttendanceCodeRateLimiter } from '../middleware/rateLimit.middleware.js';

const router = Router();
const codeSubmitRateLimiter = createAttendanceCodeRateLimiter();

router.use(authenticate);

// Shift Policy
router.put(
  '/shift-policy/:clusterId',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  upsertShiftPolicyHandler
);
router.get(
  '/shift-policy/:clusterId',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  getShiftPolicyHandler
);

// Artisan Check-In, Check-Out & Breaks
router.post(
  '/check-in',
  authorizeRoles('ARTISAN', 'SUPER_ADMIN', 'CLUSTER_MANAGER'),
  checkInHandler
);
router.post(
  '/check-out',
  authorizeRoles('ARTISAN', 'SUPER_ADMIN', 'CLUSTER_MANAGER'),
  checkOutHandler
);
router.post('/breaks/start', authorizeRoles('ARTISAN'), startBreakHandler);
router.post('/breaks/end', authorizeRoles('ARTISAN'), endBreakHandler);

// Attendance Corrections (static routes MUST be registered before /:id)
router.post('/corrections', authorizeRoles('ARTISAN'), submitCorrectionHandler);
router.get('/corrections/my', authorizeRoles('ARTISAN'), listMyCorrectionsHandler);
router.get(
  '/corrections',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'QUALITY_INSPECTOR'),
  listCorrectionsHandler
);
router.get(
  '/corrections/:id',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  getCorrectionByIdHandler
);
router.patch('/corrections/:id/cancel', authorizeRoles('ARTISAN'), cancelCorrectionHandler);
router.patch(
  '/corrections/:id/approve',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  approveCorrectionHandler
);
router.patch(
  '/corrections/:id/reject',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  rejectCorrectionHandler
);
router.post(
  '/corrections/:id/resolve-conflict',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  resolveConflictHandler
);
router.post(
  '/corrections/:id/reconcile',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  reconcileCorrectionHandler
);
router.get(
  '/:attendanceId/corrections',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  getAttendanceCorrectionHistoryHandler
);

// Daily Dynamic Attendance Code (static routes MUST be registered before /:id)
router.get(
  '/daily-code',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  getDailyCodeHandler
);
router.put(
  '/daily-code',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  upsertDailyCodeHandler
);
router.get(
  '/daily-code/history',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER'),
  getDailyCodeHistoryHandler
);
router.get('/today', authorizeRoles('ARTISAN'), getArtisanTodayHandler);
router.post(
  '/submit-code',
  authorizeRoles('ARTISAN'),
  codeSubmitRateLimiter,
  submitDailyCodeHandler
);

// Attendance Queries
router.get('/my', authorizeRoles('ARTISAN'), listMyAttendanceHandler);
router.get(
  '/',
  authorizeRoles('SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'QUALITY_INSPECTOR'),
  listAttendanceHandler
);
router.get(
  '/:id',
  authorizeRoles(
    'SUPER_ADMIN',
    'CLUSTER_MANAGER',
    'ARTISAN',
    'FINANCE_MANAGER',
    'QUALITY_INSPECTOR'
  ),
  getAttendanceByIdHandler
);

export default router;
