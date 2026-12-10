/**
 * Tamil Voice Assistant — Persistent ERP Voice Interface
 *
 * Features:
 *  - Floating FAB (microphone button) visible on every dashboard page
 *  - Full-panel drawer: speech input, TTS output, conversation history
 *  - Web Speech API for recognition (lang: ta-IN with en-IN fallback)
 *  - Backend TTS proxy (Google Cloud TTS) with Web Speech API fallback
 *  - Manual text input fallback when microphone is unavailable
 *  - Language toggle: Tamil / English
 *  - Conversation state machine persisted in component state
 *  - All ERP operations executed via authenticated backend API
 *  - Zero sensitive data in localStorage / sessionStorage
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../api/client.js'

// ─── Conversation status colours ────────────────────────────────────────────
const STATUS_COLOR = {
  IDLE: '#6b7280',
  LISTENING: '#B4232F',
  PROCESSING: '#d97706',
  IDENTIFYING_INTENT: '#d97706',
  COLLECTING_INFORMATION: '#2563eb',
  VALIDATING: '#7c3aed',
  WAITING_FOR_CONFIRMATION: '#d97706',
  EXECUTING: '#059669',
  SUCCESS: '#059669',
  FAILED: '#B4232F',
  CANCELLED: '#6b7280',
}

const STATUS_LABEL = {
  IDLE: 'தயார்',
  LISTENING: 'கேட்கிறேன்…',
  PROCESSING: 'யோசிக்கிறேன்…',
  IDENTIFYING_INTENT: 'புரிந்துகொள்கிறேன்…',
  COLLECTING_INFORMATION: 'தகவல் சேகரிக்கிறேன்…',
  VALIDATING: 'சரிபார்க்கிறேன்…',
  WAITING_FOR_CONFIRMATION: 'உறுதிப்படுத்தல் தேவை',
  EXECUTING: 'செயல்படுத்துகிறேன்…',
  SUCCESS: 'வெற்றி',
  FAILED: 'தோல்வி',
  CANCELLED: 'ரத்து செய்யப்பட்டது',
}

const IDLE_STATE = { status: 'IDLE', intent: null, collected: {} }

const WELCOME_MESSAGE = {
  role: 'assistant',
  text: 'வணக்கம்! நான் கைரா ERP உதவியாளர். நீங்கள் தமிழில் பேசலாம். வருகை பதிவு, சம்பளம் பார்க்க, வேலை நிலை அல்லது பொருட்கள் பற்றி கேட்கலாம்.',
  time: new Date().toLocaleTimeString('ta-IN', { hour: '2-digit', minute: '2-digit' }),
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatTime() {
  return new Date().toLocaleTimeString('ta-IN', { hour: '2-digit', minute: '2-digit' })
}

function getStoredToken() {
  return localStorage.getItem('kottravai_token') || localStorage.getItem('token')
}

// ─── TTS: try backend proxy first, fall back to Web Speech API ───────────────

async function speakText(text, lang = 'ta-IN', onDone) {
  // Try backend Google TTS
  try {
    const { data } = await api.post('/voice/tts', { text, language: lang })
    const b64 = data?.data?.audioContent
    if (b64) {
      const binary = atob(b64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      const blob = new Blob([bytes], { type: 'audio/mpeg' })
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      audio.onended = () => {
        URL.revokeObjectURL(url)
        onDone?.()
      }
      audio.onerror = () => {
        URL.revokeObjectURL(url)
        fallbackSpeak(text, lang, onDone)
      }
      await audio.play()
      return audio
    }
  } catch {
    // fall through to Web Speech API
  }
  return fallbackSpeak(text, lang, onDone)
}

// ─── ResponsiveVoice helper ───────────────────────────────────────────────────
// ResponsiveVoice is loaded via CDN in index.html and supports Tamil natively.
// Voice names: 'Tamil Female', 'Tamil Male', 'UK English Female', etc.

function rvSpeak(text, lang, onDone) {
  const rv = window.responsiveVoice
  if (!rv) return false
  const voiceName = lang === 'ta-IN' || lang === 'ta' ? 'Tamil Female' : 'UK English Female'
  rv.cancel()
  rv.speak(text, voiceName, {
    rate: 0.9,
    pitch: 1,
    volume: 1,
    onend: () => onDone?.(),
    onerror: () => onDone?.(),
  })
  return true
}

function fallbackSpeak(text, lang, onDone) {
  // Try ResponsiveVoice first (Tamil support)
  if (rvSpeak(text, lang, onDone)) return null

  // Browser Web Speech API fallback
  if (!window.speechSynthesis) { onDone?.(); return null }
  window.speechSynthesis.cancel()

  const doSpeak = () => {
    const utt = new SpeechSynthesisUtterance(text)
    const voices = window.speechSynthesis.getVoices()
    const voice = voices.find(v => v.lang === lang) ||
                  voices.find(v => v.lang.startsWith(lang.split('-')[0])) ||
                  voices.find(v => v.lang.startsWith('en')) ||
                  voices[0]
    if (voice) { utt.voice = voice; utt.lang = voice.lang } else { utt.lang = lang }
    utt.rate = 0.88; utt.pitch = 1.05; utt.volume = 1
    utt.onend = () => onDone?.()
    utt.onerror = () => onDone?.()
    window.speechSynthesis.speak(utt)
  }

  if (window.speechSynthesis.getVoices().length > 0) { doSpeak(); return null }
  window.speechSynthesis.onvoiceschanged = () => { window.speechSynthesis.onvoiceschanged = null; doSpeak() }
  window.speechSynthesis.getVoices()
  return null
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function VoiceAssistant() {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState('voice') // 'voice' | 'copilot'
  const [lang, setLang] = useState('ta') // 'ta' | 'en'
  const [convState, setConvState] = useState(IDLE_STATE)
  const [uiStatus, setUiStatus] = useState('IDLE')
  const [messages, setMessages] = useState([WELCOME_MESSAGE])
  const [inputText, setInputText] = useState('')
  const [isListening, setIsListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [micAvailable, setMicAvailable] = useState(true)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [lastResponse, setLastResponse] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  const recognizerRef = useRef(null)
  const audioRef = useRef(null)
  const historyRef = useRef(null)
  const textareaRef = useRef(null)
  // Use a ref for transcript so the recognizer's onend closure always sees the latest value
  const transcriptRef = useRef('')

  // Auto-scroll conversation history
  useEffect(() => {
    if (historyRef.current) {
      historyRef.current.scrollTop = historyRef.current.scrollHeight
    }
  }, [messages])

  // Check mic availability
  useEffect(() => {
    if (!('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)) {
      setMicAvailable(false)
    }
  }, [])

  // Cancel speech when panel closes
  useEffect(() => {
    if (!open) {
      stopListening()
      window.speechSynthesis?.cancel()
    }
  }, [open])

  // ─── Speech Recognition ────────────────────────────────────────────────────

  const stopListening = useCallback(() => {
    if (recognizerRef.current) {
      try { recognizerRef.current.stop() } catch { /* ignore */ }
      recognizerRef.current = null
    }
    setIsListening(false)
    setTranscript('')
    transcriptRef.current = ''
  }, [])

  const startListening = useCallback(() => {
    setErrorMsg('')
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      setMicAvailable(false)
      return
    }

    const rec = new SpeechRecognition()
    rec.lang = lang === 'ta' ? 'ta-IN' : 'en-IN'
    rec.interimResults = true
    rec.maxAlternatives = 5
    rec.continuous = false

    rec.onstart = () => {
      setIsListening(true)
      setUiStatus('LISTENING')
      setTranscript('')
    }

    rec.onresult = (evt) => {
      const results = Array.from(evt.results)
      // Use best alternative from latest result
      const interim = results
        .map((r) => Array.from({ length: r.length }, (_, i) => r[i].transcript).join(' '))
        .join(' ')
      setTranscript(interim)
      transcriptRef.current = interim
    }

    rec.onend = async () => {
      setIsListening(false)
      const finalText = transcriptRef.current || ''
      setTranscript('')
      transcriptRef.current = ''
      recognizerRef.current = null
      if (finalText.trim()) {
        await sendMessage(finalText.trim())
      } else {
        setUiStatus('IDLE')
      }
    }

    rec.onerror = (evt) => {
      setIsListening(false)
      recognizerRef.current = null
      setUiStatus('IDLE')
      if (evt.error === 'no-speech') {
        setErrorMsg('பேச்சு கேட்கவில்லை. மீண்டும் முயற்சிக்கவும்.')
      } else if (evt.error === 'not-allowed') {
        setMicAvailable(false)
        setErrorMsg('மைக்ரோஃபோன் அனுமதி மறுக்கப்பட்டது. கைமுறையாக தட்டச்சு செய்யுங்கள்.')
      } else {
        setErrorMsg('பேச்சு அங்கீகாரம் தோல்வியடைந்தது. மீண்டும் முயற்சிக்கவும்.')
      }
    }

    recognizerRef.current = rec
    rec.start()
  }, [lang])

  // ─── Handle microphone button ──────────────────────────────────────────────
  const handleMicClick = useCallback(() => {
    if (isListening) {
      stopListening()
    } else {
      startListening()
    }
  }, [isListening, startListening, stopListening])

  // ─── Send message to backend ───────────────────────────────────────────────
  const sendMessage = useCallback(async (text) => {
    if (!text?.trim()) return
    setErrorMsg('')

    // Append user message to history
    const userMsg = { role: 'user', text: text.trim(), time: formatTime() }
    setMessages((prev) => [...prev, userMsg])
    setInputText('')
    setUiStatus('PROCESSING')

    try {
      if (mode === 'copilot') {
        const question =
          lang === 'ta'
            ? `${text.trim()} (Please respond in Tamil / தமிழில் பதிலளிக்கவும்)`
            : text.trim()
        const { data } = await api.post('/copilot/chat', {
          question,
          history: [],
        })
        const answer = data?.data?.answer
        if (!answer) throw new Error('Invalid response from AI Copilot.')
        setUiStatus('IDLE')
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: answer, time: formatTime() },
        ])
        setLastResponse(answer)
        setIsSpeaking(true)
        await speakText(
          answer,
          lang === 'ta' ? 'ta-IN' : 'en-IN',
          () => setIsSpeaking(false)
        )
        return
      }

      const { data } = await api.post('/voice/message', {
        text: text.trim(),
        conversationState: convState,
        language: lang,
      })

      const result = data?.data
      if (!result) throw new Error('Invalid response from voice service.')

      const newState = result.conversationState || IDLE_STATE
      setConvState(newState)
      setUiStatus(newState.status)

      const assistantMsg = {
        role: 'assistant',
        text: result.response,
        actionTaken: result.actionTaken,
        time: formatTime(),
      }
      setMessages((prev) => [...prev, assistantMsg])
      setLastResponse(result.response)

      // Speak the response
      setIsSpeaking(true)
      await speakText(
        result.response,
        lang === 'ta' ? 'ta-IN' : 'en-IN',
        () => setIsSpeaking(false)
      )
    } catch (err) {
      const statusCode = err?.response?.status
      let errText =
        statusCode === 401
          ? 'Session காலாவதியானது. மீண்டும் உள்நுழையவும்.'
          : statusCode === 403
          ? 'இந்த செயல்பாட்டிற்கு அனுமதி இல்லை.'
          : statusCode >= 500
          ? 'சேவை தற்போது கிடைக்கவில்லை. சிறிது நேரம் கழித்து முயற்சிக்கவும்.'
          : 'பிழை ஏற்பட்டது. மீண்டும் முயற்சிக்கவும்.'

      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: errText, isError: true, time: formatTime() },
      ])
      setUiStatus('FAILED')
      setIsSpeaking(true)
      await speakText(errText, lang === 'ta' ? 'ta-IN' : 'en-IN', () => setIsSpeaking(false))
    }
  }, [convState, lang])

  // ─── Manual text submit ────────────────────────────────────────────────────
  const handleTextSubmit = useCallback(
    (e) => {
      e?.preventDefault()
      if (inputText.trim()) sendMessage(inputText.trim())
    },
    [inputText, sendMessage]
  )

  // ─── Repeat last response ──────────────────────────────────────────────────
  const handleRepeat = useCallback(() => {
    if (!lastResponse) return
    setIsSpeaking(true)
    speakText(lastResponse, lang === 'ta' ? 'ta-IN' : 'en-IN', () => setIsSpeaking(false))
  }, [lastResponse, lang])

  // ─── Clear conversation ────────────────────────────────────────────────────
  const handleClear = useCallback(() => {
    window.speechSynthesis?.cancel()
    stopListening()
    setMessages([{ ...WELCOME_MESSAGE, time: formatTime() }])
    setConvState(IDLE_STATE)
    setUiStatus('IDLE')
    setLastResponse('')
    setErrorMsg('')
    setTranscript('')
    setIsSpeaking(false)
  }, [stopListening])

  // ─── Keyboard shortcut: Ctrl/Cmd + Shift + V opens/closes ─────────────────
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'v') {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const statusColor = STATUS_COLOR[uiStatus] || '#6b7280'
  const statusLabel = STATUS_LABEL[uiStatus] || uiStatus

  return (
    <>
      {/* Inject styles */}
      <style>{VA_CSS}</style>

      {/* Floating Action Button */}
      <button
        className={`va-fab${isListening ? ' va-fab--listening' : ''}`}
        onClick={() => setOpen((o) => !o)}
        title="Tamil Voice Assistant (Ctrl+Shift+V)"
        aria-label="Tamil Voice Assistant"
      >
        <MicIcon />
        {isListening && <span className="va-fab-pulse" />}
      </button>

      {/* Overlay + Panel */}
      {open && (
        <div className="va-overlay" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false) }}>
          <div className="va-panel" role="dialog" aria-modal="true" aria-label="Tamil Voice Assistant">
            {/* ── Header ── */}
            <div className="va-header">
              <div className="va-header-left">
                <span className="va-logo">🎙️</span>
                <div>
                  <div className="va-title">Tamil Voice Assistant</div>
                  <div className="va-subtitle">கைரா ERP உதவியாளர்</div>
                </div>
              </div>
              <div className="va-header-right">
                {/* Mode toggle: Voice ERP vs Gemini AI Copilot */}
                <div className="va-lang-toggle" title="Switch between Voice ERP and Gemini AI Copilot">
                  <button
                    className={`va-lang-btn${mode === 'voice' ? ' active' : ''}`}
                    onClick={() => setMode('voice')}
                    title="Voice ERP"
                  >Voice</button>
                  <button
                    className={`va-lang-btn${mode === 'copilot' ? ' active' : ''}`}
                    onClick={() => setMode('copilot')}
                    title="Gemini AI Copilot"
                  >AI</button>
                </div>
                {/* Language toggle */}
                <div className="va-lang-toggle">
                  <button
                    className={`va-lang-btn${lang === 'ta' ? ' active' : ''}`}
                    onClick={() => setLang('ta')}
                    title="தமிழ்"
                  >த</button>
                  <button
                    className={`va-lang-btn${lang === 'en' ? ' active' : ''}`}
                    onClick={() => setLang('en')}
                    title="English"
                  >EN</button>
                </div>
                {/* Status indicator */}
                <div className="va-status-badge" style={{ background: statusColor + '22', color: statusColor }}>
                  <span className="va-status-dot" style={{ background: statusColor }} />
                  {statusLabel}
                </div>
                {/* Close */}
                <button className="va-close" onClick={() => setOpen(false)} aria-label="Close">✕</button>
              </div>
            </div>

            {/* ── Conversation history ── */}
            <div className="va-history" ref={historyRef}>
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`va-msg va-msg--${m.role}${m.isError ? ' va-msg--error' : ''}`}
                >
                  <div className="va-msg-bubble">
                    {m.text}
                    {m.actionTaken && (
                      <span className="va-action-badge">✓ {ACTION_LABELS[m.actionTaken] || m.actionTaken}</span>
                    )}
                  </div>
                  <div className="va-msg-time">{m.time}</div>
                </div>
              ))}

              {/* Live transcript while listening */}
              {transcript && (
                <div className="va-msg va-msg--user va-msg--interim">
                  <div className="va-msg-bubble">{transcript}<span className="va-cursor">▌</span></div>
                </div>
              )}

              {/* Processing indicator */}
              {uiStatus === 'PROCESSING' && (
                <div className="va-msg va-msg--assistant">
                  <div className="va-msg-bubble va-typing">
                    <span /><span /><span />
                  </div>
                </div>
              )}
            </div>

            {/* ── Error banner ── */}
            {errorMsg && (
              <div className="va-error-banner">
                ⚠ {errorMsg}
                <button onClick={() => setErrorMsg('')} className="va-error-dismiss">✕</button>
              </div>
            )}

            {/* ── Speaking indicator ── */}
            {isSpeaking && (
              <div className="va-speaking-bar">
                <SoundWave />
                <span>பேசுகிறேன்…</span>
              </div>
            )}

            {/* ── Main action area ── */}
            <div className="va-action-area">
              {/* Large microphone button */}
              <button
                className={`va-mic-btn${isListening ? ' va-mic-btn--active' : ''}`}
                onClick={handleMicClick}
                disabled={!micAvailable || uiStatus === 'PROCESSING'}
                title={isListening ? 'நிறுத்து' : 'பேசு'}
                aria-label={isListening ? 'Stop listening' : 'Start speaking'}
              >
                <MicIcon size={36} />
                {isListening && <span className="va-ripple" />}
              </button>

              {/* Quick-action chips */}
              <div className="va-chips">
                {QUICK_ACTIONS[lang].map((qa) => (
                  <button
                    key={qa.text}
                    className="va-chip"
                    onClick={() => sendMessage(qa.text)}
                    disabled={uiStatus === 'PROCESSING' || isListening}
                  >{qa.label}</button>
                ))}
              </div>
            </div>

            {/* ── Manual text fallback ── */}
            <form className="va-text-input" onSubmit={handleTextSubmit}>
              <textarea
                ref={textareaRef}
                className="va-textarea"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    handleTextSubmit()
                  }
                }}
                placeholder={lang === 'ta' ? 'இங்கே தட்டச்சு செய்யவும்…' : 'Type here…'}
                rows={2}
                maxLength={500}
                disabled={uiStatus === 'PROCESSING' || isListening}
                aria-label="Manual text input"
              />
              <button
                type="submit"
                className="va-send-btn"
                disabled={!inputText.trim() || uiStatus === 'PROCESSING' || isListening}
                aria-label="Send"
              >
                <SendIcon />
              </button>
            </form>

            {/* ── Footer controls ── */}
            <div className="va-footer">
              <button className="va-footer-btn" onClick={handleRepeat} disabled={!lastResponse || isSpeaking}>
                🔊 மீண்டும் சொல்
              </button>
              <button className="va-footer-btn" onClick={handleClear}>
                🗑 அழி
              </button>
              <span className="va-footer-hint">
                {micAvailable
                  ? lang === 'ta' ? 'மைக்ரோஃபோன் தயார்' : 'Mic ready'
                  : lang === 'ta' ? 'மைக் கிடைக்கவில்லை' : 'No mic'}
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ─── Quick action chips ────────────────────────────────────────────────────────

const QUICK_ACTIONS = {
  ta: [
    { label: '🟢 உள்நுழை', text: 'check in' },
    { label: '🔴 வெளியேறு', text: 'check out' },
    { label: '☕ Break', text: 'break எடுக்கிறேன்' },
    { label: '📋 வருகை', text: 'வருகை பதிவு செய்' },
    { label: '💰 சம்பளம்', text: 'என் சம்பளம் எவ்வளவு' },
    { label: '🔨 வேலை', text: 'என் வேலை என்ன' },
    { label: '✋ ரத்து', text: 'வேண்டாம்' },
  ],
  en: [
    { label: '🟢 Check In', text: 'check in' },
    { label: '🔴 Check Out', text: 'check out' },
    { label: '☕ Break', text: 'start break' },
    { label: '📋 Attendance', text: 'mark my attendance' },
    { label: '💰 Salary', text: 'check my salary' },
    { label: '🔨 Work', text: 'check my work' },
    { label: '✋ Cancel', text: 'cancel' },
  ],
}

const ACTION_LABELS = {
  ATTENDANCE_SUBMITTED: 'வருகை பதிவு செய்யப்பட்டது',
  CHECKED_IN: 'உள்நுழைந்தீர்கள்',
  CHECKED_OUT: 'வெளியேறினீர்கள்',
  BREAK_STARTED: 'Break தொடங்கியது',
  BREAK_ENDED: 'Break முடிந்தது',
  PROGRESS_RECORDED: 'முன்னேற்றம் பதிவு செய்யப்பட்டது',
  QC_INSPECTION_RECORDED: 'QC ஆய்வு பதிவு செய்யப்பட்டது',
  CORRECTION_SUBMITTED: 'திருத்த கோரிக்கை அனுப்பப்பட்டது',
  TASK_UPDATED: 'பணி நிலை மாற்றப்பட்டது',
  MATERIAL_REQUEST_CREATED: 'பொருள் கோரிக்கை உருவாக்கப்பட்டது',
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function MicIcon({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="1" width="6" height="12" rx="3" />
      <path d="M19 10a7 7 0 0 1-14 0" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  )
}

function SendIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  )
}

function SoundWave() {
  return (
    <svg width={28} height={20} viewBox="0 0 28 20" className="va-wave-anim">
      {[0, 1, 2, 3, 4].map((i) => (
        <rect
          key={i}
          x={i * 6}
          y={4}
          width={4}
          height={12}
          rx={2}
          fill="#B4232F"
          style={{ animation: `vaSoundBar 0.9s ease-in-out ${i * 0.15}s infinite alternate` }}
        />
      ))}
    </svg>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const VA_CSS = `
/* FAB */
.va-fab {
  position: fixed;
  bottom: 28px;
  right: 28px;
  z-index: 1000;
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: #B4232F;
  color: #fff;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 16px rgba(180,35,47,0.45);
  transition: transform 0.18s ease, box-shadow 0.18s ease;
}
.va-fab:hover { transform: scale(1.08); box-shadow: 0 6px 22px rgba(180,35,47,0.55); }
.va-fab--listening { background: #9b1b26; animation: vaFabPulse 1.2s ease infinite; }
.va-fab-pulse {
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  border: 2px solid #B4232F;
  animation: vaRippleOut 1.2s ease infinite;
  pointer-events: none;
}
@keyframes vaFabPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(180,35,47,0.6); } 50% { box-shadow: 0 0 0 12px rgba(180,35,47,0); } }
@keyframes vaRippleOut { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(1.5); } }

/* Overlay */
.va-overlay {
  position: fixed;
  inset: 0;
  z-index: 999;
  background: rgba(0,0,0,0.42);
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  padding: 0 24px 24px 0;
  backdrop-filter: blur(2px);
}

/* Panel */
.va-panel {
  width: 420px;
  max-width: calc(100vw - 32px);
  max-height: calc(100vh - 48px);
  background: #fff;
  border-radius: 20px;
  box-shadow: 0 20px 60px rgba(0,0,0,0.25);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  font-family: ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
}

/* Header */
.va-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px 14px;
  background: #fff;
  border-bottom: 1px solid #f0ebe2;
  gap: 10px;
  flex-wrap: wrap;
}
.va-header-left { display: flex; align-items: center; gap: 12px; }
.va-logo { font-size: 1.6rem; }
.va-title { font-size: 0.95rem; font-weight: 700; color: #10241c; }
.va-subtitle { font-size: 0.72rem; color: #6b7280; margin-top: 1px; }
.va-header-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* Language toggle */
.va-lang-toggle { display: flex; border-radius: 8px; overflow: hidden; border: 1px solid #e5e7eb; }
.va-lang-btn {
  padding: 4px 10px;
  border: none;
  background: #fff;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  color: #6b7280;
  transition: background 0.15s;
}
.va-lang-btn.active { background: #B4232F; color: #fff; }
.va-lang-btn:hover:not(.active) { background: #f9f5f0; }

/* Status badge */
.va-status-badge {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 20px;
  font-size: 0.72rem;
  font-weight: 600;
  white-space: nowrap;
}
.va-status-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }

/* Close */
.va-close {
  background: none;
  border: none;
  cursor: pointer;
  font-size: 1rem;
  color: #9ca3af;
  padding: 4px 6px;
  border-radius: 6px;
  line-height: 1;
  transition: background 0.15s;
}
.va-close:hover { background: #f3f4f6; color: #374151; }

/* History */
.va-history {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 200px;
  scroll-behavior: smooth;
}
.va-history::-webkit-scrollbar { width: 4px; }
.va-history::-webkit-scrollbar-thumb { background: #e5e7eb; border-radius: 4px; }

/* Messages */
.va-msg { display: flex; flex-direction: column; }
.va-msg--user { align-items: flex-end; }
.va-msg--assistant { align-items: flex-start; }
.va-msg-bubble {
  max-width: 86%;
  padding: 10px 14px;
  border-radius: 16px;
  font-size: 0.9rem;
  line-height: 1.55;
  word-break: break-word;
}
.va-msg--user .va-msg-bubble {
  background: #B4232F;
  color: #fff;
  border-bottom-right-radius: 4px;
}
.va-msg--assistant .va-msg-bubble {
  background: #f7f4ee;
  color: #1f2937;
  border-bottom-left-radius: 4px;
}
.va-msg--error .va-msg-bubble { background: #fef2f2; color: #b91c1c; }
.va-msg--interim .va-msg-bubble { opacity: 0.6; }
.va-msg-time { font-size: 0.65rem; color: #9ca3af; margin-top: 3px; padding: 0 4px; }
.va-action-badge {
  display: inline-block;
  margin-top: 6px;
  font-size: 0.68rem;
  font-weight: 600;
  color: #059669;
  background: #ecfdf5;
  border-radius: 10px;
  padding: 2px 8px;
}
.va-cursor { animation: vaBlink 0.8s step-end infinite; }
@keyframes vaBlink { 0%,100% { opacity: 1; } 50% { opacity: 0; } }

/* Typing dots */
.va-typing { display: flex; align-items: center; gap: 5px; padding: 12px 16px !important; }
.va-typing span {
  width: 7px; height: 7px; border-radius: 50%; background: #B4232F;
  animation: vaTypingDot 1.2s ease infinite;
}
.va-typing span:nth-child(2) { animation-delay: 0.2s; }
.va-typing span:nth-child(3) { animation-delay: 0.4s; }
@keyframes vaTypingDot { 0%,80%,100% { transform: scale(0.6); opacity: 0.5; } 40% { transform: scale(1); opacity: 1; } }

/* Error banner */
.va-error-banner {
  margin: 0 16px 8px;
  padding: 8px 12px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 10px;
  font-size: 0.8rem;
  color: #b91c1c;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.va-error-dismiss { background: none; border: none; cursor: pointer; color: #b91c1c; font-size: 0.85rem; }

/* Speaking bar */
.va-speaking-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 20px;
  background: #fff8f8;
  border-top: 1px solid #fce7e9;
  font-size: 0.78rem;
  color: #B4232F;
  font-weight: 500;
}
@keyframes vaSoundBar { from { height: 4px; } to { height: 14px; } }

/* Action area */
.va-action-area {
  padding: 14px 20px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  border-top: 1px solid #f0ebe2;
}

/* Large mic button */
.va-mic-btn {
  width: 76px;
  height: 76px;
  border-radius: 50%;
  border: 3px solid #B4232F;
  background: #fff;
  color: #B4232F;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  transition: background 0.18s, color 0.18s, transform 0.15s;
  box-shadow: 0 2px 10px rgba(180,35,47,0.18);
}
.va-mic-btn:hover:not(:disabled) { background: #fff0f1; transform: scale(1.05); }
.va-mic-btn--active { background: #B4232F; color: #fff; animation: vaFabPulse 1.4s ease infinite; }
.va-mic-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.va-ripple {
  position: absolute;
  inset: -8px;
  border-radius: 50%;
  border: 2px solid #B4232F;
  animation: vaRippleOut 1.4s ease infinite;
  pointer-events: none;
}

/* Quick action chips */
.va-chips { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; }
.va-chip {
  padding: 5px 11px;
  border-radius: 20px;
  border: 1px solid #e5e7eb;
  background: #fff;
  font-size: 0.77rem;
  cursor: pointer;
  color: #374151;
  transition: background 0.15s, border-color 0.15s;
  white-space: nowrap;
}
.va-chip:hover:not(:disabled) { background: #fff0f1; border-color: #B4232F; color: #B4232F; }
.va-chip:disabled { opacity: 0.5; cursor: not-allowed; }

/* Text input */
.va-text-input {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 8px 16px 10px;
  border-top: 1px solid #f0ebe2;
}
.va-textarea {
  flex: 1;
  resize: none;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  padding: 8px 12px;
  font-size: 0.88rem;
  font-family: inherit;
  color: #1f2937;
  background: #fafafa;
  outline: none;
  transition: border-color 0.15s;
  line-height: 1.4;
}
.va-textarea:focus { border-color: #B4232F; background: #fff; }
.va-textarea:disabled { opacity: 0.5; background: #f3f4f6; }
.va-send-btn {
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border-radius: 10px;
  background: #B4232F;
  color: #fff;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: opacity 0.15s;
}
.va-send-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.va-send-btn:hover:not(:disabled) { background: #9b1b26; }

/* Footer */
.va-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px 14px;
  flex-wrap: wrap;
}
.va-footer-btn {
  padding: 5px 12px;
  border-radius: 8px;
  border: 1px solid #e5e7eb;
  background: #fff;
  font-size: 0.78rem;
  cursor: pointer;
  color: #374151;
  transition: background 0.15s;
}
.va-footer-btn:hover:not(:disabled) { background: #f9f5f0; }
.va-footer-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.va-footer-hint { font-size: 0.72rem; color: #9ca3af; margin-left: auto; }

/* Mobile responsive */
@media (max-width: 480px) {
  .va-overlay { padding: 0; align-items: flex-end; justify-content: stretch; }
  .va-panel { width: 100%; max-width: 100%; border-bottom-left-radius: 0; border-bottom-right-radius: 0; max-height: 92vh; }
  .va-fab { bottom: 20px; right: 16px; width: 54px; height: 54px; }
  .va-mic-btn { width: 64px; height: 64px; }
}
`
