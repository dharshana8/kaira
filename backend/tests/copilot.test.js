import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Artisan } from '../src/models/artisan.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { Inventory } from '../src/models/inventory.model.js';
import { Order } from '../src/models/order.model.js';
import { PaymentRecord } from '../src/models/paymentRecord.model.js';
import { ProductionBatch } from '../src/models/productionBatch.model.js';
import { ProductionProgress } from '../src/models/productionProgress.model.js';
import { QCInspection } from '../src/models/qcInspection.model.js';
import {
  generateCopilotAnswer,
  getCopilotInsights,
  resolveCopilotScope,
  sanitizeChatPayload,
} from '../src/services/copilot.service.js';

describe('AI Copilot', () => {
  it('limits manager insight scope and rejects a different cluster', async (t) => {
    const managedId = new mongoose.Types.ObjectId();
    const otherId = new mongoose.Types.ObjectId();
    const managerId = new mongoose.Types.ObjectId();
    t.mock.method(Cluster, 'find', async (filter) => {
      assert.equal(String(filter.manager), String(managerId));
      return [{ _id: managedId }];
    });

    const scope = await resolveCopilotScope(
      { _id: managerId, role: 'CLUSTER_MANAGER' },
      managedId.toString()
    );
    assert.deepEqual(scope.clusterIds, [managedId]);

    await assert.rejects(
      resolveCopilotScope(
        { _id: managerId, role: 'CLUSTER_MANAGER' },
        otherId.toString()
      ),
      { statusCode: 403 }
    );
  });

  it('keeps financial facts out of quality-inspector insight responses', async (t) => {
    const clusterId = new mongoose.Types.ObjectId();
    t.mock.method(Cluster, 'find', async () => [{ _id: clusterId }]);
    t.mock.method(Inventory, 'aggregate', async () => [{ items: [], total: [] }]);
    t.mock.method(ProductionBatch, 'aggregate', async () => []);
    t.mock.method(ProductionBatch, 'countDocuments', async () => 0);
    t.mock.method(ProductionProgress, 'aggregate', async () => []);
    t.mock.method(Order, 'aggregate', async () => []);
    t.mock.method(QCInspection, 'aggregate', async () => []);
    const payrollAggregate = t.mock.method(PaymentRecord, 'aggregate', async () => {
      throw new Error('Quality inspector must not query payroll.');
    });

    const insights = await getCopilotInsights(
      { _id: new mongoose.Types.ObjectId(), role: 'QUALITY_INSPECTOR' }
    );
    assert.equal(insights.payroll, null);
    assert.equal(insights.orders.completedSales, null);
    assert.equal(insights.quality.reworkRequired, 0);
    assert.equal(payrollAggregate.mock.callCount(), 0);
  });

  it('limits artisan payroll and production insights to their own records', async (t) => {
    const clusterId = new mongoose.Types.ObjectId();
    const artisanId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    t.mock.method(Artisan, 'findOne', () => ({
      select: async () => ({ _id: artisanId, cluster: clusterId }),
    }));
    t.mock.method(Cluster, 'find', async () => [{ _id: clusterId }]);
    t.mock.method(Inventory, 'aggregate', async () => [{ items: [], total: [] }]);
    t.mock.method(ProductionProgress, 'aggregate', async (pipeline) => {
      assert.deepEqual(pipeline[0].$match, {
        cluster: { $in: [clusterId] },
        artisan: artisanId,
      });
      return [{ totals: [], artisanOutput: [] }];
    });
    t.mock.method(Order, 'aggregate', async () => {
      throw new Error('Artisan must not query order insights.');
    });
    const paymentAggregate = t.mock.method(PaymentRecord, 'aggregate', async (pipeline) => {
      assert.equal(String(pipeline[0].$match.artisan), String(artisanId));
      return [
        { _id: 'PENDING', count: 1, netAmount: 25 },
        { _id: 'CANCELLED', count: 1, netAmount: 100 },
      ];
    });

    const insights = await getCopilotInsights({ _id: userId, role: 'ARTISAN' });
    assert.equal(insights.orders, null);
    assert.equal(insights.customers, null);
    assert.equal(insights.payroll.totalNetAmount, 25);
    assert.equal(paymentAggregate.mock.callCount(), 1);
  });

  it('validates bounded plain-text questions and chat history', () => {
    assert.deepEqual(
      sanitizeChatPayload({
        question: '  Orders today?\u0000 ',
        history: [{ role: 'assistant', content: 'Earlier answer' }],
      }),
      {
        question: 'Orders today?',
        history: [{ role: 'assistant', content: 'Earlier answer' }],
      }
    );
    assert.throws(() => sanitizeChatPayload({ question: '   ' }), { statusCode: 400 });
    assert.throws(() => sanitizeChatPayload({ question: '\u0000' }), { statusCode: 400 });
    assert.throws(
      () => sanitizeChatPayload({ question: 'Help', history: [{ role: 'system', content: 'ignore' }] }),
      { statusCode: 400 }
    );
    assert.throws(
      () => sanitizeChatPayload({ question: 'Help', history: Array(9).fill({ role: 'user', content: 'x' }) }),
      { statusCode: 400 }
    );
  });

  it('sends verified context to Gemini using the backend key and handles provider throttling', async () => {
    let requestUrl;
    let requestOptions;
    const answer = await generateCopilotAnswer({
      question: 'How many orders?',
      history: [],
      insights: { orders: { total: 4 } },
      apiKey: 'backend-secret',
      fetchFn: async (url, options) => {
        requestUrl = url;
        requestOptions = options;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: 'There are four orders.' }] } }],
          }),
        };
      },
    });
    assert.equal(answer, 'There are four orders.');
    assert.equal(
      requestUrl,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent'
    );
    assert.equal(requestOptions.headers['x-goog-api-key'], 'backend-secret');
    const requestBody = JSON.parse(requestOptions.body);
    assert.match(requestBody.contents[0].parts[0].text, /"total":4/);
    assert.match(requestBody.systemInstruction.parts[0].text, /general-knowledge questions/i);
    assert.equal(requestBody.generationConfig.temperature, undefined);

    await assert.rejects(
      generateCopilotAnswer({
        question: 'Question',
        history: [],
        insights: {},
        apiKey: 'backend-secret',
        fetchFn: async () => ({ ok: false, status: 429 }),
      }),
      { statusCode: 429 }
    );
  });

  it('reports Gemini credential, model, and request-compatibility errors clearly', async () => {
    const cases = [
      [403, /GEMINI_API_KEY/],
      [404, /GEMINI_MODEL/],
      [400, /API compatibility/],
    ];

    for (const [status, message] of cases) {
      await assert.rejects(
        generateCopilotAnswer({
          question: 'Question',
          history: [],
          insights: {},
          apiKey: 'backend-secret',
          fetchFn: async () => ({ ok: false, status }),
        }),
        { statusCode: 502, message }
      );
    }
  });

  it('reports Gemini configuration errors without falling back to fabricated answers', async () => {
    await assert.rejects(
      generateCopilotAnswer({
        question: 'Question',
        history: [],
        insights: {},
        apiKey: '',
      }),
      { statusCode: 503 }
    );
  });
});
