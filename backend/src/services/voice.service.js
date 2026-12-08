/**
 * Tamil Voice Assistant — Conversation Engine
 *
 * Stateless per-request: the frontend sends the full conversation state each time.
 * All ERP operations go through existing services/models — no direct DB queries here.
 */

import { Artisan } from '../models/artisan.model.js';
import { ArtisanAssignment } from '../models/artisanAssignment.model.js';
import { ArtisanAttendance } from '../models/artisanAttendance.model.js';
import { Inventory } from '../models/inventory.model.js';
import { PaymentRecord } from '../models/paymentRecord.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { AppError } from '../utils/appError.js';
import { submitDailyCodeAttendance, getArtisanTodayStatus } from './dailyAttendanceCode.service.js';

// ─── Intent detection ────────────────────────────────────────────────────────

const INTENT_PATTERNS = {
  ATTENDANCE_SUBMIT: [
    // Tamil script
    /வருகை|ஹாஜர்|கோட்|குறியீடு|இன்று வந்தேன்|வேலைக்கு வந்தேன்|வருகை பதிவு/i,
    // English / romanized Tamil (Chrome ta-IN transcribes phonetically)
    /attendance|check.?in|varugai|varikai|varukai|hajar|hazir|code|today code|mark attendance/i,
    /vandhen|vanden|velaikku|velaikku vandhen|pattivu/i,
  ],
  ATTENDANCE_STATUS: [
    /வருகை நிலை|இன்று வருகை/i,
    /attendance status|today attendance|varugai nilai|indru varugai/i,
  ],
  PAYMENT_CHECK: [
    /சம்பளம்|ஊதியம்|பணம்|கூலி|நிலுவை/i,
    /salary|payment|wage|earnings|sambalam|ootiyam|panam|kooli|niluvaai|pending payment|paid amount|how much salary|my salary/i,
  ],
  QC_STATUS: [
    /தரம்|ஆய்வு|அங்கீகாரம்|நிராகரிப்பு|தரக் கட்டுப்பாடு/i,
    /quality|qc|inspection|approve|reject|batch status|tharam|aayvu/i,
  ],
  PRODUCTION_STATUS: [
    /வேலை|பணி|எவ்வளவு செய்தேன்|என்ன வேலை|என் வேலை/i,
    /production|batch|task|assignment|work|my work|what work|velai|pani|en velai/i,
  ],
  PRODUCTION_PROGRESS: [
    /முடித்தேன்|செய்தேன்|பொருட்கள் செய்தேன்/i,
    /completed|finished|done|mudithean|seithean|items done|pieces done/i,
    /(\d+)\s*(பொருட்கள்|items|pieces|units)/i,
  ],
  INVENTORY_CHECK: [
    /பொருட்கள்|மூலப்பொருள்|கையிருப்பு/i,
    /inventory|stock|raw material|poruttkal|kaiyiruppu|how much stock|available stock/i,
  ],
  HELP: [
    /உதவி|என்ன செய்யலாம்|எப்படி/i,
    /help|what can|utavi|enna seyyalam/i,
  ],
  CANCEL: [
    /வேண்டாம்|நிறுத்து|விடு/i,
    /cancel|stop|quit|no thanks|vendaam|niruthu/i,
  ],
  CONFIRM_YES: [
    /^(ஆம்|ஆமாம்|சரி|சரிதான்|ஓகே)$/i,
    /^(yes|yeah|ok|okay|correct|right|aam|sari|sarithan|aama|haan|ha)$/i,
  ],
  CONFIRM_NO: [
    /^(இல்லை|வேண்டாம்|தவறு)$/i,
    /^(no|nope|wrong|incorrect|illai|vendaam|thavaru)$/i,
  ],
};

function detectIntent(text) {
  const t = text.trim();
  for (const [intent, patterns] of Object.entries(INTENT_PATTERNS)) {
    if (patterns.some((p) => p.test(t))) return intent;
  }
  return 'UNKNOWN';
}

// ─── Number extraction (spoken Tamil digits) ─────────────────────────────────

const TAMIL_DIGITS = {
  // Tamil script
  'பூஜ்யம்': 0, 'ஒன்று': 1, 'இரண்டு': 2, 'மூன்று': 3, 'நான்கு': 4,
  'ஐந்து': 5, 'ஆறு': 6, 'ஏழு': 7, 'எட்டு': 8, 'ஒன்பது': 9,
  // English words (Chrome ta-IN transcribes numbers in English)
  'zero': 0, 'one': 1, 'two': 2, 'three': 3, 'four': 4,
  'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9,
  // Romanized Tamil
  'pujiyam': 0, 'onru': 1, 'irantu': 2, 'moonru': 3, 'nangu': 4,
  'ainthu': 5, 'aaru': 6, 'ezhu': 7, 'ettu': 8, 'onpathu': 9,
};

function extractDigitsFromSpeech(text) {
  // Direct numeric digits
  const directMatch = text.match(/\d+/g)
  if (directMatch) return directMatch.join('')

  // Spoken words — split and map each word
  const words = text.toLowerCase().trim().split(/[\s,.-]+/)
  const digits = words.map((w) => TAMIL_DIGITS[w]).filter((d) => d !== undefined)
  if (digits.length > 0) return digits.join('')

  // Try extracting any digit-like sequence from mixed text
  const mixed = text.replace(/[^0-9]/g, '')
  return mixed.length > 0 ? mixed : null
}

function extractQuantity(text) {
  const m = text.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

// ─── Tamil response templates ─────────────────────────────────────────────────

const T = {
  WELCOME: 'வணக்கம்! நான் கோட்ட்ரவை ERP உதவியாளர். நீங்கள் என்ன செய்ய விரும்புகிறீர்கள்? வருகை பதிவு, சம்பளம் பார்க்க, வேலை நிலை அல்லது பொருட்கள் பற்றி கேட்கலாம்.',
  ASK_CODE: 'சரி. உங்கள் இன்றைய நான்கு இலக்க வருகை குறியீட்டை சொல்லுங்கள்.',
  CODE_TOO_SHORT: (n) => `நான் ${n} இலக்கங்கள் மட்டுமே கேட்டேன். தயவுசெய்து நான்கு இலக்க குறியீட்டை மீண்டும் சொல்லுங்கள்.`,
  CODE_TOO_LONG: (n) => `நான் ${n} இலக்கங்கள் கேட்டேன். குறியீடு நான்கு இலக்கங்கள் மட்டுமே. மீண்டும் சொல்லுங்கள்.`,
  CONFIRM_CODE: (code) => `நான் ${code.split('').join(' ')} என்று கேட்டேன். சரியா?`,
  ATTENDANCE_SUCCESS: (date) => `உங்கள் வருகை ${date} அன்று வெற்றிகரமாக பதிவு செய்யப்பட்டது. நன்றி!`,
  ATTENDANCE_ALREADY: 'இன்று உங்கள் வருகை ஏற்கனவே பதிவு செய்யப்பட்டுள்ளது.',
  ATTENDANCE_NO_CODE: 'இன்றைய வருகை குறியீடு இன்னும் தயாரிக்கப்படவில்லை. உங்கள் மேலாளரிடம் கேளுங்கள்.',
  ATTENDANCE_WRONG_CODE: 'தவறான குறியீடு. மீண்டும் சரியான குறியீட்டை சொல்லுங்கள்.',
  ATTENDANCE_EXPIRED_CODE: 'இந்த குறியீடு காலாவதியானது. புதிய குறியீட்டை மேலாளரிடம் கேளுங்கள்.',
  PAYMENT_LOADING: 'உங்கள் கட்டண விவரங்களை பார்க்கிறேன்...',
  NO_PAYMENTS: 'இதுவரை உங்களுக்கு கட்டண பதிவுகள் இல்லை.',
  PRODUCTION_LOADING: 'உங்கள் வேலை விவரங்களை பார்க்கிறேன்...',
  NO_ASSIGNMENTS: 'தற்போது உங்களுக்கு வேலை ஒதுக்கப்படவில்லை.',
  ASK_QUANTITY: (batchNum) => `${batchNum} தொகுதியில் இன்று எத்தனை பொருட்கள் முடித்தீர்கள்?`,
  CONFIRM_PROGRESS: (qty, batch) => `${batch} தொகுதியில் ${qty} பொருட்கள் முடித்தீர்கள் என்று பதிவு செய்யட்டுமா?`,
  PROGRESS_SUCCESS: (qty) => `${qty} பொருட்கள் வெற்றிகரமாக பதிவு செய்யப்பட்டது.`,
  INVALID_QUANTITY: 'தவறான எண்ணிக்கை. தயவுசெய்து சரியான எண்ணை சொல்லுங்கள்.',
  INVENTORY_LOADING: 'பொருட்கள் கையிருப்பை பார்க்கிறேன்...',
  CANCELLED: 'சரி, நிறுத்துகிறேன். வேறு ஏதாவது உதவி வேண்டுமா?',
  UNKNOWN: 'மன்னிக்கவும், புரியவில்லை. வருகை பதிவு, சம்பளம், வேலை நிலை அல்லது பொருட்கள் பற்றி கேட்கலாம்.',
  ERROR: 'தொழில்நுட்ப பிழை ஏற்பட்டது. சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.',
  NOT_ARTISAN: 'இந்த வசதி கைவினைஞர்களுக்கு மட்டுமே. உங்கள் கணக்கில் கைவினைஞர் சுயவிவரம் இல்லை.',
  SESSION_HELP: 'நீங்கள் கேட்கலாம்: "வருகை பதிவு செய்", "சம்பளம் எவ்வளவு", "என் வேலை என்ன", "பொருட்கள் எவ்வளவு இருக்கிறது".',
};

// ─── Module handlers ──────────────────────────────────────────────────────────

async function handleAttendanceSubmit(state, text, user) {
  if (user.role !== 'ARTISAN') {
    return { response: T.NOT_ARTISAN, state: { ...state, status: 'IDLE' } };
  }

  // Step 1: Ask for code
  if (state.status === 'IDENTIFYING_INTENT') {
    // Check if already attended today first
    const todayStatus = await getArtisanTodayStatus(user).catch(() => null);
    if (todayStatus?.attendance) {
      return {
        response: T.ATTENDANCE_ALREADY,
        state: { ...state, status: 'IDLE', intent: null },
      };
    }
    if (!todayStatus?.hasActiveCode) {
      return {
        response: T.ATTENDANCE_NO_CODE,
        state: { ...state, status: 'IDLE', intent: null },
      };
    }
    return {
      response: T.ASK_CODE,
      state: { ...state, status: 'COLLECTING_INFORMATION', collected: {} },
    };
  }

  // Step 2: Collect code
  if (state.status === 'COLLECTING_INFORMATION') {
    const digits = extractDigitsFromSpeech(text);
    if (!digits) {
      return { response: T.ASK_CODE, state };
    }
    if (digits.length < 4) {
      return { response: T.CODE_TOO_SHORT(digits.length), state };
    }
    if (digits.length > 20) {
      return { response: T.CODE_TOO_LONG(digits.length), state };
    }
    return {
      response: T.CONFIRM_CODE(digits),
      state: { ...state, status: 'WAITING_FOR_CONFIRMATION', collected: { code: digits } },
    };
  }

  // Step 3: Confirmation
  if (state.status === 'WAITING_FOR_CONFIRMATION') {
    const intent = detectIntent(text);
    if (intent === 'CONFIRM_NO') {
      return {
        response: T.ASK_CODE,
        state: { ...state, status: 'COLLECTING_INFORMATION', collected: {} },
      };
    }
    if (intent !== 'CONFIRM_YES') {
      return {
        response: `${T.CONFIRM_CODE(state.collected.code)} ஆம் அல்லது இல்லை என்று சொல்லுங்கள்.`,
        state,
      };
    }

    // Execute
    try {
      const result = await submitDailyCodeAttendance({ code: state.collected.code }, user);
      return {
        response: T.ATTENDANCE_SUCCESS(result.attendanceDate),
        state: { ...state, status: 'SUCCESS', intent: null },
        actionTaken: 'ATTENDANCE_SUBMITTED',
      };
    } catch (err) {
      let msg = T.ERROR;
      if (err.statusCode === 409) msg = T.ATTENDANCE_ALREADY;
      else if (err.message?.includes('expired')) msg = T.ATTENDANCE_EXPIRED_CODE;
      else if (err.message?.includes('Invalid') || err.message?.includes('invalid')) msg = T.ATTENDANCE_WRONG_CODE;
      else if (err.message?.includes('not been generated')) msg = T.ATTENDANCE_NO_CODE;
      return { response: msg, state: { ...state, status: 'FAILED', intent: null } };
    }
  }

  return { response: T.UNKNOWN, state: { ...state, status: 'IDLE' } };
}

async function handlePaymentCheck(user) {
  if (user.role !== 'ARTISAN') {
    return { response: T.NOT_ARTISAN };
  }
  const artisan = await Artisan.findOne({ user: user._id }).select('_id').lean();
  if (!artisan) return { response: T.NOT_ARTISAN };

  const payments = await PaymentRecord.find({ artisan: artisan._id })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();

  if (!payments.length) return { response: T.NO_PAYMENTS };

  const pending = payments.filter((p) => p.status === 'PENDING');
  const paid = payments.filter((p) => p.status === 'PAID');
  const totalPaid = paid.reduce((s, p) => s + (p.netAmount || 0), 0);
  const totalPending = pending.reduce((s, p) => s + (p.netAmount || 0), 0);

  let msg = '';
  if (totalPaid > 0) msg += `உங்களுக்கு ₹${totalPaid.toFixed(2)} செலுத்தப்பட்டுள்ளது. `;
  if (totalPending > 0) msg += `₹${totalPending.toFixed(2)} நிலுவையில் உள்ளது. `;
  if (!msg) msg = `உங்களுக்கு ${payments.length} கட்டண பதிவுகள் உள்ளன.`;

  return { response: msg.trim() };
}

async function handleProductionStatus(state, text, user) {
  if (user.role !== 'ARTISAN') {
    return { response: T.NOT_ARTISAN, state: { ...state, status: 'IDLE' } };
  }

  const artisan = await Artisan.findOne({ user: user._id }).select('_id').lean();
  if (!artisan) return { response: T.NOT_ARTISAN, state: { ...state, status: 'IDLE' } };

  const assignments = await ArtisanAssignment.find({
    artisan: artisan._id,
    status: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'] },
  })
    .populate('productionBatch', 'batchNumber plannedQuantity goodQuantity remainingQuantity status product')
    .lean();

  if (!assignments.length) {
    return { response: T.NO_ASSIGNMENTS, state: { ...state, status: 'IDLE', intent: null } };
  }

  const lines = assignments.map((a) => {
    const b = a.productionBatch;
    return `தொகுதி ${b?.batchNumber}: ${a.assignedQuantity} பொருட்கள் ஒதுக்கப்பட்டது, ${b?.goodQuantity || 0} முடிந்தது`;
  });

  return {
    response: `உங்களுக்கு ${assignments.length} வேலை உள்ளது. ${lines.join('. ')}.`,
    state: { ...state, status: 'IDLE', intent: null },
  };
}

async function handleProductionProgress(state, text, user) {
  if (user.role !== 'ARTISAN') {
    return { response: T.NOT_ARTISAN, state: { ...state, status: 'IDLE' } };
  }

  const artisan = await Artisan.findOne({ user: user._id }).select('_id').lean();
  if (!artisan) return { response: T.NOT_ARTISAN, state: { ...state, status: 'IDLE' } };

  // Step 1: Find active assignments
  if (state.status === 'IDENTIFYING_INTENT') {
    const assignments = await ArtisanAssignment.find({
      artisan: artisan._id,
      status: { $in: ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS'] },
    })
      .populate('productionBatch', 'batchNumber status _id')
      .lean();

    if (!assignments.length) {
      return { response: T.NO_ASSIGNMENTS, state: { ...state, status: 'IDLE', intent: null } };
    }

    const activeBatches = assignments
      .filter((a) => ['PLANNED', 'READY', 'IN_PROGRESS'].includes(a.productionBatch?.status))
      .map((a) => ({ assignmentId: a._id, batchId: a.productionBatch._id, batchNumber: a.productionBatch.batchNumber }));

    if (!activeBatches.length) {
      return { response: 'தற்போது செயலில் உள்ள தொகுதி இல்லை.', state: { ...state, status: 'IDLE', intent: null } };
    }

    // If only one batch, go straight to quantity
    const batch = activeBatches[0];
    return {
      response: T.ASK_QUANTITY(batch.batchNumber),
      state: { ...state, status: 'COLLECTING_INFORMATION', collected: { batchId: batch.batchId, batchNumber: batch.batchNumber, assignmentId: batch.assignmentId } },
    };
  }

  // Step 2: Collect quantity
  if (state.status === 'COLLECTING_INFORMATION') {
    const qty = extractQuantity(text);
    if (!qty || qty <= 0) {
      return { response: T.INVALID_QUANTITY, state };
    }
    return {
      response: T.CONFIRM_PROGRESS(qty, state.collected.batchNumber),
      state: { ...state, status: 'WAITING_FOR_CONFIRMATION', collected: { ...state.collected, quantity: qty } },
    };
  }

  // Step 3: Confirmation
  if (state.status === 'WAITING_FOR_CONFIRMATION') {
    const intent = detectIntent(text);
    if (intent === 'CONFIRM_NO') {
      return {
        response: T.ASK_QUANTITY(state.collected.batchNumber),
        state: { ...state, status: 'COLLECTING_INFORMATION', collected: { ...state.collected, quantity: undefined } },
      };
    }
    if (intent !== 'CONFIRM_YES') {
      return { response: `${T.CONFIRM_PROGRESS(state.collected.quantity, state.collected.batchNumber)} ஆம் அல்லது இல்லை?`, state };
    }

    // Submit via existing production progress endpoint logic
    try {
      const { recordBatchProgress } = await import('./productionProgress.service.js');
      const submissionKey = `voice-${user._id}-${state.collected.batchId}-${Date.now()}`;
      await recordBatchProgress(
        state.collected.batchId,
        { goodQuantityDelta: state.collected.quantity, rejectedQuantityDelta: 0, reworkedQuantityDelta: 0, notes: 'Voice assistant entry', submissionKey },
        user
      );
      return {
        response: T.PROGRESS_SUCCESS(state.collected.quantity),
        state: { ...state, status: 'SUCCESS', intent: null },
        actionTaken: 'PROGRESS_RECORDED',
      };
    } catch (err) {
      const msg = err.message?.includes('duplicate') ? 'இந்த பதிவு ஏற்கனவே சமர்ப்பிக்கப்பட்டது.' : T.ERROR;
      return { response: msg, state: { ...state, status: 'FAILED', intent: null } };
    }
  }

  return { response: T.UNKNOWN, state: { ...state, status: 'IDLE' } };
}

async function handleInventoryCheck(user) {
  const lowStock = await Inventory.find({ currentStock: { $lte: 0 } })
    .populate('rawMaterial', 'name unit')
    .limit(5)
    .lean();

  const total = await Inventory.countDocuments({ currentStock: { $gt: 0 } });

  if (!total && !lowStock.length) {
    return { response: 'கையிருப்பு தகவல் இல்லை.' };
  }

  let msg = `மொத்தம் ${total} பொருட்கள் கையிருப்பில் உள்ளன.`;
  if (lowStock.length) {
    const names = lowStock.map((i) => i.rawMaterial?.name || 'தெரியாத பொருள்').join(', ');
    msg += ` குறைந்த கையிருப்பு: ${names}.`;
  }
  return { response: msg };
}

async function handleQCStatus(user) {
  const QC_ROLES = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'QUALITY_INSPECTOR', 'FINANCE_MANAGER'];
  if (!QC_ROLES.includes(user.role)) {
    return { response: 'தரக் கட்டுப்பாடு தகவல் பார்க்க அனுமதி இல்லை.' };
  }

  const pending = await ProductionBatch.countDocuments({ status: 'PENDING_QC' });
  const approved = await ProductionBatch.countDocuments({ status: 'QC_APPROVED' });
  const rework = await ProductionBatch.countDocuments({ status: 'REWORK_REQUIRED' });

  if (pending + approved + rework === 0) {
    return { response: 'தற்போது தர ஆய்வு தொகுதிகள் இல்லை.' };
  }

  let msg = '';
  if (pending > 0) msg += `${pending} தொகுதிகள் QC ஆய்வுக்கு காத்திருக்கின்றன. `;
  if (approved > 0) msg += `${approved} தொகுதிகள் அங்கீகரிக்கப்பட்டுள்ளன. `;
  if (rework > 0) msg += `${rework} தொகுதிகள் மறுவேலை தேவை.`;

  return { response: msg.trim() };
}

// ─── Main processor ───────────────────────────────────────────────────────────

export async function processVoiceMessage({ text, conversationState, language = 'ta' }, user) {
  if (!text?.trim()) {
    throw new AppError('No speech text provided.', 400);
  }

  const state = conversationState || { status: 'IDLE', intent: null, collected: {} };
  const trimmed = text.trim();

  // Always allow cancel
  if (detectIntent(trimmed) === 'CANCEL') {
    return {
      response: T.CANCELLED,
      conversationState: { status: 'IDLE', intent: null, collected: {} },
    };
  }

  // Help
  if (detectIntent(trimmed) === 'HELP' && state.status === 'IDLE') {
    return { response: T.SESSION_HELP, conversationState: state };
  }

  // Determine intent — either from state or fresh detection
  let intent = state.intent;
  if (!intent || state.status === 'IDLE') {
    intent = detectIntent(trimmed);
  }

  try {
    let result;

    if (intent === 'ATTENDANCE_SUBMIT') {
      const newState = state.status === 'IDLE'
        ? { ...state, status: 'IDENTIFYING_INTENT', intent }
        : state;
      result = await handleAttendanceSubmit(newState, trimmed, user);
    } else if (intent === 'ATTENDANCE_STATUS') {
      const todayStatus = await getArtisanTodayStatus(user).catch(() => null);
      const att = todayStatus?.attendance;
      const msg = att
        ? `இன்று உங்கள் வருகை நிலை: ${att.status}. ${att.checkInTime ? `நுழைந்த நேரம்: ${new Date(att.checkInTime).toLocaleTimeString('ta-IN')}` : ''}`
        : 'இன்று உங்கள் வருகை பதிவு இல்லை.';
      result = { response: msg, state: { ...state, status: 'IDLE', intent: null } };
    } else if (intent === 'PAYMENT_CHECK') {
      const r = await handlePaymentCheck(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null } };
    } else if (intent === 'QC_STATUS') {
      const r = await handleQCStatus(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null } };
    } else if (intent === 'PRODUCTION_STATUS') {
      result = await handleProductionStatus({ ...state, status: 'IDENTIFYING_INTENT', intent }, trimmed, user);
    } else if (intent === 'PRODUCTION_PROGRESS') {
      const newState = state.status === 'IDLE'
        ? { ...state, status: 'IDENTIFYING_INTENT', intent }
        : { ...state, intent };
      result = await handleProductionProgress(newState, trimmed, user);
    } else if (intent === 'INVENTORY_CHECK') {
      const r = await handleInventoryCheck(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null } };
    } else if (state.status !== 'IDLE') {
      // Mid-conversation: route back to active intent handler
      if (state.intent === 'ATTENDANCE_SUBMIT') {
        result = await handleAttendanceSubmit(state, trimmed, user);
      } else if (state.intent === 'PRODUCTION_PROGRESS') {
        result = await handleProductionProgress(state, trimmed, user);
      } else {
        result = { response: T.UNKNOWN, state: { ...state, status: 'IDLE', intent: null } };
      }
    } else {
      result = { response: T.UNKNOWN, state: { ...state, status: 'IDLE', intent: null } };
    }

    return {
      response: result.response,
      conversationState: result.state || state,
      actionTaken: result.actionTaken || null,
      intent,
    };
  } catch (err) {
    return {
      response: T.ERROR,
      conversationState: { status: 'FAILED', intent: null, collected: {} },
      error: err.message,
    };
  }
}

// ─── TTS: Google Cloud TTS proxy ─────────────────────────────────────────────

export async function synthesizeSpeech(text, language = 'ta-IN') {
  const apiKey = process.env.GOOGLE_TTS_API_KEY;
  if (!apiKey) {
    // Return null — frontend will use Web Speech API fallback
    return null;
  }

  const body = {
    input: { text },
    voice: { languageCode: language, ssmlGender: 'FEMALE' },
    audioConfig: { audioEncoding: 'MP3', speakingRate: 0.9, pitch: 0 },
  };

  const res = await fetch(
    `https://texttospeech.googleapis.com/v1/text:synthesize?key=${apiKey}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  );

  if (!res.ok) return null;
  const data = await res.json();
  return data.audioContent || null; // base64 MP3
}
