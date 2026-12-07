import { useCallback, useEffect, useState } from 'react'
import api from '../api/client.js'
import {
  AlertBanner,
  EmptyState,
  Modal,
  PageHeader,
  PaginationBar,
  StatusBadge,
  extractErrorMessage,
  formatDate,
} from '../components/ErpUI.jsx'
import { useAuth } from '../context/AuthContext.jsx'

export default function QualityControlPage() {
  const { user } = useAuth()
  const canWrite =
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'CLUSTER_MANAGER' ||
    user?.role === 'QUALITY_INSPECTOR'

  const [tab, setTab] = useState('batches')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState(null)

  const [batches, setBatches] = useState([])
  const [plans, setPlans] = useState([])
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState(null)

  // Notes modal for approve/reject
  const [actionTarget, setActionTarget] = useState(null) // { type: 'batch'|'plan', id, action: 'approve'|'reject' }
  const [actionNotes, setActionNotes] = useState('')
  const [saving, setSaving] = useState(false)

  const loadStats = useCallback(async () => {
    try {
      const { data } = await api.get('/quality-control/stats')
      setStats(data?.data || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load QC statistics.'))
    }
  }, [])

  const loadQueue = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/quality-control/queue', { params: { page, limit: 15 } })
      setBatches(data?.data?.batches || [])
      setPlans(data?.data?.plans || [])
      setPagination(data?.data?.pagination || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load QC queue.'))
    } finally {
      setLoading(false)
    }
  }, [page])

  useEffect(() => {
    loadStats()
  }, [loadStats])

  useEffect(() => {
    loadQueue()
  }, [loadQueue])

  const openAction = (type, id, action) => {
    setActionTarget({ type, id, action })
    setActionNotes('')
  }

  const handleAction = async (e) => {
    e.preventDefault()
    if (!actionTarget) return
    setSaving(true)
    setError('')
    const { type, id, action } = actionTarget
    const endpoint =
      type === 'batch'
        ? `/quality-control/batches/${id}/${action}`
        : `/quality-control/plans/${id}/${action}`
    try {
      await api.patch(endpoint, { notes: actionNotes.trim() || undefined })
      const label = action === 'approve' ? 'approved' : 'marked REWORK_REQUIRED'
      setNotice(`${type === 'batch' ? 'Batch' : 'Plan'} ${label}.`)
      setActionTarget(null)
      loadQueue()
      loadStats()
    } catch (err) {
      setError(extractErrorMessage(err, 'QC action failed.'))
    } finally {
      setSaving(false)
    }
  }

  const items = tab === 'batches' ? batches : plans

  return (
    <section className="kt-page">
      <PageHeader
        kicker="Operations / Quality Control"
        title="Quality Control"
        subtitle="Inspect production batches and plans in QC_PENDING. Approve or request rework."
      />

      <AlertBanner tone="error" message={error} onClose={() => setError('')} />
      <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />

      {/* Stats strip */}
      {stats && (
        <div className="kt-stat-strip" style={{ marginBottom: 20 }}>
          <div className="kt-stat-box">
            <span>BATCHES PENDING</span>
            <b>{stats.batchPending}</b>
            <small>Awaiting inspection</small>
          </div>
          <div className="kt-stat-box">
            <span>BATCHES APPROVED</span>
            <b>{stats.batchApproved}</b>
            <small>QC passed</small>
          </div>
          <div className="kt-stat-box">
            <span>REWORK REQUIRED</span>
            <b>{stats.batchRework}</b>
            <small>Sent back</small>
          </div>
          <div className="kt-stat-box">
            <span>PLANS PENDING</span>
            <b>{stats.planPending}</b>
            <small>Plans in QC queue</small>
          </div>
          <div className="kt-stat-box">
            <span>PLANS APPROVED</span>
            <b>{stats.planApproved}</b>
            <small>QC approved</small>
          </div>
        </div>
      )}

      <div className="kt-tabs">
        <button
          type="button"
          className={`kt-tab${tab === 'batches' ? ' is-active' : ''}`}
          onClick={() => { setTab('batches'); setPage(1) }}
        >
          Batches ({stats?.batchPending ?? '…'} pending)
        </button>
        <button
          type="button"
          className={`kt-tab${tab === 'plans' ? ' is-active' : ''}`}
          onClick={() => { setTab('plans'); setPage(1) }}
        >
          Plans ({stats?.planPending ?? '…'} pending)
        </button>
      </div>

      {loading ? (
        <div className="kt-card">Loading QC queue…</div>
      ) : items.length === 0 ? (
        <EmptyState
          title={`No ${tab} in QC_PENDING`}
          description={`When production ${tab} finish and transition to QC_PENDING, they appear here for inspection.`}
        />
      ) : tab === 'batches' ? (
        <div className="kt-table-wrap">
          <table className="kt-table">
            <thead>
              <tr>
                <th>Batch #</th>
                <th>Product</th>
                <th>Order</th>
                <th>Cluster</th>
                <th>Good / Rejected / Reworked</th>
                <th>Scheduled End</th>
                <th>Status</th>
                {canWrite && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b._id}>
                  <td className="kt-mono">{b.batchNumber}</td>
                  <td>
                    <span className="kt-cell-main">{b.product?.productName || '—'}</span>
                    <span className="kt-cell-sub kt-mono">{b.product?.productCode || ''}</span>
                  </td>
                  <td className="kt-mono">{b.order?.orderNumber || '—'}</td>
                  <td>{b.cluster?.clusterName || '—'}</td>
                  <td className="kt-mono">
                    <span style={{ color: '#1b5e34' }}>{b.goodQuantity ?? 0} good</span>
                    {' · '}
                    <span style={{ color: '#b4232f' }}>{b.rejectedQuantity ?? 0} rej</span>
                    {' · '}
                    <span style={{ color: '#7a5c00' }}>{b.reworkedQuantity ?? 0} rework</span>
                  </td>
                  <td>{formatDate(b.scheduledEndDate)}</td>
                  <td>
                    <StatusBadge value={b.status} />
                  </td>
                  {canWrite && (
                    <td>
                      <div className="kt-actions">
                        <button
                          type="button"
                          className="kt-btn kt-btn-primary kt-btn-sm"
                          onClick={() => openAction('batch', b._id, 'approve')}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="kt-btn kt-btn-danger kt-btn-sm"
                          onClick={() => openAction('batch', b._id, 'reject')}
                        >
                          Rework
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="kt-table-wrap">
          <table className="kt-table">
            <thead>
              <tr>
                <th>Plan #</th>
                <th>Order</th>
                <th>Cluster</th>
                <th>Planned Qty</th>
                <th>Updated</th>
                <th>Status</th>
                {canWrite && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p._id}>
                  <td className="kt-mono">{p.planNumber}</td>
                  <td className="kt-mono">{p.order?.orderNumber || '—'}</td>
                  <td>{p.cluster?.clusterName || '—'}</td>
                  <td className="kt-mono">{p.plannedQuantity ?? '—'}</td>
                  <td>{formatDate(p.updatedAt)}</td>
                  <td>
                    <StatusBadge value={p.status} />
                  </td>
                  {canWrite && (
                    <td>
                      <div className="kt-actions">
                        <button
                          type="button"
                          className="kt-btn kt-btn-primary kt-btn-sm"
                          onClick={() => openAction('plan', p._id, 'approve')}
                        >
                          Approve
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PaginationBar pagination={pagination} onPageChange={setPage} />

      {/* Approve / Reject modal */}
      <Modal
        open={Boolean(actionTarget)}
        title={
          actionTarget?.action === 'approve'
            ? `Approve ${actionTarget?.type === 'batch' ? 'Batch' : 'Plan'}`
            : 'Request Rework'
        }
        subtitle={
          actionTarget?.action === 'approve'
            ? 'This will mark the item QC_APPROVED and may complete the associated order.'
            : 'This will mark the batch REWORK_REQUIRED and move the plan back to IN_PROGRESS.'
        }
        onClose={() => setActionTarget(null)}
        footer={
          <>
            <button
              type="button"
              className="kt-btn kt-btn-secondary"
              onClick={() => setActionTarget(null)}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="qc-action-form"
              className={`kt-btn ${actionTarget?.action === 'approve' ? 'kt-btn-primary' : 'kt-btn-danger'}`}
              disabled={saving}
            >
              {saving
                ? 'Processing…'
                : actionTarget?.action === 'approve'
                ? 'Confirm Approve'
                : 'Confirm Rework'}
            </button>
          </>
        }
      >
        <form id="qc-action-form" className="kt-field" onSubmit={handleAction}>
          <label>Notes (optional)</label>
          <textarea
            className="kt-textarea"
            rows={3}
            placeholder="Add inspection notes or rework instructions…"
            value={actionNotes}
            onChange={(e) => setActionNotes(e.target.value)}
          />
        </form>
      </Modal>
    </section>
  )
}
