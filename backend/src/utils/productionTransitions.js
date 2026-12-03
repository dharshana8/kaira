import { ARTISAN_ASSIGNMENT_STATUSES } from '../models/artisanAssignment.model.js';
import {
  PRODUCTION_BATCH_STATUSES,
} from '../models/productionBatch.model.js';
import {
  PRODUCTION_PLAN_STATUSES,
} from '../models/productionPlan.model.js';
import { PRODUCTION_TASK_STATUSES } from '../models/productionTask.model.js';
import { AppError } from './appError.js';

export const PRODUCTION_PLAN_TRANSITIONS = Object.freeze({
  DRAFT: ['APPROVED', 'CANCELLED'],
  APPROVED: ['MATERIALS_ALLOCATED', 'IN_PROGRESS', 'CANCELLED'],
  MATERIALS_ALLOCATED: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['PRODUCTION_COMPLETED'],
  PRODUCTION_COMPLETED: ['QC_PENDING'],
  QC_PENDING: ['QC_APPROVED', 'IN_PROGRESS'],
  QC_APPROVED: [],
  CANCELLED: [],
});

export const PRODUCTION_BATCH_TRANSITIONS = Object.freeze({
  PLANNED: ['READY', 'CANCELLED'],
  READY: ['IN_PROGRESS', 'ON_HOLD', 'CANCELLED'],
  IN_PROGRESS: ['ON_HOLD', 'PRODUCTION_COMPLETED'],
  ON_HOLD: ['IN_PROGRESS', 'CANCELLED'],
  PRODUCTION_COMPLETED: ['QC_PENDING'],
  QC_PENDING: ['QC_APPROVED', 'REWORK_REQUIRED'],
  REWORK_REQUIRED: ['IN_PROGRESS', 'CANCELLED'],
  QC_APPROVED: [],
  CANCELLED: [],
});

/**
 * Validates and asserts a ProductionPlan status transition.
 */
export function assertValidPlanTransition(currentStatus, nextStatus) {
  const normalized = nextStatus ? String(nextStatus).trim().toUpperCase() : '';
  if (!PRODUCTION_PLAN_STATUSES.includes(normalized)) {
    throw new AppError(
      `Invalid ProductionPlan status "${nextStatus}". Allowed: ${PRODUCTION_PLAN_STATUSES.join(', ')}.`,
      400
    );
  }

  const allowed = PRODUCTION_PLAN_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(normalized)) {
    throw new AppError(
      `Invalid ProductionPlan status transition from "${currentStatus}" to "${normalized}".`,
      400
    );
  }

  return normalized;
}

/**
 * Validates and asserts a ProductionBatch status transition.
 */
export function assertValidBatchTransition(currentStatus, nextStatus) {
  const normalized = nextStatus ? String(nextStatus).trim().toUpperCase() : '';
  if (!PRODUCTION_BATCH_STATUSES.includes(normalized)) {
    throw new AppError(
      `Invalid ProductionBatch status "${nextStatus}". Allowed: ${PRODUCTION_BATCH_STATUSES.join(', ')}.`,
      400
    );
  }

  const allowed = PRODUCTION_BATCH_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(normalized)) {
    throw new AppError(
      `Invalid ProductionBatch status transition from "${currentStatus}" to "${normalized}".`,
      400
    );
  }

  return normalized;
}

export const ARTISAN_ASSIGNMENT_TRANSITIONS = Object.freeze({
  ASSIGNED: ['ACCEPTED', 'IN_PROGRESS', 'REASSIGNED', 'CANCELLED'],
  ACCEPTED: ['IN_PROGRESS', 'REASSIGNED', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'REASSIGNED'],
  COMPLETED: [],
  REASSIGNED: [],
  CANCELLED: [],
});

export const PRODUCTION_TASK_TRANSITIONS = Object.freeze({
  PENDING: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'BLOCKED'],
  BLOCKED: ['IN_PROGRESS', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
});

/**
 * Validates and asserts an ArtisanAssignment status transition.
 */
export function assertValidAssignmentTransition(currentStatus, nextStatus) {
  const normalized = nextStatus ? String(nextStatus).trim().toUpperCase() : '';
  if (!ARTISAN_ASSIGNMENT_STATUSES.includes(normalized)) {
    throw new AppError(
      `Invalid ArtisanAssignment status "${nextStatus}". Allowed: ${ARTISAN_ASSIGNMENT_STATUSES.join(', ')}.`,
      400
    );
  }

  const allowed = ARTISAN_ASSIGNMENT_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(normalized)) {
    throw new AppError(
      `Invalid ArtisanAssignment status transition from "${currentStatus}" to "${normalized}".`,
      400
    );
  }

  return normalized;
}

/**
 * Validates and asserts a ProductionTask status transition.
 */
export function assertValidTaskTransition(currentStatus, nextStatus) {
  const normalized = nextStatus ? String(nextStatus).trim().toUpperCase() : '';
  if (!PRODUCTION_TASK_STATUSES.includes(normalized)) {
    throw new AppError(
      `Invalid ProductionTask status "${nextStatus}". Allowed: ${PRODUCTION_TASK_STATUSES.join(', ')}.`,
      400
    );
  }

  const allowed = PRODUCTION_TASK_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(normalized)) {
    throw new AppError(
      `Invalid ProductionTask status transition from "${currentStatus}" to "${normalized}".`,
      400
    );
  }

  return normalized;
}
