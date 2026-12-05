import { useEffect } from 'react'
import { SparklesIcon } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { ConfettiTrigger } from './ConfettiCannon.jsx'

export default function GreetingOverlay() {
  const { greetingPopup, clearGreeting } = useAuth()

  useEffect(() => {
    if (!greetingPopup) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') clearGreeting()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [greetingPopup, clearGreeting])

  if (!greetingPopup) return null

  const {
    badge = 'GREETING',
    title = 'Welcome to Kottravai Cluster!',
    email = '',
    greeting = '',
    tone = 'success',
    actionLabel = 'Continue',
  } = greetingPopup

  const isDanger = tone === 'danger'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={clearGreeting}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9000,
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: 'rgba(16, 36, 28, 0.76)',
        backdropFilter: 'blur(8px)',
        animation: 'ktGreetFade 220ms ease-out',
      }}
    >
      <style>{`
        @keyframes ktGreetFade {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes ktGreetPop {
          from { opacity: 0; transform: translateY(14px) scale(0.96); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 560,
          padding: '40px 36px',
          borderRadius: 24,
          border: isDanger ? '1px solid #e6b8b0' : '1px solid rgba(201, 163, 92, 0.45)',
          background: isDanger
            ? '#fdf6f4'
            : 'linear-gradient(155deg, #fbf9f3 0%, #f3efe5 100%)',
          color: '#10241c',
          textAlign: 'center',
          boxShadow: '0 28px 70px rgba(8, 20, 15, 0.42)',
          animation: 'ktGreetPop 260ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 14px',
            borderRadius: 999,
            background: isDanger ? '#f7ded9' : 'rgba(201, 163, 92, 0.22)',
            color: isDanger ? '#8b261d' : '#7b5a1e',
            fontSize: '0.72rem',
            fontWeight: 700,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
          }}
        >
          <SparklesIcon size={14} />
          {badge}
        </span>

        <h1
          style={{
            margin: '18px 0 10px',
            fontFamily: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
            fontSize: 'clamp(1.75rem, 3.2vw, 2.35rem)',
            fontWeight: 400,
            lineHeight: 1.15,
            color: isDanger ? '#6e1d16' : '#10241c',
          }}
        >
          {title}
        </h1>

        {email && (
          <p
            style={{
              display: 'inline-block',
              margin: '0 0 18px',
              padding: '5px 12px',
              borderRadius: 8,
              background: 'rgba(16, 36, 28, 0.07)',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '0.84rem',
              color: '#344c41',
            }}
          >
            {email}
          </p>
        )}

        {greeting && (
          <p
            style={{
              margin: '0 0 28px',
              padding: '18px 20px',
              borderRadius: 14,
              border: '1px solid rgba(16, 36, 28, 0.1)',
              background: 'rgba(255, 255, 255, 0.72)',
              fontFamily: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
              fontSize: '1.22rem',
              lineHeight: 1.5,
              color: '#1b352a',
            }}
          >
            “{greeting}”
          </p>
        )}

        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          {!isDanger && (
            <ConfettiTrigger variant="outline" confetti={{ preset: 'side-cannons' }}>
              <SparklesIcon size={16} />
              Fire side cannons
            </ConfettiTrigger>
          )}
          <button
            type="button"
            className="kt-btn kt-btn-primary"
            onClick={clearGreeting}
            style={{ minWidth: 140 }}
          >
            {actionLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
