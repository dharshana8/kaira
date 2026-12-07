import { useCallback, useEffect, useState } from 'react'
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
      const { data } = await api.get('/payments/summary')
      setSummary(data?.data || null)
    } catch {
      // non-fatal
    }
  }, [])

  const loadPayments = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page: payPage, limit: 15 }
      if (payStatusFilter) params.status = payStatusFilter
      const { data } = await api.get('/payments', { params })
      setPayments(data?.data?.payments || [])
      setPayPagination(data?.data?.pagination || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load payments.'))
    } finally {
      setLoading(false)
    }
  }, [payPage, payStatusFilter])

  const loadWageRates = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/payments/wage-rates', {
        params: { page: wageRatePage, limit: 15 },
      })
      setWageRates(data?.data?.rates || [])
      setWageRatePagination(data?.data?.pagination || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load wage rates.'))
    } finally {
      setLoading(false)
    }
  }, [wageRatePage])

  useEffect(() => {
    loadSummary()
    api
      .get('/clusters', { params: { limit: 50, isActive: true } })
      .then(({ data }) => setClusters(data?.data?.clusters || []))
      .catch(() => {})
  }, [loadSummary])

  useEffect(() => {
    if (tab === 'payments') loadPayments()
    else if (tab === 'wage-rates') loadWageRates()
  }, [tab, loadPayments, loadWageRates])

  // Load artisans when cluster is selected in form
  useEffect(() => {
    const clusterId = showPayModal ? payForm.cluster : showWageModal ? wageForm.cluster : ''
    if (!clusterId) { setArtisans([]); return }
    api
      .get(`/clusters/${clusterId}/artisans`, { params: { limit: 100 } })
      .then(({ data }) => setArtisans(data?.data?.artisans || []))
      .catch(() => setArtisans([]))
  }, [payForm.cluster, wageForm.cluster, showPayModal, showWageModal])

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

  const handleCreatePayment = async (e) => {
    e.preventDefault()
    setSavingPay(true)
    setError('')
    try {
      const body = {
        artisan: payForm.artisan,
        cluster: payForm.cluster,
        periodStart: payForm.periodStart,
        periodEnd: payForm.periodEnd,
        paymentType: payForm.paymentType,
        notes: payForm.notes.trim() || undefined,
      }
      if (payForm.grossAmount !== '') body.grossAmount = Number(payForm.grossAmount)
      if (payForm.deductions !== '') body.deductions = Number(payForm.deductions)
      await api.post('/payments', body)
      setNotice('Payment record created.')
      setShowPayModal(false)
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
    <section className="kt-page">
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
                <button
                  type="button"
                  className="kt-btn kt-btn-primary"
                  onClick={() => setShowPayModal(true)}
                >
                  + Calculate Payment
                </button>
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
                        <span className="kt-cell-sub">{Math.round((p.totalNetMinutes || 0) / 60)}h net</span>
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
                              <button
                                type="button"
                                className="kt-btn kt-btn-brass kt-btn-sm"
                                onClick={(e) => handleApprove(p._id, e)}
                              >
                                Approve
                              </button>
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
        title="Calculate & Create Payment"
        subtitle="Attendance records for the period will be fetched automatically."
        size="lg"
        onClose={() => setShowPayModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setShowPayModal(false)}>
              Cancel
            </button>
            <button type="submit" form="pay-form" className="kt-btn kt-btn-primary" disabled={savingPay}>
              {savingPay ? 'Creating…' : 'Create Payment'}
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
          <div className="kt-field">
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
          </div>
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
    </section>
  )
}
