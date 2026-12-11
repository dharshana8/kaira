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
  formatCurrency,
  formatDate,
  isManagerOrAdmin,
} from '../components/ErpUI.jsx'
import { useAuth } from '../context/AuthContext.jsx'

const ORDER_STATUSES = ['DRAFT', 'PENDING', 'CONFIRMED', 'PROCESSING', 'COMPLETED', 'CANCELLED']
const ORDER_TYPES = ['RETAIL', 'WHOLESALE', 'CUSTOM', 'BULK']
const ORDER_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT']

const NEXT_STATUS_OPTIONS = {
  DRAFT: ['PENDING'],
  PENDING: ['CONFIRMED'],
  CONFIRMED: ['PROCESSING'],
  PROCESSING: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
}

export default function OrdersPage() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const canEdit = isManagerOrAdmin(user?.role)

  const [orders, setOrders] = useState([])
  const [pagination, setPagination] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [page, setPage] = useState(1)

  const [customers, setCustomers] = useState([])
  const [clusters, setClusters] = useState([])
  const [products, setProducts] = useState([])

  const [createOpen, setCreateOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createForm, setCreateForm] = useState({
    customer: '',
    cluster: '',
    orderType: 'RETAIL',
    priority: 'NORMAL',
    expectedDeliveryDate: '',
    notes: '',
    orderItems: [{ product: '', quantity: 1, discount: 0, taxPercentage: 0 }],
  })

  const [selectedOrder, setSelectedOrder] = useState(null)
  const [materialCheck, setMaterialCheck] = useState(null)
  const [reservations, setReservations] = useState([])
  const [detailLoading, setDetailLoading] = useState(false)

  const [cancelTarget, setCancelTarget] = useState(null)
  const [cancelReason, setCancelReason] = useState('')

  const loadOrders = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = { page, limit: 12, ...getWorkspaceClusterParams(activeWorkspace) }
      if (search.trim()) params.search = search.trim()
      if (statusFilter) params.status = statusFilter
      if (priorityFilter) params.priority = priorityFilter
      const { data } = await api.get('/orders', { params })
      setOrders(data?.data?.orders || [])
      setPagination(data?.data?.pagination || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load orders.'))
    } finally {
      setLoading(false)
    }
  }, [page, search, statusFilter, priorityFilter, activeWorkspace?.id])

  useEffect(() => {
    loadOrders()
  }, [loadOrders])

  useEffect(() => {
    if (!canEdit) return
    const clusterParams = getWorkspaceClusterParams(activeWorkspace)
    Promise.allSettled([
      api.get('/customers', { params: { limit: 100, isActive: true, ...clusterParams } }),
      api.get('/clusters', { params: { limit: 50, isActive: true } }),
      api.get('/products', { params: { limit: 100, isActive: true } }),
    ]).then(([custRes, clusRes, prodRes]) => {
      if (custRes.status === 'fulfilled') {
        setCustomers(custRes.value.data?.data?.customers || [])
      }
      if (clusRes.status === 'fulfilled') {
        setClusters(clusRes.value.data?.data?.clusters || [])
      }
      if (prodRes.status === 'fulfilled') {
        setProducts(prodRes.value.data?.data?.products || [])
      }
    })
  }, [canEdit, activeWorkspace?.id])

  const openOrderDetail = async (order) => {
    setSelectedOrder(order)
    setMaterialCheck(null)
    setReservations([])
    setDetailLoading(true)
    try {
      const [ordRes, resRes] = await Promise.all([
        api.get(`/orders/${order._id}`),
        api.get(`/inventory/orders/${order._id}/reservations`).catch((err) => {
          setError(extractErrorMessage(err, 'Failed to load order reservations.'))
          return null
        }),
      ])
      const freshOrder = ordRes.data?.data?.order || order
      setSelectedOrder(freshOrder)
      setReservations(resRes?.data?.data?.reservations || [])
      if (freshOrder.status !== 'DRAFT' && freshOrder.status !== 'CANCELLED') {
        const mcRes = await api
          .get(`/inventory/order/${order._id}/material-check`)
          .catch((err) => {
            setError(extractErrorMessage(err, 'Failed to load the order material check.'))
            return null
          })
        setMaterialCheck(mcRes?.data?.data || null)
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load order details.'))
    } finally {
      setDetailLoading(false)
    }
  }

  const handleCreateOrder = async (e) => {
    e.preventDefault()
    setCreating(true)
    setError('')
    try {
      const payload = {
        customer: createForm.customer,
        orderType: createForm.orderType,
        priority: createForm.priority,
        orderItems: createForm.orderItems.map((it) => ({
          product: it.product,
          quantity: Number(it.quantity),
          discount: Number(it.discount || 0),
          taxPercentage: Number(it.taxPercentage || 0),
        })),
      }
      if (createForm.cluster) payload.cluster = createForm.cluster
      if (createForm.expectedDeliveryDate) {
        payload.expectedDeliveryDate = createForm.expectedDeliveryDate
      }
      if (createForm.notes.trim()) payload.notes = createForm.notes.trim()

      const { data } = await api.post('/orders', payload)
      setNotice(`Order ${data?.data?.order?.orderNumber || ''} created.`)
      setCreateOpen(false)
      loadOrders()
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to create order.'))
    } finally {
      setCreating(false)
    }
  }

  const handleTransitionStatus = async (orderId, nextStatus) => {
    setError('')
    try {
      const { data } = await api.patch(`/orders/${orderId}/status`, { status: nextStatus })
      setNotice(`Order moved to ${nextStatus}.`)
      loadOrders()
      if (selectedOrder?._id === orderId) {
        openOrderDetail(data?.data?.order || selectedOrder)
      }
    } catch (err) {
      const msg = extractErrorMessage(err, `Cannot update status to ${nextStatus}.`)
      if (msg.includes('no active recipe')) {
        setError(`${msg} Go to Inventory & Catalog → Product Catalog and click "Recipe / BOM" on that product to link its raw materials first.`)
      } else {
        setError(msg)
      }
    }
  }

  const handleCancelOrder = async (e) => {
    e.preventDefault()
    if (!cancelTarget) return
    setError('')
    try {
      await api.patch(`/orders/${cancelTarget._id}/cancel`, {
        cancellationReason: cancelReason.trim() || 'Cancelled from workspace',
      })
      setNotice(`Order ${cancelTarget.orderNumber} cancelled.`)
      setCancelTarget(null)
      setCancelReason('')
      setSelectedOrder(null)
      loadOrders()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to cancel order.'))
    }
  }

  const handleInventoryAction = async (orderId, action) => {
    setError('')
    try {
      await api.post(`/inventory/orders/${orderId}/${action}`)
      setNotice(`Order stock ${action} completed.`)
      if (selectedOrder) openOrderDetail(selectedOrder)
    } catch (err) {
      setError(extractErrorMessage(err, `Failed to ${action} order stock.`))
    }
  }

  const handleCreatePlanFromOrder = async (order) => {
    setError('')
    try {
      const start = new Date()
      const end = order.expectedDeliveryDate
        ? new Date(order.expectedDeliveryDate)
        : new Date(Date.now() + 7 * 86400000)
      if (end.getTime() < start.getTime()) {
        end.setTime(start.getTime() + 7 * 86400000)
      }
      const { data } = await api.post('/production/plans', {
        order: order._id,
        plannedStartDate: start.toISOString(),
        plannedEndDate: end.toISOString(),
        priority: order.priority,
      })
      setNotice(`Production plan ${data?.data?.plan?.planNumber || ''} created for ${order.orderNumber}.`)
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to create production plan from order.'))
    }
  }

  const addLineItem = () => {
    setCreateForm((f) => ({
      ...f,
      orderItems: [...f.orderItems, { product: '', quantity: 1, discount: 0, taxPercentage: 0 }],
    }))
  }

  const removeLineItem = (idx) => {
    setCreateForm((f) => ({
      ...f,
      orderItems: f.orderItems.filter((_, i) => i !== idx),
    }))
  }

  const updateLineItem = (idx, field, val) => {
    setCreateForm((f) => ({
      ...f,
      orderItems: f.orderItems.map((it, i) => (i === idx ? { ...it, [field]: val } : it)),
    }))
  }

  return (
    <section className="kt-page">
      <PageHeader
        kicker="Operations / Orders"
        title="Orders"
        subtitle="Customer order intake, confirmation, material checks, reservations, and fulfillment."
        actions={
          canEdit && (
            <button
              type="button"
              className="kt-btn kt-btn-primary"
              onClick={() => {
                setCreateForm({
                  customer: customers[0]?._id || '',
                  cluster: getWorkspaceClusterParams(activeWorkspace).cluster || clusters[0]?._id || '',
                  orderType: 'RETAIL',
                  priority: 'NORMAL',
                  expectedDeliveryDate: '',
                  notes: '',
                  orderItems: [{ product: products[0]?._id || '', quantity: 1, discount: 0, taxPercentage: 0 }],
                })
                setCreateOpen(true)
              }}
            >
              + New Order
            </button>
          )
        }
      />

      <AlertBanner tone="error" message={error} onClose={() => setError('')} />
      <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />

      <div className="kt-toolbar">
        <input
          className="kt-input kt-search"
          placeholder="Search order # or product…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          className="kt-select"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          className="kt-select"
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All priorities</option>
          {ORDER_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="kt-card">Loading orders…</div>
      ) : orders.length === 0 ? (
        <EmptyState
          title="No orders found"
          description="Create a customer order or clear active filters."
        />
      ) : (
        <>
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Order #</th>
                  <th>Customer</th>
                  <th>Type / Priority</th>
                  <th>Status</th>
                  <th>Delivery</th>
                  <th>Grand Total</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o._id}>
                    <td>
                      <span className="kt-cell-main kt-mono">{o.orderNumber}</span>
                      <span className="kt-cell-sub">{formatDate(o.orderDate)}</span>
                    </td>
                    <td>
                      <span className="kt-cell-main">{o.customer?.customerName || '—'}</span>
                      <span className="kt-cell-sub">{o.cluster?.clusterName || ''}</span>
                    </td>
                    <td>
                      <span className="kt-cell-main">{o.orderType}</span>
                      <span className="kt-cell-sub">{o.priority}</span>
                    </td>
                    <td>
                      <StatusBadge value={o.status} />
                    </td>
                    <td>{formatDate(o.expectedDeliveryDate)}</td>
                    <td className="kt-mono">{formatCurrency(o.grandTotal)}</td>
                    <td>
                      <div className="kt-actions">
                        <button
                          type="button"
                          className="kt-btn kt-btn-secondary kt-btn-sm"
                          onClick={() => openOrderDetail(o)}
                        >
                          Manage
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar pagination={pagination} onPageChange={setPage} />
        </>
      )}

      {/* Create Order Modal */}
      <Modal
        open={createOpen}
        title="Create Customer Order"
        size="lg"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="order-create-form" className="kt-btn kt-btn-primary" disabled={creating}>
              {creating ? 'Creating…' : 'Create Order'}
            </button>
          </>
        }
      >
        <form id="order-create-form" className="kt-form-grid" onSubmit={handleCreateOrder}>
          <div className="kt-field is-full">
            <AlertBanner tone="error" message={error} onClose={() => setError('')} />
          </div>
          <div className="kt-field">
            <label>Customer *</label>
            <select
              className="kt-select"
              required
              value={createForm.customer}
              onChange={(e) => setCreateForm({ ...createForm, customer: e.target.value })}
            >
              <option value="">Select customer…</option>
              {customers.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.customerName} ({c.customerCode})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Cluster</label>
            <select
              className="kt-select"
              value={createForm.cluster}
              onChange={(e) => setCreateForm({ ...createForm, cluster: e.target.value })}
            >
              <option value="">Use customer / assigned cluster</option>
              {clusters.map((cl) => (
                <option key={cl._id} value={cl._id}>
                  {cl.clusterName} ({cl.clusterCode})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Order Type</label>
            <select
              className="kt-select"
              value={createForm.orderType}
              onChange={(e) => setCreateForm({ ...createForm, orderType: e.target.value })}
            >
              {ORDER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Priority</label>
            <select
              className="kt-select"
              value={createForm.priority}
              onChange={(e) => setCreateForm({ ...createForm, priority: e.target.value })}
            >
              {ORDER_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Expected Delivery Date</label>
            <input
              type="date"
              className="kt-input"
              value={createForm.expectedDeliveryDate}
              onChange={(e) => setCreateForm({ ...createForm, expectedDeliveryDate: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Notes</label>
            <input
              className="kt-input"
              value={createForm.notes}
              onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })}
            />
          </div>

          <div className="kt-field is-full">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
              <label>Order Items *</label>
              <button type="button" className="kt-btn kt-btn-secondary kt-btn-sm" onClick={addLineItem}>
                + Add Product Line
              </button>
            </div>
            <div className="kt-line-items">
              <div className="kt-line-head">
                <span>Product *</span>
                <span>Qty *</span>
                <span>Discount (₹)</span>
                <span>Tax (%)</span>
                <span />
              </div>
              {createForm.orderItems.map((it, idx) => (
                <div className="kt-line-row" key={idx}>
                  <select
                    className="kt-select"
                    required
                    value={it.product}
                    onChange={(e) => updateLineItem(idx, 'product', e.target.value)}
                  >
                    <option value="">Select product…</option>
                    {products.map((p) => (
                      <option key={p._id} value={p._id}>
                        {p.productName} ({formatCurrency(p.sellingPrice)})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    className="kt-input"
                    placeholder="Qty"
                    value={it.quantity}
                    onChange={(e) => updateLineItem(idx, 'quantity', e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="kt-input"
                    placeholder="Discount ₹"
                    value={it.discount}
                    onChange={(e) => updateLineItem(idx, 'discount', e.target.value)}
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    className="kt-input"
                    placeholder="Tax %"
                    value={it.taxPercentage}
                    onChange={(e) => updateLineItem(idx, 'taxPercentage', e.target.value)}
                  />
                  <button
                    type="button"
                    className="kt-btn kt-btn-danger kt-btn-sm"
                    disabled={createForm.orderItems.length === 1}
                    onClick={() => removeLineItem(idx)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            {products.length === 0 && (
              <p className="kt-cell-sub" style={{ marginTop: 6 }}>
                No active products found. Create a product in Inventory &amp; Catalog → Product Catalog first.
              </p>
            )}
          </div>
        </form>
      </Modal>

      {/* Order Detail & Workflow Modal */}
      <Modal
        open={Boolean(selectedOrder)}
        title={`Order ${selectedOrder?.orderNumber || ''}`}
        subtitle={selectedOrder?.customer?.customerName}
        size="lg"
        onClose={() => setSelectedOrder(null)}
      >
        {detailLoading || !selectedOrder ? (
          <p>Loading order workflow details…</p>
        ) : (
          <div style={{ display: 'grid', gap: 16 }}>
            <AlertBanner tone="error" message={error} onClose={() => setError('')} />
            <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />
            <div className="kt-kv">
              <div>
                <span>Status</span>
                <b>
                  <StatusBadge value={selectedOrder.status} />
                </b>
              </div>
              <div>
                <span>Cluster</span>
                <b>{selectedOrder.cluster?.clusterName || '—'}</b>
              </div>
              <div>
                <span>Grand Total</span>
                <b>{formatCurrency(selectedOrder.grandTotal)}</b>
              </div>
              <div>
                <span>Delivery Target</span>
                <b>{formatDate(selectedOrder.expectedDeliveryDate)}</b>
              </div>
            </div>

            {canEdit && (
              <div className="kt-actions">
                {(NEXT_STATUS_OPTIONS[selectedOrder.status] || []).map((next) => (
                  <button
                    key={next}
                    type="button"
                    className="kt-btn kt-btn-primary kt-btn-sm"
                    onClick={() => handleTransitionStatus(selectedOrder._id, next)}
                  >
                    Move to {next}
                  </button>
                ))}
                {selectedOrder.status === 'CONFIRMED' && (
                  <>
                    <button
                      type="button"
                      className="kt-btn kt-btn-brass kt-btn-sm"
                      onClick={() => handleInventoryAction(selectedOrder._id, 'reserve')}
                    >
                      Reserve Materials
                    </button>
                    <button
                      type="button"
                      className="kt-btn kt-btn-secondary kt-btn-sm"
                      onClick={() => handleCreatePlanFromOrder(selectedOrder)}
                    >
                      + Create Production Plan
                    </button>
                  </>
                )}
                {reservations.some((r) => r.status === 'RESERVED' || r.status === 'PARTIALLY_RESERVED') && (
                  <>
                    <button
                      type="button"
                      className="kt-btn kt-btn-secondary kt-btn-sm"
                      onClick={() => handleInventoryAction(selectedOrder._id, 'consume')}
                    >
                      Consume Reserved
                    </button>
                    <button
                      type="button"
                      className="kt-btn kt-btn-secondary kt-btn-sm"
                      onClick={() => handleInventoryAction(selectedOrder._id, 'release')}
                    >
                      Release Reserved
                    </button>
                  </>
                )}
                {['DRAFT', 'PENDING', 'CONFIRMED'].includes(selectedOrder.status) && (
                  <button
                    type="button"
                    className="kt-btn kt-btn-danger kt-btn-sm"
                    onClick={() => setCancelTarget(selectedOrder)}
                  >
                    Cancel Order
                  </button>
                )}
              </div>
            )}

            <div>
              <p className="kt-card-title">Line Items</p>
              <div className="kt-table-wrap">
                <table className="kt-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Qty</th>
                      <th>Unit Price</th>
                      <th>Tax</th>
                      <th>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedOrder.orderItems || []).map((it, idx) => (
                      <tr key={idx}>
                        <td>
                          <span className="kt-cell-main">{it.productName}</span>
                          <span className="kt-cell-sub kt-mono">{it.productCode}</span>
                        </td>
                        <td>
                          {it.quantity} {it.unit}
                        </td>
                        <td>{formatCurrency(it.unitPrice)}</td>
                        <td>{formatCurrency(it.taxAmount)}</td>
                        <td>{formatCurrency(it.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {materialCheck && (
              <div>
                <p className="kt-card-title">
                  Material Availability ({materialCheck.overallStatus || 'CHECKED'})
                </p>
                <div className="kt-table-wrap">
                  <table className="kt-table">
                    <thead>
                      <tr>
                        <th>Raw Material</th>
                        <th>Required</th>
                        <th>Available</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(materialCheck.materials || []).map((m, idx) => (
                        <tr key={idx}>
                          <td>
                            <span className="kt-cell-main">{m.materialName}</span>
                            <span className="kt-cell-sub kt-mono">{m.materialCode}</span>
                          </td>
                          <td>
                            {m.requiredQuantity} {m.unit}
                          </td>
                          <td>
                            {m.availableQuantity} {m.unit}
                          </td>
                          <td>
                            <StatusBadge value={m.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(cancelTarget)}
        title={`Cancel ${cancelTarget?.orderNumber || 'Order'}`}
        onClose={() => setCancelTarget(null)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setCancelTarget(null)}>
              Keep Order
            </button>
            <button type="submit" form="cancel-order-form" className="kt-btn kt-btn-danger">
              Confirm Cancel
            </button>
          </>
        }
      >
        <form id="cancel-order-form" onSubmit={handleCancelOrder} className="kt-field">
          <label>Cancellation Reason</label>
          <textarea
            className="kt-textarea"
            required
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Reason for cancelling this order…"
          />
        </form>
      </Modal>
    </section>
  )
}
