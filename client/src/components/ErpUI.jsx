import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import '../styles/erp.css'

const TONE_MAP = {
  // General
  ACTIVE: 'success',
  APPROVED: 'success',
  COMPLETED: 'success',
  PRESENT: 'success',
  RECEIVED: 'success',
  SUFFICIENT: 'success',
  SYNCED: 'success',
  QC_APPROVED: 'success',

  // In-flight / active
  IN_PROGRESS: 'forest',
  PROCESSING: 'forest',
  CONFIRMED: 'forest',
  CHECKED_IN: 'forest',
  MATERIALS_ALLOCATED: 'forest',
  READY: 'forest',
  ACCEPTED: 'forest',
  REQUESTED: 'brass',
  RESERVED: 'brass',
  ASSIGNED: 'brass',

  // Attention / partial / pending
  PENDING: 'warning',
  PLANNED: 'warning',
  DRAFT: 'neutral',
  ON_BREAK: 'warning',
  HALF_DAY: 'warning',
  ON_LEAVE: 'warning',
  ON_HOLD: 'warning',
  PARTIALLY_RESERVED: 'warning',
  PARTIALLY_RECEIVED: 'warning',
  PARTIALLY_CONSUMED: 'warning',
  PRODUCTION_COMPLETED: 'brass',
  QC_PENDING: 'warning',
  CORRECTION_REQUESTED: 'warning',
  CHECKED_OUT: 'neutral',
  REWORK: 'warning',
  REPLACEMENT: 'brass',

  // Negative / blocked
  CANCELLED: 'danger',
  REJECTED: 'danger',
  SUSPENDED: 'danger',
  INACTIVE: 'neutral',
  ABSENT: 'danger',
  SHORTAGE: 'danger',
  INSUFFICIENT: 'danger',
  NOT_AVAILABLE: 'danger',
  REWORK_REQUIRED: 'danger',
  SYNC_CONFLICT: 'danger',
  MANUAL_INTERVENTION_REQUIRED: 'danger',
  SYNC_ABORTED: 'danger',
}

export function extractErrorMessage(err, fallback = 'Request failed. Please try again.') {
  return err?.response?.data?.message || err?.message || fallback
}

export function formatDate(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

export function formatDateTime(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatCurrency(value) {
  const num = Number(value ?? 0)
  if (!Number.isFinite(num)) return '₹0.00'
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(num)
}

export function isManagerOrAdmin(role) {
  return role === 'SUPER_ADMIN' || role === 'CLUSTER_MANAGER'
}

export function PageHeader({ kicker, title, subtitle, actions }) {
  return (
    <header className="kt-page-head">
      <div>
        {kicker && <p className="kt-kicker">{kicker}</p>}
        <h1 className="kt-title">{title}</h1>
        {subtitle && <p className="kt-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="kt-head-actions">{actions}</div>}
    </header>
  )
}

export function StatusBadge({ value, tone }) {
  const label = value ?? 'UNKNOWN'
  const resolvedTone = tone || TONE_MAP[String(label).toUpperCase()] || 'neutral'
  return (
    <span className="kt-badge" data-tone={resolvedTone}>
      {String(label).replaceAll('_', ' ')}
    </span>
  )
}

export function AlertBanner({ tone = 'info', message, onClose }) {
  if (!message) return null
  return (
    <div className="kt-alert" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <span>{message}</span>
      {onClose && (
        <button type="button" className="kt-alert-close" onClick={onClose} aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  )
}

export function EmptyState({ title, description, action }) {
  return (
    <div className="kt-empty">
      <b>{title}</b>
      {description && <p style={{ margin: '0 0 14px' }}>{description}</p>}
      {action}
    </div>
  )
}

export function PaginationBar({ pagination, onPageChange }) {
  if (!pagination || pagination.totalPages <= 1) return null
  const { page = 1, totalPages = 1, total = 0 } = pagination
  return (
    <div className="kt-pagination">
      <span>
        Page {page} of {totalPages} ({total} total)
      </span>
      <div className="kt-actions">
        <button
          type="button"
          className="kt-btn kt-btn-secondary kt-btn-sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="kt-btn kt-btn-secondary kt-btn-sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  )
}

export function Modal({ open, title, subtitle, size = 'md', onClose, children, footer }) {
  useEffect(() => {
    if (!open) return undefined
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  if (!open) return null
  return createPortal(
    <div className="kt-modal-backdrop" role="dialog" aria-modal="true">
      <div className="kt-modal-head">
        <div className="kt-modal-head-inner">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="kt-subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="kt-btn kt-btn-secondary kt-btn-sm"
            onClick={onClose}
            aria-label="Close"
          >
            ← Back
          </button>
        </div>
      </div>
      <div className={`kt-modal${size === 'lg' ? ' kt-modal-lg' : ''}`}>
        <div className="kt-modal-body">{children}</div>
        {footer && <div className="kt-modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  )
}
