import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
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

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_daily_code_test';
const TEST_JWT_SECRET = 'kaira-test-jwt-secret-key-at-least-32-chars';
const VALID_PASSWORD = 'DailyCode@2026!';
const RUN_TAG = `DC_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '3650d',
  });
}

describe('Daily Dynamic Attendance Code System', () => {
  let server;
  let baseUrl;
  let managerA;
  let managerB;
  let artisanUser1;
  let artisanUser2;
  let artisanUserB;
  let financeUser;
  let managerAToken;
  let managerBToken;
  let artisan1Token;
  let artisan2Token;
  let artisanBToken;
  let financeToken;
  let clusterA;
  let clusterB;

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
      DailyAttendanceCode.deleteMany({}),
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
      DailyAttendanceCode.deleteMany({}),
      ArtisanAttendance.deleteMany({}),
      ShiftPolicy.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [managerA, managerB, artisanUser1, artisanUser2, artisanUserB, financeUser] =
      await User.create([
        {
          name: 'Manager A',
          email: `mgr_a_${RUN_TAG}@kaira.local`,
          password: VALID_PASSWORD,
          role: 'CLUSTER_MANAGER',
        },
        {
          name: 'Manager B',
          email: `mgr_b_${RUN_TAG}@kaira.local`,
          password: VALID_PASSWORD,
          role: 'CLUSTER_MANAGER',
        },
        {
          name: 'Artisan 1',
          email: `art1_${RUN_TAG}@kaira.local`,
          password: VALID_PASSWORD,
          role: 'ARTISAN',
        },
        {
          name: 'Artisan 2',
          email: `art2_${RUN_TAG}@kaira.local`,
          password: VALID_PASSWORD,
          role: 'ARTISAN',
        },
        {
          name: 'Artisan B',
          email: `artb_${RUN_TAG}@kaira.local`,
          password: VALID_PASSWORD,
          role: 'ARTISAN',
        },
        {
          name: 'Finance',
          email: `fin_${RUN_TAG}@kaira.local`,
          password: VALID_PASSWORD,
          role: 'FINANCE_MANAGER',
        },
      ]);

    [clusterA, clusterB] = await Cluster.create([
      {
        clusterName: 'Cluster Alpha',
        clusterCode: `CL-A-${RUN_TAG}`,
        village: 'V1',
        district: 'D1',
        state: 'TN',
        address: 'Addr 1',
        manager: managerA._id,
        contactNumber: '+91 9000000001',
      },
      {
        clusterName: 'Cluster Beta',
        clusterCode: `CL-B-${RUN_TAG}`,
        village: 'V2',
        district: 'D2',
        state: 'TN',
        address: 'Addr 2',
        manager: managerB._id,
        contactNumber: '+91 9000000002',
      },
    ]);

    await Artisan.create([
      {
        user: artisanUser1._id,
        cluster: clusterA._id,
        artisanCode: `ART1-${RUN_TAG}`,
        phoneNumber: '+91 9000000011',
        address: 'Addr A1',
        skills: ['Weaving'],
        employmentStatus: 'ACTIVE',
      },
      {
        user: artisanUser2._id,
        cluster: clusterA._id,
        artisanCode: `ART2-${RUN_TAG}`,
        phoneNumber: '+91 9000000012',
        address: 'Addr A2',
        skills: ['Pottery'],
        employmentStatus: 'ACTIVE',
      },
      {
        user: artisanUserB._id,
        cluster: clusterB._id,
        artisanCode: `ARTB-${RUN_TAG}`,
        phoneNumber: '+91 9000000013',
        address: 'Addr B1',
        skills: ['Dyeing'],
        employmentStatus: 'ACTIVE',
      },
    ]);

    managerAToken = issueToken(managerA);
    managerBToken = issueToken(managerB);
    artisan1Token = issueToken(artisanUser1);
    artisan2Token = issueToken(artisanUser2);
    artisanBToken = issueToken(artisanUserB);
    financeToken = issueToken(financeUser);
  });

  it('1 & 2. Manager creates the first daily code, updates it, and views history', async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-06T09:00:00+05:30') });

    const createRes = await apiRequest('/api/attendance/daily-code', {
      method: 'PUT',
      token: managerAToken,
      body: { code: 'KT1234' },
    });
    assert.equal(createRes.status, 200);
    assert.equal(createRes.data.data.isActive, true);
    assert.equal(createRes.data.data.currentCode, 'KT1234');
    assert.equal(createRes.data.data.workingDate, '2026-12-06');

    const updateRes = await apiRequest('/api/attendance/daily-code', {
      method: 'PUT',
      token: managerAToken,
      body: { code: 'KT5678' },
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.data.data.currentCode, 'KT5678');

    const histRes = await apiRequest('/api/attendance/daily-code/history', {
      token: managerAToken,
    });
    assert.equal(histRes.status, 200);
    assert.equal(histRes.data.data.history.length, 2);
    assert.equal(histRes.data.data.history[0].action, 'UPDATED');
    assert.equal(histRes.data.data.history[1].action, 'CREATED');
  });

  it('3, 4 & 10. Previous code is rejected after update, latest code is accepted, and existing attendance remains intact', async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-06T09:00:00+05:30') });

    await apiRequest('/api/attendance/daily-code', {
      method: 'PUT',
      token: managerAToken,
      body: { code: 'KT1234' },
    });

    // Artisan 1 submits KT1234 -> PRESENT
    const art1Submit = await apiRequest('/api/attendance/submit-code', {
      method: 'POST',
      token: artisan1Token,
      body: { code: 'KT1234' },
    });
    assert.equal(art1Submit.status, 201);
    assert.equal(art1Submit.data.data.attendance.status, 'PRESENT');
    assert.equal(art1Submit.data.data.attendance.approvalStatus, 'APPROVED');

    // Manager updates code at 10:00 AM to KT5678
    mock.timers.setTime(new Date('2026-12-06T10:00:00+05:30').getTime());
    await apiRequest('/api/attendance/daily-code', {
      method: 'PUT',
      token: managerAToken,
      body: { code: 'KT5678' },
    });

    // Artisan 2 submits old code KT1234 -> rejected as expired
    const oldCodeRes = await apiRequest('/api/attendance/submit-code', {
      method: 'POST',
      token: artisan2Token,
      body: { code: 'KT1234' },
    });
    assert.equal(oldCodeRes.status, 400);
    assert.equal(
      oldCodeRes.data.message,
      'This attendance code has expired. Please request the latest code from your manager.'
    );

    // Artisan 2 submits latest code KT5678 -> PRESENT
    const newCodeRes = await apiRequest('/api/attendance/submit-code', {
      method: 'POST',
      token: artisan2Token,
      body: { code: 'KT5678' },
    });
    assert.equal(newCodeRes.status, 201);
    assert.equal(newCodeRes.data.data.attendance.status, 'PRESENT');

    // Artisan 1's existing attendance remains intact and markedCount is 2
    const statusRes = await apiRequest('/api/attendance/daily-code', {
      token: managerAToken,
    });
    assert.equal(statusRes.data.data.markedCount, 2);

    // Artisan today endpoint never exposes the plaintext code
    const todayRes = await apiRequest('/api/attendance/today', {
      token: artisan1Token,
    });
    assert.equal(todayRes.status, 200);
    assert.equal(todayRes.data.data.attendance.status, 'PRESENT');
    assert.equal(todayRes.data.data.currentCode, undefined);
  });

  it('5 & 6. Rejects incorrect code and prevents duplicate attendance on same day', async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-06T09:00:00+05:30') });

    await apiRequest('/api/attendance/daily-code', {
      method: 'PUT',
      token: managerAToken,
      body: { code: 'KT9999' },
    });

    const wrongRes = await apiRequest('/api/attendance/submit-code', {
      method: 'POST',
      token: artisan1Token,
      body: { code: 'WRONG1' },
    });
    assert.equal(wrongRes.status, 400);
    assert.equal(
      wrongRes.data.message,
      "Invalid attendance code. Please enter today's code."
    );

    const okRes = await apiRequest('/api/attendance/submit-code', {
      method: 'POST',
      token: artisan1Token,
      body: { code: 'KT9999' },
    });
    assert.equal(okRes.status, 201);

    const dupRes = await apiRequest('/api/attendance/submit-code', {
      method: 'POST',
      token: artisan1Token,
      body: { code: 'KT9999' },
    });
    assert.equal(dupRes.status, 409);
    assert.equal(dupRes.data.message, 'Your attendance has already been marked for today.');
  });

  it('7, 8 & 9. Enforces cluster isolation, active-code requirement, and RBAC', async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-06T09:00:00+05:30') });

    // No active code yet -> 400
    const noCodeRes = await apiRequest('/api/attendance/submit-code', {
      method: 'POST',
      token: artisan1Token,
      body: { code: 'KT1234' },
    });
    assert.equal(noCodeRes.status, 400);
    assert.equal(
      noCodeRes.data.message,
      "Today's attendance code has not been generated yet. Please contact your manager."
    );

    // Manager A generates code for Cluster A
    await apiRequest('/api/attendance/daily-code', {
      method: 'PUT',
      token: managerAToken,
      body: { code: 'CLA111' },
    });

    // Artisan from Cluster B attempts to use Cluster A's code -> 403
    const crossClusterRes = await apiRequest('/api/attendance/submit-code', {
      method: 'POST',
      token: artisanBToken,
      body: { code: 'CLA111' },
    });
    assert.equal(crossClusterRes.status, 403);
    assert.equal(
      crossClusterRes.data.message,
      'This attendance code is not valid for your cluster.'
    );

    // Unauthorized users cannot update codes
    for (const badToken of [artisan1Token, financeToken]) {
      const r = await apiRequest('/api/attendance/daily-code', {
        method: 'PUT',
        token: badToken,
        body: { code: 'HACK99' },
      });
      assert.equal(r.status, 403);
    }

    // Manager B cannot update Cluster A's code
    const crossMgrRes = await apiRequest('/api/attendance/daily-code', {
      method: 'PUT',
      token: managerBToken,
      body: { clusterId: clusterA._id.toString(), code: 'HACK88' },
    });
    assert.equal(crossMgrRes.status, 403);
  });

  it('11. Simultaneous attendance submissions do not create duplicates', async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-06T09:00:00+05:30') });

    await apiRequest('/api/attendance/daily-code', {
      method: 'PUT',
      token: managerAToken,
      body: { code: 'RACE01' },
    });

    const [r1, r2] = await Promise.all([
      apiRequest('/api/attendance/submit-code', {
        method: 'POST',
        token: artisan1Token,
        body: { code: 'RACE01' },
      }),
      apiRequest('/api/attendance/submit-code', {
        method: 'POST',
        token: artisan1Token,
        body: { code: 'RACE01' },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const count = await ArtisanAttendance.countDocuments({
      user: artisanUser1._id,
      attendanceDate: '2026-12-06',
    });
    assert.equal(count, 1);
  });

  it('12. New working date does not reuse the previous day code', async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-06T09:00:00+05:30') });

    await apiRequest('/api/attendance/daily-code', {
      method: 'PUT',
      token: managerAToken,
      body: { code: 'DAY001' },
    });

    // Advance to next working day (2026-12-07)
    mock.timers.setTime(new Date('2026-12-07T09:00:00+05:30').getTime());

    const nextDaySubmit = await apiRequest('/api/attendance/submit-code', {
      method: 'POST',
      token: artisan1Token,
      body: { code: 'DAY001' },
    });
    assert.equal(nextDaySubmit.status, 400);
    assert.equal(
      nextDaySubmit.data.message,
      "Today's attendance code has not been generated yet. Please contact your manager."
    );
  });
});
