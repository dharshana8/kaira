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

export default function DeliveryPage() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const canWrite = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'QUALITY_INSPECTOR', 'FINANCE_MANAGER'].includes(user?.role)
  const [tab, setTab] = useState('deliveries')
  const [deliveries, setDeliveries] = useState([])
  const [eligible, setEligible] = useState([])
  const [pagination, setPagination] = useState(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState(null)
  const [deliveryHistory, setDeliveryHistory] = useState(null)
  const [action, setAction] = useState('')
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (tab === 'eligible') {
        const { data } = await api.get('/delivery-eligibility', {
          params: { page, limit: 15, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setEligible((data?.data?.results || []).filter((row) => row.deliveryEligible))
        setPagination(data?.data?.pagination || null)
      } else {
        const { data } = await api.get('/deliveries', {
          params: { page, limit: 15, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setDeliveries(data?.data?.deliveries || [])
        setPagination(data?.data?.pagination || null)
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load deliveries.'))
    } finally {
      setLoading(false)
    }
  }, [tab, page, activeWorkspace?.id])

  useEffect(() => { load() }, [load])

  const openAction = (delivery, name) => {
    setSelected(delivery)
    setAction(name)
    setForm({
      carrierName: delivery.carrierName || delivery.carrier || '',
      trackingNumber: delivery.trackingNumber || '',
      scheduledDeliveryDate: delivery.scheduledDeliveryDate ? delivery.scheduledDeliveryDate.slice(0, 10) : '',
      receivedBy: '',
      deliveryProof: '',
      failureReason: '',
      notes: '',
    })
  }

  const showHistory = async (delivery) => {
    setError('')
    setDeliveryHistory(null)
    try {
      const { data } = await api.get(`/deliveries/${delivery._id}/history`)
      setDeliveryHistory(data?.data || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load delivery history.'))
    }
  }

  const createDelivery = async (orderId) => {
    setSaving(true)
    setError('')
    try {
      await api.post('/deliveries', { order: orderId })
      setNotice('Delivery record created.')
      setTab('deliveries')
      setPage(1)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create delivery.'))
    } finally {
      setSaving(false)
    }
  }

  const submitAction = async (event) => {
    event.preventDefault()
    if (!selected) return
    setSaving(true)
    setError('')
    const id = selected._id
    let endpoint = ''
    let payload = {}
    if (action === 'details') {
      endpoint = `/deliveries/${id}/details`
      payload = { ...form }
    } else if (action === 'dispatch') {
      endpoint = `/deliveries/${id}/dispatch`
      payload = { ...form }
    } else if (action === 'delivered') {
      endpoint = `/deliveries/${id}/delivered`
      payload = { receivedBy: form.receivedBy, deliveryProof: form.deliveryProof, notes: form.notes }
    } else if (action === 'failed') {
      endpoint = `/deliveries/${id}/failed`
      payload = { failureReason: form.failureReason, notes: form.notes }
    } else if (action === 'reschedule') {
      endpoint = `/deliveries/${id}/reschedule`
      payload = { scheduledDeliveryDate: form.scheduledDeliveryDate, notes: form.notes }
    }

    try {
      await api.patch(endpoint, payload)
      const successMessages = {
        details: 'Delivery details updated.',
        dispatch: 'Delivery dispatched.',
        delivered: 'Delivery marked as delivered.',
        failed: 'Delivery marked as failed.',
        reschedule: 'Delivery rescheduled.',
      }
      setNotice(successMessages[action] || 'Delivery updated.')
      setSelected(null)
      setAction('')
      await load()
    } catch (err) {
      setError(extractErrorMessage(err, 'Delivery action failed.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="kt-page">
      <PageHeader kicker="Operations / Logistics" title="Delivery Management" subtitle="Create and track QC-approved order deliveries." />
      {error && <AlertBanner tone="error" message={error} />}
      {notice && <AlertBanner tone="success" message={notice} />}
      <div className="kt-tabs">
        <button type="button" className={`kt-tab${tab === 'deliveries' ? ' is-active' : ''}`} onClick={() => { setTab('deliveries'); setPage(1) }}>Deliveries</button>
        {canWrite && <button type="button" className={`kt-tab${tab === 'eligible' ? ' is-active' : ''}`} onClick={() => { setTab('eligible'); setPage(1) }}>Eligible Orders</button>}
      </div>
      {loading ? <div className="kt-loading">Loading deliveries…</div> : tab === 'eligible' ? (
        eligible.length === 0 ? <EmptyState title="No eligible orders" description="Only QC-approved orders can be created as deliveries." /> :
          <div className="kt-table-wrap"><table className="kt-table"><thead><tr><th>Order</th><th>Order Status</th><th>QC</th><th>Action</th></tr></thead><tbody>
            {eligible.map((row) => <tr key={row.orderId}><td className="kt-mono">{row.orderNumber}</td><td><StatusBadge value={row.orderStatus} /></td><td>{row.qcSummary ? `${row.qcSummary.approvedBatches}/${row.qcSummary.totalBatches}` : '—'}</td><td><button className="kt-btn kt-btn-primary" disabled={saving} onClick={() => createDelivery(row.orderId)}>Create Delivery</button></td></tr>)}
          </tbody></table></div>
      ) : deliveries.length === 0 ? <EmptyState title="No delivery records" description="Create a delivery from an eligible QC-approved order." /> : (
        <div className="kt-table-wrap"><table className="kt-table"><thead><tr><th>Delivery</th><th>Order</th><th>Carrier</th><th>Tracking</th><th>Scheduled</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {deliveries.map((row) => (
            <tr key={row._id}>
              <td className="kt-mono">{row.deliveryNumber}</td><td className="kt-mono">{row.order?.orderNumber || '—'}</td><td>{row.carrierName || row.carrier || '—'}</td><td className="kt-mono">{row.trackingNumber || '—'}</td><td>{row.scheduledDeliveryDate ? formatDate(row.scheduledDeliveryDate) : '—'}</td><td><StatusBadge value={row.status} /></td>
              <td><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="kt-btn" onClick={() => showHistory(row)}>History</button>
                {canWrite && <>
                  {!['DELIVERED', 'CANCELLED'].includes(row.status) && <button className="kt-btn" onClick={() => openAction(row, 'details')}>Details</button>}
                  {['PENDING', 'SCHEDULED'].includes(row.status) && <button className="kt-btn kt-btn-primary" onClick={() => openAction(row, 'dispatch')}>Dispatch</button>}
                  {['DISPATCHED', 'IN_TRANSIT'].includes(row.status) && <><button className="kt-btn" onClick={() => openAction(row, 'delivered')}>Delivered</button><button className="kt-btn" onClick={() => openAction(row, 'failed')}>Failed</button></>}
                  {!['DELIVERED', 'CANCELLED'].includes(row.status) && <button className="kt-btn" onClick={() => openAction(row, 'reschedule')}>Reschedule</button>}
                </>}
              </div></td>
            </tr>
          ))}
        </tbody></table></div>
      )}
      {pagination && <PaginationBar pagination={pagination} page={page} onPageChange={setPage} />}
      {selected && action && (
        <Modal title={{ details: 'Assign Delivery Details', dispatch: 'Dispatch Delivery', delivered: 'Confirm Delivery', failed: 'Report Failed Delivery', reschedule: 'Reschedule Delivery' }[action]} onClose={() => setSelected(null)}>
          <form className="kt-form-grid" onSubmit={submitAction}>
            {['details', 'dispatch'].includes(action) && <><div className="kt-field"><label>Carrier{action === 'dispatch' ? ' *' : ''}</label><input className="kt-input" required={action === 'dispatch'} value={form.carrierName} onChange={(e) => setForm({ ...form, carrierName: e.target.value })} /></div><div className="kt-field"><label>Tracking Number{action === 'dispatch' ? ' *' : ''}</label><input className="kt-input" required={action === 'dispatch'} value={form.trackingNumber} onChange={(e) => setForm({ ...form, trackingNumber: e.target.value })} /></div></>}
            {['details', 'dispatch', 'reschedule'].includes(action) && <div className="kt-field"><label>Scheduled Date{action !== 'details' ? ' *' : ''}</label><input className="kt-input" type="date" required={action !== 'details'} value={form.scheduledDeliveryDate} onChange={(e) => setForm({ ...form, scheduledDeliveryDate: e.target.value })} /></div>}
            {action === 'delivered' && <><div className="kt-field"><label>Received By</label><input className="kt-input" value={form.receivedBy} onChange={(e) => setForm({ ...form, receivedBy: e.target.value })} /></div><div className="kt-field"><label>Delivery Proof</label><input className="kt-input" value={form.deliveryProof} onChange={(e) => setForm({ ...form, deliveryProof: e.target.value })} /></div></>}
            {action === 'failed' && <div className="kt-field is-full"><label>Failure Reason *</label><input className="kt-input" required value={form.failureReason} onChange={(e) => setForm({ ...form, failureReason: e.target.value })} /></div>}
            <div className="kt-field is-full"><label>Notes</label><textarea className="kt-input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
            <div className="kt-modal-actions is-full"><button type="button" className="kt-btn" onClick={() => setSelected(null)}>Cancel</button><button type="submit" className="kt-btn kt-btn-primary" disabled={saving}>Save</button></div>
          </form>
        </Modal>
      )}
      {deliveryHistory && (
        <Modal
          title={`Delivery History · ${deliveryHistory.deliveryNumber}`}
          onClose={() => setDeliveryHistory(null)}
        >
          {deliveryHistory.history?.length ? (
            <div className="kt-table-wrap">
              <table className="kt-table">
                <thead><tr><th>Date</th><th>Action</th><th>Status</th><th>Notes / Reason</th><th>By</th></tr></thead>
                <tbody>
                  {deliveryHistory.history.map((entry) => (
                    <tr key={entry._id}>
                      <td>{formatDateTime(entry.changedAt)}</td>
                      <td>{entry.action}</td>
                      <td><StatusBadge value={entry.status} /></td>
                      <td>{entry.reason || entry.notes || '—'}</td>
                      <td>{entry.changedBy?.name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState title="No history entries" description="No delivery activity has been recorded." />}
        </Modal>
      )}
    </section>
  )
}
