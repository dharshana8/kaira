import { useCallback } from 'react'

const COLORS = ['#c9a35c', '#10241c', '#2f7a4b', '#e6b85c', '#5b8c71', '#ede7d6', '#d97757']

/**
 * Fires a realistic multi-angle canvas confetti burst without external dependencies.
 * Respects prefers-reduced-motion.
 */
export function fireConfetti({ originX = 0.5, originY = 0.6, preset = 'realistic' } = {}) {
  if (typeof window === 'undefined') return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

  const canvas = document.createElement('canvas')
  canvas.style.cssText =
    'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;'
  document.body.appendChild(canvas)

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas.remove()
    return
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = window.innerWidth
  const h = window.innerHeight
  canvas.width = w * dpr
  canvas.height = h * dpr
  ctx.scale(dpr, dpr)

  const ox = w * originX
  const oy = h * originY

  const makeBurst = (
    count,
    spreadDeg,
    startVelocity,
    decay,
    scalar = 1,
    centerAngleDeg = -90,
    startX = ox,
    startY = oy
  ) => {
    const out = []
    for (let i = 0; i < count; i += 1) {
      const angle = ((centerAngleDeg + (Math.random() - 0.5) * spreadDeg) * Math.PI) / 180
      const speed = startVelocity * (0.55 + Math.random() * 0.65)
      out.push({
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        w: (6 + Math.random() * 5) * scalar,
        h: (4 + Math.random() * 4) * scalar,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.25,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        decay,
        alpha: 1,
        tilt: Math.random() * Math.PI,
      })
    }
    return out
  }

  const particles =
    preset === 'side-cannons'
      ? [
          ...makeBurst(45, 52, 19, 0.935, 1.0, -45, 0, h * 0.68),
          ...makeBurst(45, 52, 19, 0.935, 1.0, -135, w, h * 0.68),
        ]
      : preset === 'realistic'
        ? [
            ...makeBurst(34, 28, 17, 0.92, 0.95),
            ...makeBurst(42, 62, 14, 0.935, 1.05),
            ...makeBurst(36, 105, 11, 0.945, 0.9),
            ...makeBurst(20, 130, 8, 0.955, 1.15),
          ]
        : [
            ...makeBurst(28, 36, 15, 0.93),
            ...makeBurst(34, 72, 12, 0.94),
            ...makeBurst(24, 110, 9, 0.95),
          ]

  let raf = 0
  const tick = () => {
    ctx.clearRect(0, 0, w, h)
    let alive = 0

    for (const p of particles) {
      p.vx *= p.decay
      p.vy = p.vy * p.decay + 0.34
      p.x += p.vx
      p.y += p.vy
      p.rot += p.vRot
      p.tilt += 0.12
      p.alpha -= 0.008

      if (p.alpha <= 0 || p.y > h + 40) continue
      alive += 1

      ctx.save()
      ctx.globalAlpha = Math.max(0, p.alpha)
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.scale(1, Math.cos(p.tilt))
      ctx.fillStyle = p.color
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      ctx.restore()
    }

    if (alive > 0) {
      raf = requestAnimationFrame(tick)
    } else {
      cancelAnimationFrame(raf)
      canvas.remove()
    }
  }

  raf = requestAnimationFrame(tick)
}

export function ConfettiTrigger({
  children,
  className,
  variant = 'brass',
  confetti,
  onClick,
  disabled,
  type = 'button',
}) {
  const resolvedClass =
    className ||
    (variant === 'outline'
      ? 'kt-btn kt-btn-secondary'
      : 'kt-btn kt-btn-brass')

  const handleClick = useCallback(
    (e) => {
      const rect = e.currentTarget.getBoundingClientRect()
      fireConfetti({
        originX: (rect.left + rect.width / 2) / window.innerWidth,
        originY: (rect.top + rect.height / 2) / window.innerHeight,
        preset: confetti?.preset || 'realistic',
      })
      onClick?.(e)
    },
    [onClick, confetti]
  )

  return (
    <button
      type={type}
      className={resolvedClass}
      onClick={handleClick}
      disabled={disabled}
      style={
        variant === 'outline'
          ? { display: 'inline-flex', alignItems: 'center', gap: 6 }
          : undefined
      }
    >
      {children}
    </button>
  )
}
