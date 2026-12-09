import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { ArtisanAttendance } from '../src/models/artisanAttendance.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { ShiftPolicy } from '../src/models/shiftPolicy.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_m8_phase1_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'M8Phase1@2026!';
const RUN_TAG = `M8P1_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '3650d',
  });
}

describe('Milestone 8 Phase 1 – Models, Shift Policy, Check-In/Out & Break Tracking', () => {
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
        name: 'M8 Admin',
        email: `m8_admin_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      },
      {
        name: 'M8 Manager A',
        email: `m8_mgr_a_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      },
      {
        name: 'M8 Manager B',
        email: `m8_mgr_b_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      },
      {
        name: 'M8 Artisan 1',
        email: `m8_art1_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
      {
        name: 'M8 Artisan 2',
        email: `m8_art2_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
      {
        name: 'M8 Finance',
        email: `m8_fin_${RUN_TAG}@kaira.local`,
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      },
      {
        name: 'M8 Quality',
        email: `m8_qc_${RUN_TAG}@kaira.local`,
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
        clusterName: 'M8 Cluster Alpha',
        clusterCode: `M8A-${Date.now()}`,
        village: 'Pollachi',
        district: 'Coimbatore',
        state: 'Tamil Nadu',
        address: 'Addr Alpha',
        contactNumber: '9876543210',
        manager: managerA._id,
        createdBy: adminUser._id,
      },
      {
        clusterName: 'M8 Cluster Beta',
        clusterCode: `M8B-${Date.now()}`,
        village: 'Madurai',
        district: 'Madurai',
        state: 'Tamil Nadu',
        address: 'Addr Beta',
        contactNumber: '9876543219',
        manager: managerB._id,
        createdBy: adminUser._id,
      },
    ]);

    [artisan1, artisan2] = await Artisan.create([
      {
        user: artisanUser1._id,
        cluster: clusterA._id,
        artisanCode: `M8ART1-${Date.now()}`,
        phoneNumber: '9876543201',
        address: 'Artisan 1 Addr',
        employmentStatus: 'ACTIVE',
      },
      {
        user: artisanUser2._id,
        cluster: clusterA._id,
        artisanCode: `M8ART2-${Date.now()}`,
        phoneNumber: '9876543202',
        address: 'Artisan 2 Addr',
        employmentStatus: 'ACTIVE',
      },
    ]);
  });

  it('validates and saves ShiftPolicy including crossesMidnight detection and threshold checks', async () => {
    // Invalid threshold: halfDay >= fullDay
    const badThreshold = await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: {
        shiftStartTime: '09:00',
        shiftEndTime: '17:30',
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 450,
        halfDayThresholdMinutes: 450,
      },
    });
    assert.equal(badThreshold.status, 400);

    // Invalid timezone
    const badTz = await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: { timezone: 'Invalid/Zone' },
    });
    assert.equal(badTz.status, 400);

    // Valid overnight ShiftPolicy
    const res = await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: {
        shiftStartTime: '22:00',
        shiftEndTime: '06:00',
        earlyCheckInBufferMinutes: 120,
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 450,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.data.policy.crossesMidnight, true);
    assert.equal(res.data.data.policy.earlyCheckInBufferMinutes, 120);
  });

  it('handles normal shift check-in, late arrival, snapshot immutability, and check-out', async () => {
    await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: {
        shiftStartTime: '09:00',
        shiftEndTime: '17:30',
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 450,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
    });

    // Check in at 09:20 IST (20 min late, past 15-min grace)
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:20:00+05:30'),
    });
    const inRes = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
      body: { source: 'WEB' },
    });
    assert.equal(inRes.status, 201);
    const att = inRes.data.data.attendance;
    assert.equal(att.attendanceDate, '2026-12-04');
    assert.equal(att.isLate, true);
    assert.equal(att.lateByMinutes, 20);
    assert.equal(att.status, 'CHECKED_IN');

    // Update ShiftPolicy while session is open -> must NOT alter stored snapshot
    await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: { standardWorkMinutes: 360, fullDayThresholdMinutes: 300 },
    });

    // Check out at 18:20 IST (540 gross, 0 break, 540 net >= 450 -> PRESENT, overtime = 540 - 480 = 60)
    mock.timers.setTime(new Date('2026-12-04T18:20:00+05:30').getTime());
    const outRes = await apiRequest('/api/attendance/check-out', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(outRes.status, 200);
    const closed = outRes.data.data.attendance;
    assert.equal(closed.status, 'PRESENT');
    assert.equal(closed.grossMinutes, 540);
    assert.equal(closed.netWorkedMinutes, 540);
    assert.equal(closed.overtimeMinutes, 60);
    assert.equal(closed.isEarlyDeparture, false);
    assert.equal(closed.shiftPolicySnapshot.standardWorkMinutes, 480);
  });

  it('resolves overnight shift (22:00-06:00) check-in dates deterministically and rejects out-of-window times', async () => {
    await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: {
        shiftStartTime: '22:00',
        shiftEndTime: '06:00',
        earlyCheckInBufferMinutes: 120,
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 450,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
    });

    // 1. Dec 5 at 07:00 -> HTTP 400 (outside both windows)
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-05T07:00:00+05:30'),
    });
    assert.equal(
      (await apiRequest('/api/attendance/check-in', { method: 'POST', token: artisan1Token }))
        .status,
      400
    );

    // 2. Dec 5 at 14:00 -> HTTP 400 (outside both windows)
    mock.timers.setTime(new Date('2026-12-05T14:00:00+05:30').getTime());
    assert.equal(
      (await apiRequest('/api/attendance/check-in', { method: 'POST', token: artisan1Token }))
        .status,
      400
    );

    // 3. Dec 5 at 01:00 -> attendanceDate 2026-12-04, 180 min late
    mock.timers.setTime(new Date('2026-12-05T01:00:00+05:30').getTime());
    const nightIn = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(nightIn.status, 201);
    assert.equal(nightIn.data.data.attendance.attendanceDate, '2026-12-04');
    assert.equal(nightIn.data.data.attendance.isLate, true);
    assert.equal(nightIn.data.data.attendance.lateByMinutes, 180);

    // Check out at Dec 5 04:00 -> 180 min (< 240 -> CHECKED_OUT, earlyDeparture 120 min)
    mock.timers.setTime(new Date('2026-12-05T04:00:00+05:30').getTime());
    const nightOut = await apiRequest('/api/attendance/check-out', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(nightOut.status, 200);
    assert.equal(nightOut.data.data.attendance.earlyDepartureMinutes, 120);

    // Duplicate check-in at Dec 5 05:00 for same Dec 4 shift -> 409
    mock.timers.setTime(new Date('2026-12-05T05:00:00+05:30').getTime());
    const dupNight = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(dupNight.status, 409);

    // 4. Dec 5 at 21:30 -> attendanceDate 2026-12-05, on time (within 120-min buffer)
    mock.timers.setTime(new Date('2026-12-05T21:30:00+05:30').getTime());
    const preShiftIn = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(preShiftIn.status, 201);
    assert.equal(preShiftIn.data.data.attendance.attendanceDate, '2026-12-05');
    assert.equal(preShiftIn.data.data.attendance.isLate, false);
    assert.equal(preShiftIn.data.data.attendance.lateByMinutes, 0);
  });

  it('prevents duplicate and concurrent check-ins and enforces single open session', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:05:00+05:30'),
    });

    // Concurrent check-in attempts -> [201, 409]
    const [r1, r2] = await Promise.all([
      apiRequest('/api/attendance/check-in', { method: 'POST', token: artisan1Token }),
      apiRequest('/api/attendance/check-in', { method: 'POST', token: artisan1Token }),
    ]);
    assert.deepEqual([r1.status, r2.status].sort((a, b) => a - b), [201, 409]);

    // Attempting check-in next day while previous session is still open -> 409
    mock.timers.setTime(new Date('2026-12-05T09:00:00+05:30').getTime());
    const openBlock = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(openBlock.status, 409);
  });

  it('supports multiple breaks, enforces maxBreakMinutes, handles break errors, and auto-closes break on checkout', async () => {
    await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
      method: 'PUT',
      token: managerAToken,
      body: { maxBreakMinutes: 30, timezone: 'Asia/Kolkata' },
    });

    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    await apiRequest('/api/attendance/check-in', { method: 'POST', token: artisan1Token });

    // End break without open break -> 400
    assert.equal(
      (await apiRequest('/api/attendance/breaks/end', { method: 'POST', token: artisan1Token }))
        .status,
      400
    );

    // Break 1: 15 min (TEA)
    mock.timers.setTime(new Date('2026-12-04T11:00:00+05:30').getTime());
    const b1Start = await apiRequest('/api/attendance/breaks/start', {
      method: 'POST',
      token: artisan1Token,
      body: { breakType: 'TEA' },
    });
    assert.equal(b1Start.status, 200);
    assert.equal(b1Start.data.data.attendance.status, 'ON_BREAK');

    // Duplicate break start -> 409
    assert.equal(
      (await apiRequest('/api/attendance/breaks/start', { method: 'POST', token: artisan1Token }))
        .status,
      409
    );

    mock.timers.setTime(new Date('2026-12-04T11:15:00+05:30').getTime());
    const b1End = await apiRequest('/api/attendance/breaks/end', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(b1End.status, 200);
    assert.equal(b1End.data.data.attendance.totalBreakMinutes, 15);

    // Break 2: starts at 13:00, artisan checks out while ON_BREAK at 13:25 (25 min -> total 40 min > 30 max)
    mock.timers.setTime(new Date('2026-12-04T13:00:00+05:30').getTime());
    await apiRequest('/api/attendance/breaks/start', {
      method: 'POST',
      token: artisan1Token,
      body: { breakType: 'LUNCH' },
    });

    mock.timers.setTime(new Date('2026-12-04T13:25:00+05:30').getTime());
    const outWhileOnBreak = await apiRequest('/api/attendance/check-out', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(outWhileOnBreak.status, 200);
    const att = outWhileOnBreak.data.data.attendance;
    assert.equal(att.breaks.length, 2);
    assert.equal(att.totalBreakMinutes, 40);
    assert.equal(att.excessBreakMinutes, 10);
    assert.equal(att.isBreakExceeded, true);
    assert.equal(att.grossMinutes, 265);
    assert.equal(att.netWorkedMinutes, 225);
  });

  it('enforces RBAC, artisan isolation, spoofing protection, and cross-cluster denial', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    // Unauthenticated -> 401
    assert.equal((await apiRequest('/api/attendance/my')).status, 401);

    // Artisan cannot spoof artisan/cluster in check-in body -> 403
    assert.equal(
      (
        await apiRequest('/api/attendance/check-in', {
          method: 'POST',
          token: artisan1Token,
          body: { artisan: artisan2._id.toString() },
        })
      ).status,
      403
    );

    const a1In = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(a1In.status, 201);
    const a1AttId = a1In.data.data.attendance._id;

    // Artisan 2 cannot read Artisan 1's attendance -> 403
    assert.equal(
      (await apiRequest(`/api/attendance/${a1AttId}`, { token: artisan2Token })).status,
      403
    );

    // Cluster Manager B cannot read Cluster A attendance or shift policy -> 403
    assert.equal(
      (await apiRequest(`/api/attendance/${a1AttId}`, { token: managerBToken })).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/attendance?cluster=${clusterA._id}`, {
          token: managerBToken,
        })
      ).status,
      403
    );
    assert.equal(
      (
        await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
          method: 'PUT',
          token: managerBToken,
          body: { graceMinutes: 10 },
        })
      ).status,
      403
    );

    // Finance & Quality are read-only -> 200 on GET, 403 on write
    for (const roToken of [financeToken, qualityToken]) {
      assert.equal((await apiRequest('/api/attendance', { token: roToken })).status, 200);
      assert.equal(
        (
          await apiRequest(`/api/attendance/shift-policy/${clusterA._id}`, {
            method: 'PUT',
            token: roToken,
            body: { graceMinutes: 10 },
          })
        ).status,
        403
      );
      assert.equal(
        (await apiRequest('/api/attendance/check-in', { method: 'POST', token: roToken })).status,
        403
      );
    }

    // Super Admin can read across clusters -> 200
    assert.equal(
      (await apiRequest(`/api/attendance/${a1AttId}`, { token: adminToken })).status,
      200
    );
  });

  it('enforces Mongoose-level shiftPolicySnapshot immutability across save and query updates', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    const inRes = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(inRes.status, 201);
    const attId = inRes.data.data.attendance._id;

    // 1. Direct doc.save() mutation attempt on shiftPolicySnapshot fails
    const doc = await ArtisanAttendance.findById(attId);
    doc.shiftPolicySnapshot.standardWorkMinutes = 999;
    await assert.rejects(
      () => doc.save(),
      (err) => err.statusCode === 400 && /immutable/i.test(err.message)
    );

    // 2. Direct findByIdAndUpdate() mutation attempt on shiftPolicySnapshot fails
    await assert.rejects(
      () =>
        ArtisanAttendance.findByIdAndUpdate(attId, {
          $set: { 'shiftPolicySnapshot.standardWorkMinutes': 999 },
        }),
      (err) => err.statusCode === 400 && /immutable/i.test(err.message)
    );

    const unchanged = await ArtisanAttendance.findById(attId);
    assert.equal(unchanged.shiftPolicySnapshot.standardWorkMinutes, 480);
  });

  it('handles concurrent break-start, break-end, and checkout vs break-start races cleanly', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    await apiRequest('/api/attendance/check-in', { method: 'POST', token: artisan1Token });

    // 1. Concurrent break-start -> [200, 409], only 1 open break
    mock.timers.setTime(new Date('2026-12-04T11:00:00+05:30').getTime());
    const [bs1, bs2] = await Promise.all([
      apiRequest('/api/attendance/breaks/start', {
        method: 'POST',
        token: artisan1Token,
        body: { breakType: 'TEA' },
      }),
      apiRequest('/api/attendance/breaks/start', {
        method: 'POST',
        token: artisan1Token,
        body: { breakType: 'TEA' },
      }),
    ]);
    assert.deepEqual([bs1.status, bs2.status].sort((a, b) => a - b), [200, 409]);

    let current = await ArtisanAttendance.findOne({ artisan: artisan1._id });
    assert.equal(current.status, 'ON_BREAK');
    assert.equal(current.breaks.length, 1);

    // 2. Concurrent break-end -> [200, 409], status CHECKED_IN
    mock.timers.setTime(new Date('2026-12-04T11:10:00+05:30').getTime());
    const [be1, be2] = await Promise.all([
      apiRequest('/api/attendance/breaks/end', { method: 'POST', token: artisan1Token }),
      apiRequest('/api/attendance/breaks/end', { method: 'POST', token: artisan1Token }),
    ]);
    assert.deepEqual([be1.status, be2.status].sort((a, b) => a - b), [200, 409]);

    current = await ArtisanAttendance.findOne({ artisan: artisan1._id });
    assert.equal(current.status, 'CHECKED_IN');
    assert.equal(current.totalBreakMinutes, 10);

    // 3. Concurrent check-out vs break-start -> [200, 409], state & breaks consistent
    mock.timers.setTime(new Date('2026-12-04T17:30:00+05:30').getTime());
    const [co, bs3] = await Promise.all([
      apiRequest('/api/attendance/check-out', { method: 'POST', token: artisan1Token }),
      apiRequest('/api/attendance/breaks/start', {
        method: 'POST',
        token: artisan1Token,
        body: { breakType: 'PERSONAL' },
      }),
    ]);
    assert.deepEqual([co.status, bs3.status].sort((a, b) => a - b), [200, 409]);

    current = await ArtisanAttendance.findOne({ artisan: artisan1._id });
    if (co.status === 200) {
      assert.equal(current.status, 'PRESENT');
      assert.equal(current.breaks.length, 1);
    } else {
      assert.equal(current.status, 'ON_BREAK');
      assert.equal(current.breaks.length, 2);
      assert.equal(current.breaks[1].endTime, null);
    }
  });

  it('returns 400 when starting a break without any check-in session', async () => {
    const result = await apiRequest('/api/attendance/breaks/start', {
      method: 'POST',
      token: artisan1Token,
      body: { breakType: 'TEA' },
    });

    assert.equal(result.status, 400);
  });

  it('rejects checkout after 24 hours (400) and blocks inactive/suspended artisan check-in (403)', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-04T09:00:00+05:30'),
    });

    await apiRequest('/api/attendance/check-in', { method: 'POST', token: artisan1Token });

    // Attempt checkout 25 hours later -> 400
    mock.timers.setTime(new Date('2026-12-05T10:00:00+05:30').getTime());
    const staleOut = await apiRequest('/api/attendance/check-out', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(staleOut.status, 400);

    // Suspended artisan check-in -> 403
    await Artisan.findByIdAndUpdate(artisan2._id, { employmentStatus: 'SUSPENDED' });
    const suspendedIn = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan2Token,
    });
    assert.equal(suspendedIn.status, 403);
  });

  it('artisan artisanCode in body is ignored — check-in is PENDING, checkout auto-approves to APPROVED', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-06T09:05:00+05:30'),
    });

    // Artisan sends their own artisanCode in body — must NOT self-approve (security fix)
    const inRes = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: artisan1Token,
      body: { source: 'WEB', artisanCode: artisan1.artisanCode },
    });
    assert.equal(inRes.status, 201);
    assert.equal(inRes.data.data.attendance.approvalStatus, 'PENDING');
    assert.equal(inRes.data.data.attendance.status, 'CHECKED_IN');
    assert.ok(inRes.data.data.attendance.checkInTime);

    // Checkout auto-approves the completed session
    mock.timers.setTime(new Date('2026-12-06T17:15:00+05:30').getTime());
    const outRes = await apiRequest('/api/attendance/check-out', {
      method: 'POST',
      token: artisan1Token,
    });
    assert.equal(outRes.status, 200);
    assert.equal(outRes.data.data.attendance.status, 'PRESENT');
    assert.equal(outRes.data.data.attendance.approvalStatus, 'APPROVED');
  });

  it('manager using artisanCode in body gets immediate APPROVED check-in', async () => {
    mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-07T09:05:00+05:30'),
    });

    // Manager A checks in artisan1 via artisanCode — should be APPROVED immediately
    const inRes = await apiRequest('/api/attendance/check-in', {
      method: 'POST',
      token: managerAToken,
      body: { source: 'WEB', artisanCode: artisan1.artisanCode },
    });
    assert.equal(inRes.status, 201);
    assert.equal(inRes.data.data.attendance.approvalStatus, 'APPROVED');
    assert.equal(inRes.data.data.attendance.status, 'CHECKED_IN');

    mock.timers.setTime(new Date('2026-12-07T17:15:00+05:30').getTime());
    const outRes = await apiRequest('/api/attendance/check-out', {
      method: 'POST',
      token: managerAToken,
      body: { artisanCode: artisan1.artisanCode },
    });
    assert.equal(outRes.status, 200);
    assert.equal(outRes.data.data.attendance.status, 'PRESENT');
    assert.equal(outRes.data.data.attendance.approvalStatus, 'APPROVED');
  });
});
