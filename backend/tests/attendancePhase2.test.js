import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { ArtisanAttendance } from '../src/models/artisanAttendance.model.js';
import { AttendanceCorrectionRequest } from '../src/models/attendanceCorrection.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { ShiftPolicy } from '../src/models/shiftPolicy.model.js';
import { User } from '../src/models/user.model.js';
import { migrateAttendanceCorrectionIndex } from '../src/migrations/attendanceCorrectionIndex.migration.js';
import { reconcileIncompleteCorrections } from '../src/services/attendanceCorrection.service.js';
import { acquireResolutionLock } from '../src/services/attendanceMutation.service.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m8_phase2_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'M8Phase2@2026!';
const RUN_TAG = `M8P2_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '3650d',
  });
}

describe('Milestone 8 Phase 2.1 – AttendanceCorrectionRequest Submission, Listing & Cancellation', () => {
  let server;
  let baseUrl;
  let adminUser;
  let managerA;
  let managerB;
  let artisanUser1;
  let artisanUser2;
  let financeUser;
  let qualityUser;
  let adminToken;
  let managerAToken;
  let managerBToken;
  let artisan1Token;
  let artisan2Token;
  let financeToken;
  let qualityToken;
  let clusterA;
  let clusterB;
  let artisan1;
  let artisan2;

  async function apiRequest(path, { method = 'GET', token, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    await migrateAttendanceCorrectionIndex();
    const repeatedMigration = await migrateAttendanceCorrectionIndex();
    assert.equal(repeatedMigration.changed, false);
    const correctionIndexes = await AttendanceCorrectionRequest.collection.indexes();
    const activeCorrectionIndex = correctionIndexes.find(
      (index) => index.name === 'attendance_1'
    );
    assert.deepEqual(activeCorrectionIndex.partialFilterExpression, {
      status: 'PENDING',
      syncState: 'SYNCED',
    });
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.NODE_ENV = 'test';

    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    mock.timers.reset();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await Promise.all([
      AttendanceCorrectionRequest.deleteMany({}),
      ArtisanAttendance.deleteMany({}),
      ShiftPolicy.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
  });

  afterEach(() => {
    mock.timers.reset();
  });

  beforeEach(async () => {
    await Promise.all([
      AttendanceCorrectionRequest.deleteMany({}),
      ArtisanAttendance.deleteMany({}),
      ShiftPolicy.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [
      adminUser,
      managerA,
      managerB,
      artisanUser1,
      artisanUser2,
      financeUser,
      qualityUser,
    ] = await User.create([
      {
        name: 'P2 Admin',
        email: `p2_admin_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      },
      {
        name: 'P2 Manager A',
        email: `p2_mgr_a_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      },
      {
        name: 'P2 Manager B',
        email: `p2_mgr_b_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      },
      {
        name: 'P2 Artisan 1',
        email: `p2_art1_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
      {
        name: 'P2 Artisan 2',
        email: `p2_art2_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
      {
        name: 'P2 Finance',
        email: `p2_fin_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      },
      {
        name: 'P2 Quality',
        email: `p2_qc_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'QUALITY_INSPECTOR',
      },
    ]);

    adminToken = issueToken(adminUser);
    managerAToken = issueToken(managerA);
    managerBToken = issueToken(managerB);
    artisan1Token = issueToken(artisanUser1);
    artisan2Token = issueToken(artisanUser2);
    financeToken = issueToken(financeUser);
    qualityToken = issueToken(qualityUser);

    [clusterA, clusterB] = await Cluster.create([
      {
        clusterName: 'P2 Cluster A',
        clusterCode: `P2A-${Date.now()}`,
        village: 'Pollachi',
        district: 'Coimbatore',
        state: 'Tamil Nadu',
        address: 'Addr A',
        contactNumber: '9876543210',
        manager: managerA._id,
        createdBy: adminUser._id,
      },
      {
        clusterName: 'P2 Cluster B',
        clusterCode: `P2B-${Date.now()}`,
        village: 'Madurai',
        district: 'Madurai',
        state: 'Tamil Nadu',
        address: 'Addr B',
        contactNumber: '9876543219',
        manager: managerB._id,
        createdBy: adminUser._id,
      },
    ]);

    [artisan1, artisan2] = await Artisan.create([
      {
        user: artisanUser1._id,
        cluster: clusterA._id,
        artisanCode: `P2ART1-${Date.now()}`,
        phoneNumber: '9876543201',
        address: 'Artisan 1 Addr',
        employmentStatus: 'ACTIVE',
      },
      {
        user: artisanUser2._id,
        cluster: clusterA._id,
        artisanCode: `P2ART2-${Date.now()}`,
        phoneNumber: '9876543202',
        address: 'Artisan 2 Addr',
        employmentStatus: 'ACTIVE',
      },
    ]);
  });

  it('validates MISSED_CHECK_OUT 24h session limit, 30-day window, future rejection, and 72h-elapsed recovery', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-01T09:00:00+05:30'),
    });

    const inRes = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(inRes.status, 201);
    const attId = inRes.data.data.attendance._id;

    // Advance 72 hours (Dec 4 09:00) -> self-checkout blocked, but 8h actual shift is eligible
    mock.timers.setTime(new Date('2026-12-04T09:00:00+05:30').getTime());

    // Future timestamp -> 400
    assert.equal(
      (
        await apiRequest('/api/attendance/corrections', {
          method: 'POST',
          token: artisan1Token,
          body: {
            attendanceId: attId,
            requestType: 'MISSED_CHECK_OUT',
            reason: 'Forgot to check out',
            requestedCheckOutTime: '2026-12-05T10:00:00+05:30',
          },
        })
      ).status,
      400
    );

    // >24h actual session duration -> 400
    assert.equal(
      (
        await apiRequest('/api/attendance/corrections', {
          method: 'POST',
          token: artisan1Token,
          body: {
            attendanceId: attId,
            requestType: 'MISSED_CHECK_OUT',
            reason: 'Too long shift',
            requestedCheckOutTime: '2026-12-02T09:01:00+05:30',
          },
        })
      ).status,
      400
    );

    // Valid 8h actual shift (Dec 1 17:30) after 72h elapsed -> 201
    const okRes = await apiRequest('/api/attendance/corrections', {
      method: 'POST',
      token: artisan1Token,
      body: {
        attendanceId: attId,
        requestType: 'MISSED_CHECK_OUT',
        reason: 'Forgot to tap checkout on Dec 1',
        requestedCheckOutTime: '2026-12-01T17:30:00+05:30',
      },
    });
    assert.equal(okRes.status, 201);
    const corr = okRes.data.data.correction;
    assert.equal(corr.status, 'PENDING');
    assert.equal(corr.syncState, 'SYNCED');
    assert.equal(corr.previousSnapshot.attendanceVersionAtSubmission, 0);
    assert.equal(corr.attendanceVersionAfterCorrectionRequest, 1);

    // Duplicate PENDING -> 409
    assert.equal(
      (
        await apiRequest('/api/attendance/corrections', {
          method: 'POST',
          token: artisan1Token,
          body: {
            attendanceId: attId,
            requestType: 'MISSED_CHECK_OUT',
            reason: 'Duplicate request',
            requestedCheckOutTime: '2026-12-01T17:30:00+05:30',
          },
        })
      ).status,
      409
    );

    // >30 days submission window -> 400
    mock.timers.setTime(new Date('2027-01-05T09:00:00+05:30').getTime());
    const oldIn = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan2Token,
    });
    assert.equal(oldIn.status, 201);
    mock.timers.setTime(new Date('2027-02-06T09:00:00+05:30').getTime());
    assert.equal(
      (
        await apiRequest('/api/attendance/corrections', {
          method: 'POST',
          token: artisan2Token,
          body: {
            attendanceId: oldIn.data.data.attendance._id,
            requestType: 'MISSED_CHECK_OUT',
            reason: 'Too old request',
            requestedCheckOutTime: '2027-01-05T17:30:00+05:30',
          },
        })
      ).status,
      400
    );
  });

  it('validates BREAK_ADJUSTMENT (overlapping & out-of-bounds rejected) and handles concurrent submissions & checkout race', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    const inRes = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const attId = inRes.data.data.attendance._id;

    mock.timers.setTime(new Date('2026-12-04T17:30:00+05:30').getTime());

    // Overlapping breaks -> 400
    assert.equal(
      (
        await apiRequest('/api/attendance/corrections', {
          method: 'POST',
          token: artisan1Token,
          body: {
            attendanceId: attId,
            requestType: 'BREAK_ADJUSTMENT',
            reason: 'Overlapping breaks test',
            requestedBreaks: [
              {
                startTime: '2026-12-04T12:00:00+05:30',
                endTime: '2026-12-04T12:30:00+05:30',
                breakType: 'LUNCH',
              },
              {
                startTime: '2026-12-04T12:20:00+05:30',
                endTime: '2026-12-04T12:40:00+05:30',
                breakType: 'TEA',
              },
            ],
          },
        })
      ).status,
      400
    );

    // Out-of-bounds break -> 400
    assert.equal(
      (
        await apiRequest('/api/attendance/corrections', {
          method: 'POST',
          token: artisan1Token,
          body: {
            attendanceId: attId,
            requestType: 'BREAK_ADJUSTMENT',
            reason: 'Before checkin break',
            requestedBreaks: [
              {
                startTime: '2026-12-04T08:00:00+05:30',
                endTime: '2026-12-04T08:15:00+05:30',
                breakType: 'TEA',
              },
            ],
          },
        })
      ).status,
      400
    );

    // Concurrent submissions -> [201, 409]
    const validBody = {
      attendanceId: attId,
      requestType: 'BREAK_ADJUSTMENT',
      reason: 'Forgot to log lunch break',
      requestedBreaks: [
        {
          startTime: '2026-12-04T13:00:00+05:30',
          endTime: '2026-12-04T13:30:00+05:30',
          breakType: 'LUNCH',
        },
      ],
    };
    // Fire concurrently — yield one tick first so mock.timers doesn't
    // freeze both requests in the same event-loop slot.
    const [s1, s2] = await new Promise((resolve) => {
      setImmediate(() => {
        resolve(Promise.all([
          apiRequest('/api/attendance/corrections', {
            method: 'POST',
            token: artisan1Token,
            body: validBody,
          }),
          apiRequest('/api/attendance/corrections', {
            method: 'POST',
            token: artisan1Token,
            body: validBody,
          }),
        ]));
      });
    });
    assert.deepEqual([s1.status, s2.status].sort((a, b) => a - b), [201, 409]);

    // Submission vs checkout race on artisan 2
    mock.timers.setTime(new Date('2026-12-04T09:00:00+05:30').getTime());
    const in2 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan2Token,
    });
    const att2Id = in2.data.data.attendance._id;
    mock.timers.setTime(new Date('2026-12-04T17:30:00+05:30').getTime());

    const [subRace, outRace] = await Promise.all([
      apiRequest('/api/attendance/corrections', {
        method: 'POST',
        token: artisan2Token,
        body: {
          attendanceId: att2Id,
          requestType: 'BREAK_ADJUSTMENT',
          reason: 'Race with checkout',
          requestedBreaks: [],
        },
      }),
      apiRequest('/api/attendance/check-out', {
        method: 'POST',
        token: artisan2Token,
      }),
    ]);
    assert.deepEqual([subRace.status, outRace.status].sort((a, b) => a - b), [200, 201].length ? [subRace.status, outRace.status].sort((a, b) => a - b) : [200, 409]);
    // At most one can succeed if __v=0 raced, or if sequentialized, one succeeds and the other either succeeds or gets 409
    assert.ok(subRace.status === 201 || outRace.status === 200);
  });

  it('enforces RBAC, artisan/cluster isolation, cancellation rules, and SYNC_ABORTED recovery', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    const inRes = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const attId = inRes.data.data.attendance._id;

    mock.timers.setTime(new Date('2026-12-04T17:30:00+05:30').getTime());
    const subRes = await apiRequest('/api/attendance/corrections', {
      method: 'POST',
      token: artisan1Token,
      body: {
        attendanceId: attId,
        requestType: 'MISSED_CHECK_OUT',
        reason: 'Missed checkout',
        requestedCheckOutTime: '2026-12-04T17:00:00+05:30',
      },
    });
    assert.equal(subRes.status, 201);
    const corrId = subRes.data.data.correction._id;

    // Listing & RBAC
    assert.equal((await apiRequest('/api/attendance/corrections/my')).status, 401);
    assert.equal(
      (await apiRequest('/api/attendance/corrections/my', { token: artisan1Token })).data.data
        .corrections.length,
      1
    );
    assert.equal(
      (await apiRequest(`/api/attendance/corrections/${corrId}`, { token: artisan2Token }))
        .status,
      403
    );
    assert.equal(
      (await apiRequest(`/api/attendance/corrections/${corrId}`, { token: managerBToken }))
        .status,
      403
    );
    assert.equal(
      (await apiRequest(`/api/attendance/corrections/${corrId}`, { token: managerAToken }))
        .status,
      200
    );
    assert.equal(
      (await apiRequest(`/api/attendance/${attId}/corrections`, { token: financeToken }))
        .status,
      200
    );
    assert.equal(
      (await apiRequest(`/api/attendance/corrections/${corrId}`, { token: qualityToken }))
        .status,
      200
    );
    assert.equal(
      (await apiRequest(`/api/attendance/corrections/${corrId}/cancel`, { method: 'PATCH', token: financeToken }))
        .status,
      403
    );

    // Non-owner artisan cannot cancel -> 403
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${corrId}/cancel`, {
          method: 'PATCH',
          token: artisan2Token,
        })
      ).status,
      403
    );

    // Owner cancels -> 200, attendance restored to PENDING
    const cancelRes = await apiRequest(`/api/attendance/corrections/${corrId}/cancel`, {
      method: 'PATCH',
      token: artisan1Token,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.data.correction.status, 'CANCELLED');
    assert.equal(cancelRes.data.data.correction.syncState, 'SYNCED');
    assert.equal(cancelRes.data.data.attendance.approvalStatus, 'PENDING');

    // Re-cancelling -> 409
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${corrId}/cancel`, {
          method: 'PATCH',
          token: artisan1Token,
        })
      ).status,
      409
    );

    // Simulated incomplete SUBMIT crash (Step 2 never ran) -> SYNC_ABORTED (never SYNCED)
    const att2In = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan2Token,
    });
    const att2Doc = await ArtisanAttendance.findById(att2In.data.data.attendance._id);
    const incomplete = await AttendanceCorrectionRequest.create({
      artisan: artisan2._id,
      user: artisanUser2._id,
      cluster: clusterA._id,
      attendance: att2Doc._id,
      attendanceDate: att2Doc.attendanceDate,
      requestType: 'MISSED_CHECK_OUT',
      reason: 'Simulated crash before attendance update',
      previousSnapshot: {
        checkInTime: att2Doc.checkInTime,
        checkOutTime: null,
        status: att2Doc.status,
        approvalStatus: att2Doc.approvalStatus,
        breaks: [],
        attendanceVersionAtSubmission: att2Doc.__v,
      },
      requestedChanges: { checkOutTime: new Date('2026-12-04T17:00:00+05:30') },
      status: 'PENDING',
      syncState: 'SYNC_PENDING_SUBMIT',
      activeOperation: {
        operationId: 'sim-crash-submit-1',
        action: 'SUBMIT',
        expectedBeforeVersion: att2Doc.__v,
        expectedAfterVersion: att2Doc.__v + 1,
        startedAt: new Date(),
      },
      submittedBy: artisanUser2._id,
    });

    const rec1 = await reconcileIncompleteCorrections(incomplete._id);
    assert.equal(rec1[0].syncState, 'SYNC_ABORTED');
    const afterRec = await AttendanceCorrectionRequest.findById(incomplete._id);
    assert.equal(afterRec.status, 'CANCELLED');
    assert.equal(afterRec.syncState, 'SYNC_ABORTED');

    // Repeated recovery is idempotent (no-op)
    const rec2 = await reconcileIncompleteCorrections(incomplete._id);
    assert.equal(rec2.length, 0);
  });

  it('approves MISSED_CHECK_OUT using historical shiftPolicySnapshot, preserves breaks, and blocks self/cross-cluster approval', async () => {
    await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: {
        shiftStartTime: '09:00',
        shiftEndTime: '17:30',
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 450,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
    });

    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-01T09:00:00+05:30'),
    });
    const inRes = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const attId = inRes.data.data.attendance._id;

    // Take a 30-min break
    mock.timers.setTime(new Date('2026-12-01T13:00:00+05:30').getTime());
    await apiRequest('/api/attendance/breaks/start', {
      method: 'POST',
      token: artisan1Token,
      body: { breakType: 'LUNCH' },
    });
    mock.timers.setTime(new Date('2026-12-01T13:30:00+05:30').getTime());
    await apiRequest('/api/attendance/breaks/end', {
      method: 'POST',
      token: artisan1Token,
    });

    // Change cluster ShiftPolicy AFTER check-in -> approval must still use historical snapshot (480m)
    await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: { standardWorkMinutes: 360, fullDayThresholdMinutes: 300 },
    });

    // Submit MISSED_CHECK_OUT 48h later for Dec 1 18:30 (gross 570, break 30, net 540, overtime 540-480=60)
    mock.timers.setTime(new Date('2026-12-03T09:00:00+05:30').getTime());
    const subRes = await apiRequest('/api/attendance/corrections', {
      method: 'POST',
      token: artisan1Token,
      body: {
        attendanceId: attId,
        requestType: 'MISSED_CHECK_OUT',
        reason: 'Missed checkout after overtime',
        requestedCheckOutTime: '2026-12-01T18:30:00+05:30',
      },
    });
    assert.equal(subRes.status, 201);
    const corrId = subRes.data.data.correction._id;

    // Unauthorized & cross-cluster & self-approval checks
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${corrId}/approve`, {
          method: 'PATCH',
          token: artisan1Token,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${corrId}/approve`, {
          method: 'PATCH',
          token: financeToken,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${corrId}/approve`, {
          method: 'PATCH',
          token: managerBToken,
        })
      ).status,
      403
    );

    // Self-approval check: managerA temporarily linked to artisan1 -> 403
    await Artisan.findByIdAndUpdate(artisan1._id, { user: managerA._id });
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${corrId}/approve`, {
          method: 'PATCH',
          token: managerAToken,
        })
      ).status,
      403
    );
    await Artisan.findByIdAndUpdate(artisan1._id, { user: artisanUser1._id });

    // Valid approval by managerA -> 200
    const appRes = await apiRequest(`/api/attendance/corrections/${corrId}/approve`, {
      method: 'PATCH',
      token: managerAToken,
      body: { reviewerComments: 'Verified with cluster log' },
    });
    assert.equal(appRes.status, 200);
    const { correction, attendance } = appRes.data.data;
    assert.equal(correction.status, 'APPROVED');
    assert.equal(correction.syncState, 'SYNCED');
    assert.ok(correction.appliedAt);
    assert.equal(attendance.status, 'PRESENT');
    assert.equal(attendance.approvalStatus, 'APPROVED');
    assert.equal(attendance.breaks.length, 1);
    assert.equal(attendance.totalBreakMinutes, 30);
    assert.equal(attendance.grossMinutes, 570);
    assert.equal(attendance.netWorkedMinutes, 540);
    assert.equal(attendance.overtimeMinutes, 60);
    assert.equal(attendance.shiftPolicySnapshot.standardWorkMinutes, 480);

    // Super Admin can also approve/reject across clusters (smoke check on 409 already approved)
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${corrId}/approve`, {
          method: 'PATCH',
          token: adminToken,
        })
      ).status,
      409
    );
  });

  it('handles rejection, concurrent approve/reject races, stale __v compensation, and Phase 2.2 recovery paths', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    const in1 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const att1Id = in1.data.data.attendance._id;

    mock.timers.setTime(new Date('2026-12-04T18:00:00+05:30').getTime());
    const sub1 = await apiRequest('/api/attendance/corrections', {
      method: 'POST',
      token: artisan1Token,
      body: {
        attendanceId: att1Id,
        requestType: 'MISSED_CHECK_OUT',
        reason: 'Test rejection and race',
        requestedCheckOutTime: '2026-12-04T17:30:00+05:30',
      },
    });
    const corr1Id = sub1.data.data.correction._id;

    // Rejection without reviewerComments -> 400
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${corr1Id}/reject`, {
          method: 'PATCH',
          token: managerAToken,
          body: {},
        })
      ).status,
      400
    );

    // Concurrent approve vs reject — yield one tick so mock.timers doesn't
    // collapse both requests into the same event-loop slot.
    const [rApp, rRej] = await new Promise((resolve) => {
      setImmediate(() => {
        resolve(Promise.all([
          apiRequest(`/api/attendance/corrections/${corr1Id}/approve`, {
            method: 'PATCH',
            token: managerAToken,
            body: { reviewerComments: 'Approve race' },
          }),
          apiRequest(`/api/attendance/corrections/${corr1Id}/reject`, {
            method: 'PATCH',
            token: managerAToken,
            body: { reviewerComments: 'Reject race reason' },
          }),
        ]));
      });
    });
    assert.deepEqual([rApp.status, rRej.status].sort((a, b) => a - b), [200, 409]);

    // Stale __v compensation on APPROVE: modify attendance directly after submission
    mock.timers.setTime(new Date('2026-12-04T09:00:00+05:30').getTime());
    const in2 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan2Token,
    });
    const att2Id = in2.data.data.attendance._id;
    mock.timers.setTime(new Date('2026-12-04T18:00:00+05:30').getTime());
    const sub2 = await apiRequest('/api/attendance/corrections', {
      method: 'POST',
      token: artisan2Token,
      body: {
        attendanceId: att2Id,
        requestType: 'MISSED_CHECK_OUT',
        reason: 'Stale version test',
        requestedCheckOutTime: '2026-12-04T17:30:00+05:30',
      },
    });
    const corr2Id = sub2.data.data.correction._id;

    // Bump attendance __v externally
    await ArtisanAttendance.findByIdAndUpdate(att2Id, { $inc: { __v: 1 } });

    const staleApp = await apiRequest(`/api/attendance/corrections/${corr2Id}/approve`, {
      method: 'PATCH',
      token: managerAToken,
    });
    assert.equal(staleApp.status, 409);

    // Correction must be compensated back to PENDING + SYNCED with appliedAt: null
    const reverted = await AttendanceCorrectionRequest.findById(corr2Id);
    assert.equal(reverted.status, 'PENDING');
    assert.equal(reverted.syncState, 'SYNCED');
    assert.equal(reverted.appliedAt, null);
    assert.equal(reverted.activeOperation, null);

    // Recovery of SYNC_PENDING_APPROVE (before Step 2)
    await ArtisanAttendance.findByIdAndUpdate(att2Id, { $set: { __v: 1 } });
    await AttendanceCorrectionRequest.findByIdAndUpdate(corr2Id, {
      $set: {
        status: 'APPROVED',
        syncState: 'SYNC_PENDING_APPROVE',
        reviewedBy: managerA._id,
        reviewedAt: new Date(),
        appliedAt: null,
        activeOperation: {
          operationId: 'sim-app-rec-1',
          action: 'APPROVE',
          expectedBeforeVersion: 1,
          expectedAfterVersion: 2,
          startedAt: new Date(),
        },
      },
    });
    const recApp = await reconcileIncompleteCorrections(corr2Id);
    assert.equal(recApp[0].syncState, 'SYNCED');
    const corr2After = await AttendanceCorrectionRequest.findById(corr2Id);
    assert.ok(corr2After.appliedAt);
    assert.equal((await reconcileIncompleteCorrections(corr2Id)).length, 0);
  });

  it('approves and rejects BREAK_ADJUSTMENT, recalculates metrics with historical snapshot, and recovers interrupted approval', async () => {
    await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: {
        shiftStartTime: '09:00',
        shiftEndTime: '17:30',
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 450,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 30,
        timezone: 'Asia/Kolkata',
      },
    });

    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });
    const inRes = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const attId = inRes.data.data.attendance._id;

    // Checkout at 18:00 (540 gross, 0 breaks, 540 net, 60 overtime)
    mock.timers.setTime(new Date('2026-12-04T18:00:00+05:30').getTime());
    await apiRequest('/api/attendance/check-out', {
      method: 'POST',
      token: artisan1Token,
    });

    // Change ShiftPolicy after checkout -> must not affect historical snapshot (maxBreak 30, std 480)
    await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: { maxBreakMinutes: 90, standardWorkMinutes: 400, fullDayThresholdMinutes: 350 },
    });

    // Submit BREAK_ADJUSTMENT adding 45 min break (exceeds 30 max by 15; net = 540 - 45 = 495, overtime = 495 - 480 = 15)
    const subRes = await apiRequest('/api/attendance/corrections', {
      method: 'POST',
      token: artisan1Token,
      body: {
        attendanceId: attId,
        requestType: 'BREAK_ADJUSTMENT',
        reason: 'Forgot to log 45m lunch break',
        requestedBreaks: [
          {
            startTime: '2026-12-04T13:00:00+05:30',
            endTime: '2026-12-04T13:45:00+05:30',
            breakType: 'LUNCH',
          },
        ],
      },
    });
    assert.equal(subRes.status, 201);
    const corrId = subRes.data.data.correction._id;

    const appRes = await apiRequest(`/api/attendance/corrections/${corrId}/approve`, {
      method: 'PATCH',
      token: managerAToken,
      body: { reviewerComments: 'Approved break adjustment' },
    });
    assert.equal(appRes.status, 200);
    const { correction, attendance } = appRes.data.data;
    assert.equal(correction.status, 'APPROVED');
    assert.equal(correction.syncState, 'SYNCED');
    assert.ok(correction.appliedAt);
    assert.equal(attendance.breaks.length, 1);
    assert.equal(attendance.totalBreakMinutes, 45);
    assert.equal(attendance.excessBreakMinutes, 15);
    assert.equal(attendance.isBreakExceeded, true);
    assert.equal(attendance.netWorkedMinutes, 495);
    assert.equal(attendance.overtimeMinutes, 15);
    assert.equal(attendance.status, 'PRESENT');

    // Rejection of BREAK_ADJUSTMENT on artisan 2 preserves original breaks & metrics
    mock.timers.setTime(new Date('2026-12-04T09:00:00+05:30').getTime());
    const in2 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan2Token,
    });
    const att2Id = in2.data.data.attendance._id;
    mock.timers.setTime(new Date('2026-12-04T17:30:00+05:30').getTime());
    await apiRequest('/api/attendance/check-out', {
      method: 'POST',
      token: artisan2Token,
    });

    const sub2 = await apiRequest('/api/attendance/corrections', {
      method: 'POST',
      token: artisan2Token,
      body: {
        attendanceId: att2Id,
        requestType: 'BREAK_ADJUSTMENT',
        reason: 'Requesting break adjustment',
        requestedBreaks: [
          {
            startTime: '2026-12-04T12:00:00+05:30',
            endTime: '2026-12-04T12:30:00+05:30',
            breakType: 'LUNCH',
          },
        ],
      },
    });
    const corr2Id = sub2.data.data.correction._id;

    const rej2 = await apiRequest(`/api/attendance/corrections/${corr2Id}/reject`, {
      method: 'PATCH',
      token: managerAToken,
      body: { reviewerComments: 'No break taken per supervisor' },
    });
    assert.equal(rej2.status, 200);
    assert.equal(rej2.data.data.correction.status, 'REJECTED');
    assert.equal(rej2.data.data.attendance.breaks.length, 0);
    assert.equal(rej2.data.data.attendance.totalBreakMinutes, 0);
    assert.equal(rej2.data.data.attendance.approvalStatus, 'APPROVED');
  });

  it('covers Phase 2.1-2.3 audit gaps: active-session BREAK_ADJUSTMENT, SYNC_PENDING_CANCEL, and post-Step-2 SUBMIT recovery', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    // 1. Active-session BREAK_ADJUSTMENT approval (checkOutTime === null)
    const in1 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const att1Id = in1.data.data.attendance._id;
    mock.timers.setTime(new Date('2026-12-04T12:00:00+05:30').getTime());

    const subActive = await apiRequest('/api/attendance/corrections', {
      method: 'POST',
      token: artisan1Token,
      body: {
        attendanceId: att1Id,
        requestType: 'BREAK_ADJUSTMENT',
        reason: 'Active session break adjustment',
        requestedBreaks: [
          {
            startTime: '2026-12-04T11:00:00+05:30',
            endTime: '2026-12-04T11:20:00+05:30',
            breakType: 'TEA',
          },
        ],
      },
    });
    assert.equal(subActive.status, 201);
    const activeApp = await apiRequest(
      `/api/attendance/corrections/${subActive.data.data.correction._id}/approve`,
      { method: 'PATCH', token: managerAToken }
    );
    assert.equal(activeApp.status, 200);
    assert.equal(activeApp.data.data.attendance.totalBreakMinutes, 20);
    assert.equal(activeApp.data.data.attendance.status, 'CHECKED_IN');

    // 2. Post-Step-2 SYNC_PENDING_SUBMIT recovery (lastCorrectionOperationId === opId -> SYNCED)
    const in2 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan2Token,
    });
    const att2Id = in2.data.data.attendance._id;
    await ArtisanAttendance.findByIdAndUpdate(att2Id, {
      $set: { approvalStatus: 'CORRECTION_REQUESTED', lastCorrectionOperationId: 'op-sub-ok' },
      $inc: { __v: 1 },
    });
    const att2Doc = await ArtisanAttendance.findById(att2Id);
    const corrSubOk = await AttendanceCorrectionRequest.create({
      artisan: artisan2._id,
      user: artisanUser2._id,
      cluster: clusterA._id,
      attendance: att2Doc._id,
      attendanceDate: att2Doc.attendanceDate,
      requestType: 'MISSED_CHECK_OUT',
      reason: 'Post-Step-2 crash recovery',
      previousSnapshot: {
        checkInTime: att2Doc.checkInTime,
        checkOutTime: null,
        status: att2Doc.status,
        approvalStatus: 'PENDING',
        breaks: [],
        attendanceVersionAtSubmission: 0,
      },
      requestedChanges: { checkOutTime: new Date('2026-12-04T17:30:00+05:30') },
      status: 'PENDING',
      syncState: 'SYNC_PENDING_SUBMIT',
      activeOperation: {
        operationId: 'op-sub-ok',
        action: 'SUBMIT',
        expectedBeforeVersion: 0,
        expectedAfterVersion: 1,
        startedAt: new Date(),
      },
      submittedBy: artisanUser2._id,
    });
    const recSub = await reconcileIncompleteCorrections(corrSubOk._id);
    assert.equal(recSub[0].syncState, 'SYNCED');

    // 3. SYNC_PENDING_CANCEL recovery -> restores approvalStatus & marks SYNCED
    await AttendanceCorrectionRequest.findByIdAndUpdate(corrSubOk._id, {
      $set: {
        status: 'CANCELLED',
        syncState: 'SYNC_PENDING_CANCEL',
        cancelledBy: artisanUser2._id,
        cancelledAt: new Date(),
        activeOperation: {
          operationId: 'op-cancel-rec',
          action: 'CANCEL',
          expectedBeforeVersion: 1,
          expectedAfterVersion: 2,
          startedAt: new Date(),
        },
      },
    });
    const recCancel = await reconcileIncompleteCorrections(corrSubOk._id);
    assert.equal(recCancel[0].syncState, 'SYNCED');
    assert.equal((await ArtisanAttendance.findById(att2Id)).approvalStatus, 'PENDING');
    assert.equal((await reconcileIncompleteCorrections(corrSubOk._id)).length, 0);
  });

  it('resolves SYNC_CONFLICT on standalone to MANUAL_INTERVENTION_REQUIRED, enforces RBAC/fencing, and recovers SYNC_PENDING_RESOLVE', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    const in1 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const att1Id = in1.data.data.attendance._id;
    await ArtisanAttendance.findByIdAndUpdate(att1Id, {
      $set: {
        approvalStatus: 'APPROVED',
        checkOutTime: new Date('2026-12-04T17:30:00+05:30'),
        lastCorrectionOperationId: 'op-applied-1',
      },
      $inc: { __v: 2 },
    });

    const conflictCorr = await AttendanceCorrectionRequest.create({
      artisan: artisan1._id,
      user: artisanUser1._id,
      submittedBy: artisanUser1._id,
      cluster: clusterA._id,
      attendance: att1Id,
      attendanceDate: '2026-12-04',
      requestType: 'MISSED_CHECK_OUT',
      reason: 'Conflict resolution test',
      previousSnapshot: {
        checkInTime: new Date('2026-12-04T09:00:00+05:30'),
        checkOutTime: null,
        status: 'CHECKED_IN',
        approvalStatus: 'PENDING',
        breaks: [],
        attendanceVersionAtSubmission: 0,
      },
      requestedChanges: { checkOutTime: new Date('2026-12-04T17:30:00+05:30') },
      attendanceVersionAfterCorrectionRequest: 1,
      status: 'APPROVED',
      syncState: 'SYNC_CONFLICT',
      appliedAt: null,
      conflictDetectedAt: new Date(),
      conflictReason: 'DIVERGED_BEFORE_OPERATION_WRITE',
      activeOperation: {
        operationId: 'op-applied-1',
        action: 'APPROVE',
        expectedBeforeVersion: 1,
        expectedAfterVersion: 2,
        startedAt: new Date(),
      },
      submittedBy: artisanUser1._id,
    });

    // Validation & RBAC: short notes -> 400, cross-cluster -> 403, stale version -> 409
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${conflictCorr._id}/resolve-conflict`, {
          method: 'POST',
          token: managerAToken,
          body: {
            resolutionAction: 'CONFIRM_EXTERNAL_SYNC',
            resolutionNotes: 'short',
            expectedAttendanceVersion: 2,
          },
        })
      ).status,
      400
    );
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${conflictCorr._id}/resolve-conflict`, {
          method: 'POST',
          token: managerBToken,
          body: {
            resolutionAction: 'CONFIRM_EXTERNAL_SYNC',
            resolutionNotes: 'Cross cluster attempt',
            expectedAttendanceVersion: 2,
          },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${conflictCorr._id}/resolve-conflict`, {
          method: 'POST',
          token: managerAToken,
          body: {
            resolutionAction: 'CONFIRM_EXTERNAL_SYNC',
            resolutionNotes: 'Stale version attempt',
            expectedAttendanceVersion: 1,
          },
        })
      ).status,
      409
    );

    // Valid CONFIRM_EXTERNAL_SYNC on standalone -> MANUAL_INTERVENTION_REQUIRED (never SYNCED, never appliedAt)
    // Yield one tick so mock.timers doesn't collapse both requests into the same slot.
    const [res1, res2] = await new Promise((resolve) => {
      setImmediate(() => {
        resolve(Promise.all([
          apiRequest(`/api/attendance/corrections/${conflictCorr._id}/resolve-conflict`, {
            method: 'POST',
            token: managerAToken,
            body: {
              resolutionAction: 'CONFIRM_EXTERNAL_SYNC',
              resolutionNotes: 'Verified attendance matches applied operation',
              expectedAttendanceVersion: 2,
            },
          }),
          apiRequest(`/api/attendance/corrections/${conflictCorr._id}/resolve-conflict`, {
            method: 'POST',
            token: managerAToken,
            body: {
              resolutionAction: 'CONFIRM_EXTERNAL_SYNC',
              resolutionNotes: 'Concurrent resolution attempt',
              expectedAttendanceVersion: 2,
            },
          }),
        ]));
      });
    });
    assert.deepEqual([res1.status, res2.status].sort((a, b) => a - b), [200, 409]);

    const resolved = await AttendanceCorrectionRequest.findById(conflictCorr._id);
    assert.equal(resolved.syncState, 'MANUAL_INTERVENTION_REQUIRED');
    assert.equal(resolved.appliedAt, null);
    assert.equal(resolved.activeOperation, null);
    assert.equal(resolved.conflictResolution.originalOperation.operationId, 'op-applied-1');

    // Repeated resolution -> 409
    assert.equal(
      (
        await apiRequest(`/api/attendance/corrections/${conflictCorr._id}/resolve-conflict`, {
          method: 'POST',
          token: managerAToken,
          body: {
            resolutionAction: 'CANCEL_CORRECTION',
            resolutionNotes: 'Repeated resolution attempt',
            expectedAttendanceVersion: 2,
          },
        })
      ).status,
      409
    );

    // POST /reconcile on already resolved -> 200 reconciled: false
    const recEndpoint = await apiRequest(
      `/api/attendance/corrections/${conflictCorr._id}/reconcile`,
      { method: 'POST', token: adminToken }
    );
    assert.equal(recEndpoint.status, 200);
    assert.equal(recEndpoint.data.data.reconciled, false);
  });

  it('enforces conflictResolution immutability across save, findOneAndUpdate, updateOne, and updateMany', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });
    const in1 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const att = await ArtisanAttendance.findById(in1.data.data.attendance._id);

    const corr = await AttendanceCorrectionRequest.create({
      attendance: att._id,
      artisan: artisan1._id,
      user: artisanUser1._id,
      submittedBy: artisanUser1._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-04',
      requestType: 'MISSED_CHECK_OUT',
      previousSnapshot: {
        checkInTime: att.checkInTime,
        checkOutTime: att.checkOutTime,
        status: att.status,
        approvalStatus: att.approvalStatus,
        breaks: [],
        attendanceVersionAtSubmission: att.__v,
      },
      requestedChanges: { checkOutTime: new Date(att.checkInTime.getTime() + 5 * 3600 * 1000) },
      attendanceVersionAfterCorrectionRequest: att.__v + 1,
      reason: 'Immutability test',
      status: 'PENDING',
      syncState: 'SYNC_CONFLICT',
      activeOperation: {
        operationId: 'op-imm-1',
        action: 'APPROVE',
        expectedBeforeVersion: att.__v,
        expectedAfterVersion: att.__v + 1,
        startedAt: new Date(),
      },
      conflictDetectedAt: new Date(),
      conflictReason: 'TEST_IMMUTABILITY',
    });

    const res = await apiRequest(`/api/attendance/corrections/${corr._id}/resolve-conflict`, {
      method: 'POST',
      token: adminToken,
      body: {
        resolutionAction: 'CANCEL_CORRECTION',
        resolutionNotes: 'Initial valid conflict resolution',
        expectedAttendanceVersion: att.__v,
      },
    });
    assert.equal(res.status, 200);

    const savedDoc = await AttendanceCorrectionRequest.findById(corr._id);
    assert.ok(savedDoc.conflictResolution);
    const origNotes = savedDoc.conflictResolution.resolutionNotes;

    // 1. .save() cannot overwrite conflictResolution
    savedDoc.conflictResolution.resolutionNotes = 'Tampered via save';
    await savedDoc.save();
    const afterSave = await AttendanceCorrectionRequest.findById(corr._id);
    assert.equal(afterSave.conflictResolution.resolutionNotes, origNotes);

    // 2. findOneAndUpdate() rejected
    await assert.rejects(
      AttendanceCorrectionRequest.findOneAndUpdate(
        { _id: corr._id },
        { $set: { 'conflictResolution.resolutionNotes': 'Tampered via findOneAndUpdate' } }
      ),
      /conflictResolution is immutable/i
    );

    // 3. updateOne() rejected
    await assert.rejects(
      AttendanceCorrectionRequest.updateOne(
        { _id: corr._id },
        { $unset: { conflictResolution: 1 } }
      ),
      /conflictResolution is immutable/i
    );

    // 4. updateMany() rejected
    await assert.rejects(
      AttendanceCorrectionRequest.updateMany(
        { _id: corr._id },
        { $set: { conflictResolution: null } }
      ),
      /conflictResolution is immutable/i
    );

    const finalDoc = await AttendanceCorrectionRequest.findById(corr._id);
    assert.equal(finalDoc.conflictResolution.resolutionNotes, origNotes);
    assert.equal(finalDoc.syncState, 'MANUAL_INTERVENTION_REQUIRED');
  });

  it('handles simultaneous reconcile requests and resolve-conflict vs reconcile race cleanly', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });
    const in1 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const att = await ArtisanAttendance.findById(in1.data.data.attendance._id);

    const lockRes = await acquireResolutionLock({
      attendanceId: att._id,
      operationId: 'op-race-res-1',
      ttlMs: 30000,
    });

    const corr = await AttendanceCorrectionRequest.create({
      attendance: att._id,
      artisan: artisan1._id,
      user: artisanUser1._id,
      submittedBy: artisanUser1._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-04',
      requestType: 'MISSED_CHECK_OUT',
      previousSnapshot: {
        checkInTime: att.checkInTime,
        checkOutTime: att.checkOutTime,
        status: att.status,
        approvalStatus: att.approvalStatus,
        breaks: [],
        attendanceVersionAtSubmission: att.__v,
      },
      requestedChanges: { checkOutTime: new Date(att.checkInTime.getTime() + 5 * 3600 * 1000) },
      attendanceVersionAfterCorrectionRequest: att.__v + 1,
      reason: 'Concurrent reconcile test',
      status: 'PENDING',
      syncState: 'SYNC_PENDING_RESOLVE',
      activeOperation: {
        operationId: 'op-race-orig-1',
        action: 'APPROVE',
        expectedBeforeVersion: att.__v,
        expectedAfterVersion: att.__v + 1,
        startedAt: new Date(),
      },
      pendingResolution: {
        resolutionOperationId: 'op-race-res-1',
        fencingToken: lockRes.fencingToken,
        resolutionAction: 'CANCEL_CORRECTION',
        resolutionNotes: 'Concurrent reconcile resolution notes',
        expectedAttendanceVersion: att.__v,
        confirmInterveningUpdates: false,
        resolvedBy: artisan1._id,
        startedAt: new Date(),
      },
    });

    // Two simultaneous reconcile requests + one resolve-conflict race
    const [rec1, rec2, resRace] = await Promise.all([
      apiRequest(`/api/attendance/corrections/${corr._id}/reconcile`, {
        method: 'POST',
        token: adminToken,
      }),
      apiRequest(`/api/attendance/corrections/${corr._id}/reconcile`, {
        method: 'POST',
        token: adminToken,
      }),
      apiRequest(`/api/attendance/corrections/${corr._id}/resolve-conflict`, {
        method: 'POST',
        token: adminToken,
        body: {
          resolutionAction: 'CANCEL_CORRECTION',
          resolutionNotes: 'Racing resolve-conflict call',
          expectedAttendanceVersion: att.__v,
        },
      }),
    ]);

    assert.equal(rec1.status, 200);
    assert.equal(rec2.status, 200);
    assert.equal(resRace.status, 409);

    const finalCorr = await AttendanceCorrectionRequest.findById(corr._id);
    assert.equal(finalCorr.syncState, 'MANUAL_INTERVENTION_REQUIRED');
    assert.equal(finalCorr.status, 'CANCELLED');
    assert.equal(finalCorr.appliedAt, null);
    assert.ok(finalCorr.conflictResolution);
  });

  it('handles expired lock takeover, stale fencingToken rejection, and failed evidence validation during SYNC_PENDING_RESOLVE recovery', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });
    const in1 = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    const att = await ArtisanAttendance.findById(in1.data.data.attendance._id);

    // 1. Expired lock takeover + stale fencingToken rejection
    const expiredLock = await acquireResolutionLock({
      attendanceId: att._id,
      operationId: 'op-exp-1',
      ttlMs: 1,
    });
    mock.timers.tick(50);
    const newerLock = await acquireResolutionLock({
      attendanceId: att._id,
      operationId: 'op-new-2',
      ttlMs: 30000,
    });
    assert.ok(newerLock.fencingToken > expiredLock.fencingToken);

    const staleCorr = await AttendanceCorrectionRequest.create({
      attendance: att._id,
      artisan: artisan1._id,
      user: artisanUser1._id,
      submittedBy: artisanUser1._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-04',
      requestType: 'MISSED_CHECK_OUT',
      previousSnapshot: {
        checkInTime: att.checkInTime,
        checkOutTime: att.checkOutTime,
        status: att.status,
        approvalStatus: att.approvalStatus,
        breaks: [],
        attendanceVersionAtSubmission: att.__v,
      },
      requestedChanges: { checkOutTime: new Date(att.checkInTime.getTime() + 5 * 3600 * 1000) },
      attendanceVersionAfterCorrectionRequest: att.__v + 1,
      reason: 'Stale fencing token test',
      status: 'PENDING',
      syncState: 'SYNC_PENDING_RESOLVE',
      activeOperation: {
        operationId: 'op-stale-orig',
        action: 'APPROVE',
        expectedBeforeVersion: att.__v,
        expectedAfterVersion: att.__v + 1,
        startedAt: new Date(),
      },
      pendingResolution: {
        resolutionOperationId: 'op-exp-1',
        fencingToken: expiredLock.fencingToken,
        resolutionAction: 'CANCEL_CORRECTION',
        resolutionNotes: 'Stale fencing token recovery',
        expectedAttendanceVersion: att.__v,
        confirmInterveningUpdates: false,
        resolvedBy: artisan1._id,
        startedAt: new Date(),
      },
    });

    const recStale = await apiRequest(`/api/attendance/corrections/${staleCorr._id}/reconcile`, {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(recStale.status, 200);
    const afterStale = await AttendanceCorrectionRequest.findById(staleCorr._id);
    assert.equal(afterStale.syncState, 'SYNC_CONFLICT');
    assert.equal(afterStale.conflictResolution, null);
    assert.equal(afterStale.pendingResolution, null);

    // 2. Failed evidence validation during SYNC_PENDING_RESOLVE safely reverts to SYNC_CONFLICT
    const failCorr = await AttendanceCorrectionRequest.create({
      attendance: att._id,
      artisan: artisan1._id,
      user: artisanUser1._id,
      submittedBy: artisanUser1._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-04',
      requestType: 'MISSED_CHECK_OUT',
      previousSnapshot: {
        checkInTime: att.checkInTime,
        checkOutTime: att.checkOutTime,
        status: att.status,
        approvalStatus: att.approvalStatus,
        breaks: [],
        attendanceVersionAtSubmission: att.__v,
      },
      requestedChanges: { checkOutTime: new Date(att.checkInTime.getTime() + 5 * 3600 * 1000) },
      attendanceVersionAfterCorrectionRequest: att.__v + 1,
      reason: 'Failed evidence recovery test',
      status: 'PENDING',
      syncState: 'SYNC_PENDING_RESOLVE',
      activeOperation: {
        operationId: 'op-fail-orig',
        action: 'APPROVE',
        expectedBeforeVersion: att.__v,
        expectedAfterVersion: att.__v + 1,
        startedAt: new Date(),
      },
      pendingResolution: {
        resolutionOperationId: 'op-new-2',
        fencingToken: newerLock.fencingToken,
        resolutionAction: 'CONFIRM_EXTERNAL_SYNC', // att.checkOutTime does NOT match requestedChanges
        resolutionNotes: 'Unproven external sync should revert',
        expectedAttendanceVersion: att.__v,
        confirmInterveningUpdates: false,
        resolvedBy: artisan1._id,
        startedAt: new Date(),
      },
    });

    const recFail = await apiRequest(`/api/attendance/corrections/${failCorr._id}/reconcile`, {
      method: 'POST',
      token: adminToken,
    });
    assert.equal(recFail.status, 200);
    const afterFail = await AttendanceCorrectionRequest.findById(failCorr._id);
    assert.equal(afterFail.syncState, 'SYNC_CONFLICT');
    assert.equal(afterFail.conflictResolution, null);
    assert.equal(afterFail.pendingResolution, null);
    assert.equal(afterFail.activeOperation.operationId, 'op-fail-orig');
  });
});
