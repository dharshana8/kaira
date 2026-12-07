import { after, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { ArtisanAttendance } from '../src/models/artisanAttendance.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { DailyAttendanceCode } from '../src/models/dailyAttendanceCode.model.js';
import { ShiftPolicy } from '../src/models/shiftPolicy.model.js';
import { User } from '../src/models/user.model.js';

const TEST_DB = 'mongodb://127.0.0.1:27017/kaira_daily_code_test';
const JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const RUN_TAG = `DAC_${Date.now()}`;

function token(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, JWT_SECRET, { expiresIn: '3650d' });
}

describe('Daily Dynamic Attendance Code System', () => {
  let server, baseUrl;
  let admin, managerA, managerB, artisan1User, artisan2User, financeUser;
  let adminToken, managerAToken, managerBToken, art1Token, art2Token, financeToken;
  let clusterA, clusterB, artisan1, artisan2;

  async function req(path, { method = 'GET', tok, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  before(async () => {
    await connectDB(TEST_DB);
    process.env.JWT_SECRET = JWT_SECRET;
    process.env.NODE_ENV = 'test';
    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    mock.timers.reset();
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([
      DailyAttendanceCode.deleteMany({}),
      ArtisanAttendance.deleteMany({}),
      ShiftPolicy.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
  });

  beforeEach(async () => {
    mock.timers.reset();
    await Promise.all([
      DailyAttendanceCode.deleteMany({}),
      ArtisanAttendance.deleteMany({}),
      ShiftPolicy.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [admin, managerA, managerB, artisan1User, artisan2User, financeUser] = await User.create([
      { name: 'Admin', email: `admin_${RUN_TAG}@k.local`, password: 'Pass@1234!', role: 'SUPER_ADMIN' },
      { name: 'Mgr A', email: `mgra_${RUN_TAG}@k.local`, password: 'Pass@1234!', role: 'CLUSTER_MANAGER' },
      { name: 'Mgr B', email: `mgrb_${RUN_TAG}@k.local`, password: 'Pass@1234!', role: 'CLUSTER_MANAGER' },
      { name: 'Art 1', email: `art1_${RUN_TAG}@k.local`, password: 'Pass@1234!', role: 'ARTISAN' },
      { name: 'Art 2', email: `art2_${RUN_TAG}@k.local`, password: 'Pass@1234!', role: 'ARTISAN' },
      { name: 'Finance', email: `fin_${RUN_TAG}@k.local`, password: 'Pass@1234!', role: 'FINANCE_MANAGER' },
    ]);

    [clusterA, clusterB] = await Cluster.create([
      {
        clusterName: 'Cluster Alpha',
        clusterCode: `CA-${Date.now()}`,
        village: 'Pollachi',
        district: 'Coimbatore',
        state: 'Tamil Nadu',
        address: 'Addr A',
        contactNumber: '9876543210',
        manager: managerA._id,
        createdBy: admin._id,
      },
      {
        clusterName: 'Cluster Beta',
        clusterCode: `CB-${Date.now()}`,
        village: 'Madurai',
        district: 'Madurai',
        state: 'Tamil Nadu',
        address: 'Addr B',
        contactNumber: '9876543211',
        manager: managerB._id,
        createdBy: admin._id,
      },
    ]);

    [artisan1, artisan2] = await Artisan.create([
      {
        user: artisan1User._id,
        cluster: clusterA._id,
        artisanCode: `ART1-${Date.now()}`,
        phoneNumber: '9876543201',
        address: 'Addr Art1',
        employmentStatus: 'ACTIVE',
      },
      {
        user: artisan2User._id,
        cluster: clusterB._id,
        artisanCode: `ART2-${Date.now()}`,
        phoneNumber: '9876543202',
        address: 'Addr Art2',
        employmentStatus: 'ACTIVE',
      },
    ]);

    // Enable mock timer BEFORE issuing tokens so JWT iat/exp align with mocked clock
    mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-15T09:00:00+05:30') });

    adminToken = token(admin);
    managerAToken = token(managerA);
    managerBToken = token(managerB);
    art1Token = token(artisan1User);
    art2Token = token(artisan2User);
    financeToken = token(financeUser);
  });

  // 1. Manager successfully creates the first daily code
  it('manager creates the first daily code for their cluster', async () => {
    const res = await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT1234' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.isActive, true);
    assert.equal(res.data.data.currentCode, 'KT1234');
    assert.equal(res.data.data.workingDate, '2027-01-15');
    assert.ok(res.data.data.lastUpdatedAt);

    // GET status reflects the new code
    const status = await req('/api/attendance/daily-code', { tok: managerAToken });
    assert.equal(status.status, 200);
    assert.equal(status.data.data.isActive, true);
    assert.equal(status.data.data.currentCode, 'KT1234');
  });

  // 2. Manager successfully updates the daily code
  it('manager updates the daily code and history records both entries', async () => {
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT1234' },
    });

    const update = await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT5678' },
    });
    assert.equal(update.status, 200);
    assert.equal(update.data.data.currentCode, 'KT5678');

    const hist = await req('/api/attendance/daily-code/history', { tok: managerAToken });
    assert.equal(hist.status, 200);
    assert.equal(hist.data.data.history.length, 2);
    assert.equal(hist.data.data.history[0].action, 'UPDATED');
    assert.equal(hist.data.data.history[1].action, 'CREATED');
  });

  // 3. Previous code is rejected after an update
  it('rejects the old code after manager updates to a new code', async () => {
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT1234' },
    });
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT5678' },
    });

    const res = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'KT1234' },
    });
    assert.equal(res.status, 400);
    assert.match(res.data.message, /expired/i);
  });

  // 4. Latest code is accepted
  it('accepts the latest active code and marks artisan PRESENT', async () => {
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT1234' },
    });
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT5678' },
    });

    const res = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'KT5678' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.data.data.attendance.status, 'PRESENT');
    assert.equal(res.data.data.attendance.approvalStatus, 'APPROVED');
  });

  // 5. Incorrect code is rejected
  it('rejects a completely wrong code with 400', async () => {
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT1234' },
    });

    const res = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'WRONG9' },
    });
    assert.equal(res.status, 400);
    assert.match(res.data.message, /invalid/i);
  });

  // 6. Artisan cannot mark attendance twice
  it('prevents duplicate attendance submission for the same day', async () => {
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT1234' },
    });

    const first = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'KT1234' },
    });
    assert.equal(first.status, 201);

    const second = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'KT1234' },
    });
    assert.equal(second.status, 409);
    assert.match(second.data.message, /already/i);
  });

  // 7. Artisan from another cluster cannot use the code
  it('rejects artisan from a different cluster using another cluster code', async () => {
    // Manager A sets code for Cluster A
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'CLUSTA1' },
    });

    // Artisan 2 belongs to Cluster B — tries Cluster A's code
    const res = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art2Token,
      body: { code: 'CLUSTA1' },
    });
    assert.equal(res.status, 403);
    assert.match(res.data.message, /not valid for your cluster/i);
  });

  // 8. Artisan cannot submit attendance without an active code
  it('returns 400 when no daily code has been generated yet', async () => {
    const res = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'ANYCODE' },
    });
    assert.equal(res.status, 400);
    assert.match(res.data.message, /not been generated/i);
  });

  // 9. Unauthorized users cannot update codes
  it('denies code update to artisan, finance manager, and unauthenticated requests', async () => {
    const artisanAttempt = await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: art1Token,
      body: { code: 'HACK01' },
    });
    assert.equal(artisanAttempt.status, 403);

    const financeAttempt = await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: financeToken,
      body: { code: 'HACK01' },
    });
    assert.equal(financeAttempt.status, 403);

    const unauthAttempt = await req('/api/attendance/daily-code', {
      method: 'PUT',
      body: { code: 'HACK01' },
    });
    assert.equal(unauthAttempt.status, 401);
  });

  // 10. Updating a code does not delete existing attendance records
  it('preserves existing attendance records when the code is updated', async () => {
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT1234' },
    });

    const submit = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'KT1234' },
    });
    assert.equal(submit.status, 201);
    const attendanceId = submit.data.data.attendance._id;

    // Manager updates the code
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT5678' },
    });

    // Attendance record still exists in DB
    const record = await ArtisanAttendance.findById(attendanceId);
    assert.ok(record, 'Attendance record must still exist after code update');
    assert.equal(record.status, 'PRESENT');

    // Manager's marked count still reflects 1
    const status = await req('/api/attendance/daily-code', { tok: managerAToken });
    assert.equal(status.data.data.markedCount, 1);
  });

  // 11. Simultaneous attendance submissions do not create duplicates
  it('handles concurrent submissions atomically — only one succeeds', async () => {
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT1234' },
    });

    const [r1, r2] = await Promise.all([
      req('/api/attendance/submit-code', { method: 'POST', tok: art1Token, body: { code: 'KT1234' } }),
      req('/api/attendance/submit-code', { method: 'POST', tok: art1Token, body: { code: 'KT1234' } }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const count = await ArtisanAttendance.countDocuments({ artisan: artisan1._id });
    assert.equal(count, 1);
  });

  // 12. A new working date does not reuse the previous day's code
  it('rejects previous day code on a new working date', async () => {
    // Day 1: set code and submit
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'DAY1CODE' },
    });
    const day1Submit = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'DAY1CODE' },
    });
    assert.equal(day1Submit.status, 201);

    // Advance to next day
    mock.timers.setTime(new Date('2027-01-16T09:00:00+05:30').getTime());

    // No code set for day 2 yet — old code must not work
    const day2Attempt = await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'DAY1CODE' },
    });
    assert.equal(day2Attempt.status, 400);
    assert.match(day2Attempt.data.message, /not been generated/i);
  });

  // Bonus: Manager B cannot update code for Cluster A
  it('denies Manager B from updating code for Cluster A', async () => {
    const res = await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerBToken,
      body: { clusterId: clusterA._id.toString(), code: 'HACK01' },
    });
    assert.equal(res.status, 403);
  });

  // Bonus: GET /today returns correct status for artisan
  it('GET /today returns hasActiveCode and attendance status for artisan', async () => {
    const before = await req('/api/attendance/today', { tok: art1Token });
    assert.equal(before.status, 200);
    assert.equal(before.data.data.hasActiveCode, false);
    assert.equal(before.data.data.attendance, null);

    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'KT1234' },
    });

    const withCode = await req('/api/attendance/today', { tok: art1Token });
    assert.equal(withCode.data.data.hasActiveCode, true);

    await req('/api/attendance/submit-code', {
      method: 'POST',
      tok: art1Token,
      body: { code: 'KT1234' },
    });

    const after = await req('/api/attendance/today', { tok: art1Token });
    assert.equal(after.data.data.attendance.status, 'PRESENT');
  });

  // Bonus: code must not be exposed in artisan-facing /today response
  it('never exposes the active code hash or encrypted code in artisan-facing responses', async () => {
    await req('/api/attendance/daily-code', {
      method: 'PUT',
      tok: managerAToken,
      body: { code: 'SECRET1' },
    });

    const todayRes = await req('/api/attendance/today', { tok: art1Token });
    const body = JSON.stringify(todayRes.data);
    assert.ok(!body.includes('SECRET1'), 'Active code must not appear in artisan /today response');
    assert.ok(!body.includes('activeCodeHash'), 'activeCodeHash must not appear in artisan response');
    assert.ok(!body.includes('encryptedCode'), 'encryptedCode must not appear in artisan response');
  });
});
