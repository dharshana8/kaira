import { useEffect, useRef } from 'react'

/**
 * Interactive 3D tilt container with optional specular glare.
 * GPU-composited transforms only; respects prefers-reduced-motion.
 */
export function Tilt({
  children,
  className = '',
  style,
  maxTilt = 15,
  scale = 1.03,
  glare = true,
  glareOpacity = 0.35,
}) {
  const ref = useRef(null)
  const glareRef = useRef(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

    let raf = 0
    let targetX = 0
    let targetY = 0
    let curX = 0
    let curY = 0
    let hovering = false

    const animate = () => {
      curX += (targetX - curX) * 0.16
      curY += (targetY - curY) * 0.16
      const s = hovering ? scale : 1

      el.style.transform = `perspective(900px) rotateX(${curX.toFixed(2)}deg) rotateY(${curY.toFixed(2)}deg) scale3d(${s}, ${s}, ${s})`

      if (glareRef.current && glare) {
        glareRef.current.style.opacity = hovering ? String(glareOpacity) : '0'
      }

      if (
        hovering ||
        Math.abs(targetX - curX) > 0.05 ||
        Math.abs(targetY - curY) > 0.05
      ) {
        raf = requestAnimationFrame(animate)
      } else {
        el.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)'
        raf = 0
      }
    }

    const start = () => {
      if (!raf) raf = requestAnimationFrame(animate)
    }

    const onMove = (e) => {
      if (e.pointerType === 'touch') return
      const r = el.getBoundingClientRect()
      const px = (e.clientX - r.left) / r.width
      const py = (e.clientY - r.top) / r.height
      targetY = (px - 0.5) * 2 * maxTilt
      targetX = -(py - 0.5) * 2 * maxTilt
      hovering = true

      if (glareRef.current && glare) {
        glareRef.current.style.background = `radial-gradient(circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(255,255,255,0.75), rgba(255,255,255,0.12) 45%, transparent 72%)`
      }
      start()
    }

    const onLeave = () => {
      hovering = false
      targetX = 0
      targetY = 0
      start()
    }

    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
    }
  }, [maxTilt, scale, glare, glareOpacity])

  return (
    <div
      ref={ref}
      className={className}
      style={{
        position: 'relative',
        transformStyle: 'preserve-3d',
        willChange: 'transform',
        ...style,
      }}
    >
      {children}
      {glare && (
        <div
          ref={glareRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            pointerEvents: 'none',
            opacity: 0,
            transition: 'opacity 180ms ease',
            mixBlendMode: 'overlay',
          }}
        />
      )}
    </div>
  )
}
