import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import api from '../api/client.js'
import { getWorkspaceClusterParams } from '../utils/workspace.js'
import {
  AlertBanner,
  EmptyState,
  Modal,
  PageHeader,
  PaginationBar,
  StatusBadge,
  extractErrorMessage,
  formatDate,
  formatDateTime,
} from '../components/ErpUI.jsx'
import { useAuth } from '../context/AuthContext.jsx'

const QC_DECISIONS = ['APPROVED', 'REJECTED', 'REWORK_REQUIRED']
const DEFECT_SEVERITIES = ['MINOR', 'MAJOR', 'CRITICAL']

export default function QualityControlPage() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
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

  // QC Inspections
  const [inspections, setInspections] = useState([])
  const [inspModal, setInspModal] = useState(false)
  const [inspForm, setInspForm] = useState({
    productionBatch: '',
    inspectedQuantity: 1,
    acceptedQuantity: 1,
    rejectedQuantity: 0,
    reworkedQuantity: 0,
    decision: 'APPROVED',
    remarks: '',
    defectType: '',
    defectQty: 0,
    defectSeverity: 'MINOR',
  })
  const [savingInsp, setSavingInsp] = useState(false)

  // Delivery Eligibility
  const [eligibilityResults, setEligibilityResults] = useState([])

  const loadStats = useCallback(async () => {
    try {
      const { data } = await api.get('/quality-control/stats', {
        params: getWorkspaceClusterParams(activeWorkspace),
      })
      setStats(data?.data || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load QC statistics.'))
    }
  }, [activeWorkspace?.id])

  const loadQueue = useCallback(async () => {
    setLoading(true)
    try {
      if (tab === 'batches' || tab === 'plans') {
        const { data } = await api.get('/quality-control/queue', {
          params: { page, limit: 15, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setBatches(data?.data?.batches || [])
        setPlans(data?.data?.plans || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'inspections') {
        const { data } = await api.get('/quality-control/inspections', {
          params: { page, limit: 15, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setInspections(data?.data?.inspections || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'delivery') {
        const { data } = await api.get('/delivery-eligibility', {
          params: { page, limit: 15, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setEligibilityResults(data?.data?.results || [])
        setPagination(data?.data?.pagination || null)
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load QC data.'))
    } finally {
      setLoading(false)
    }
  }, [tab, page, activeWorkspace?.id])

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

  const handleCreateInspection = async (e) => {
    e.preventDefault()
    setSavingInsp(true)
    setError('')
    try {
      const payload = {
        productionBatch: inspForm.productionBatch.trim(),
        inspectedQuantity: Number(inspForm.inspectedQuantity),
        acceptedQuantity: Number(inspForm.acceptedQuantity),
        rejectedQuantity: Number(inspForm.rejectedQuantity),
        reworkedQuantity: Number(inspForm.reworkedQuantity),
        decision: inspForm.decision,
        remarks: inspForm.remarks.trim() || undefined,
      }
      if (inspForm.defectType.trim()) {
        payload.defectDetails = [{
          defectType: inspForm.defectType.trim(),
          affectedQuantity: Number(inspForm.defectQty),
          severity: inspForm.defectSeverity,
        }]
      }
      await api.post('/quality-control/inspections', payload)
      setNotice('QC inspection recorded.')
      setInspModal(false)
      loadQueue()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record inspection.'))
    } finally {
      setSavingInsp(false)
    }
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
        actions={
          canWrite && tab === 'inspections' && (
            <button
              type="button"
              className="kt-btn kt-btn-primary"
              onClick={() => {
                setInspForm({
                  productionBatch: '',
                  inspectedQuantity: 1,
                  acceptedQuantity: 1,
                  rejectedQuantity: 0,
                  reworkedQuantity: 0,
                  decision: 'APPROVED',
                  remarks: '',
                  defectType: '',
                  defectQty: 0,
                  defectSeverity: 'MINOR',
                })
                setInspModal(true)
              }}
            >
              + Record Inspection
            </button>
          )
        }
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
        <button
          type="button"
          className={`kt-tab${tab === 'inspections' ? ' is-active' : ''}`}
          onClick={() => { setTab('inspections'); setPage(1) }}
        >
          Inspections
        </button>
        <button
          type="button"
          className={`kt-tab${tab === 'delivery' ? ' is-active' : ''}`}
          onClick={() => { setTab('delivery'); setPage(1) }}
        >
          Delivery Eligibility
        </button>
      </div>

      {loading ? (
        <div className="kt-card">Loading QC data…</div>
      ) : tab === 'inspections' ? (
        inspections.length === 0 ? (
          <EmptyState title="No inspections recorded" description="Record a QC inspection for a batch in QC_PENDING, QC_APPROVED, or REWORK_REQUIRED status." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Inspection #</th>
                  <th>Batch</th>
                  <th>Product</th>
                  <th>Inspected / Accepted / Rejected</th>
                  <th>Decision</th>
                  <th>Defects / Rework</th>
                  <th>Inspector</th>
                  <th>Date</th>
                  {canWrite && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {inspections.map((insp) => (
                  <tr key={insp._id}>
                    <td className="kt-mono">{insp.inspectionNumber}</td>
                    <td className="kt-mono">{insp.productionBatch?.batchNumber || '—'}</td>
                    <td>
                      <span className="kt-cell-main">{insp.product?.productName || '—'}</span>
                      <span className="kt-cell-sub kt-mono">{insp.product?.productCode || ''}</span>
                    </td>
                    <td className="kt-mono">
                      {insp.inspectedQuantity} / <span style={{ color: '#1b5e34' }}>{insp.acceptedQuantity}</span> / <span style={{ color: '#b4232f' }}>{insp.rejectedQuantity}</span>
                    </td>
                    <td><StatusBadge value={insp.decision} /></td>
                    <td>
                      {(insp.defectDetails || []).length
                        ? insp.defectDetails.map((defect) =>
                            `${defect.defectType} (${defect.affectedQuantity}, ${defect.severity})`
                          ).join(', ')
                        : '—'}
                      {insp.reworkedQuantity > 0 && (
                        <span className="kt-cell-sub">{insp.reworkedQuantity} reworked</span>
                      )}
                    </td>
                    <td>{insp.inspector?.name || '—'}</td>
                    <td>{formatDateTime(insp.inspectionDate)}</td>
                    {canWrite && (
                      <td>
                        {insp.productionBatch?.status === 'QC_PENDING' ? (
                          <div className="kt-actions">
                            <button
                              type="button"
                              className="kt-btn kt-btn-primary kt-btn-sm"
                              onClick={() => openAction('batch', insp.productionBatch._id, 'approve')}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="kt-btn kt-btn-danger kt-btn-sm"
                              onClick={() => openAction('batch', insp.productionBatch._id, 'reject')}
                            >
                              Rework
                            </button>
                          </div>
                        ) : '—'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'delivery' ? (
        eligibilityResults.length === 0 ? (
          <EmptyState title="No orders in delivery queue" description="Orders in PROCESSING or COMPLETED status with production plans appear here." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Order #</th>
                  <th>Order Status</th>
                  <th>Plan Status</th>
                  <th>QC Summary</th>
                  <th>Delivery Eligible</th>
                </tr>
              </thead>
              <tbody>
                {eligibilityResults.map((r) => (
                  <tr key={r.orderId}>
                    <td className="kt-mono">{r.orderNumber}</td>
                    <td><StatusBadge value={r.orderStatus} /></td>
                    <td><StatusBadge value={r.planStatus || 'N/A'} /></td>
                    <td className="kt-mono">
                      {r.qcSummary
                        ? `${r.qcSummary.approvedBatches}/${r.qcSummary.totalBatches} approved`
                        : '—'}
                    </td>
                    <td>
                      <StatusBadge value={r.deliveryEligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE'} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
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

      {/* Record Inspection Modal */}
      <Modal
        open={inspModal}
        title="Record QC Inspection"
        onClose={() => setInspModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setInspModal(false)}>Cancel</button>
            <button type="submit" form="insp-form" className="kt-btn kt-btn-primary" disabled={savingInsp}>
              {savingInsp ? 'Saving…' : 'Record Inspection'}
            </button>
          </>
        }
      >
        <form id="insp-form" className="kt-form-grid" onSubmit={handleCreateInspection}>
          <div className="kt-field is-full">
            <label>Production Batch ID *</label>
            <input
              className="kt-input kt-mono"
              required
              placeholder="MongoDB ObjectId of the batch"
              value={inspForm.productionBatch}
              onChange={(e) => setInspForm({ ...inspForm, productionBatch: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Inspected Qty *</label>
            <input type="number" min={1} step={1} className="kt-input" required
              value={inspForm.inspectedQuantity}
              onChange={(e) => setInspForm({ ...inspForm, inspectedQuantity: e.target.value })} />
          </div>
          <div className="kt-field">
            <label>Accepted Qty *</label>
            <input type="number" min={0} step={1} className="kt-input" required
              value={inspForm.acceptedQuantity}
              onChange={(e) => setInspForm({ ...inspForm, acceptedQuantity: e.target.value })} />
          </div>
          <div className="kt-field">
            <label>Rejected Qty *</label>
            <input type="number" min={0} step={1} className="kt-input" required
              value={inspForm.rejectedQuantity}
              onChange={(e) => setInspForm({ ...inspForm, rejectedQuantity: e.target.value })} />
          </div>
          <div className="kt-field">
            <label>Reworked Qty</label>
            <input type="number" min={0} step={1} className="kt-input"
              value={inspForm.reworkedQuantity}
              onChange={(e) => setInspForm({ ...inspForm, reworkedQuantity: e.target.value })} />
          </div>
          <div className="kt-field">
            <label>Decision *</label>
            <select className="kt-select" required value={inspForm.decision}
              onChange={(e) => setInspForm({ ...inspForm, decision: e.target.value })}>
              {QC_DECISIONS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div className="kt-field is-full">
            <label>Remarks</label>
            <textarea className="kt-textarea" rows={2} value={inspForm.remarks}
              onChange={(e) => setInspForm({ ...inspForm, remarks: e.target.value })} />
          </div>
          <div className="kt-field">
            <label>Defect Type (optional)</label>
            <input className="kt-input" placeholder="e.g. Colour bleed"
              value={inspForm.defectType}
              onChange={(e) => setInspForm({ ...inspForm, defectType: e.target.value })} />
          </div>
          <div className="kt-field">
            <label>Defect Qty</label>
            <input type="number" min={0} step={1} className="kt-input"
              value={inspForm.defectQty}
              onChange={(e) => setInspForm({ ...inspForm, defectQty: e.target.value })} />
          </div>
          <div className="kt-field">
            <label>Defect Severity</label>
            <select className="kt-select" value={inspForm.defectSeverity}
              onChange={(e) => setInspForm({ ...inspForm, defectSeverity: e.target.value })}>
              {DEFECT_SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </form>
      </Modal>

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
