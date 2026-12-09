import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { fireConfetti } from '../components/ConfettiCannon.jsx'
import { useAuth } from '../context/AuthContext.jsx'

function LoginVoiceHint() {
  const [spoken, setSpoken] = useState(false)
  const [listening, setListening] = useState(false)

  const speak = (text, onEnd) => {
    if (window.responsiveVoice) {
      window.responsiveVoice.cancel()
      window.responsiveVoice.speak(text, 'Tamil Female', { rate: 0.88, pitch: 1, volume: 1, onend: onEnd })
    } else if (window.speechSynthesis) {
      window.speechSynthesis.cancel()
      const utt = new SpeechSynthesisUtterance(text)
      const voices = window.speechSynthesis.getVoices()
      const v = voices.find(v => v.lang.startsWith('ta')) || voices.find(v => v.lang.startsWith('en')) || voices[0]
      if (v) { utt.voice = v; utt.lang = v.lang } else utt.lang = 'ta-IN'
      utt.rate = 0.88; utt.volume = 1
      utt.onend = onEnd
      window.speechSynthesis.speak(utt)
    } else { onEnd?.() }
  }

  const listenAndRespond = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) return
    setListening(true)
    const rec = new SR()
    rec.lang = 'ta-IN'
    rec.maxAlternatives = 5
    rec.onresult = (e) => {
      const said = Array.from(e.results).map(r =>
        Array.from({ length: r.length }, (_, i) => r[i].transcript).join(' ')
      ).join(' ').toLowerCase()
      setListening(false)
      // Detect login intent from speech
      if (/login|sign in|உள்நுழை|ulguzhai|ulnuzhai|password|கடவுச்சொல்|kadavuchol/.test(said)) {
        speak('சரி, உங்கள் மின்னஞ்சல் மற்றும் கடவுச்சொல்லை உள்ளிடுங்கள்.')
      } else if (/register|sign up|புதிய|puthiya|new account|புதுசா|puthusa/.test(said)) {
        speak('சரி, Register தாவலை தேர்ந்தெடுத்து உங்கள் பெயர், மின்னஞ்சல், கடவுச்சொல் உள்ளிடுங்கள்.')
      } else if (/google|கூகிள்|gmail/.test(said)) {
        speak('Google பொத்தானை அழுத்தி உங்கள் Gmail கணக்கில் உள்நுழையுங்கள்.')
      } else if (/help|உதவி|utavi|enna|என்ன/.test(said)) {
        speak('நீங்கள் மின்னஞ்சல் மற்றும் கடவுச்சொல் மூலம் அல்லது Google மூலம் உள்நுழையலாம்.')
      } else {
        speak('வணக்கம்! Login அல்லது Register என்று சொல்லுங்கள்.')
      }
    }
    rec.onerror = () => setListening(false)
    rec.onend = () => setListening(false)
    rec.start()
  }

  const handleClick = () => {
    setSpoken(true)
    speak(
      'வணக்கம்! கைரா ERP-க்கு வரவேற்கிறோம். உள்நுழைய Login என்று சொல்லுங்கள். புதிய கணக்கு தொடங்க Register என்று சொல்லுங்கள்.',
      listenAndRespond
    )
  }

  useEffect(() => {
    const t = setTimeout(handleClick, 1200)
    return () => clearTimeout(t)
  }, [])

  return (
    <button
      type="button"
      onClick={handleClick}
      title="Voice assistant"
      style={{
        position: 'fixed', bottom: 28, right: 28, zIndex: 1000,
        width: 56, height: 56, borderRadius: '50%',
        background: listening ? '#059669' : spoken ? '#10241c' : '#B4232F',
        color: '#fff', border: 'none', cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
        fontSize: '1.4rem', transition: 'background 0.2s',
        animation: listening ? 'loginMicPulse 1s ease infinite' : 'none',
      }}
      aria-label="Voice assistant"
    >
      {listening ? '🎤' : '🎙️'}
      <style>{`@keyframes loginMicPulse{0%,100%{box-shadow:0 0 0 0 rgba(5,150,105,0.6)}50%{box-shadow:0 0 0 12px rgba(5,150,105,0)}}`}</style>
    </button>
  )
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.83.86-3.04.86-2.34 0-4.32-1.58-5.03-3.71H.96v2.33A9 9 0 0 0 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.71A5.41 5.41 0 0 1 3.69 9c0-.59.1-1.17.28-1.71V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.04l3.01-2.33z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"
      />
    </svg>
  )
}

export default function Login() {
  const {
    isAuthenticated,
    loading,
    sessionError,
    refreshSession,
    googleConfig,
    loginWithPassword,
    registerWithPassword,
    startGoogleLogin,
    showGreeting,
  } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const fromPath = location.state?.from || '/overview'

  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [showSetupHint, setShowSetupHint] = useState(false)

  if (!loading && isAuthenticated) {
    return <Navigate to={fromPath} replace />
  }

  const handleGoogleClick = () => {
    setError('')
    if (!googleConfig.enabled || !googleConfig.codeFlowEnabled) {
      setShowSetupHint(true)
      return
    }
    try {
      startGoogleLogin()
    } catch (err) {
      setError(err.message || 'Unable to launch Google sign-in.')
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      let authedUser
      if (mode === 'register') {
        authedUser = await registerWithPassword({ name, email, password })
      } else {
        authedUser = await loginWithPassword({ email, password })
      }
      fireConfetti({ preset: 'side-cannons' })
      showGreeting({
        badge: mode === 'register' ? 'Sign-up Complete' : 'Welcome Back',
        title:
          mode === 'register'
            ? `Welcome, ${authedUser?.name || name}!`
            : `Vanakkam, ${authedUser?.name || 'Member'}!`,
        email: authedUser?.email || email,
        greeting:
          authedUser?.approvalGreeting ||
          'Vanakkam! Welcome to Kottravai Cluster.',
        actionLabel: 'Enter Workspace',
      })
      navigate(fromPath, { replace: true })
    } catch (err) {
      const msg =
        err.response?.data?.message ||
        err.message ||
        'Authentication failed. Please check your credentials.'
      setError(msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="kt-auth">
      <style>{loginCss}</style>
      <LoginVoiceHint />

      <aside className="kt-auth-brand">
        <div className="kt-auth-brand-top">
          <span className="kt-auth-mono" aria-hidden="true">
            KC
          </span>
          <div>
            <b>Kottravai Cluster</b>
            <small>Manufacturing workspace</small>
          </div>
        </div>

        <div className="kt-auth-copy">
          <p className="kt-auth-kicker">VILLAGE-LEVEL ARTISAN ERP</p>
          <h1>One workspace for 100 rural artisans, materials, and orders.</h1>
          <p className="kt-auth-sub">
            Centralize customer orders, raw-material stock, batch production, quality checks,
            attendance, and transparent artisan payouts without paper registers.
          </p>
        </div>

        <dl className="kt-auth-stats">
          <div>
            <dt>OPERATIONS</dt>
            <dd>Orders, Production & QC</dd>
          </div>
          <div>
            <dt>RESOURCES</dt>
            <dd>Inventory & Procurement</dd>
          </div>
          <div>
            <dt>WORKFORCE</dt>
            <dd>Attendance & Payouts</dd>
          </div>
        </dl>
      </aside>

      <main className="kt-auth-panel">
        <div className="kt-auth-card">
          <header className="kt-auth-head">
            <p className="kt-auth-kicker">WORKSPACE ACCESS</p>
            <h2>{mode === 'login' ? 'Sign in to Kottravai' : 'Create artisan account'}</h2>
            <p className="kt-auth-lead">
              Use your verified Gmail / Google Workspace account or cluster credentials.
            </p>
          </header>

          <button
            type="button"
            className="kt-google-btn"
            onClick={handleGoogleClick}
            disabled={!googleConfig.loaded || submitting}
          >
            <GoogleMark />
            <span>Continue with Google (Gmail)</span>
            {googleConfig.loaded && !googleConfig.codeFlowEnabled && (
              <em>Setup required</em>
            )}
          </button>

          {showSetupHint && !googleConfig.codeFlowEnabled && (
            <div className="kt-setup-note" role="status">
              <strong>Real Google OAuth setup required</strong>
              <p>
                Add your Google Cloud OAuth 2.0 Web Client credentials in{' '}
                <code>backend/.env</code> and restart the backend server:
              </p>
              <pre>
                {`GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com\nGOOGLE_CLIENT_SECRET=your-client-secret\nGOOGLE_REDIRECT_URI=${window.location.origin}/auth/google/callback`}
              </pre>
            </div>
          )}

          <div className="kt-divider">
            <span>or continue with email</span>
          </div>

          <div className="kt-tabs" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={mode === 'login' ? 'is-active' : ''}
              onClick={() => {
                setMode('login')
                setError('')
              }}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={mode === 'register' ? 'is-active' : ''}
              onClick={() => {
                setMode('register')
                setError('')
              }}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleSubmit} className="kt-form">
            {mode === 'register' && (
              <label className="kt-field">
                <span>Full name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Meenakshi Devi"
                  required
                  minLength={2}
                  autoComplete="name"
                />
              </label>
            )}

            <label className="kt-field">
              <span>Email address</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@gmail.com"
                required
                autoComplete="email"
              />
            </label>

            <label className="kt-field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'Min 8 chars, Aa1!' : 'Enter password'}
                required
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              />
            </label>

            {error && (
              <p className="kt-error" role="alert">
                {error}
              </p>
            )}

            {sessionError && (
              <p className="kt-error" role="alert">
                {sessionError.message}{' '}
                {sessionError.retryable && (
                  <button
                    type="button"
                    className="kt-btn kt-btn-secondary kt-btn-sm"
                    style={{ marginLeft: 8 }}
                    onClick={refreshSession}
                  >
                    Retry session verification
                  </button>
                )}
              </p>
            )}

            <button type="submit" className="kt-submit" disabled={submitting}>
              {submitting
                ? 'Authenticating...'
                : mode === 'login'
                  ? 'Sign in to workspace'
                  : 'Create account'}
            </button>
          </form>
        </div>
      </main>
    </div>
  )
}

const sans = `ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif`
const mono = `ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace`
const serif = `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`

const loginCss = `
.kt-auth {
  display: grid;
  grid-template-columns: minmax(320px, 440px) 1fr;
  min-height: 100vh;
  background: #f3efe5;
  color: #10241c;
  font: 400 14px/1.5 ${sans};
}
.kt-auth *, .kt-auth *::before, .kt-auth *::after {
  box-sizing: border-box;
}
.kt-auth-brand {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 36px;
  background: #10241c;
  color: #ede7d6;
  border-right: 1px solid #0b1a14;
}
.kt-auth-brand-top {
  display: flex;
  align-items: center;
  gap: 12px;
}
.kt-auth-mono {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: #c9a35c;
  color: #10241c;
  font: 700 0.8125rem/1 ${sans};
  box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.16);
}
.kt-auth-brand-top b {
  display: block;
  font: 600 0.95rem/1.2 ${sans};
  color: #ede7d6;
}
.kt-auth-brand-top small {
  display: block;
  margin-top: 2px;
  font: 400 0.75rem/1.2 ${mono};
  color: #9aab9f;
}
.kt-auth-kicker {
  margin: 0 0 10px;
  font: 500 0.7rem/1 ${mono};
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #c9a35c;
}
.kt-auth-brand h1 {
  margin: 0 0 14px;
  font: 400 2.15rem/1.1 ${serif};
  letter-spacing: -0.02em;
  color: #ede7d6;
}
.kt-auth-sub {
  margin: 0;
  color: #b7c5ba;
  font-size: 0.92rem;
  line-height: 1.55;
}
.kt-auth-stats {
  display: grid;
  gap: 12px;
  margin: 24px 0 0;
  padding-top: 20px;
  border-top: 1px solid rgba(237, 231, 214, 0.12);
}
.kt-auth-stats dt {
  font: 500 0.68rem/1 ${mono};
  letter-spacing: 0.08em;
  color: #9aab9f;
}
.kt-auth-stats dd {
  margin: 4px 0 0;
  font: 500 0.875rem/1.2 ${sans};
  color: #ede7d6;
}

.kt-auth-panel {
  display: grid;
  place-items: center;
  padding: 32px 20px;
}
.kt-auth-card {
  width: 100%;
  max-width: 430px;
  padding: 32px;
  border: 1px solid #e0d9c8;
  border-radius: 18px;
  background: #fbf9f3;
  box-shadow: 0 24px 50px rgba(16, 36, 28, 0.06);
}
.kt-auth-head .kt-auth-kicker {
  color: #5b6b61;
}
.kt-auth-head h2 {
  margin: 0 0 6px;
  font: 400 1.85rem/1.1 ${serif};
  letter-spacing: -0.02em;
  color: #10241c;
}
.kt-auth-lead {
  margin: 0 0 22px;
  font-size: 0.875rem;
  color: #5b6b61;
}

.kt-google-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  height: 44px;
  padding: 0 16px;
  border: 1px solid #d5ccb7;
  border-radius: 10px;
  background: #ffffff;
  color: #10241c;
  font: 600 0.875rem/1 ${sans};
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease, transform 120ms ease;
}
.kt-google-btn:hover:not(:disabled) {
  background: #f7f4ec;
  border-color: #10241c;
}
.kt-google-btn:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}
.kt-google-btn em {
  margin-left: auto;
  padding: 3px 7px;
  border-radius: 9999px;
  background: #f3e7ce;
  color: #6b4e16;
  font: 600 0.68rem/1 ${mono};
  font-style: normal;
}

.kt-setup-note {
  margin-top: 12px;
  padding: 12px 14px;
  border: 1px solid #dfc99c;
  border-radius: 10px;
  background: #fbf3e2;
  font-size: 0.8rem;
  color: #3d2e0d;
}
.kt-setup-note strong {
  display: block;
  margin-bottom: 4px;
}
.kt-setup-note p {
  margin: 0 0 8px;
}
.kt-setup-note pre {
  margin: 0;
  padding: 8px 10px;
  border-radius: 7px;
  background: #10241c;
  color: #ede7d6;
  font: 400 0.72rem/1.45 ${mono};
  overflow-x: auto;
}

.kt-divider {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 20px 0 16px;
  color: #7a877e;
  font: 500 0.72rem/1 ${mono};
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.kt-divider::before,
.kt-divider::after {
  content: "";
  flex: 1;
  height: 1px;
  background: #e5dfd0;
}

.kt-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  margin: 0 0 16px;
  padding: 4px;
  border-radius: 10px;
  background: #efeadd;
}
.kt-tabs button {
  height: 34px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #5b6b61;
  font: 600 0.8125rem/1 ${sans};
  cursor: pointer;
}
.kt-tabs button.is-active {
  background: #10241c;
  color: #ede7d6;
}

.kt-form {
  display: grid;
  gap: 14px;
}
.kt-field {
  display: grid;
  gap: 6px;
}
.kt-field span {
  font: 500 0.75rem/1 ${mono};
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #4f5f55;
}
.kt-field input {
  width: 100%;
  height: 42px;
  padding: 0 12px;
  border: 1px solid #d7cfbc;
  border-radius: 10px;
  background: #ffffff;
  color: #10241c;
  font: 400 0.9rem/1 ${sans};
}
.kt-field input:focus {
  outline: 2px solid rgba(201, 163, 92, 0.55);
  border-color: #10241c;
}
.kt-error {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid #e6b8b0;
  border-radius: 9px;
  background: #fdf0ee;
  color: #8b261d;
  font-size: 0.8125rem;
}
.kt-submit {
  height: 44px;
  margin-top: 4px;
  border: 0;
  border-radius: 10px;
  background: #10241c;
  color: #ede7d6;
  font: 600 0.875rem/1 ${sans};
  cursor: pointer;
  transition: background 140ms ease;
}
.kt-submit:hover:not(:disabled) {
  background: #163026;
}
.kt-submit:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

@media (max-width: 860px) {
  .kt-auth {
    grid-template-columns: 1fr;
  }
  .kt-auth-brand {
    padding: 24px 20px;
  }
  .kt-auth-stats {
    display: none;
  }
  .kt-auth-brand h1 {
    font-size: 1.6rem;
  }
  .kt-auth-card {
    padding: 24px 20px;
  }
}
`
