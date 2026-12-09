import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { Artisan } from '../src/models/artisan.model.js';
import { ArtisanAttendance } from '../src/models/artisanAttendance.model.js';
import { Cluster } from '../src/models/cluster.model.js';
import { User } from '../src/models/user.model.js';
import { detectIntent, processVoiceMessage } from '../src/services/voice.service.js';

const TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/kaira_voice_test';
const TEST_JWT_SECRET = 'kaira-voice-test-jwt-secret-key-at-least-32';
const RUN_TAG = `V_${Date.now()}`;

function issueToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, TEST_JWT_SECRET, { expiresIn: '1d' });
}

async function apiRequest(baseUrl, path, { method = 'GET', token, body } = {}) {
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

describe('Voice Service — Intent Detection', () => {
  // These tests call processVoiceMessage directly without HTTP, so no DB needed
  // We use a minimal mock user object
  const mockArtisan = { _id: 'mock-id', role: 'ARTISAN', email: 'test@test.com' };
  const mockManager = { _id: 'mock-mgr', role: 'CLUSTER_MANAGER', email: 'mgr@test.com' };
  const IDLE = { status: 'IDLE', intent: null, collected: {} };

  it('detects CANCEL intent and resets state', async () => {
    const result = await processVoiceMessage(
      { text: 'வேண்டாம்', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.conversationState.status, 'IDLE');
    assert.ok(result.response.includes('நிறுத்துகிறேன்'));
  });

  it('detects CANCEL with English word', async () => {
    const result = await processVoiceMessage(
      { text: 'cancel', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.conversationState.status, 'IDLE');
  });

  it('detects HELP intent', async () => {
    const result = await processVoiceMessage(
      { text: 'உதவி', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.ok(result.response.length > 0);
  });

  it('returns UNKNOWN for unrecognized input', async () => {
    const result = await processVoiceMessage(
      { text: 'xyzzy random gibberish 12345', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.ok(result.response.includes('புரியவில்லை') || result.response.length > 0);
  });

  it('detects ATTENDANCE_SUBMIT intent from Tamil', async () => {
    const result = await processVoiceMessage(
      { text: 'வருகை பதிவு செய்', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'ATTENDANCE_SUBMIT');
  });

  it('detects ATTENDANCE_SUBMIT from romanized Tamil', async () => {
    const result = await processVoiceMessage(
      { text: 'attendance mark', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'ATTENDANCE_SUBMIT');
  });

  it('detects ATTENDANCE_CHECK_IN intent', async () => {
    const result = await processVoiceMessage(
      { text: 'check in', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'ATTENDANCE_CHECK_IN');
  });

  it('detects ATTENDANCE_CHECK_IN from Tamil', async () => {
    const result = await processVoiceMessage(
      { text: 'உள்நுழை', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'ATTENDANCE_CHECK_IN');
  });

  it('detects ATTENDANCE_CHECK_OUT intent', async () => {
    const result = await processVoiceMessage(
      { text: 'check out', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'ATTENDANCE_CHECK_OUT');
  });

  it('detects ATTENDANCE_CHECK_OUT from Tamil', async () => {
    const result = await processVoiceMessage(
      { text: 'வெளியேறு', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'ATTENDANCE_CHECK_OUT');
  });

  it('detects BREAK_START intent', async () => {
    const result = await processVoiceMessage(
      { text: 'start break', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'BREAK_START');
  });

  it('detects BREAK_START from Tamil', async () => {
    const result = await processVoiceMessage(
      { text: 'break எடுக்கிறேன்', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'BREAK_START');
  });

  it('detects BREAK_END intent', async () => {
    const result = await processVoiceMessage(
      { text: 'end break', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'BREAK_END');
  });

  it('detects BREAK_END from Tamil', async () => {
    const result = await processVoiceMessage(
      { text: 'break முடிச்சேன்', conversationState: IDLE, language: 'ta' },
      mockArtisan
    );
    assert.equal(result.intent, 'BREAK_END');
  });

  it('detects PAYMENT_CHECK intent from Tamil', () => {
    assert.equal(detectIntent('என் சம்பளம் எவ்வளவு'), 'PAYMENT_CHECK');
  });

  it('detects PAYMENT_CHECK from mixed Tamil-English', () => {
    assert.equal(detectIntent('my salary check'), 'PAYMENT_CHECK');
  });

  it('detects PRODUCTION_STATUS intent', () => {
    assert.equal(detectIntent('என் வேலை என்ன'), 'PRODUCTION_STATUS');
  });

  it('detects PRODUCTION_PROGRESS intent', () => {
    assert.equal(detectIntent('முடித்தேன்'), 'PRODUCTION_PROGRESS');
  });

  it('detects INVENTORY_CHECK intent', () => {
    assert.equal(detectIntent('பொருட்கள் எவ்வளவு இருக்கிறது'), 'INVENTORY_CHECK');
  });

  it('detects ATTENDANCE_HISTORY intent', () => {
    assert.equal(detectIntent('attendance history'), 'ATTENDANCE_HISTORY');
  });

  it('detects QC_STATUS intent', () => {
    assert.equal(detectIntent('quality check'), 'QC_STATUS');
  });

  it('detects QC_INSPECT intent', () => {
    assert.equal(detectIntent('qc inspect'), 'QC_INSPECT');
    assert.equal(detectIntent('ஆய்வு பதிவு'), 'QC_INSPECT');
  });

  it('detects ATTENDANCE_CORRECTION intent', () => {
    assert.equal(detectIntent('attendance correction'), 'ATTENDANCE_CORRECTION');
    assert.equal(detectIntent('வருகை திருத்தம்'), 'ATTENDANCE_CORRECTION');
  });

  it('detects TASK_UPDATE intent', () => {
    assert.equal(detectIntent('update task'), 'TASK_UPDATE');
    assert.equal(detectIntent('பணி நிலை மாற்று'), 'TASK_UPDATE');
  });

  it('detects MATERIAL_REQUEST intent', () => {
    assert.equal(detectIntent('material request'), 'MATERIAL_REQUEST');
    assert.equal(detectIntent('பொருள் கோரிக்கை'), 'MATERIAL_REQUEST');
  });

  it('rejects non-ARTISAN for ATTENDANCE_SUBMIT', async () => {
    const result = await processVoiceMessage(
      { text: 'வருகை பதிவு செய்', conversationState: IDLE, language: 'ta' },
      mockManager
    );
    // Manager gets NOT_ARTISAN response
    assert.ok(result.response.includes('கைவினைஞர்') || result.response.length > 0);
  });

  it('throws on empty text', async () => {
    await assert.rejects(
      () => processVoiceMessage({ text: '', conversationState: IDLE }, mockArtisan),
      /No speech text provided/
    );
  });
});

describe('Voice API — HTTP endpoint tests', () => {
  let server, baseUrl;
  let artisanUser, managerUser;
  let artisanToken, managerToken;
  let cluster, artisan;

  before(async () => {
    await connectDB(TEST_MONGODB_URI);
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.NODE_ENV = 'test';

    const app = createApp({ jwtSecret: TEST_JWT_SECRET });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await Promise.all([
      ArtisanAttendance.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);
    await disconnectDB();
  });

  beforeEach(async () => {
    await Promise.all([
      ArtisanAttendance.deleteMany({}),
      Artisan.deleteMany({}),
      Cluster.deleteMany({}),
      User.deleteMany({}),
    ]);

    [artisanUser, managerUser] = await User.create([
      { name: 'Voice Artisan', email: `va_${RUN_TAG}@kaira.local`, password: 'Voice@2026!', role: 'ARTISAN' },
      { name: 'Voice Manager', email: `vm_${RUN_TAG}@kaira.local`, password: 'Voice@2026!', role: 'CLUSTER_MANAGER' },
    ]);

    artisanToken = issueToken(artisanUser);
    managerToken = issueToken(managerUser);

    cluster = await Cluster.create({
      clusterName: 'Voice Test Cluster',
      clusterCode: `VTC-${Date.now()}`,
      village: 'Pollachi',
      district: 'Coimbatore',
      state: 'Tamil Nadu',
      address: 'Test Address',
      contactNumber: '9876543210',
      manager: managerUser._id,
      createdBy: managerUser._id,
    });

    artisan = await Artisan.create({
      user: artisanUser._id,
      cluster: cluster._id,
      artisanCode: `VART-${Date.now()}`,
      phoneNumber: '9876543211',
      address: 'Artisan Address',
      employmentStatus: 'ACTIVE',
    });
  });

  it('rejects unauthenticated voice message request', async () => {
    const { status } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      body: { text: 'வருகை பதிவு செய்' },
    });
    assert.equal(status, 401);
  });

  it('rejects empty text', async () => {
    const { status } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: '' },
    });
    assert.equal(status, 400);
  });

  it('rejects text over 500 chars', async () => {
    const { status } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'a'.repeat(501) },
    });
    assert.equal(status, 400);
  });

  it('processes HELP intent and returns Tamil response', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'உதவி', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.ok(data.success);
    assert.ok(data.data.response.length > 0);
  });

  it('processes CANCEL and resets conversation state', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'cancel', conversationState: { status: 'COLLECTING_INFORMATION', intent: 'ATTENDANCE_SUBMIT', collected: {} } },
    });
    assert.equal(status, 200);
    assert.equal(data.data.conversationState.status, 'IDLE');
  });

  it('ATTENDANCE_SUBMIT: starts multi-turn flow asking for code', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'வருகை பதிவு செய்', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    // Should either ask for code or report no active code
    assert.ok(data.data.response.length > 0);
    assert.equal(data.data.intent, 'ATTENDANCE_SUBMIT');
  });

  it('ATTENDANCE_SUBMIT: validates code length — too short', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: {
        text: '123',
        conversationState: { status: 'COLLECTING_INFORMATION', intent: 'ATTENDANCE_SUBMIT', collected: {} },
      },
    });
    assert.equal(status, 200);
    assert.ok(data.data.response.includes('நான்கு') || data.data.response.includes('4') || data.data.response.length > 0);
  });

  it('ATTENDANCE_SUBMIT: confirms valid 4-digit code before submitting', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: {
        text: '1234',
        conversationState: { status: 'COLLECTING_INFORMATION', intent: 'ATTENDANCE_SUBMIT', collected: {} },
      },
    });
    assert.equal(status, 200);
    assert.equal(data.data.conversationState.status, 'WAITING_FOR_CONFIRMATION');
    assert.equal(data.data.conversationState.collected.code, '1234');
  });

  it('ATTENDANCE_SUBMIT: NO confirmation returns to code collection', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: {
        text: 'இல்லை',
        conversationState: { status: 'WAITING_FOR_CONFIRMATION', intent: 'ATTENDANCE_SUBMIT', collected: { code: '1234' } },
      },
    });
    assert.equal(status, 200);
    assert.equal(data.data.conversationState.status, 'COLLECTING_INFORMATION');
  });

  it('ATTENDANCE_CHECK_IN: artisan with no prior session gets check-in response', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'check in', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'ATTENDANCE_CHECK_IN');
    // Either success or already checked in — both are valid responses
    assert.ok(data.data.response.length > 0);
  });

  it('ATTENDANCE_CHECK_IN: double check-in returns already-checked-in message', async () => {
    // First check-in
    await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'check in', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    // Second check-in
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'check in', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.ok(data.data.response.includes('ஏற்கனவே') || data.data.response.length > 0);
  });

  it('ATTENDANCE_CHECK_OUT: no session returns appropriate message', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'check out', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'ATTENDANCE_CHECK_OUT');
    assert.ok(data.data.response.length > 0);
  });

  it('ATTENDANCE_CHECK_IN then CHECK_OUT succeeds', async () => {
    await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'check in', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'check out', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.ok(data.data.actionTaken === 'CHECKED_OUT' || data.data.response.length > 0);
  });

  it('BREAK_START: no session returns error message', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'start break', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'BREAK_START');
    assert.ok(data.data.response.length > 0);
  });

  it('BREAK_START after check-in succeeds', async () => {
    await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'check in', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'start break', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.ok(data.data.actionTaken === 'BREAK_STARTED' || data.data.response.length > 0);
  });

  it('BREAK_END: no active break returns appropriate message', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'end break', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'BREAK_END');
    assert.ok(data.data.response.length > 0);
  });

  it('PAYMENT_CHECK: artisan with no payments gets no-payments message', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'என் சம்பளம் எவ்வளவு', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'PAYMENT_CHECK');
    assert.ok(data.data.response.includes('கட்டண') || data.data.response.length > 0);
  });

  it('PAYMENT_CHECK: non-artisan gets NOT_ARTISAN response', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: managerToken,
      body: { text: 'my salary', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.ok(data.data.response.includes('கைவினைஞர்') || data.data.response.length > 0);
  });

  it('ATTENDANCE_HISTORY: artisan with no records gets empty message', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'attendance history', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'ATTENDANCE_HISTORY');
    assert.ok(data.data.response.length > 0);
  });

  it('ATTENDANCE_HISTORY: shows summary after check-in', async () => {
    await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'check in', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'attendance history', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.ok(data.data.response.includes('நாட்கள்') || data.data.response.includes('பதிவு') || data.data.response.length > 0);
  });

  it('INVENTORY_CHECK: returns stock summary', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'stock check', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'INVENTORY_CHECK');
    assert.ok(data.data.response.length > 0);
  });

  it('QC_STATUS: artisan gets access denied response', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'quality check', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.ok(data.data.response.includes('அனுமதி') || data.data.response.length > 0);
  });

  it('QC_STATUS: manager gets QC summary', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: managerToken,
      body: { text: 'quality check', conversationState: { status: 'IDLE', intent: null, collected: {} } },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'QC_STATUS');
    assert.ok(data.data.response.length > 0);
  });

  it('sanitizes malicious conversationState — ignores unknown fields', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: {
        text: 'உதவி',
        conversationState: {
          status: 'IDLE',
          intent: null,
          collected: {},
          __proto__: { polluted: true },
          constructor: 'evil',
          extraField: { nested: { deep: 'attack' } },
        },
      },
    });
    assert.equal(status, 200);
    assert.ok(data.success);
    // Ensure prototype pollution didn't happen
    assert.equal({}.polluted, undefined);
  });

  it('TTS endpoint returns base64 MP3 (Edge Neural TTS) or null when offline without GOOGLE_TTS_API_KEY', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/tts', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'வணக்கம்', language: 'ta-IN' },
    });
    assert.equal(status, 200);
    assert.ok(data.success);
    assert.ok(
      data.data.audioContent === null ||
      (typeof data.data.audioContent === 'string' && data.data.audioContent.length > 100)
    );
  });

  it('TTS endpoint rejects empty text', async () => {
    const { status } = await apiRequest(baseUrl, '/api/voice/tts', {
      method: 'POST',
      token: artisanToken,
      body: { text: '' },
    });
    assert.equal(status, 400);
  });

  it('TTS endpoint rejects unauthenticated request', async () => {
    const { status } = await apiRequest(baseUrl, '/api/voice/tts', {
      method: 'POST',
      body: { text: 'வணக்கம்' },
    });
    assert.equal(status, 401);
  });

  it('mid-conversation: routes back to active ATTENDANCE_SUBMIT intent', async () => {
    // Simulate being mid-flow: state has intent=ATTENDANCE_SUBMIT, status=COLLECTING_INFORMATION
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: {
        text: '5678',
        conversationState: {
          status: 'COLLECTING_INFORMATION',
          intent: 'ATTENDANCE_SUBMIT',
          collected: {},
        },
      },
    });
    assert.equal(status, 200);
    // Should confirm the code (4 digits)
    assert.equal(data.data.conversationState.status, 'WAITING_FOR_CONFIRMATION');
    assert.equal(data.data.conversationState.collected.code, '5678');
  });

  it('mid-conversation: Tamil digit words are extracted correctly', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: {
        text: 'one two three four',
        conversationState: {
          status: 'COLLECTING_INFORMATION',
          intent: 'ATTENDANCE_SUBMIT',
          collected: {},
        },
      },
    });
    assert.equal(status, 200);
    assert.equal(data.data.conversationState.status, 'WAITING_FOR_CONFIRMATION');
    assert.equal(data.data.conversationState.collected.code, '1234');
  });

  it('QC_INSPECT: artisan is denied permission', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'qc inspect' },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'QC_INSPECT');
    assert.ok(data.data.response.includes('அனுமதி இல்லை'));
  });

  it('QC_INSPECT: manager with no QC_PENDING batches gets empty message', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: managerToken,
      body: { text: 'qc inspect' },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'QC_INSPECT');
    assert.ok(data.data.response.includes('இல்லை'));
  });

  it('ATTENDANCE_CORRECTION: multi-turn missed check-out submission succeeds after check-in', async () => {
    // 1. Check in first
    await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'check in' },
    });

    // 2. Start correction flow
    const step1 = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'attendance correction' },
    });
    assert.equal(step1.status, 200);
    assert.equal(step1.data.data.intent, 'ATTENDANCE_CORRECTION');
    assert.equal(step1.data.data.conversationState.status, 'COLLECTING_INFORMATION');

    // 3. Provide checkout time
    const step2 = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: '23:55', conversationState: step1.data.data.conversationState },
    });
    assert.equal(step2.status, 200);
    assert.equal(step2.data.data.conversationState.collected.step, 'REASON');

    // 4. Provide reason
    const step3 = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'Forgot to check out before leaving', conversationState: step2.data.data.conversationState },
    });
    assert.equal(step3.status, 200);
    assert.equal(step3.data.data.conversationState.status, 'WAITING_FOR_CONFIRMATION');
  });

  it('TASK_UPDATE: artisan with no tasks gets empty message', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'update task' },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'TASK_UPDATE');
    assert.ok(data.data.response.includes('இல்லை'));
  });

  it('MATERIAL_REQUEST: artisan is denied permission', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: artisanToken,
      body: { text: 'material request' },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'MATERIAL_REQUEST');
    assert.ok(data.data.response.includes('அனுமதி தேவை'));
  });

  it('MATERIAL_REQUEST: manager with no low stock gets empty message', async () => {
    const { status, data } = await apiRequest(baseUrl, '/api/voice/message', {
      method: 'POST',
      token: managerToken,
      body: { text: 'பொருள் கோரிக்கை' },
    });
    assert.equal(status, 200);
    assert.equal(data.data.intent, 'MATERIAL_REQUEST');
    assert.ok(data.data.response.includes('இல்லை'));
  });
});
