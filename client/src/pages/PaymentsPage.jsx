import { useCallback, useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import api from '../api/client.js'
import { fireConfetti } from '../components/ConfettiCannon.jsx'
import {
  AlertBanner,
  EmptyState,
  Modal,
  PageHeader,
  PaginationBar,
  StatusBadge,
  extractErrorMessage,
  formatCurrency,
  formatDate,
} from '../components/ErpUI.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { DEFAULT_WORKSPACE_ID, getWorkspaceClusterParams } from '../utils/workspace.js'

// ─── card data ────────────────────────────────────────────────────────────────
const CARDS = [
  {
    id:1, x:'2%',  y:'4%',  w:272, h:168, rot:-15, z:2,
    bg:'linear-gradient(135deg,#0d2b1e 0%,#1a4a2e 50%,#c9a35c 100%)',
    label:'Kottravai Treasury', sub:'PAYMENTS & WAGES', num:'4521 •••• •••• 1138',
    chip:true, symbol:'₹', coin:false,
  },
  {
    id:2, x:'68%', y:'2%',  w:255, h:158, rot:12, z:2,
    bg:'linear-gradient(135deg,#1a1200 0%,#3d2e00 50%,#d4b86a 100%)',
    label:'Artisan Wages',     sub:'WAGE LEDGER',      num:'6011 •••• •••• 2274',
    chip:false, symbol:'₹', coin:true,
  },
  {
    id:3, x:'1%',  y:'36%', w:248, h:154, rot:-9, z:2,
    bg:'linear-gradient(135deg,#0a1f14 0%,#163324 50%,#7ab87a 100%)',
    label:'Disbursement',      sub:'APPROVED PAYOUTS', num:'3782 •••• •••• 9901',
    chip:true, symbol:'₹', coin:false,
  },
  {
    id:4, x:'70%', y:'34%', w:260, h:162, rot:14, z:2,
    bg:'linear-gradient(135deg,#1a0a1a 0%,#3d1a3d 50%,#c9a35c 100%)',
    label:'Cluster Finance',   sub:'FINANCE MANAGER',  num:'5178 •••• •••• 4456',
    chip:false, symbol:'₹', coin:true,
  },
  {
    id:5, x:'3%',  y:'68%', w:240, h:150, rot:-7, z:2,
    bg:'linear-gradient(135deg,#001a1a 0%,#003333 50%,#c9a35c 100%)',
    label:'Piece Rate',        sub:'PRODUCTION WAGES', num:'4111 •••• •••• 7723',
    chip:true, symbol:'₹', coin:false,
  },
  {
    id:6, x:'66%', y:'66%', w:258, h:160, rot:10, z:2,
    bg:'linear-gradient(135deg,#1a0d00 0%,#3d2000 50%,#e8c97a 100%)',
    label:'Attendance Wage',   sub:'DAILY RATE',       num:'3566 •••• •••• 8812',
    chip:false, symbol:'₹', coin:true,
  },
  // extra coin / note decorations
  {
    id:7, x:'30%', y:'1%',  w:120, h:120, rot:20, z:1,
    bg:'radial-gradient(circle at 40% 40%,#e8c97a 0%,#c9a35c 40%,#8a6a20 100%)',
    label:'', sub:'', num:'', chip:false, symbol:'₹', coin:true, isCoin:true,
  },
  {
    id:8, x:'48%', y:'55%', w:100, h:100, rot:-18, z:1,
    bg:'radial-gradient(circle at 40% 40%,#d4b86a 0%,#a07830 40%,#6a4a10 100%)',
    label:'', sub:'', num:'', chip:false, symbol:'₹', coin:true, isCoin:true,
  },
  {
    id:9, x:'22%', y:'72%', w:110, h:110, rot:8, z:1,
    bg:'radial-gradient(circle at 40% 40%,#c9a35c 0%,#8a6a20 40%,#5a4010 100%)',
    label:'', sub:'', num:'', chip:false, symbol:'₹', coin:true, isCoin:true,
  },
]

// ─── single card — tilt driven by global cursor via ref callbacks ──────────────
function MoneyCard({ card, cursorRef }) {
  const elRef = useRef(null)
  const glareRef = useRef(null)
  const rafRef = useRef(0)
  const stateRef = useRef({ tx:0, ty:0, cx:0, cy:0 })

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

    const animate = () => {
      const s = stateRef.current
      s.cx += (s.tx - s.cx) * 0.10
      s.cy += (s.ty - s.cy) * 0.10
      const el = elRef.current
      if (el) {
        el.style.transform = `rotate(${card.rot}deg) perspective(800px) rotateX(${s.cx.toFixed(2)}deg) rotateY(${s.cy.toFixed(2)}deg)`
      }
      if (glareRef.current) {
        const mag = Math.sqrt(s.cx*s.cx + s.cy*s.cy)
        glareRef.current.style.opacity = String(Math.min(0.55, mag / 30))
      }
      if (Math.abs(s.tx - s.cx) > 0.04 || Math.abs(s.ty - s.cy) > 0.04) {
        rafRef.current = requestAnimationFrame(animate)
      } else {
        rafRef.current = 0
      }
    }

    const onGlobalMove = (e) => {
      const el = elRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      // use card centre as reference — cursor anywhere on page drives all cards
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const dx = (e.clientX - cx) / (window.innerWidth / 2)   // -1..1
      const dy = (e.clientY - cy) / (window.innerHeight / 2)  // -1..1
      const maxT = card.isCoin ? 10 : 16
      stateRef.current.ty = dx * maxT
      stateRef.current.tx = -dy * maxT
      // glare position
      if (glareRef.current) {
        const px = (e.clientX - r.left) / r.width
        const py = (e.clientY - r.top) / r.height
        glareRef.current.style.background = `radial-gradient(circle at ${(px*100).toFixed(1)}% ${(py*100).toFixed(1)}%, rgba(255,255,255,0.65), rgba(255,255,255,0.10) 50%, transparent 72%)`
      }
      if (!rafRef.current) rafRef.current = requestAnimationFrame(animate)
    }

    window.addEventListener('pointermove', onGlobalMove)
    return () => {
      window.removeEventListener('pointermove', onGlobalMove)
      cancelAnimationFrame(rafRef.current)
    }
  }, [card.rot, card.isCoin])

  const isNote = !card.isCoin

  return (
    <div
      ref={elRef}
      style={{
        position: 'absolute',
        left: card.x,
        top: card.y,
        width: card.w,
        height: card.isCoin ? card.h : card.h,
        borderRadius: card.isCoin ? '50%' : 18,
        background: card.bg,
        boxShadow: card.isCoin
          ? '0 6px 24px rgba(0,0,0,0.35), inset 0 2px 4px rgba(255,255,255,0.15)'
          : '0 12px 40px rgba(0,0,0,0.32), 0 2px 8px rgba(0,0,0,0.20)',
        transform: `rotate(${card.rot}deg)`,
        transformStyle: 'preserve-3d',
        willChange: 'transform',
        overflow: 'hidden',
        userSelect: 'none',
        zIndex: card.z,
        opacity: 0.82,
      }}
    >
      {/* shine band */}
      <div style={{ position:'absolute', inset:0, background:'linear-gradient(110deg,transparent 35%,rgba(255,255,255,0.07) 50%,transparent 65%)', pointerEvents:'none' }} />

      {isNote && (
        <>
          {/* top-left symbol */}
          <div style={{ position:'absolute', top:14, left:16, fontFamily:'Georgia,serif', fontSize:'1.5rem', color:'rgba(255,255,255,0.22)', lineHeight:1 }}>{card.symbol}</div>
          {/* card label */}
          <div style={{ position:'absolute', top:16, left:44, right:14 }}>
            <div style={{ fontFamily:'Georgia,serif', fontSize:'0.9rem', color:'rgba(255,255,255,0.90)', lineHeight:1.25 }}>{card.label}</div>
            <div style={{ fontFamily:'ui-monospace,monospace', fontSize:'0.5rem', color:'rgba(201,163,92,0.85)', letterSpacing:'0.2em', marginTop:4 }}>{card.sub}</div>
          </div>
          {/* chip */}
          {card.chip && (
            <div style={{ position:'absolute', bottom:22, left:16, width:34, height:26, borderRadius:5,
              background:'linear-gradient(135deg,rgba(201,163,92,0.95),rgba(160,120,48,0.6))',
              border:'1px solid rgba(201,163,92,0.7)',
              boxShadow:'inset 0 1px 2px rgba(255,255,255,0.2)'
            }}>
              <div style={{ position:'absolute', top:'33%', left:0, right:0, height:1, background:'rgba(160,120,48,0.6)' }} />
              <div style={{ position:'absolute', top:0, bottom:0, left:'40%', width:1, background:'rgba(160,120,48,0.5)' }} />
            </div>
          )}
          {/* card number */}
          <div style={{ position:'absolute', bottom:14, left:card.chip?58:16, fontFamily:'ui-monospace,monospace', fontSize:'0.62rem', color:'rgba(255,255,255,0.40)', letterSpacing:'0.10em' }}>{card.num}</div>
          {/* bottom-right big symbol */}
          <div style={{ position:'absolute', bottom:10, right:14, fontFamily:'Georgia,serif', fontSize:'1.8rem', color:'rgba(255,255,255,0.08)', lineHeight:1 }}>{card.symbol}</div>
          {/* contactless waves */}
          {!card.chip && (
            <div style={{ position:'absolute', bottom:18, right:16, display:'flex', gap:3, alignItems:'center' }}>
              {[10,14,18].map((s,i) => (
                <div key={i} style={{ width:s, height:s, borderRadius:'50%', border:'1.5px solid rgba(201,163,92,0.45)', opacity:0.6+i*0.15 }} />
              ))}
            </div>
          )}
        </>
      )}

      {card.isCoin && (
        <>
          {/* outer ring */}
          <div style={{ position:'absolute', inset:8, borderRadius:'50%', border:'2px solid rgba(255,255,255,0.15)' }} />
          {/* inner ring */}
          <div style={{ position:'absolute', inset:18, borderRadius:'50%', border:'1px solid rgba(255,255,255,0.10)' }} />
          {/* centre symbol */}
          <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center',
            fontFamily:'Georgia,serif', fontSize: card.w > 105 ? '2.2rem' : '1.8rem',
            color:'rgba(255,255,255,0.55)', lineHeight:1 }}>₹</div>
        </>
      )}

      {/* glare */}
      <div ref={glareRef} aria-hidden style={{ position:'absolute', inset:0, borderRadius:'inherit', pointerEvents:'none', opacity:0, mixBlendMode:'overlay' }} />
    </div>
  )
}

// ─── cursor glow dot ──────────────────────────────────────────────────────────
function CursorGlow() {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let raf = 0, tx = -200, ty = -200, cx = -200, cy = -200
    const move = (e) => { tx = e.clientX; ty = e.clientY; if (!raf) raf = requestAnimationFrame(loop) }
    const loop = () => {
      cx += (tx - cx) * 0.18
      cy += (ty - cy) * 0.18
      el.style.transform = `translate(${cx.toFixed(1)}px,${cy.toFixed(1)}px) translate(-50%,-50%)`
      if (Math.abs(tx-cx)>0.3||Math.abs(ty-cy)>0.3) raf = requestAnimationFrame(loop)
      else raf = 0
    }
    window.addEventListener('pointermove', move)
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(raf) }
  }, [])
  return (
    <div ref={ref} aria-hidden style={{
      position:'fixed', top:0, left:0, zIndex:9999, pointerEvents:'none',
      width:28, height:28, borderRadius:'50%',
      background:'radial-gradient(circle,rgba(201,163,92,0.55) 0%,rgba(201,163,92,0.10) 60%,transparent 100%)',
      boxShadow:'0 0 18px 6px rgba(201,163,92,0.22)',
      willChange:'transform',
    }} />
  )
}

const PAYMENT_TYPES = ['ATTENDANCE_WAGE', 'PIECE_RATE', 'ADVANCE', 'DEDUCTION', 'BONUS']
const WAGE_RATE_TYPES = ['DAILY', 'HOURLY', 'PIECE_RATE']

export default function PaymentsPage() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const isArtisan = user?.role === 'ARTISAN'
  const canWrite =
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'CLUSTER_MANAGER' ||
    user?.role === 'FINANCE_MANAGER'
  const canManageWageRates = user?.role === 'SUPER_ADMIN' || user?.role === 'CLUSTER_MANAGER'
  const canGeneratePayroll = canManageWageRates || user?.role === 'FINANCE_MANAGER'

  const [tab, setTab] = useState('payments')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)

  // Payments list
  const [payments, setPayments] = useState([])
  const [payPage, setPayPage] = useState(1)
  const [payPagination, setPayPagination] = useState(null)
  const [payStatusFilter, setPayStatusFilter] = useState('')

  // Wage rates list
  const [wageRates, setWageRates] = useState([])
  const [wageRatePage, setWageRatePage] = useState(1)
  const [wageRatePagination, setWageRatePagination] = useState(null)

  // Summary
  const [summary, setSummary] = useState(null)

  // Clusters & artisans for forms
  const [clusters, setClusters] = useState([])
  const [artisans, setArtisans] = useState([])

  // Create payment modal
  const [showPayModal, setShowPayModal] = useState(false)
  const [bulkMode, setBulkMode] = useState(false)
  const [payForm, setPayForm] = useState({
    artisan: '',
    cluster: '',
    periodStart: '',
    periodEnd: '',
    paymentType: 'ATTENDANCE_WAGE',
    grossAmount: '',
    deductions: '0',
    notes: '',
  })
  const [savingPay, setSavingPay] = useState(false)

  // Create wage rate modal
  const [showWageModal, setShowWageModal] = useState(false)
  const [wageForm, setWageForm] = useState({
    cluster: '',
    artisan: '',
    rateType: 'DAILY',
    rateAmount: '',
    effectiveFrom: '',
    effectiveTo: '',
    notes: '',
  })
  const [savingWage, setSavingWage] = useState(false)

  const loadSummary = useCallback(async () => {
    try {
      const { data } = await api.get('/payments/summary', {
        params: getWorkspaceClusterParams(activeWorkspace),
      })
      setSummary(data?.data || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load payment summary.'))
    }
  }, [activeWorkspace?.id])

  const loadPayments = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page: payPage, limit: 15 }
      if (payStatusFilter) params.status = payStatusFilter
      Object.assign(params, getWorkspaceClusterParams(activeWorkspace))
      const { data } = await api.get('/payments', { params })
      setPayments(data?.data?.payments || [])
      setPayPagination(data?.data?.pagination || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load payments.'))
    } finally {
      setLoading(false)
    }
  }, [payPage, payStatusFilter, activeWorkspace?.id])

  const loadWageRates = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/payments/wage-rates', {
        params: {
          page: wageRatePage,
          limit: 15,
          ...getWorkspaceClusterParams(activeWorkspace),
        },
      })
      setWageRates(data?.data?.rates || [])
      setWageRatePagination(data?.data?.pagination || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load wage rates.'))
    } finally {
      setLoading(false)
    }
  }, [wageRatePage, activeWorkspace?.id])

  useEffect(() => {
    loadSummary()
    if (canManageWageRates) {
      api
        .get('/clusters', { params: { limit: 50, isActive: true } })
        .then(({ data }) => setClusters(data?.data?.clusters || []))
        .catch((err) => setError(extractErrorMessage(err, 'Failed to load clusters.')))
    } else if (user?.role === 'FINANCE_MANAGER') {
      api
        .get('/artisans/me')
        .then(({ data }) => setClusters(data?.data?.clusters || []))
        .catch((err) => setError(extractErrorMessage(err, 'Failed to load payroll clusters.')))
    }
  }, [loadSummary, canManageWageRates, user?.role])

  useEffect(() => {
    if (tab === 'payments') loadPayments()
    else if (tab === 'wage-rates') loadWageRates()
  }, [tab, loadPayments, loadWageRates])

  // Load artisans when cluster is selected in form
  useEffect(() => {
    const clusterId = showPayModal ? payForm.cluster : showWageModal ? wageForm.cluster : ''
    const needsArtisans = canManageWageRates && (showWageModal || (showPayModal && !bulkMode))
    if (!clusterId || !needsArtisans) { setArtisans([]); return }
    api
      .get(`/clusters/${clusterId}/artisans`, { params: { limit: 100 } })
      .then(({ data }) => setArtisans(data?.data?.artisans || []))
      .catch((err) => {
        setArtisans([])
        setError(extractErrorMessage(err, 'Failed to load artisans.'))
      })
  }, [payForm.cluster, wageForm.cluster, showPayModal, showWageModal, bulkMode, canManageWageRates])

  const handleApprove = async (id, e) => {
    setError('')
    try {
      await api.patch(`/payments/${id}/approve`)
      setNotice('Payment approved.')
      if (e) {
        const rect = e.currentTarget.getBoundingClientRect()
        fireConfetti({
          originX: (rect.left + rect.width / 2) / window.innerWidth,
          originY: (rect.top + rect.height / 2) / window.innerHeight,
        })
      }
      loadPayments()
      loadSummary()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to approve payment.'))
    }
  }

  const handleMarkPaid = async (id) => {
    setError('')
    try {
      await api.patch(`/payments/${id}/paid`)
      setNotice('Payment marked as paid.')
      loadPayments()
      loadSummary()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to mark payment as paid.'))
    }
  }

  const handleCancelPayment = async (id) => {
    setError('')
    try {
      await api.patch(`/payments/${id}/cancel`)
      setNotice('Pending payment cancelled.')
      loadPayments()
      loadSummary()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to cancel payment.'))
    }
  }

  const handleExportCsv = async () => {
    setError('')
    try {
      const { data } = await api.get('/payments/export.csv', {
        params: {
          ...(payStatusFilter ? { status: payStatusFilter } : {}),
          ...getWorkspaceClusterParams(activeWorkspace),
        },
        responseType: 'blob',
      })
      const url = URL.createObjectURL(data)
      const link = document.createElement('a')
      link.href = url
      link.download = 'kaira-payroll.csv'
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to export payroll.'))
    }
  }

  const handleCreatePayment = async (e) => {
    e.preventDefault()
    setSavingPay(true)
    setError('')
    try {
      const body = {
        cluster: payForm.cluster,
        periodStart: payForm.periodStart,
        periodEnd: payForm.periodEnd,
        paymentType: payForm.paymentType,
        notes: payForm.notes.trim() || undefined,
      }
      if (!bulkMode) body.artisan = payForm.artisan
      if (payForm.grossAmount !== '') body.grossAmount = Number(payForm.grossAmount)
      if (payForm.deductions !== '') body.deductions = Number(payForm.deductions)
      if (bulkMode) {
        const { data } = await api.post('/payments/bulk', body)
        const result = data?.data
        setNotice(
          `${result?.created || 0} payment(s) created; ${result?.failed || 0} failed.` +
            (result?.results?.some((item) => !item.success)
              ? ` ${result.results.filter((item) => !item.success).map((item) => item.message).join(' ')}`
              : '')
        )
      } else {
        await api.post('/payments', body)
        setNotice('Payment record created.')
      }
      setShowPayModal(false)
      setBulkMode(false)
      setPayForm({ artisan: '', cluster: '', periodStart: '', periodEnd: '', paymentType: 'ATTENDANCE_WAGE', grossAmount: '', deductions: '0', notes: '' })
      loadPayments()
      loadSummary()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create payment.'))
    } finally {
      setSavingPay(false)
    }
  }

  const handleCreateWageRate = async (e) => {
    e.preventDefault()
    setSavingWage(true)
    setError('')
    try {
      await api.post('/payments/wage-rates', {
        cluster: wageForm.cluster,
        artisan: wageForm.artisan || undefined,
        rateType: wageForm.rateType,
        rateAmount: Number(wageForm.rateAmount),
        effectiveFrom: wageForm.effectiveFrom,
        effectiveTo: wageForm.effectiveTo || undefined,
        notes: wageForm.notes.trim() || undefined,
      })
      setNotice('Wage rate created.')
      setShowWageModal(false)
      setWageForm({ cluster: '', artisan: '', rateType: 'DAILY', rateAmount: '', effectiveFrom: '', effectiveTo: '', notes: '' })
      loadWageRates()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create wage rate.'))
    } finally {
      setSavingWage(false)
    }
  }

  return (
    <section className="kt-page" style={{ position: 'relative', minHeight: '100vh' }}>

      {/* cursor glow — follows mouse anywhere on page */}
      <CursorGlow />

      {/* floating money cards — all driven by global cursor */}
      <div aria-hidden style={{ position:'absolute', inset:0, overflow:'hidden', pointerEvents:'none', zIndex:0 }}>
        {CARDS.map((c) => <MoneyCard key={c.id} card={c} />)}
      </div>

      {/* page content */}
      <div style={{ position:'relative', zIndex:1 }}>
      <PageHeader
        kicker="Workforce & Finance / Payments"
        title="Payments & Wages"
        subtitle="Artisan wage rates, attendance-based payment calculation, approvals, and disbursement tracking."
        actions={
          canWrite && (
            <div className="kt-actions">
              {tab === 'wage-rates' && canManageWageRates && (
                <button
                  type="button"
                  className="kt-btn kt-btn-secondary"
                  onClick={() => setShowWageModal(true)}
                >
                  + Wage Rate
                </button>
              )}
              {tab === 'payments' && (
                <>
                  <button type="button" className="kt-btn kt-btn-secondary" onClick={handleExportCsv}>
                    Export CSV
                  </button>
                  {canGeneratePayroll && (
                    <button
                      type="button"
                      className="kt-btn kt-btn-secondary"
                      onClick={() => {
                        setBulkMode(true)
                        const selectedCluster =
                          activeWorkspace?.id && activeWorkspace.id !== DEFAULT_WORKSPACE_ID
                            ? activeWorkspace.id
                            : clusters[0]?._id || ''
                        setPayForm((form) => ({
                          ...form,
                          cluster: form.cluster || selectedCluster,
                        }))
                        setShowPayModal(true)
                      }}
                    >
                      Bulk Payroll
                    </button>
                  )}
                  {canManageWageRates && (
                    <button
                      type="button"
                      className="kt-btn kt-btn-primary"
                      onClick={() => {
                        setBulkMode(false)
                        setShowPayModal(true)
                      }}
                    >
                      + Calculate Payment
                    </button>
                  )}
                </>
              )}
            </div>
          )
        }
      />

      <AlertBanner tone="error" message={error} onClose={() => setError('')} />
      <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />

      {/* Summary strip */}
      {summary && (
        <div className="kt-stat-strip" style={{ marginBottom: 20 }}>
          <div className="kt-stat-box">
            <span>PENDING</span>
            <b>{summary.pending}</b>
            <small>Awaiting approval</small>
          </div>
          <div className="kt-stat-box">
            <span>APPROVED</span>
            <b>{summary.approved}</b>
            <small>Ready to disburse</small>
          </div>
          <div className="kt-stat-box">
            <span>PAID</span>
            <b>{summary.paid}</b>
            <small>Disbursed</small>
          </div>
          <div className="kt-stat-box">
            <span>TOTAL PAID</span>
            <b>{formatCurrency(summary.totalPaidAmount)}</b>
            <small>All-time disbursements</small>
          </div>
        </div>
      )}

      <div className="kt-tabs">
        <button
          type="button"
          className={`kt-tab${tab === 'payments' ? ' is-active' : ''}`}
          onClick={() => { setTab('payments'); setPayPage(1) }}
        >
          Payment Records
        </button>
        {!isArtisan && (
          <button
            type="button"
            className={`kt-tab${tab === 'wage-rates' ? ' is-active' : ''}`}
            onClick={() => { setTab('wage-rates'); setWageRatePage(1) }}
          >
            Wage Rates
          </button>
        )}
      </div>

      {tab === 'payments' && (
        <>
          <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="kt-select"
              style={{ width: 'auto' }}
              value={payStatusFilter}
              onChange={(e) => { setPayStatusFilter(e.target.value); setPayPage(1) }}
            >
              <option value="">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="PAID">Paid</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>

          {loading ? (
            <div className="kt-card">Loading payments…</div>
          ) : payments.length === 0 ? (
            <EmptyState
              title="No payment records"
              description="Calculate a payment from attendance records to get started."
            />
          ) : (
            <div className="kt-table-wrap">
              <table className="kt-table">
                <thead>
                  <tr>
                    <th>Artisan</th>
                    <th>Cluster</th>
                    <th>Period</th>
                    <th>Type</th>
                    <th>Days / Hours</th>
                    <th>Gross</th>
                    <th>Net</th>
                    <th>Status</th>
                    {canWrite && <th>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p._id}>
                      <td>
                        <span className="kt-cell-main">{p.artisan?.user?.name || '—'}</span>
                        <span className="kt-cell-sub kt-mono">{p.artisan?.artisanCode || ''}</span>
                      </td>
                      <td>{p.cluster?.clusterName || '—'}</td>
                      <td className="kt-mono">
                        {formatDate(p.periodStart)} – {formatDate(p.periodEnd)}
                      </td>
                      <td>
                        <StatusBadge value={p.paymentType} tone="brass" />
                      </td>
                      <td className="kt-mono">
                        {p.presentDays}d · {p.halfDays}hd
                        <span className="kt-cell-sub">
                          {p.paymentType === 'PIECE_RATE'
                            ? `${(p.productionAllocations || []).reduce((total, item) => total + item.quantity, 0)} QC-approved units`
                            : `${Math.round((p.totalNetMinutes || 0) / 60)}h net`}
                        </span>
                      </td>
                      <td className="kt-mono">{formatCurrency(p.grossAmount)}</td>
                      <td className="kt-mono" style={{ fontWeight: 600 }}>
                        {formatCurrency(p.netAmount)}
                      </td>
                      <td>
                        <StatusBadge value={p.status} />
                      </td>
                      {canWrite && (
                        <td>
                          <div className="kt-actions">
                            {p.status === 'PENDING' && (
                              <>
                                <button
                                  type="button"
                                  className="kt-btn kt-btn-brass kt-btn-sm"
                                  onClick={(e) => handleApprove(p._id, e)}
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  className="kt-btn kt-btn-danger kt-btn-sm"
                                  onClick={() => handleCancelPayment(p._id)}
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                            {p.status === 'APPROVED' && (
                              <button
                                type="button"
                                className="kt-btn kt-btn-primary kt-btn-sm"
                                onClick={() => handleMarkPaid(p._id)}
                              >
                                Mark Paid
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <PaginationBar pagination={payPagination} onPageChange={setPayPage} />
        </>
      )}

      {tab === 'wage-rates' && !isArtisan && (
        <>
          {loading ? (
            <div className="kt-card">Loading wage rates…</div>
          ) : wageRates.length === 0 ? (
            <EmptyState
              title="No wage rates configured"
              description="Create a cluster-wide or artisan-specific wage rate to enable payment calculations."
            />
          ) : (
            <div className="kt-table-wrap">
              <table className="kt-table">
                <thead>
                  <tr>
                    <th>Cluster</th>
                    <th>Artisan</th>
                    <th>Rate Type</th>
                    <th>Amount</th>
                    <th>Effective From</th>
                    <th>Effective To</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {wageRates.map((r) => (
                    <tr key={r._id}>
                      <td>{r.cluster?.clusterName || '—'}</td>
                      <td>
                        {r.artisan ? (
                          <>
                            <span className="kt-cell-main">{r.artisan?.user?.name || '—'}</span>
                            <span className="kt-cell-sub kt-mono">{r.artisan?.artisanCode || ''}</span>
                          </>
                        ) : (
                          <span className="kt-cell-sub">Cluster default</span>
                        )}
                      </td>
                      <td>
                        <StatusBadge value={r.rateType} tone="brass" />
                      </td>
                      <td className="kt-mono">
                        {formatCurrency(r.rateAmount)}
                        <span className="kt-cell-sub">per {r.rateType === 'DAILY' ? 'day' : r.rateType === 'HOURLY' ? 'hour' : 'unit'}</span>
                      </td>
                      <td>{formatDate(r.effectiveFrom)}</td>
                      <td>{r.effectiveTo ? formatDate(r.effectiveTo) : '—'}</td>
                      <td>
                        <StatusBadge value={r.isActive ? 'ACTIVE' : 'INACTIVE'} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <PaginationBar pagination={wageRatePagination} onPageChange={setWageRatePage} />
        </>
      )}

      {/* Create Payment Modal */}
      <Modal
        open={showPayModal}
        title={bulkMode ? 'Generate Bulk Payroll' : 'Calculate & Create Payment'}
        subtitle={bulkMode ? 'Generate a payment for every active artisan in the selected cluster.' : 'Attendance records or QC-approved production quantities will be fetched automatically.'}
        size="lg"
        onClose={() => setShowPayModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => { setShowPayModal(false); setBulkMode(false) }}>
              Cancel
            </button>
            <button type="submit" form="pay-form" className="kt-btn kt-btn-primary" disabled={savingPay}>
              {savingPay ? 'Creating…' : bulkMode ? 'Generate Payroll' : 'Create Payment'}
            </button>
          </>
        }
      >
        <form id="pay-form" className="kt-form-grid" onSubmit={handleCreatePayment}>
          <div className="kt-field">
            <label>Cluster *</label>
            <select
              className="kt-select"
              required
              value={payForm.cluster}
              onChange={(e) => setPayForm({ ...payForm, cluster: e.target.value, artisan: '' })}
            >
              <option value="">Select cluster…</option>
              {clusters.map((c) => (
                <option key={c._id} value={c._id}>{c.clusterName} ({c.clusterCode})</option>
              ))}
            </select>
          </div>
          {!bulkMode && <div className="kt-field">
            <label>Artisan *</label>
            <select
              className="kt-select"
              required
              value={payForm.artisan}
              onChange={(e) => setPayForm({ ...payForm, artisan: e.target.value })}
              disabled={!payForm.cluster}
            >
              <option value="">Select artisan…</option>
              {artisans.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.user?.name || a.artisanCode} ({a.artisanCode})
                </option>
              ))}
            </select>
          </div>}
          <div className="kt-field">
            <label>Period Start *</label>
            <input
              type="date"
              className="kt-input"
              required
              value={payForm.periodStart}
              onChange={(e) => setPayForm({ ...payForm, periodStart: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Period End *</label>
            <input
              type="date"
              className="kt-input"
              required
              value={payForm.periodEnd}
              onChange={(e) => setPayForm({ ...payForm, periodEnd: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Payment Type</label>
            <select
              className="kt-select"
              value={payForm.paymentType}
              onChange={(e) => setPayForm({ ...payForm, paymentType: e.target.value })}
            >
              {PAYMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="kt-field">
            <label>Override Gross Amount (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="kt-input"
              placeholder="Auto-calculated from wage rate"
              value={payForm.grossAmount}
              onChange={(e) => setPayForm({ ...payForm, grossAmount: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Deductions (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="kt-input"
              value={payForm.deductions}
              onChange={(e) => setPayForm({ ...payForm, deductions: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Notes</label>
            <input
              className="kt-input"
              placeholder="Optional notes"
              value={payForm.notes}
              onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Create Wage Rate Modal */}
      <Modal
        open={showWageModal}
        title="Create Wage Rate"
        subtitle="Set a cluster-wide or artisan-specific wage rate."
        size="lg"
        onClose={() => setShowWageModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setShowWageModal(false)}>
              Cancel
            </button>
            <button type="submit" form="wage-form" className="kt-btn kt-btn-primary" disabled={savingWage}>
              {savingWage ? 'Saving…' : 'Create Wage Rate'}
            </button>
          </>
        }
      >
        <form id="wage-form" className="kt-form-grid" onSubmit={handleCreateWageRate}>
          <div className="kt-field">
            <label>Cluster *</label>
            <select
              className="kt-select"
              required
              value={wageForm.cluster}
              onChange={(e) => setWageForm({ ...wageForm, cluster: e.target.value, artisan: '' })}
            >
              <option value="">Select cluster…</option>
              {clusters.map((c) => (
                <option key={c._id} value={c._id}>{c.clusterName} ({c.clusterCode})</option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Artisan (leave blank for cluster default)</label>
            <select
              className="kt-select"
              value={wageForm.artisan}
              onChange={(e) => setWageForm({ ...wageForm, artisan: e.target.value })}
              disabled={!wageForm.cluster}
            >
              <option value="">Cluster default</option>
              {artisans.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.user?.name || a.artisanCode} ({a.artisanCode})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Rate Type *</label>
            <select
              className="kt-select"
              required
              value={wageForm.rateType}
              onChange={(e) => setWageForm({ ...wageForm, rateType: e.target.value })}
            >
              {WAGE_RATE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="kt-field">
            <label>Rate Amount (₹) *</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="kt-input"
              required
              placeholder="e.g. 500"
              value={wageForm.rateAmount}
              onChange={(e) => setWageForm({ ...wageForm, rateAmount: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Effective From *</label>
            <input
              type="date"
              className="kt-input"
              required
              value={wageForm.effectiveFrom}
              onChange={(e) => setWageForm({ ...wageForm, effectiveFrom: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Effective To</label>
            <input
              type="date"
              className="kt-input"
              value={wageForm.effectiveTo}
              onChange={(e) => setWageForm({ ...wageForm, effectiveTo: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Notes</label>
            <input
              className="kt-input"
              placeholder="Optional notes"
              value={wageForm.notes}
              onChange={(e) => setWageForm({ ...wageForm, notes: e.target.value })}
            />
          </div>
        </form>
      </Modal>
      </div>
    </section>
  )
}
