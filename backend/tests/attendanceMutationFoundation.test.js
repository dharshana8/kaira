import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { ArtisanAttendance } from '../src/models/artisanAttendance.model.js';
import { DEFAULT_SHIFT_POLICY } from '../src/models/shiftPolicy.model.js';
import {
  acquireResolutionLock,
  createGuardedAttendance,
  releaseResolutionLock,
  renewResolutionLock,
  updateGuardedAttendance,
} from '../src/services/attendanceMutation.service.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m8_mutation_foundation_test';

async function collectJsFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectJsFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('Milestone 8 Phase 2.1 – Centralized Attendance Mutation Foundation', () => {
  before(async () => {
    await connectDB(TEST_MONGODB_URI);
  });

  after(async () => {
    await ArtisanAttendance.deleteMany({});
    await disconnectDB();
  });

  beforeEach(async () => {
    await ArtisanAttendance.deleteMany({});
  });

  it('rejects stale __v updates with 409 Conflict', async () => {
    const artisanId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const clusterId = new mongoose.Types.ObjectId();

    const created = await createGuardedAttendance({
      artisan: artisanId,
      user: userId,
      cluster: clusterId,
      attendanceDate: '2026-12-04',
      shiftPolicySnapshot: DEFAULT_SHIFT_POLICY,
      checkInTime: new Date('2026-12-04T03:30:00Z'),
      status: 'CHECKED_IN',
      approvalStatus: 'PENDING',
      createdBy: userId,
      updatedBy: userId,
    });

    const updated = await updateGuardedAttendance({
      attendanceId: created._id,
      expectedVersion: 0,
      setFields: { remarks: 'Updated once' },
      actorId: userId,
    });
    assert.equal(updated.__v, 1);

    await assert.rejects(
      () =>
        updateGuardedAttendance({
          attendanceId: created._id,
          expectedVersion: 0,
          setFields: { remarks: 'Stale write' },
          actorId: userId,
        }),
      (err) => err.statusCode === 409
    );
  });

  it('enforces resolutionLock ownership, monotonic fencingToken, renewal, expiry takeover, and release', async () => {
    const artisanId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const clusterId = new mongoose.Types.ObjectId();
    const correctionId1 = new mongoose.Types.ObjectId();
    const correctionId2 = new mongoose.Types.ObjectId();

    const doc = await createGuardedAttendance({
      artisan: artisanId,
      user: userId,
      cluster: clusterId,
      attendanceDate: '2026-12-04',
      shiftPolicySnapshot: DEFAULT_SHIFT_POLICY,
      checkInTime: new Date('2026-12-04T03:30:00Z'),
      status: 'CHECKED_IN',
      approvalStatus: 'CORRECTION_REQUESTED',
      createdBy: userId,
      updatedBy: userId,
    });

    const t0 = new Date('2026-12-04T10:00:00Z');
    const lock1 = await acquireResolutionLock({
      attendanceId: doc._id,
      expectedVersion: 0,
      correctionId: correctionId1,
      operationId: 'op-1',
      leaseMs: 30000,
      now: t0,
    });
    assert.equal(lock1.fencingToken, 1);

    // Guarded update blocked while lock is held
    await assert.rejects(
      () =>
        updateGuardedAttendance({
          attendanceId: doc._id,
          expectedVersion: 0,
          setFields: { remarks: 'Blocked while locked' },
          actorId: userId,
          now: new Date(t0.getTime() + 5000),
        }),
      (err) => err.statusCode === 409 && /locked/i.test(err.message)
    );

    // Renewal succeeds before expiry
    const renewed = await renewResolutionLock({
      attendanceId: doc._id,
      operationId: 'op-1',
      fencingToken: 1,
      leaseMs: 30000,
      now: new Date(t0.getTime() + 10000),
    });
    assert.equal(renewed.resolutionLock.fencingToken, 1);

    // After lease expires, a second operation takes over with fencingToken = 2
    const tExpired = new Date(t0.getTime() + 45000);
    const lock2 = await acquireResolutionLock({
      attendanceId: doc._id,
      expectedVersion: 0,
      correctionId: correctionId2,
      operationId: 'op-2',
      leaseMs: 30000,
      now: tExpired,
    });
    assert.equal(lock2.fencingToken, 2);

    // Stale owner (op-1, token 1) cannot renew or release
    await assert.rejects(
      () =>
        renewResolutionLock({
          attendanceId: doc._id,
          operationId: 'op-1',
          fencingToken: 1,
          now: tExpired,
        }),
      (err) => err.statusCode === 409
    );
    const staleRelease = await releaseResolutionLock({
      attendanceId: doc._id,
      operationId: 'op-1',
      fencingToken: 1,
    });
    assert.equal(staleRelease, null);

    // Current owner (op-2, token 2) releases cleanly, unblocking guarded updates
    const released = await releaseResolutionLock({
      attendanceId: doc._id,
      operationId: 'op-2',
      fencingToken: 2,
    });
    assert.equal(released.resolutionLock, null);

    const afterRelease = await updateGuardedAttendance({
      attendanceId: doc._id,
      expectedVersion: 0,
      setFields: { remarks: 'Allowed after release' },
      actorId: userId,
      now: tExpired,
    });
    assert.equal(afterRelease.remarks, 'Allowed after release');
  });

  it('static guard: no direct ArtisanAttendance writes exist in src/ outside attendanceMutation.service.js', async () => {
    const srcDir = path.resolve(process.cwd(), 'src');
    const files = await collectJsFiles(srcDir);
    const forbiddenPattern =
      /ArtisanAttendance\.(create|findOneAndUpdate|updateOne|updateMany|bulkWrite|collection\.)/;

    const violations = [];
    for (const file of files) {
      if (file.endsWith('attendanceMutation.service.js')) continue;
      const content = await fs.readFile(file, 'utf8');
      if (forbiddenPattern.test(content)) {
        violations.push(path.relative(srcDir, file));
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Direct ArtisanAttendance writes found outside attendanceMutation.service.js: ${violations.join(', ')}`
    );
  });
});
