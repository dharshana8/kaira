/**
 * Tamil Voice Assistant — Conversation Engine
 *
 * Stateless per-request: the frontend sends the full conversation state each time.
 * All ERP operations go through existing services/models — no direct DB queries here.
 */

import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { Artisan } from '../models/artisan.model.js';
import { ArtisanAssignment } from '../models/artisanAssignment.model.js';
import { ArtisanAttendance } from '../models/artisanAttendance.model.js';
import { Inventory } from '../models/inventory.model.js';
import { PaymentRecord } from '../models/paymentRecord.model.js';
import { ProductionBatch } from '../models/productionBatch.model.js';
import { Supplier } from '../models/supplier.model.js';
import { AppError } from '../utils/appError.js';
import { submitDailyCodeAttendance, getArtisanTodayStatus } from './dailyAttendanceCode.service.js';
import { checkInArtisan, checkOutArtisan, startArtisanBreak, endArtisanBreak, listMyAttendance } from './attendance.service.js';
import { submitCorrection } from './attendanceCorrection.service.js';
import { listProductionTasks, updateProductionTaskStatus } from './productionTask.service.js';
import { getProcurementSuggestions } from './inventory.service.js';
import { createPurchaseOrder } from './purchaseOrder.service.js';

// ─── Intent detection ────────────────────────────────────────────────────────

// Rural Tamil Nadu dialect — Chrome ta-IN transcribes Tamil speech as romanized English.
// Each pattern covers: Tamil script + romanized variants + colloquial spellings + English.
const INTENT_PATTERNS = {
  ATTENDANCE_CHECK_IN: [
    /check.?in|உள்நுழை|நுழை|வேலை தொடங்கு|shift தொடங்கு|shift start/i,
    /checkin|check in now|start shift|start work|velai thodangu|shift thodangu/i,
    /nuzhai|ulnuzhai|work start|innikku start/i,
  ],
  ATTENDANCE_CHECK_OUT: [
    /check.?out|வெளியேறு|வேலை முடிந்தது|shift முடிந்தது|shift end|வீட்டுக்கு போகிறேன்/i,
    /checkout|check out now|end shift|end work|velai mudinthathu|shift mudinthathu/i,
    /veliyeru|veetukku pogiren|work done|shift over|going home/i,
  ],
  BREAK_START: [
    /break தொடங்கு|rest தொடங்கு|சாப்பிட போகிறேன்|lunch break|tea break|ஓய்வு எடுக்கிறேன்/i,
    /start break|take break|break start|lunch|tea|rest|oivu edukiren|saapida pogiren/i,
    /break எடுக்கிறேன்|break போகிறேன்|break time/i,
  ],
  BREAK_END: [
    /break முடிந்தது|rest முடிந்தது|திரும்பி வந்தேன்|வேலைக்கு திரும்பினேன்|break over/i,
    /end break|break end|back to work|break finished|thirumbi vanthen|velaikku thirumbinen/i,
    /break முடிச்சேன்|break done|resume work/i,
  ],
  ATTENDANCE_HISTORY: [
    /வருகை வரலாறு|கடந்த வருகை|வருகை சுருக்கம்|எத்தனை நாள் வந்தேன்/i,
    /attendance history|past attendance|attendance summary|how many days/i,
    /varugai varalaru|kadantha varugai|varugai summary/i,
  ],
  ATTENDANCE_STATUS: [
    /வருகை நிலை|இன்று வருகை|இன்னிக்கு வருகை|வருகை பார்/i,
    /attendance status|today attendance|varugai nilai|indru varugai|innikku varugai/i,
    /vandhenaa|vanthenaa|check attendance|my attendance/i,
  ],
  ATTENDANCE_CORRECTION: [
    /attendance correction|missed check.?out|correction request|வருகை திருத்தம்|திருத்தம் செய்|வெளியேற மறந்தேன்/i,
    /forgot check.?out|checkout மறந்துட்டேன்|thirutham/i,
  ],
  ATTENDANCE_SUBMIT: [
    /வருகை|ஹாஜர்|கோட்|குறியீடு|இன்று வந்தேன்|வேலைக்கு வந்தேன்|வருகை பதிவு|வந்துட்டேன்|வந்தேன்/i,
    /attendance|varugai|varikai|varukai|varukaai|varugaai/i,
    /hajar|hazir|hajaru|code|koodu|kodu|kuriyeedu|kuriyidu/i,
    /vandhen|vanden|vanduten|vandutaen|velaikku vandhen|velaikku vanthen/i,
    /pattivu|pativu|mark attendance|today code|indru code|inniki code/i,
    /வந்துட்டேன்|வேலைக்கு வந்தேன்|இன்னிக்கு வந்தேன்|ஹாஜர் போடு/i,
  ],
  PAYMENT_CHECK: [
    /சம்பளம்|ஊதியம்|பணம்|கூலி|நிலுவை|சம்பளம் எவ்வளவு|கூலி கிடைக்குமா|பணம் வந்துச்சா/i,
    /sambalam|samabalam|samabala|ootiyam|panam|kooli|kooly|kuli/i,
    /niluvaai|niluvai|salary|payment|wage|wages|earnings/i,
    /how much salary|my salary|my payment|en sambalam|en kooli|en panam/i,
    /paid|pending payment|paid amount|pana paaru|panam paaru|sambalam paaru/i,
    /எவ்வளவு பணம்|எவ்வளவு கூலி|எவ்வளவு சம்பளம்|பணம் கிடைச்சதா/i,
  ],
  QC_INSPECT: [
    /qc inspect|submit qc|inspect batch|record qc|record inspection/i,
    /ஆய்வு பதிவு|தரம் பதிவு|தர ஆய்வு செய்|ஆய்வு செய்/i,
  ],
  QC_STATUS: [
    /தரம்|ஆய்வு|அங்கீகாரம்|நிராகரிப்பு|தரக் கட்டுப்பாடு|தரம் பார்|ஆய்வு நிலை/i,
    /quality|qc|inspection|approve|reject|tharam|aayvu|aangikaram/i,
    /batch status|quality check|tharama irukka|tharama paaru/i,
  ],
  TASK_UPDATE: [
    /update task|task update|complete task|start task|பணி நிலை மாற்று|பணி முடிந்தது|பணி தொடங்கு/i,
  ],
  PRODUCTION_STATUS: [
    /வேலை|பணி|என்ன வேலை|என் வேலை|வேலை என்ன|வேலை பார்|எவ்வளவு வேலை/i,
    /production|batch|task|assignment|work|my work|what work/i,
    /velai|pani|en velai|enna velai|velai paaru|velai enna|vela enna/i,
    /என்ன பண்றது|என்ன செய்யணும்|வேலை இருக்கா/i,
  ],
  PRODUCTION_PROGRESS: [
    /முடித்தேன்|செய்தேன்|பொருட்கள் செய்தேன்|முடிச்சேன்|பண்ணிட்டேன்|செஞ்சேன்/i,
    /completed|finished|done|mudithean|mudichaen|mudichen|seithean|seichaen/i,
    /panniten|pannittaen|items done|pieces done|work done|velai mudichen/i,
    /(\d+)\s*(பொருட்கள்|items|pieces|units|பீஸ்|nos)/i,
    /எத்தனை முடிச்சேன்|எத்தனை பண்ணினேன்|progress சொல்|முன்னேற்றம்/i,
  ],
  MATERIAL_REQUEST: [
    /பொருள் கோரிக்கை|பொருட்கள் ஆர்டர்|purchase order|material request|order stock|reorder stock|procurement request/i,
    /porul korikkai|porul order|stock order|po create|create po|create purchase order/i,
  ],
  INVENTORY_CHECK: [
    /பொருட்கள்|மூலப்பொருள்|கையிருப்பு|ஸ்டாக்|பொருள் இருக்கா/i,
    /inventory|stock|raw material|poruttkal|porul|kaiyiruppu|kaiyiruppu paaru/i,
    /how much stock|available stock|stock paaru|stock irukka|material irukka/i,
    /எவ்வளவு இருக்கு|பொருள் எவ்வளவு|ஸ்டாக் எவ்வளவு/i,
  ],
  HELP: [
    /உதவி|என்ன செய்யலாம்|எப்படி|என்ன கேக்கலாம்|என்ன சொல்லலாம்/i,
    /help|what can|utavi|enna seyyalam|enna kekkalam|eppadi/i,
    /what to say|how to use|guide|கைடு/i,
  ],
  CANCEL: [
    /வேண்டாம்|நிறுத்து|விடு|போதும்|நிறுத்துங்க|வேண்டாம்டா/i,
    /cancel|stop|quit|no thanks|vendaam|vendaanda|niruthu|podum|vida/i,
    /nevermind|never mind|forget it/i,
  ],
  CONFIRM_YES: [
    /^(ஆம்|ஆமாம்|சரி|சரிதான்|ஓகே|ஆமா|சரிங்க|ஆங்|ஆமாங்க|சரிதாங்க)$/i,
    /^(yes|yeah|ok|okay|correct|right|yep|yup|sure)$/i,
    /^(aam|aama|aamaa|sari|saari|sarithan|sarithaanga|aang|aangh|ha|haan|haa)$/i,
  ],
  CONFIRM_NO: [
    /^(இல்லை|வேண்டாம்|தவறு|இல்லடா|வேண்டாமடா|இல்லங்க)$/i,
    /^(no|nope|wrong|incorrect|nah|not really)$/i,
    /^(illai|illaida|vendaam|vendaanda|thavaru|thavarunga|illa)$/i,
  ],
};

export function detectIntent(text) {
  const t = text.trim();
  for (const [intent, patterns] of Object.entries(INTENT_PATTERNS)) {
    if (patterns.some((p) => p.test(t))) return intent;
  }
  return 'UNKNOWN';
}

// ─── Number extraction (spoken Tamil digits) ─────────────────────────────────

// All variants Chrome ta-IN / en-IN may produce for Tamil digit words
const TAMIL_DIGITS = {
  // Tamil script
  'பூஜ்யம்':0,'ஒன்று':1,'இரண்டு':2,'மூன்று':3,'நான்கு':4,
  'ஐந்து':5,'ஆறு':6,'ஏழு':7,'எட்டு':8,'ஒன்பது':9,
  // English (Chrome transcribes spoken numbers in English)
  'zero':0,'one':1,'two':2,'three':3,'four':4,
  'five':5,'six':6,'seven':7,'eight':8,'nine':9,
  // Romanized Tamil — standard
  'onru':1,'irantu':2,'moonru':3,'nangu':4,'ainthu':5,'aaru':6,'ezhu':7,'ettu':8,'onpathu':9,
  // Romanized Tamil — colloquial rural variants
  'onnu':1,'onno':1,'onu':1,'rendu':2,'randu':2,'rentu':2,'moonu':3,'moonnu':3,'naalu':4,'naalu':4,
  'nalu':4,'nangu':4,'anju':5,'aanju':5,'aaru':6,'aru':6,'airu':6,'ezhu':7,'ezu':7,'yezhu':7,
  'ettu':8,'etdu':8,'pathu':9,'onbathu':9,'onpathu':9,'ombathu':9,
  // Spoken as "number one", "number two" etc
  'number one':1,'number two':2,'number three':3,'number four':4,'number five':5,
  'number six':6,'number seven':7,'number eight':8,'number nine':9,'number zero':0,
};

function extractDigitsFromSpeech(text) {
  const t = text.toLowerCase().trim()

  // Direct numeric digits first
  const directMatch = t.match(/\d+/g)
  if (directMatch) return directMatch.join('')

  // Try multi-word phrases like "number one"
  for (const [phrase, val] of Object.entries(TAMIL_DIGITS)) {
    if (phrase.includes(' ') && t.includes(phrase)) {
      // replace matched phrase with digit and recurse
      return extractDigitsFromSpeech(t.replace(phrase, String(val)))
    }
  }

  // Single word per token
  const words = t.split(/[\s,.-]+/)
  const digits = words.map(w => TAMIL_DIGITS[w]).filter(d => d !== undefined)
  if (digits.length > 0) return digits.join('')

  // Strip non-digits as last resort
  const stripped = t.replace(/[^0-9]/g, '')
  return stripped.length > 0 ? stripped : null
}

function extractQuantity(text) {
  // Direct number
  const m = text.match(/(\d+)/)
  if (m) return parseInt(m[1], 10)
  // Spoken word digit
  const digits = extractDigitsFromSpeech(text)
  if (digits) return parseInt(digits, 10)
  return null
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
  CHECK_IN_SUCCESS: (date) => `${date} அன்று வெற்றிகரமாக உள்நுழைந்தீர்கள். நல்ல வேலை!`,
  CHECK_IN_ALREADY: 'நீங்கள் ஏற்கனவே உள்நுழைந்துள்ளீர்கள்.',
  CHECK_OUT_SUCCESS: (mins) => `வெற்றிகரமாக வெளியேறினீர்கள். இன்று ${mins} நிமிடங்கள் வேலை செய்தீர்கள்.`,
  CHECK_OUT_NO_SESSION: 'தற்போது உள்நுழைந்த session இல்லை.',
  BREAK_START_SUCCESS: 'Break தொடங்கியது. ஓய்வு எடுங்கள்!',
  BREAK_END_SUCCESS: 'Break முடிந்தது. வேலைக்கு வரவேற்கிறோம்!',
  BREAK_ALREADY: 'ஏற்கனவே break-ல் இருக்கிறீர்கள்.',
  BREAK_NOT_ON_BREAK: 'தற்போது break-ல் இல்லை.',
  ASK_BATCH_CHOICE: (batches) => `உங்களுக்கு ${batches.length} தொகுதிகள் உள்ளன: ${batches.map((b, i) => `${i + 1}. ${b.batchNumber}`).join(', ')}. எந்த தொகுதியில் முன்னேற்றம் பதிவு செய்ய வேண்டும்? எண் சொல்லுங்கள்.`,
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

async function handleCheckIn(user) {
  if (user.role !== 'ARTISAN') return { response: T.NOT_ARTISAN };
  try {
    const att = await checkInArtisan({}, user);
    return { response: T.CHECK_IN_SUCCESS(att.attendanceDate), actionTaken: 'CHECKED_IN' };
  } catch (err) {
    if (err.statusCode === 409) return { response: T.CHECK_IN_ALREADY };
    return { response: T.ERROR };
  }
}

async function handleCheckOut(user) {
  if (user.role !== 'ARTISAN') return { response: T.NOT_ARTISAN };
  try {
    const att = await checkOutArtisan({}, user);
    const mins = att.netWorkedMinutes || att.grossMinutes || 0;
    return { response: T.CHECK_OUT_SUCCESS(mins), actionTaken: 'CHECKED_OUT' };
  } catch (err) {
    if (err.statusCode === 400 && err.message?.includes('No active')) return { response: T.CHECK_OUT_NO_SESSION };
    return { response: T.ERROR };
  }
}

async function handleBreakStart(user) {
  if (user.role !== 'ARTISAN') return { response: T.NOT_ARTISAN };
  try {
    await startArtisanBreak({}, user);
    return { response: T.BREAK_START_SUCCESS, actionTaken: 'BREAK_STARTED' };
  } catch (err) {
    if (err.statusCode === 409) return { response: T.BREAK_ALREADY };
    return { response: T.ERROR };
  }
}

async function handleBreakEnd(user) {
  if (user.role !== 'ARTISAN') return { response: T.NOT_ARTISAN };
  try {
    await endArtisanBreak(user);
    return { response: T.BREAK_END_SUCCESS, actionTaken: 'BREAK_ENDED' };
  } catch (err) {
    if (err.statusCode === 400 && err.message?.includes('No active break')) return { response: T.BREAK_NOT_ON_BREAK };
    return { response: T.ERROR };
  }
}

async function handleAttendanceHistory(user) {
  if (user.role !== 'ARTISAN') return { response: T.NOT_ARTISAN };
  try {
    const { records, pagination } = await listMyAttendance({ limit: 7 }, user);
    if (!records.length) return { response: 'உங்களுக்கு வருகை பதிவுகள் இல்லை.' };
    const present = records.filter(r => ['PRESENT', 'CHECKED_OUT', 'HALF_DAY'].includes(r.status)).length;
    const last = records[0];
    return {
      response: `கடந்த ${records.length} நாட்களில் ${present} நாட்கள் வந்தீர்கள். கடைசி வருகை: ${last.attendanceDate} (${last.status}). மொத்தம் ${pagination.total} பதிவுகள் உள்ளன.`
    };
  } catch {
    return { response: T.ERROR };
  }
}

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

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthlyPaid = paid
    .filter((p) => new Date(p.createdAt) >= monthStart)
    .reduce((s, p) => s + (p.netAmount || 0), 0);

  let msg = '';
  if (totalPaid > 0) msg += `உங்களுக்கு ₹${totalPaid.toFixed(2)} செலுத்தப்பட்டுள்ளது. `;
  if (monthlyPaid > 0) msg += `இந்த மாதம் ₹${monthlyPaid.toFixed(2)} பெறப்பட்டது. `;
  if (totalPending > 0) msg += `₹${totalPending.toFixed(2)} நிலுவையில் உள்ளது. `;
  if (!msg) msg = `உங்களுக்கு ${payments.length} கட்டண பதிவுகள் உள்ளன.`;

  const latest = payments[0];
  if (latest) {
    const base = latest.baseAmount ?? latest.grossAmount ?? 0;
    const net = latest.netAmount ?? 0;
    msg += ` கடைசி பதிவு: நிகர ஊதியம் ₹${net.toFixed(2)}${base > 0 ? ` (அடிப்படை ₹${base.toFixed(2)})` : ''} (${latest.status}).`;
  }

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

    // Multiple batches: ask user to choose
    if (activeBatches.length > 1) {
      return {
        response: T.ASK_BATCH_CHOICE(activeBatches),
        state: { ...state, status: 'COLLECTING_INFORMATION', collected: { awaitingBatchChoice: true, activeBatches } },
      };
    }

    // Single batch: go straight to quantity
    const batch = activeBatches[0];
    return {
      response: T.ASK_QUANTITY(batch.batchNumber),
      state: { ...state, status: 'COLLECTING_INFORMATION', collected: { batchId: batch.batchId, batchNumber: batch.batchNumber, assignmentId: batch.assignmentId } },
    };
  }

  // Step 2a: Batch choice (when multiple batches)
  if (state.status === 'COLLECTING_INFORMATION' && state.collected?.awaitingBatchChoice) {
    const activeBatches = state.collected.activeBatches || [];
    const choice = extractQuantity(text);
    if (!choice || choice < 1 || choice > activeBatches.length) {
      return { response: `1 முதல் ${activeBatches.length} வரை எண் சொல்லுங்கள்.`, state };
    }
    const batch = activeBatches[choice - 1];
    return {
      response: T.ASK_QUANTITY(batch.batchNumber),
      state: { ...state, collected: { batchId: batch.batchId, batchNumber: batch.batchNumber, assignmentId: batch.assignmentId } },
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

async function handleMaterialRequest(state, text, user) {
  const PO_ROLES = ['SUPER_ADMIN', 'CLUSTER_MANAGER'];
  if (!PO_ROLES.includes(user.role)) {
    return {
      response: 'பொருள் கோரிக்கை உருவாக்க மேலாளர் அனுமதி தேவை. உங்கள் கிளஸ்டர் மேலாளரைத் தொடர்பு கொள்ளவும்.',
      state: { ...state, status: 'IDLE', intent: null, collected: {} },
    };
  }

  if (state.status === 'IDENTIFYING_INTENT') {
    const { suggestions } = await getProcurementSuggestions({ limit: 5 }, user);
    if (!suggestions || !suggestions.length) {
      return {
        response: 'தற்போது குறைந்த கையிருப்பு உள்ள பொருட்கள் எதுவும் இல்லை.',
        state: { ...state, status: 'IDLE', intent: null, collected: {} },
      };
    }

    const supplierQuery = { isActive: true };
    if (user.role === 'CLUSTER_MANAGER' && user.cluster) {
      supplierQuery.cluster = user.cluster;
    }
    const supplier = await Supplier.findOne(supplierQuery).sort({ createdAt: 1 }).lean();
    if (!supplier) {
      return {
        response: 'பொருள் கோரிக்கை உருவாக்க செயலில் உள்ள சப்ளையர் இல்லை.',
        state: { ...state, status: 'IDLE', intent: null, collected: {} },
      };
    }

    const top = suggestions[0];
    const rawMaterialId = top.rawMaterial?._id?.toString() || top.rawMaterial?.toString();
    const rawMaterialName = top.rawMaterial?.name || 'மூலப்பொருள்';
    const clusterId = top.cluster?._id?.toString() || top.cluster?.toString() || supplier.cluster?.toString();
    const quantity = top.suggestedOrderQuantity || 10;

    return {
      response: `${rawMaterialName} ${quantity} அலகுகள் (${supplier.supplierName}) Purchase Order வரைவு உருவாக்கட்டுமா? (ஆம் / இல்லை)`,
      state: {
        ...state,
        status: 'WAITING_FOR_CONFIRMATION',
        intent: 'MATERIAL_REQUEST',
        collected: {
          rawMaterialId,
          rawMaterialName,
          quantity,
          supplierId: supplier._id.toString(),
          supplierName: supplier.supplierName,
          clusterId,
        },
      },
    };
  }

  if (state.status === 'WAITING_FOR_CONFIRMATION') {
    const subIntent = detectIntent(text);
    if (subIntent === 'CONFIRM_YES') {
      const { rawMaterialId, rawMaterialName, quantity, supplierId, clusterId } = state.collected || {};
      const po = await createPurchaseOrder(
        {
          supplier: supplierId,
          cluster: clusterId,
          items: [{ rawMaterial: rawMaterialId, quantity, unitPrice: 100, taxPercentage: 0 }],
          notes: 'Created via Tamil Voice Assistant',
        },
        user
      );
      return {
        response: `${rawMaterialName} (${quantity}) பொருள் கோரிக்கை ${po.purchaseOrderNumber} வெற்றிகரமாக உருவாக்கப்பட்டது.`,
        state: { status: 'IDLE', intent: null, collected: {} },
        actionTaken: 'MATERIAL_REQUEST_CREATED',
      };
    }
    if (subIntent === 'CONFIRM_NO') {
      return {
        response: T.CANCELLED,
        state: { status: 'IDLE', intent: null, collected: {} },
      };
    }
    const { rawMaterialName, quantity, supplierName } = state.collected || {};
    return {
      response: `${rawMaterialName} ${quantity} அலகுகள் (${supplierName}) Purchase Order உருவாக்கட்டுமா? ஆம் அல்லது இல்லை சொல்லுங்கள்.`,
      state,
    };
  }

  return {
    response: T.UNKNOWN,
    state: { status: 'IDLE', intent: null, collected: {} },
  };
}

async function handleQCStatus(user) {
  const QC_ROLES = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'QUALITY_INSPECTOR', 'FINANCE_MANAGER'];
  if (!QC_ROLES.includes(user.role)) {
    return { response: 'தரக் கட்டுப்பாடு தகவல் பார்க்க அனுமதி இல்லை.' };
  }

  const pending = await ProductionBatch.countDocuments({ status: 'QC_PENDING' });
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

async function handleQCInspect(state, text, user) {
  const QC_WRITE_ROLES = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'QUALITY_INSPECTOR'];
  if (!QC_WRITE_ROLES.includes(user.role)) {
    return {
      response: 'தர ஆய்வு பதிவு செய்ய அனுமதி இல்லை.',
      state: { ...state, status: 'IDLE', intent: null },
    };
  }

  // Step 1: Find QC_PENDING batches
  if (state.status === 'IDENTIFYING_INTENT') {
    const batches = await ProductionBatch.find({ status: 'QC_PENDING' })
      .select('_id batchNumber')
      .sort({ updatedAt: -1 })
      .limit(5)
      .lean();

    if (!batches.length) {
      return {
        response: 'தற்போது QC ஆய்வுக்கு காத்திருக்கும் தொகுதிகள் இல்லை.',
        state: { ...state, status: 'IDLE', intent: null },
      };
    }

    if (batches.length > 1) {
      const list = batches.map((b, i) => `${i + 1}. ${b.batchNumber}`).join(', ');
      return {
        response: `QC ஆய்வுக்கு ${batches.length} தொகுதிகள் உள்ளன: ${list}. எந்த தொகுதியை ஆய்வு செய்ய வேண்டும்? எண் சொல்லுங்கள்.`,
        state: {
          ...state,
          status: 'COLLECTING_INFORMATION',
          collected: {
            step: 'CHOOSE_BATCH',
            batches: batches.map((b) => ({ batchId: b._id.toString(), batchNumber: b.batchNumber })),
          },
        },
      };
    }

    const batch = batches[0];
    return {
      response: `${batch.batchNumber} தொகுதியில் எத்தனை பொருட்கள் ஏற்கப்பட்டன (accepted)?`,
      state: {
        ...state,
        status: 'COLLECTING_INFORMATION',
        collected: { step: 'ACCEPTED_QTY', batchId: batch._id.toString(), batchNumber: batch.batchNumber },
      },
    };
  }

  if (state.status === 'COLLECTING_INFORMATION') {
    const { step } = state.collected || {};

    if (step === 'CHOOSE_BATCH') {
      const batches = state.collected.batches || [];
      const choice = extractQuantity(text);
      if (!choice || choice < 1 || choice > batches.length) {
        return { response: `1 முதல் ${batches.length} வரை எண் சொல்லுங்கள்.`, state };
      }
      const chosen = batches[choice - 1];
      return {
        response: `${chosen.batchNumber} தொகுதியில் எத்தனை பொருட்கள் ஏற்கப்பட்டன (accepted)?`,
        state: {
          ...state,
          collected: { step: 'ACCEPTED_QTY', batchId: chosen.batchId, batchNumber: chosen.batchNumber },
        },
      };
    }

    if (step === 'ACCEPTED_QTY') {
      const qty = extractQuantity(text);
      if (qty === null || qty < 0) {
        return { response: T.INVALID_QUANTITY, state };
      }
      return {
        response: `${state.collected.batchNumber} தொகுதியில் எத்தனை பொருட்கள் நிராகரிக்கப்பட்டன (rejected)?`,
        state: {
          ...state,
          collected: { ...state.collected, step: 'REJECTED_QTY', acceptedQuantity: qty },
        },
      };
    }

    if (step === 'REJECTED_QTY') {
      const qty = extractQuantity(text);
      if (qty === null || qty < 0) {
        return { response: T.INVALID_QUANTITY, state };
      }
      const accepted = state.collected.acceptedQuantity ?? 0;
      if (accepted + qty < 1) {
        return {
          response: 'ஏற்கப்பட்ட மற்றும் நிராகரிக்கப்பட்ட மொத்த எண்ணிக்கை குறைந்தது 1 இருக்க வேண்டும். நிராகரிக்கப்பட்ட எண்ணிக்கையை மீண்டும் சொல்லுங்கள்.',
          state,
        };
      }
      return {
        response: `${state.collected.batchNumber}: ஏற்கப்பட்டது ${accepted}, நிராகப்பட்டது ${qty}. ஆய்வு குறிப்பு (notes) சொல்லுங்கள் அல்லது "skip" என்று சொல்லுங்கள்.`,
        state: {
          ...state,
          collected: { ...state.collected, step: 'NOTES', rejectedQuantity: qty },
        },
      };
    }

    if (step === 'NOTES') {
      const skip = /^(skip|இல்லை|no|illai|none|வேண்டாம்)$/i.test(text.trim());
      const remarks = skip ? 'Voice assistant QC entry' : text.trim().slice(0, 300);
      return {
        response: `${state.collected.batchNumber}: ஏற்கப்பட்டது ${state.collected.acceptedQuantity}, நிராகப்பட்டது ${state.collected.rejectedQuantity}. பதிவு செய்யட்டுமா?`,
        state: {
          ...state,
          status: 'WAITING_FOR_CONFIRMATION',
          collected: { ...state.collected, remarks },
        },
      };
    }
  }

  if (state.status === 'WAITING_FOR_CONFIRMATION') {
    const confirmIntent = detectIntent(text);
    if (confirmIntent === 'CONFIRM_NO') {
      return {
        response: `${state.collected.batchNumber} தொகுதியில் எத்தனை பொருட்கள் ஏற்கப்பட்டன (accepted)?`,
        state: {
          ...state,
          status: 'COLLECTING_INFORMATION',
          collected: { step: 'ACCEPTED_QTY', batchId: state.collected.batchId, batchNumber: state.collected.batchNumber },
        },
      };
    }
    if (confirmIntent !== 'CONFIRM_YES') {
      return {
        response: `${state.collected.batchNumber}: ஏற்கப்பட்டது ${state.collected.acceptedQuantity}, நிராகப்பட்டது ${state.collected.rejectedQuantity}. ஆம் அல்லது இல்லை என்று சொல்லுங்கள்.`,
        state,
      };
    }

    try {
      const { createQCInspection } = await import('./qcInspection.service.js');
      const accepted = state.collected.acceptedQuantity ?? 0;
      const rejected = state.collected.rejectedQuantity ?? 0;
      const inspected = accepted + rejected;
      const decision = rejected === 0 ? 'APPROVED' : accepted === 0 ? 'REJECTED' : 'PARTIAL';

      await createQCInspection(
        {
          productionBatch: state.collected.batchId,
          inspectedQuantity: inspected,
          acceptedQuantity: accepted,
          rejectedQuantity: rejected,
          decision,
          remarks: state.collected.remarks || 'Voice assistant QC entry',
        },
        user
      );

      return {
        response: `${state.collected.batchNumber} தொகுதிக்கான QC ஆய்வு வெற்றிகரமாக பதிவு செய்யப்பட்டது (${decision}).`,
        state: { ...state, status: 'SUCCESS', intent: null },
        actionTaken: 'QC_INSPECTION_RECORDED',
      };
    } catch {
      return {
        response: T.ERROR,
        state: { ...state, status: 'FAILED', intent: null },
      };
    }
  }

  return { response: T.UNKNOWN, state: { ...state, status: 'IDLE' } };
}

function parseTimeForDate(text, attendanceDate) {
  const m = text.trim().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return null;
  let hours = parseInt(m[1], 10);
  const mins = m[2] ? parseInt(m[2], 10) : 0;
  const meridiem = m[3]?.toLowerCase();
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;

  const hh = String(hours).padStart(2, '0');
  const mm = String(mins).padStart(2, '0');
  return new Date(`${attendanceDate}T${hh}:${mm}:00+05:30`);
}

async function handleAttendanceCorrection(state, text, user) {
  if (user.role !== 'ARTISAN') {
    return { response: T.NOT_ARTISAN, state: { ...state, status: 'IDLE', intent: null } };
  }

  const artisan = await Artisan.findOne({ user: user._id }).select('_id').lean();
  if (!artisan) {
    return { response: T.NOT_ARTISAN, state: { ...state, status: 'IDLE', intent: null } };
  }

  if (state.status === 'IDENTIFYING_INTENT') {
    const openAtt = await ArtisanAttendance.findOne({
      artisan: artisan._id,
      checkInTime: { $ne: null },
      checkOutTime: null,
    })
      .sort({ checkInTime: -1 })
      .lean();

    if (!openAtt) {
      return {
        response: 'திருத்தம் செய்ய வேண்டிய திறந்த வருகை பதிவு (missed check-out) இல்லை.',
        state: { ...state, status: 'IDLE', intent: null },
      };
    }

    return {
      response: `${openAtt.attendanceDate} அன்றைய வெளியேறும் நேரத்தை (உதாரணம்: 18:00 அல்லது 6 pm) சொல்லுங்கள்.`,
      state: {
        ...state,
        status: 'COLLECTING_INFORMATION',
        collected: {
          step: 'CHECKOUT_TIME',
          attendanceId: openAtt._id.toString(),
          attendanceDate: openAtt.attendanceDate,
        },
      },
    };
  }

  if (state.status === 'COLLECTING_INFORMATION') {
    const { step } = state.collected || {};

    if (step === 'CHECKOUT_TIME') {
      const parsed = parseTimeForDate(text, state.collected.attendanceDate);
      if (!parsed || Number.isNaN(parsed.getTime())) {
        return {
          response: 'நேரம் புரியவில்லை. உதாரணம்: 18:00 அல்லது 6 pm என்று சொல்லுங்கள்.',
          state,
        };
      }
      return {
        response: 'வருகை திருத்தத்திற்கான காரணத்தை (குறைந்தது 5 எழுத்துக்கள்) சொல்லுங்கள்.',
        state: {
          ...state,
          collected: {
            ...state.collected,
            step: 'REASON',
            requestedCheckOutTime: parsed.toISOString(),
            displayTime: text.trim(),
          },
        },
      };
    }

    if (step === 'REASON') {
      const reason = text.trim();
      if (reason.length < 5) {
        return {
          response: 'காரணம் குறைந்தது 5 எழுத்துக்கள் இருக்க வேண்டும். மீண்டும் சொல்லுங்கள்.',
          state,
        };
      }
      return {
        response: `${state.collected.attendanceDate} அன்று ${state.collected.displayTime} வெளியேறும் நேரமாக திருத்த கோரிக்கை அனுப்பவா?`,
        state: {
          ...state,
          status: 'WAITING_FOR_CONFIRMATION',
          collected: { ...state.collected, reason },
        },
      };
    }
  }

  if (state.status === 'WAITING_FOR_CONFIRMATION') {
    const confirmIntent = detectIntent(text);
    if (confirmIntent === 'CONFIRM_NO') {
      return {
        response: `${state.collected.attendanceDate} அன்றைய வெளியேறும் நேரத்தை மீண்டும் சொல்லுங்கள்.`,
        state: {
          ...state,
          status: 'COLLECTING_INFORMATION',
          collected: {
            step: 'CHECKOUT_TIME',
            attendanceId: state.collected.attendanceId,
            attendanceDate: state.collected.attendanceDate,
          },
        },
      };
    }
    if (confirmIntent !== 'CONFIRM_YES') {
      return {
        response: `${state.collected.attendanceDate} திருத்த கோரிக்கையை அனுப்பவா? ஆம் அல்லது இல்லை என்று சொல்லுங்கள்.`,
        state,
      };
    }

    try {
      await submitCorrection(
        {
          attendanceId: state.collected.attendanceId,
          requestType: 'MISSED_CHECK_OUT',
          requestedCheckOutTime: state.collected.requestedCheckOutTime,
          reason: state.collected.reason,
        },
        user
      );
      return {
        response: 'உங்கள் வருகை திருத்த கோரிக்கை வெற்றிகரமாக அனுப்பப்பட்டது.',
        state: { ...state, status: 'SUCCESS', intent: null },
        actionTaken: 'CORRECTION_SUBMITTED',
      };
    } catch (err) {
      return {
        response: err.statusCode === 400 ? err.message : T.ERROR,
        state: { ...state, status: 'FAILED', intent: null },
      };
    }
  }

  return { response: T.UNKNOWN, state: { ...state, status: 'IDLE' } };
}

async function handleTaskUpdate(state, text, user) {
  if (user.role !== 'ARTISAN') {
    return { response: T.NOT_ARTISAN, state: { ...state, status: 'IDLE', intent: null } };
  }

  if (state.status === 'IDENTIFYING_INTENT') {
    const { tasks } = await listProductionTasks({ limit: 10 }, user);
    const active = tasks.filter((t) => ['ASSIGNED', 'IN_PROGRESS'].includes(t.status));

    if (!active.length) {
      return {
        response: 'தற்போது புதுப்பிக்க கூடிய பணிகள் இல்லை.',
        state: { ...state, status: 'IDLE', intent: null },
      };
    }

    if (active.length > 1) {
      const list = active.map((t, i) => `${i + 1}. ${t.taskName || t.taskNumber}`).join(', ');
      return {
        response: `உங்களுக்கு ${active.length} பணிகள் உள்ளன: ${list}. எந்த பணியை புதுப்பிக்க வேண்டும்? எண் சொல்லுங்கள்.`,
        state: {
          ...state,
          status: 'COLLECTING_INFORMATION',
          collected: {
            step: 'CHOOSE_TASK',
            tasks: active.map((t) => ({
              taskId: t._id.toString(),
              name: t.taskName || t.taskNumber,
              nextStatus: t.status === 'ASSIGNED' ? 'IN_PROGRESS' : 'COMPLETED',
            })),
          },
        },
      };
    }

    const t = active[0];
    const nextStatus = t.status === 'ASSIGNED' ? 'IN_PROGRESS' : 'COMPLETED';
    const name = t.taskName || t.taskNumber;
    return {
      response: `${name} பணியை ${nextStatus} நிலைக்கு மாற்றவா?`,
      state: {
        ...state,
        status: 'WAITING_FOR_CONFIRMATION',
        collected: { taskId: t._id.toString(), name, nextStatus },
      },
    };
  }

  if (state.status === 'COLLECTING_INFORMATION' && state.collected?.step === 'CHOOSE_TASK') {
    const tasks = state.collected.tasks || [];
    const choice = extractQuantity(text);
    if (!choice || choice < 1 || choice > tasks.length) {
      return { response: `1 முதல் ${tasks.length} வரை எண் சொல்லுங்கள்.`, state };
    }
    const chosen = tasks[choice - 1];
    return {
      response: `${chosen.name} பணியை ${chosen.nextStatus} நிலைக்கு மாற்றவா?`,
      state: {
        ...state,
        status: 'WAITING_FOR_CONFIRMATION',
        collected: chosen,
      },
    };
  }

  if (state.status === 'WAITING_FOR_CONFIRMATION') {
    const confirmIntent = detectIntent(text);
    if (confirmIntent === 'CONFIRM_NO') {
      return {
        response: T.CANCELLED,
        state: { ...state, status: 'IDLE', intent: null },
      };
    }
    if (confirmIntent !== 'CONFIRM_YES') {
      return {
        response: `${state.collected.name} பணியை ${state.collected.nextStatus} நிலைக்கு மாற்றவா? ஆம் அல்லது இல்லை என்று சொல்லுங்கள்.`,
        state,
      };
    }

    try {
      await updateProductionTaskStatus(state.collected.taskId, state.collected.nextStatus, user);
      return {
        response: `${state.collected.name} பணி ${state.collected.nextStatus} நிலைக்கு மாற்றப்பட்டது.`,
        state: { ...state, status: 'SUCCESS', intent: null },
        actionTaken: 'TASK_UPDATED',
      };
    } catch {
      return {
        response: T.ERROR,
        state: { ...state, status: 'FAILED', intent: null },
      };
    }
  }

  return { response: T.UNKNOWN, state: { ...state, status: 'IDLE' } };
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

    if (intent === 'ATTENDANCE_CORRECTION') {
      const newState = state.status === 'IDLE'
        ? { ...state, status: 'IDENTIFYING_INTENT', intent }
        : { ...state, intent };
      result = await handleAttendanceCorrection(newState, trimmed, user);
    } else if (intent === 'ATTENDANCE_SUBMIT') {
      const newState = state.status === 'IDLE'
        ? { ...state, status: 'IDENTIFYING_INTENT', intent }
        : state;
      result = await handleAttendanceSubmit(newState, trimmed, user);
    } else if (intent === 'ATTENDANCE_CHECK_IN') {
      const r = await handleCheckIn(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null }, actionTaken: r.actionTaken };
    } else if (intent === 'ATTENDANCE_CHECK_OUT') {
      const r = await handleCheckOut(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null }, actionTaken: r.actionTaken };
    } else if (intent === 'BREAK_START') {
      const r = await handleBreakStart(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null }, actionTaken: r.actionTaken };
    } else if (intent === 'BREAK_END') {
      const r = await handleBreakEnd(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null }, actionTaken: r.actionTaken };
    } else if (intent === 'ATTENDANCE_HISTORY') {
      const r = await handleAttendanceHistory(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null } };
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
    } else if (intent === 'QC_INSPECT') {
      const newState = state.status === 'IDLE'
        ? { ...state, status: 'IDENTIFYING_INTENT', intent }
        : { ...state, intent };
      result = await handleQCInspect(newState, trimmed, user);
    } else if (intent === 'QC_STATUS') {
      const r = await handleQCStatus(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null } };
    } else if (intent === 'TASK_UPDATE') {
      const newState = state.status === 'IDLE'
        ? { ...state, status: 'IDENTIFYING_INTENT', intent }
        : { ...state, intent };
      result = await handleTaskUpdate(newState, trimmed, user);
    } else if (intent === 'PRODUCTION_STATUS') {
      result = await handleProductionStatus({ ...state, status: 'IDENTIFYING_INTENT', intent }, trimmed, user);
    } else if (intent === 'PRODUCTION_PROGRESS') {
      const newState = state.status === 'IDLE'
        ? { ...state, status: 'IDENTIFYING_INTENT', intent }
        : { ...state, intent };
      result = await handleProductionProgress(newState, trimmed, user);
    } else if (intent === 'MATERIAL_REQUEST') {
      const newState = state.status === 'IDLE'
        ? { ...state, status: 'IDENTIFYING_INTENT', intent }
        : { ...state, intent };
      result = await handleMaterialRequest(newState, trimmed, user);
    } else if (intent === 'INVENTORY_CHECK') {
      const r = await handleInventoryCheck(user);
      result = { response: r.response, state: { ...state, status: 'IDLE', intent: null } };
    } else if (state.status !== 'IDLE') {
      // Mid-conversation: route back to active intent handler
      if (state.intent === 'ATTENDANCE_SUBMIT') {
        result = await handleAttendanceSubmit(state, trimmed, user);
      } else if (state.intent === 'ATTENDANCE_CORRECTION') {
        result = await handleAttendanceCorrection(state, trimmed, user);
      } else if (state.intent === 'TASK_UPDATE') {
        result = await handleTaskUpdate(state, trimmed, user);
      } else if (state.intent === 'PRODUCTION_PROGRESS') {
        result = await handleProductionProgress(state, trimmed, user);
      } else if (state.intent === 'QC_INSPECT') {
        result = await handleQCInspect(state, trimmed, user);
      } else if (state.intent === 'MATERIAL_REQUEST') {
        result = await handleMaterialRequest(state, trimmed, user);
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

// ─── TTS: Google Cloud TTS + Free Edge Neural TTS fallback ───────────────────

export async function synthesizeSpeech(text, language = 'ta-IN') {
  const apiKey = process.env.GOOGLE_TTS_API_KEY;
  if (apiKey) {
    try {
      const body = {
        input: { text },
        voice: { languageCode: language, ssmlGender: 'FEMALE' },
        audioConfig: { audioEncoding: 'MP3', speakingRate: 0.9, pitch: 0 },
      };

      const res = await fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${apiKey}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      );

      if (res.ok) {
        const data = await res.json();
        if (data.audioContent) return data.audioContent;
      }
    } catch {
      // Fall through to free Edge Neural TTS
    }
  }

  // Free, zero-API-key neural TTS via Microsoft Edge Read Aloud
  try {
    const isTamil = language.startsWith('ta');
    const voice = isTamil ? 'ta-IN-PallaviNeural' : 'en-IN-NeerjaNeural';
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text, { rate: '-8%' });
    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(chunk);
    }
    const buf = Buffer.concat(chunks);
    return buf.length > 0 ? buf.toString('base64') : null;
  } catch {
    // Offline or blocked — frontend will use ResponsiveVoice / Web Speech API fallback
    return null;
  }
}
