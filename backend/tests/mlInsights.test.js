import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { ArtisanAssignment } from '../src/models/artisanAssignment.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Order } from '../src/models/order.model.js';
import { User } from '../src/models/user.model.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_ml_insights_test';
const TEST_JWT_SECRET = 'kaira-ml-test-jwt-secret-key-at-least-32-chars';
const RUN_TAG = `ML${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, {
    expiresIn: '1h',
  });
}

function previousMonthDate(monthsAgo) {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 15, 12)
  );
}

function mlResponse() {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      horizonDays: 30,
      asOfDate: new Date().toISOString().slice(0, 10),
      demandForecast: { sufficientData: false, products: [] },
      salesForecast: { sufficientData: false, forecast: [] },
      inventoryPrediction: { items: [] },
      productionPlan: { priorities: [], workload: [], workloadSuggestions: [] },
    }),
  };
}

describe('ML Insights API', () => {
  let server;
  let baseUrl;
  let manager;
  let managerToken;
  let qualityInspector;
  let qualityToken;
  let clusterA;
  let clusterB;
  let mlRequests;
  let sentPayloads;
  let simulateMlFailure = false;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    await Promise.all([
      Order.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    manager = await User.create({
      name: 'ML Cluster Manager',
      email: `${RUN_TAG.toLowerCase()}-manager@example.test`,
      password: 'M12-Test@2026',
      role: 'CLUSTER_MANAGER',
    });
    const otherManager = await User.create({
      name: 'Other Cluster Manager',
      email: `${RUN_TAG.toLowerCase()}-other@example.test`,
      password: 'M12-Test@2026',
      role: 'CLUSTER_MANAGER',
    });
    qualityInspector = await User.create({
      name: 'ML Quality Inspector',
      email: `${RUN_TAG.toLowerCase()}-quality@example.test`,
      password: 'M12-Test@2026',
      role: 'QUALITY_INSPECTOR',
    });
    managerToken = issueToken(manager);
    qualityToken = issueToken(qualityInspector);

    clusterA = await Cluster.create({
      clusterName: 'ML Cluster A',
      clusterCode: `${RUN_TAG}A`,
      village: 'Village A',
      district: 'District A',
      state: 'State A',
      address: 'Test address A',
      manager: manager._id,
      contactNumber: '+91 9876543210',
    });
    clusterB = await Cluster.create({
      clusterName: 'ML Cluster B',
      clusterCode: `${RUN_TAG}B`,
      village: 'Village B',
      district: 'District B',
      state: 'State B',
      address: 'Test address B',
      manager: otherManager._id,
      contactNumber: '+91 9876543211',
    });

    const productA = new mongoose.Types.ObjectId();
    const productB = new mongoose.Types.ObjectId();
    for (let monthOffset = 3; monthOffset >= 1; monthOffset -= 1) {
      const monthDate = previousMonthDate(monthOffset);
      await Order.create([
        {
          orderNumber: `${RUN_TAG}-A-${monthOffset}`,
          customer: new mongoose.Types.ObjectId(),
          cluster: clusterA._id,
          orderDate: monthDate,
          status: 'COMPLETED',
          orderItems: [{
            product: productA,
            productName: 'Cluster A Basket',
            productCode: 'A-BASKET',
            quantity: 5 + monthOffset,
            unit: 'piece',
            unitPrice: 100,
            subtotal: 1000,
            taxAmount: 0,
            total: 1000,
          }],
          subtotal: 1000,
          totalDiscount: 0,
          totalTax: 0,
          grandTotal: 1000,
          createdBy: manager._id,
        },
        {
          orderNumber: `${RUN_TAG}-B-${monthOffset}`,
          customer: new mongoose.Types.ObjectId(),
          cluster: clusterB._id,
          orderDate: monthDate,
          status: 'COMPLETED',
          orderItems: [{
            product: productB,
            productName: 'Cluster B Mat',
            productCode: 'B-MAT',
            quantity: 100,
            unit: 'piece',
            unitPrice: 100,
            subtotal: 10000,
            taxAmount: 0,
            total: 10000,
          }],
          subtotal: 10000,
          totalDiscount: 0,
          totalTax: 0,
          grandTotal: 10000,
          createdBy: otherManager._id,
        },
      ]);
    }

    mlRequests = 0;
    sentPayloads = [];
    const app = createApp({
      jwtSecret: TEST_JWT_SECRET,
      mlServiceUrl: 'http://ml-service.test',
      mlFetchFn: async (_url, options) => {
        mlRequests += 1;
        sentPayloads.push(JSON.parse(options.body));
        if (simulateMlFailure) {
          throw new Error('test service unavailable');
        }
        return mlResponse();
      },
    });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await Promise.all([
      Order.deleteMany({}),
      ArtisanAssignment.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
  });

  it('authenticates requests and confines aggregated market history to the manager cluster', async () => {
    const unauthorized = await fetch(`${baseUrl}/api/ml-insights`);
    assert.equal(unauthorized.status, 401);

    const response = await fetch(
      `${baseUrl}/api/ml-insights?cluster=${clusterA._id}&horizonDays=30`,
      { headers: { Authorization: `Bearer ${managerToken}` } }
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.demandForecast.sufficientData, false);
    assert.equal(mlRequests, 1);
    assert.deepEqual(
      sentPayloads[0].demandHistory.map((product) => product.productName),
      ['Cluster A Basket']
    );
    assert.equal(
      sentPayloads[0].salesHistory.reduce((sum, point) => sum + point.value, 0),
      3000
    );

    const denied = await fetch(
      `${baseUrl}/api/ml-insights?cluster=${clusterB._id}`,
      { headers: { Authorization: `Bearer ${managerToken}` } }
    );
    assert.equal(denied.status, 403);
    assert.equal(mlRequests, 1);
  });

  it('omits demand and sales context from quality-inspector responses', async () => {
    const response = await fetch(
      `${baseUrl}/api/ml-insights?cluster=${clusterA._id}`,
      { headers: { Authorization: `Bearer ${qualityToken}` } }
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(sentPayloads[1].demandHistory.length, 0);
    assert.equal(sentPayloads[1].salesHistory.length, 0);
    assert.equal(body.data.demandForecast, null);
    assert.equal(body.data.salesForecast, null);
  });

  it('counts cluster artisans assignments across orders for workload suggestions', async () => {
    const artisan = await Artisan.create({
      user: manager._id,
      artisanCode: `${RUN_TAG}ARTISAN`,
      cluster: clusterA._id,
      phoneNumber: '+91 9876543212',
      address: 'Test artisan address',
    });
    await ArtisanAssignment.create({
      productionBatch: new mongoose.Types.ObjectId(),
      productionPlan: new mongoose.Types.ObjectId(),
      cluster: clusterA._id,
      artisan: artisan._id,
      assignedQuantity: 4,
      expectedCompletionDate: new Date(Date.now() + 86400000),
      assignedBy: manager._id,
      status: 'IN_PROGRESS',
    });

    const response = await fetch(
      `${baseUrl}/api/ml-insights?cluster=${clusterA._id}`,
      { headers: { Authorization: `Bearer ${managerToken}` } }
    );

    assert.equal(response.status, 200);
    assert.deepEqual(
      sentPayloads[sentPayloads.length - 1].production.artisans,
      [{
        artisanId: artisan._id.toString(),
        name: manager.name,
        activeAssignmentCount: 1,
      }]
    );
  });

  it('rejects unsupported forecast periods before calling the ML service', async () => {
    const response = await fetch(
      `${baseUrl}/api/ml-insights?horizonDays=15`,
      { headers: { Authorization: `Bearer ${managerToken}` } }
    );
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.match(body.message, /horizonDays must be 30, 60, or 90/);
    assert.equal(mlRequests, 3);
  });

  it('returns an explicit service-unavailable error when FastAPI cannot be reached', async () => {
    simulateMlFailure = true;
    const response = await fetch(
      `${baseUrl}/api/ml-insights?cluster=${clusterA._id}`,
      { headers: { Authorization: `Bearer ${managerToken}` } }
    );
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.match(body.message, /ML insights service is unavailable/);
    simulateMlFailure = false;
  });
});
