import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { SparklesIcon } from 'lucide-react'
import { ConfettiTrigger, fireConfetti } from '../components/ConfettiCannon.jsx'
import { useAuth } from '../context/AuthContext.jsx'

export default function GoogleCallback() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { completeGoogleCallback, showGreeting } = useAuth()
  const [error, setError] = useState('')
  const [pendingInfo, setPendingInfo] = useState(null)
  const attemptedRef = useRef(false)

  useEffect(() => {
    if (attemptedRef.current) return
    attemptedRef.current = true

    const oauthError = searchParams.get('error')
    const code = searchParams.get('code')
    const state = searchParams.get('state')

    if (oauthError) {
      setError(`Google sign-in was cancelled or denied (${oauthError}).`)
      return
    }

    if (!code || !state) {
      setError('Missing Google authorization response parameters.')
      return
    }

    completeGoogleCallback({ code, state })
      .then((res) => {
        if (res?.pendingApproval) {
          fireConfetti({ preset: 'side-cannons' })
          const pendingMessage =
            res.message ||
            'Your Google sign-up has been submitted and is waiting for Super Admin approval.'
          setPendingInfo({
            email: res.user?.email,
            message: pendingMessage,
          })
          showGreeting({
            badge: 'Sign-up Submitted',
            title: 'Vanakkam! Sign-up Received',
            email: res.user?.email || '',
            greeting: pendingMessage,
            actionLabel: 'Got it',
          })
          return
        }
        fireConfetti({ preset: 'side-cannons' })
        showGreeting({
          badge: 'Google Sign-in',
          title: `Vanakkam, ${res?.user?.name || 'Member'}!`,
          email: res?.user?.email || '',
          greeting:
            res?.user?.approvalGreeting ||
            'Vanakkam! Welcome to Kottravai Cluster.',
          actionLabel: 'Enter Workspace',
        })
        navigate('/overview', { replace: true })
      })
      .catch((err) => {
        setError(
          err.response?.data?.message ||
            err.message ||
            'Unable to verify your Google account.'
        )
      })
  }, [searchParams, completeGoogleCallback, navigate])

  return (
    <div className="kt-gcb">
      <style>{callbackCss}</style>
      <div className="kt-gcb-card">
        <span className="kt-gcb-mono" aria-hidden="true">
          KC
        </span>
        {pendingInfo ? (
          <>
            <h1>Sign-up Submitted!</h1>
            <p style={{ margin: '10px 0 18px', lineHeight: 1.55 }}>
              {pendingInfo.message}
              {pendingInfo.email ? ` (${pendingInfo.email})` : ''}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <ConfettiTrigger
                variant="outline"
                confetti={{ preset: 'side-cannons' }}
                className="kt-gcb-outline"
              >
                <SparklesIcon size={16} />
                Fire side cannons
              </ConfettiTrigger>
              <Link to="/login" className="kt-gcb-link">
                Return to sign in
              </Link>
            </div>
          </>
        ) : error ? (
          <>
            <h1>Google sign-in failed</h1>
            <p className="kt-gcb-err" role="alert">
              {error}
            </p>
            <Link to="/login" className="kt-gcb-link">
              Return to sign in
            </Link>
          </>
        ) : (
          <>
            <h1>Verifying Gmail session…</h1>
            <p>Connecting your verified Google account to Kottravai Cluster.</p>
          </>
        )}
      </div>
    </div>
  )
}

const sans = `ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif`
const serif = `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`

const callbackCss = `
.kt-gcb {
  display: grid;
  place-items: center;
  min-height: 100vh;
  padding: 24px;
  background: #f3efe5;
  color: #10241c;
  font: 400 14px/1.5 ${sans};
}
.kt-gcb-card {
  width: 100%;
  max-width: 420px;
  padding: 32px;
  border: 1px solid #e0d9c8;
  border-radius: 18px;
  background: #fbf9f3;
  text-align: center;
}
.kt-gcb-mono {
  display: inline-grid;
  place-items: center;
  width: 40px;
  height: 40px;
  margin-bottom: 16px;
  border-radius: 10px;
  background: #c9a35c;
  color: #10241c;
  font: 700 0.85rem/1 ${sans};
}
.kt-gcb-card h1 {
  margin: 0 0 8px;
  font: 400 1.65rem/1.15 ${serif};
}
.kt-gcb-card p {
  margin: 0;
  color: #5b6b61;
}
.kt-gcb-err {
  margin: 12px 0 20px !important;
  padding: 10px 12px;
  border: 1px solid #e6b8b0;
  border-radius: 9px;
  background: #fdf0ee;
  color: #8b261d !important;
}
.kt-gcb-link {
  display: inline-block;
  padding: 10px 18px;
  border-radius: 10px;
  background: #10241c;
  color: #ede7d6;
  text-decoration: none;
  font-weight: 600;
}
.kt-gcb-outline {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 16px;
  border: 1px solid #d5ccb7;
  border-radius: 10px;
  background: #fbf9f3;
  color: #10241c;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
`
