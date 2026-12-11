import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { ArtisanAttendance } from '../src/models/artisanAttendance.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { PaymentRecord } from '../src/models/paymentRecord.model.js';
import { PaymentProductionAllocation } from '../src/models/paymentRecord.model.js';
import { ProductionBatch } from '../src/models/productionBatch.model.js';
import { ProductionPlan } from '../src/models/productionPlan.model.js';
import { ProductionProgress } from '../src/models/productionProgress.model.js';
import { QCInspection } from '../src/models/qcInspection.model.js';
import { WageRate } from '../src/models/wageRate.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_payments_test';
const TEST_JWT_SECRET = 'kaira-test-payments-secret-key-32chars';
const VALID_PASSWORD = 'PaymentsTest@2026!';
const RUN_TAG = `PAY_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Payment System End-to-End Tests', () => {
  let server;
  let baseUrl;
  let adminUser, managerUser, financeUser, artisanUser, artisanUser2, artisanUser3;
  let adminToken, managerToken, financeToken, artisanToken;
  let clusterA, clusterB;
  let artisan1, artisan2, artisan3;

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
    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([
      PaymentRecord.deleteMany({}),
      PaymentProductionAllocation.deleteMany({}),
      ProductionProgress.deleteMany({}),
      QCInspection.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      WageRate.deleteMany({}),
      ArtisanAttendance.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
  });

  beforeEach(async () => {
    await Promise.all([
      PaymentRecord.deleteMany({}),
      PaymentProductionAllocation.deleteMany({}),
      ProductionProgress.deleteMany({}),
      QCInspection.deleteMany({}),
      ProductionBatch.deleteMany({}),
      ProductionPlan.deleteMany({}),
      WageRate.deleteMany({}),
      ArtisanAttendance.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [adminUser, managerUser, financeUser, artisanUser, artisanUser2, artisanUser3] = await User.create([
      {
        name: 'PAY Admin',
        email: `pay.admin.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'SUPER_ADMIN',
      },
      {
        name: 'PAY Manager',
        email: `pay.mgr.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'CLUSTER_MANAGER',
      },
      {
        name: 'PAY Finance',
        email: `pay.finance.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'FINANCE_MANAGER',
      },
      {
        name: 'PAY Artisan',
        email: `pay.artisan.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
      {
        name: 'PAY Artisan2',
        email: `pay.artisan2.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
      {
        name: 'PAY Artisan3',
        email: `pay.artisan3.${RUN_TAG}@kaira.test`,
        password: VALID_PASSWORD,
        role: 'ARTISAN',
      },
    ]);

    adminToken = issueToken(adminUser);
    managerToken = issueToken(managerUser);
    financeToken = issueToken(financeUser);
    artisanToken = issueToken(artisanUser);

    [clusterA, clusterB] = await Cluster.create([
      {
        clusterName: 'PAY Cluster A',
        clusterCode: `PAYCA${RUN_TAG.slice(-6)}`,
        village: 'VillageA',
        district: 'DistrictA',
        state: 'Tamil Nadu',
        address: '1 Village A Road',
        manager: managerUser._id,
        contactNumber: '9876543210',
      },
      {
        clusterName: 'PAY Cluster B',
        clusterCode: `PAYCB${RUN_TAG.slice(-6)}`,
        village: 'VillageB',
        district: 'DistrictB',
        state: 'Tamil Nadu',
        address: '2 Village B Road',
        manager: managerUser._id,
        contactNumber: '9876543211',
      },
    ]);

    [artisan1, artisan2, artisan3] = await Artisan.create([
      {
        user: artisanUser._id,
        cluster: clusterA._id,
        artisanCode: `PAYA1${RUN_TAG.slice(-5)}`,
        phoneNumber: '9876543201',
        address: 'Artisan 1 Addr',
        employmentStatus: 'ACTIVE',
      },
      {
        user: artisanUser2._id,
        cluster: clusterA._id,
        artisanCode: `PAYA2${RUN_TAG.slice(-5)}`,
        phoneNumber: '9876543202',
        address: 'Artisan 2 Addr',
        employmentStatus: 'ACTIVE',
      },
      {
        user: artisanUser3._id,
        cluster: clusterB._id,
        artisanCode: `PAYB1${RUN_TAG.slice(-5)}`,
        phoneNumber: '9876543203',
        address: 'Artisan 3 Addr',
        employmentStatus: 'ACTIVE',
      },
    ]);
  });

  it('1. Payment creation with wage calculation using effective wage rates', async () => {
    // Create cluster-wide wage rate (DAILY)
    const wageRes = await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'DAILY',
        rateAmount: 500,
        effectiveFrom: '2026-11-01',
      },
    });
    assert.equal(wageRes.status, 201);
    const wageRateId = wageRes.data.data.rate._id;

    // Create attendance records for artisan1 (10 full days)
    const attendanceDates = [];
    for (let i = 1; i <= 10; i++) {
      attendanceDates.push(`2026-12-${String(i).padStart(2, '0')}`);
    }

    for (const date of attendanceDates) {
      await ArtisanAttendance.create({
        artisan: artisan1._id,
        user: artisanUser._id,
        cluster: clusterA._id,
        attendanceDate: date,
        shiftPolicySnapshot: {
          shiftStartTime: '09:00',
          shiftEndTime: '18:00',
          crossesMidnight: false,
          earlyCheckInBufferMinutes: 30,
          graceMinutes: 15,
          standardWorkMinutes: 480,
          fullDayThresholdMinutes: 420,
          halfDayThresholdMinutes: 240,
          maxBreakMinutes: 60,
          timezone: 'Asia/Kolkata',
        },
        checkInTime: new Date(`${date}T09:00:00Z`),
        checkOutTime: new Date(`${date}T18:00:00Z`),
        status: 'PRESENT',
        approvalStatus: 'APPROVED',
        grossMinutes: 540,
        netWorkedMinutes: 480,
        totalBreakMinutes: 60,
        createdBy: artisanUser._id,
      });
    }

    // Calculate payment
    const payRes = await apiRequest('/api/payments/', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan1._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: '2026-12-01',
        periodEnd: '2026-12-10',
        paymentType: 'ATTENDANCE_WAGE',
      },
    });

    assert.equal(payRes.status, 201);
    const payment = payRes.data.data.payment;
    assert.equal(payment.presentDays, 10);
    assert.equal(payment.halfDays, 0);
    assert.equal(payment.rateAmount, 500);
    assert.equal(payment.rateType, 'DAILY');
    assert.equal(payment.grossAmount, 5000); // 10 days × 500
    assert.equal(payment.netAmount, 5000);
    assert.equal(payment.status, 'PENDING');
    assert.ok(payment.wageRate);
  });

  it('2. Artisan-specific wage rate overrides cluster default', async () => {
    // Create cluster default rate
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'DAILY',
        rateAmount: 400,
        effectiveFrom: '2026-11-01',
      },
    });

    // Create artisan-specific rate (higher)
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        artisan: artisan1._id.toString(),
        rateType: 'DAILY',
        rateAmount: 600,
        effectiveFrom: '2026-11-01',
      },
    });

    // Create attendance for artisan1
    await ArtisanAttendance.create({
      artisan: artisan1._id,
      user: artisanUser._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-05',
      shiftPolicySnapshot: {
        shiftStartTime: '09:00',
        shiftEndTime: '18:00',
        crossesMidnight: false,
        earlyCheckInBufferMinutes: 30,
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 420,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
      checkInTime: new Date('2026-12-05T09:00:00Z'),
      checkOutTime: new Date('2026-12-05T18:00:00Z'),
      status: 'PRESENT',
      approvalStatus: 'APPROVED',
      grossMinutes: 540,
      netWorkedMinutes: 480,
      totalBreakMinutes: 60,
      createdBy: artisanUser._id,
    });

    // Calculate payment - should use artisan-specific rate
    const payRes = await apiRequest('/api/payments/', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan1._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: '2026-12-05',
        periodEnd: '2026-12-05',
        paymentType: 'ATTENDANCE_WAGE',
      },
    });

    assert.equal(payRes.status, 201);
    assert.equal(payRes.data.data.payment.rateAmount, 600); // Artisan-specific, not 400
    assert.equal(payRes.data.data.payment.grossAmount, 600);
  });

  it('3. HOURLY wage calculation based on netWorkedMinutes', async () => {
    // Create HOURLY wage rate
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'HOURLY',
        rateAmount: 75,
        effectiveFrom: '2026-11-01',
      },
    });

    // Create attendance with 8 hours (480 minutes)
    await ArtisanAttendance.create({
      artisan: artisan1._id,
      user: artisanUser._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-06',
      shiftPolicySnapshot: {
        shiftStartTime: '09:00',
        shiftEndTime: '18:00',
        crossesMidnight: false,
        earlyCheckInBufferMinutes: 30,
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 420,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
      checkInTime: new Date('2026-12-06T09:00:00Z'),
      checkOutTime: new Date('2026-12-06T18:00:00Z'),
      status: 'PRESENT',
      approvalStatus: 'APPROVED',
      grossMinutes: 540,
      netWorkedMinutes: 480,
      totalBreakMinutes: 60,
      createdBy: artisanUser._id,
    });

    const payRes = await apiRequest('/api/payments/', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan1._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: '2026-12-06',
        periodEnd: '2026-12-06',
        paymentType: 'ATTENDANCE_WAGE',
      },
    });

    assert.equal(payRes.status, 201);
    assert.equal(payRes.data.data.payment.totalNetMinutes, 480);
    assert.equal(payRes.data.data.payment.rateAmount, 75);
    assert.equal(payRes.data.data.payment.grossAmount, 600); // (480 / 60) × 75 = 8 × 75
  });

  it('4. Payment approval workflow', async () => {
    // Create wage rate
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'DAILY',
        rateAmount: 500,
        effectiveFrom: '2026-11-01',
      },
    });

    // Create attendance
    await ArtisanAttendance.create({
      artisan: artisan1._id,
      user: artisanUser._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-07',
      shiftPolicySnapshot: {
        shiftStartTime: '09:00',
        shiftEndTime: '18:00',
        crossesMidnight: false,
        earlyCheckInBufferMinutes: 30,
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 420,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
      checkInTime: new Date('2026-12-07T09:00:00Z'),
      checkOutTime: new Date('2026-12-07T18:00:00Z'),
      status: 'PRESENT',
      approvalStatus: 'APPROVED',
      grossMinutes: 540,
      netWorkedMinutes: 480,
      createdBy: artisanUser._id,
    });

    // Create payment
    const createRes = await apiRequest('/api/payments/', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan1._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: '2026-12-07',
        periodEnd: '2026-12-07',
        paymentType: 'ATTENDANCE_WAGE',
      },
    });
    const paymentId = createRes.data.data.payment._id;

    // Approve payment
    const approveRes = await apiRequest(`/api/payments/${paymentId}/approve`, {
      method: 'PATCH',
      token: financeToken,
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.data.payment.status, 'APPROVED');
    assert.ok(approveRes.data.data.payment.approvedBy);
    assert.ok(approveRes.data.data.payment.approvedAt);
  });

  it('5. Mark approved payment as paid', async () => {
    // Setup wage + attendance
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'DAILY',
        rateAmount: 500,
        effectiveFrom: '2026-11-01',
      },
    });

    await ArtisanAttendance.create({
      artisan: artisan1._id,
      user: artisanUser._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-08',
      shiftPolicySnapshot: {
        shiftStartTime: '09:00',
        shiftEndTime: '18:00',
        crossesMidnight: false,
        earlyCheckInBufferMinutes: 30,
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 420,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
      checkInTime: new Date('2026-12-08T09:00:00Z'),
      checkOutTime: new Date('2026-12-08T18:00:00Z'),
      status: 'PRESENT',
      approvalStatus: 'APPROVED',
      grossMinutes: 540,
      netWorkedMinutes: 480,
      createdBy: artisanUser._id,
    });

    const createRes = await apiRequest('/api/payments/', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan1._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: '2026-12-08',
        periodEnd: '2026-12-08',
        paymentType: 'ATTENDANCE_WAGE',
      },
    });
    const paymentId = createRes.data.data.payment._id;

    // Cannot mark as paid before approval
    const paidBeforeApproveRes = await apiRequest(`/api/payments/${paymentId}/paid`, {
      method: 'PATCH',
      token: financeToken,
    });
    assert.equal(paidBeforeApproveRes.status, 409);
    assert.ok(paidBeforeApproveRes.data.message.includes('Approve first'));

    // Approve first
    await apiRequest(`/api/payments/${paymentId}/approve`, {
      method: 'PATCH',
      token: financeToken,
    });

    // Now mark as paid
    const paidRes = await apiRequest(`/api/payments/${paymentId}/paid`, {
      method: 'PATCH',
      token: financeToken,
    });
    assert.equal(paidRes.status, 200);
    assert.equal(paidRes.data.data.payment.status, 'PAID');
    assert.ok(paidRes.data.data.payment.paidAt);
    assert.ok(paidRes.data.data.payment.paidBy);
  });

  it('6. Duplicate payment prevention', async () => {
    // Setup
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'DAILY',
        rateAmount: 500,
        effectiveFrom: '2026-11-01',
      },
    });

    await ArtisanAttendance.create({
      artisan: artisan1._id,
      user: artisanUser._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-09',
      shiftPolicySnapshot: {
        shiftStartTime: '09:00',
        shiftEndTime: '18:00',
        crossesMidnight: false,
        earlyCheckInBufferMinutes: 30,
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 420,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
      checkInTime: new Date('2026-12-09T09:00:00Z'),
      checkOutTime: new Date('2026-12-09T18:00:00Z'),
      status: 'PRESENT',
      approvalStatus: 'APPROVED',
      grossMinutes: 540,
      netWorkedMinutes: 480,
      createdBy: artisanUser._id,
    });

    // Create first payment
    const first = await apiRequest('/api/payments/', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan1._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: '2026-12-09',
        periodEnd: '2026-12-09',
        paymentType: 'ATTENDANCE_WAGE',
      },
    });
    assert.equal(first.status, 201);

    // Attempt duplicate payment - should fail with 409
    const duplicate = await apiRequest('/api/payments/', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan1._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: '2026-12-09',
        periodEnd: '2026-12-09',
        paymentType: 'ATTENDANCE_WAGE',
      },
    });
    assert.equal(duplicate.status, 409);
    assert.ok(duplicate.data.message.includes('already exists'));
  });

  it('7. Concurrent duplicate payment creation (database index enforcement)', async () => {
    // Setup
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'DAILY',
        rateAmount: 500,
        effectiveFrom: '2026-11-01',
      },
    });

    await ArtisanAttendance.create({
      artisan: artisan1._id,
      user: artisanUser._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-10',
      shiftPolicySnapshot: {
        shiftStartTime: '09:00',
        shiftEndTime: '18:00',
        crossesMidnight: false,
        earlyCheckInBufferMinutes: 30,
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 420,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
      checkInTime: new Date('2026-12-10T09:00:00Z'),
      checkOutTime: new Date('2026-12-10T18:00:00Z'),
      status: 'PRESENT',
      approvalStatus: 'APPROVED',
      grossMinutes: 540,
      netWorkedMinutes: 480,
      createdBy: artisanUser._id,
    });

    // Send two concurrent requests
    const payload = {
      artisan: artisan1._id.toString(),
      cluster: clusterA._id.toString(),
      periodStart: '2026-12-10',
      periodEnd: '2026-12-10',
      paymentType: 'ATTENDANCE_WAGE',
    };

    const [res1, res2] = await Promise.all([
      apiRequest('/api/payments/', { method: 'POST', token: financeToken, body: payload }),
      apiRequest('/api/payments/', { method: 'POST', token: financeToken, body: payload }),
    ]);

    // One should succeed (201), one should fail (409)
    const statuses = [res1.status, res2.status].sort();
    assert.deepEqual(statuses, [201, 409]);
  });

  it('8. Invalid artisan/cluster combination', async () => {
    // artisan3 belongs to clusterB, not clusterA
    const invalidRes = await apiRequest('/api/payments/', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan3._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: '2026-12-01',
        periodEnd: '2026-12-01',
        paymentType: 'ATTENDANCE_WAGE',
      },
    });

    assert.equal(invalidRes.status, 403);
    assert.ok(invalidRes.data.message.includes('does not belong'));
  });

  it('9. Invalid payment status transitions', async () => {
    // Setup
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'DAILY',
        rateAmount: 500,
        effectiveFrom: '2026-11-01',
      },
    });

    await ArtisanAttendance.create({
      artisan: artisan1._id,
      user: artisanUser._id,
      cluster: clusterA._id,
      attendanceDate: '2026-12-11',
      shiftPolicySnapshot: {
        shiftStartTime: '09:00',
        shiftEndTime: '18:00',
        crossesMidnight: false,
        earlyCheckInBufferMinutes: 30,
        graceMinutes: 15,
        standardWorkMinutes: 480,
        fullDayThresholdMinutes: 420,
        halfDayThresholdMinutes: 240,
        maxBreakMinutes: 60,
        timezone: 'Asia/Kolkata',
      },
      checkInTime: new Date('2026-12-11T09:00:00Z'),
      checkOutTime: new Date('2026-12-11T18:00:00Z'),
      status: 'PRESENT',
      approvalStatus: 'APPROVED',
      grossMinutes: 540,
      netWorkedMinutes: 480,
      createdBy: artisanUser._id,
    });

    const createRes = await apiRequest('/api/payments/', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan1._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: '2026-12-11',
        periodEnd: '2026-12-11',
        paymentType: 'ATTENDANCE_WAGE',
      },
    });
    const paymentId = createRes.data.data.payment._id;

    // Attempt to approve already approved
    await apiRequest(`/api/payments/${paymentId}/approve`, {
      method: 'PATCH',
      token: financeToken,
    });

    const reapproveRes = await apiRequest(`/api/payments/${paymentId}/approve`, {
      method: 'PATCH',
      token: financeToken,
    });
    assert.equal(reapproveRes.status, 409);
    assert.ok(reapproveRes.data.message.includes('Cannot approve'));
  });

  it('10. Payment history consistency and summary', async () => {
    // Setup wage rate
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'DAILY',
        rateAmount: 500,
        effectiveFrom: '2026-11-01',
      },
    });

    // Create 3 payments across different dates
    for (let day = 15; day <= 17; day++) {
      await ArtisanAttendance.create({
        artisan: artisan1._id,
        user: artisanUser._id,
        cluster: clusterA._id,
        attendanceDate: `2026-12-${day}`,
        shiftPolicySnapshot: {
          shiftStartTime: '09:00',
          shiftEndTime: '18:00',
          crossesMidnight: false,
          earlyCheckInBufferMinutes: 30,
          graceMinutes: 15,
          standardWorkMinutes: 480,
          fullDayThresholdMinutes: 420,
          halfDayThresholdMinutes: 240,
          maxBreakMinutes: 60,
          timezone: 'Asia/Kolkata',
        },
        checkInTime: new Date(`2026-12-${day}T09:00:00Z`),
        checkOutTime: new Date(`2026-12-${day}T18:00:00Z`),
        status: 'PRESENT',
        approvalStatus: 'APPROVED',
        grossMinutes: 540,
        netWorkedMinutes: 480,
        createdBy: artisanUser._id,
      });

      await apiRequest('/api/payments/', {
        method: 'POST',
        token: financeToken,
        body: {
          artisan: artisan1._id.toString(),
          cluster: clusterA._id.toString(),
          periodStart: `2026-12-${day}`,
          periodEnd: `2026-12-${day}`,
          paymentType: 'ATTENDANCE_WAGE',
        },
      });
    }

    // List payments
    const listRes = await apiRequest('/api/payments/', {
      token: financeToken,
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.data.payments.length, 3);

    // Get summary
    const summaryRes = await apiRequest('/api/payments/summary', {
      token: financeToken,
    });
    assert.equal(summaryRes.status, 200);
    assert.equal(summaryRes.data.data.pending, 3);
    assert.equal(summaryRes.data.data.approved, 0);
    assert.equal(summaryRes.data.data.paid, 0);

    // Approve all 3
    for (const payment of listRes.data.data.payments) {
      await apiRequest(`/api/payments/${payment._id}/approve`, {
        method: 'PATCH',
        token: financeToken,
      });
    }

    // Check summary again
    const summaryRes2 = await apiRequest('/api/payments/summary', {
      token: financeToken,
    });
    assert.equal(summaryRes2.data.data.pending, 0);
    assert.equal(summaryRes2.data.data.approved, 3);

    // Mark 2 as paid
    const listRes2 = await apiRequest('/api/payments/', { token: financeToken });
    await apiRequest(`/api/payments/${listRes2.data.data.payments[0]._id}/paid`, {
      method: 'PATCH',
      token: financeToken,
    });
    await apiRequest(`/api/payments/${listRes2.data.data.payments[1]._id}/paid`, {
      method: 'PATCH',
      token: financeToken,
    });

    // Final summary
    const summaryRes3 = await apiRequest('/api/payments/summary', {
      token: financeToken,
    });
    assert.equal(summaryRes3.data.data.pending, 0);
    assert.equal(summaryRes3.data.data.approved, 1);
    assert.equal(summaryRes3.data.data.paid, 2);
    assert.equal(summaryRes3.data.data.totalPaidAmount, 1000); // 2 × 500
  });

  it('11. Cancels only pending records and exports payroll CSV', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const createRes = await apiRequest('/api/payments', {
      method: 'POST',
      token: financeToken,
      body: {
        artisan: artisan1._id.toString(),
        cluster: clusterA._id.toString(),
        periodStart: today,
        periodEnd: today,
        paymentType: 'BONUS',
        grossAmount: 125,
      },
    });
    const paymentId = createRes.data.data.payment._id;

    const cancelRes = await apiRequest(`/api/payments/${paymentId}/cancel`, {
      method: 'PATCH',
      token: financeToken,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.data.payment.status, 'CANCELLED');

    const repeatCancel = await apiRequest(`/api/payments/${paymentId}/cancel`, {
      method: 'PATCH',
      token: financeToken,
    });
    assert.equal(repeatCancel.status, 409);

    const csvRes = await fetch(`${baseUrl}/api/payments/export.csv?status=CANCELLED`, {
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type'), /text\/csv/);
    assert.match(await csvRes.text(), /CANCELLED/);
  });

  it('12. Bulk-generates payroll for active cluster artisans', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'DAILY',
        rateAmount: 500,
        effectiveFrom: today,
      },
    });

    const response = await apiRequest('/api/payments/bulk', {
      method: 'POST',
      token: financeToken,
      body: {
        cluster: clusterA._id.toString(),
        periodStart: today,
        periodEnd: today,
        paymentType: 'ATTENDANCE_WAGE',
      },
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    assert.equal(response.data.data.created, 2);
    assert.equal(response.data.data.failed, 0);
  });

  it('13. Allocates only QC-approved quantities and prevents reusing progress', async () => {
    await PaymentRecord.init();
    await PaymentProductionAllocation.init();
    const today = new Date().toISOString().slice(0, 10);
    const productId = new mongoose.Types.ObjectId();
    const orderId = new mongoose.Types.ObjectId();
    const plan = await ProductionPlan.create({
      planNumber: `PAY-PLAN-${RUN_TAG}`,
      order: orderId,
      cluster: clusterA._id,
      plannedStartDate: new Date(today),
      plannedEndDate: new Date(today),
      status: 'QC_APPROVED',
      items: [{
        product: productId,
        productNameSnapshot: 'Piece Rate Product',
        productCodeSnapshot: `PR${RUN_TAG.slice(-5)}`,
        unit: 'piece',
        orderedQuantity: 5,
        remainingQuantity: 5,
      }],
      createdBy: managerUser._id,
    });
    const batch = await ProductionBatch.create({
      batchNumber: `PAY-BATCH-${RUN_TAG}`,
      productionPlan: plan._id,
      order: orderId,
      cluster: clusterA._id,
      product: productId,
      unit: 'piece',
      plannedQuantity: 5,
      remainingQuantity: 5,
      status: 'QC_APPROVED',
      scheduledStartDate: new Date(today),
      scheduledEndDate: new Date(today),
      createdBy: managerUser._id,
    });
    await ProductionProgress.create({
      productionPlan: plan._id,
      productionBatch: batch._id,
      cluster: clusterA._id,
      product: productId,
      artisan: artisan1._id,
      goodQuantityDelta: 4,
      cumulativeBatchGoodQuantity: 4,
      cumulativeBatchRejectedQuantity: 0,
      recordedBy: managerUser._id,
      createdAt: new Date(`${today}T09:00:00.000Z`),
    });
    await ProductionProgress.create({
      productionPlan: plan._id,
      productionBatch: batch._id,
      cluster: clusterA._id,
      product: productId,
      artisan: artisan2._id,
      goodQuantityDelta: 1,
      cumulativeBatchGoodQuantity: 5,
      cumulativeBatchRejectedQuantity: 0,
      recordedBy: managerUser._id,
      createdAt: new Date(`${today}T10:00:00.000Z`),
    });
    await QCInspection.create({
      inspectionNumber: `PAY-QCI-${RUN_TAG}`,
      productionBatch: batch._id,
      product: productId,
      cluster: clusterA._id,
      inspector: adminUser._id,
      inspectedQuantity: 5,
      acceptedQuantity: 3,
      rejectedQuantity: 2,
      decision: 'APPROVED',
      createdBy: adminUser._id,
    });
    await apiRequest('/api/payments/wage-rates', {
      method: 'POST',
      token: managerToken,
      body: {
        cluster: clusterA._id.toString(),
        rateType: 'PIECE_RATE',
        rateAmount: 20,
        effectiveFrom: today,
      },
    });
    assert.equal(await ProductionBatch.countDocuments({ cluster: clusterA._id, status: 'QC_APPROVED' }), 1);
    assert.equal(await ProductionProgress.countDocuments({ productionBatch: batch._id }), 2);
    assert.equal(await QCInspection.countDocuments({ productionBatch: batch._id, decision: 'APPROVED' }), 1);
    const payload = {
      artisan: artisan1._id.toString(),
      cluster: clusterA._id.toString(),
      periodStart: today,
      periodEnd: today,
      paymentType: 'PIECE_RATE',
    };
    const created = await apiRequest('/api/payments', {
      method: 'POST',
      token: financeToken,
      body: payload,
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.data.payment.grossAmount, 60);
    assert.equal(created.data.data.payment.productionAllocations[0].quantity, 3);
    assert.equal(
      created.data.data.payment.productionAllocations[0].qcInspection._id,
      (await QCInspection.findOne())._id.toString()
    );

    const reused = await apiRequest('/api/payments', {
      method: 'POST',
      token: financeToken,
      body: { ...payload, periodStart: new Date(new Date(today).getTime() - 86400000).toISOString().slice(0, 10) },
    });
    assert.equal(reused.status, 409);
  });
});
