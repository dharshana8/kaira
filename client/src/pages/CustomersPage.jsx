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

const CUSTOMER_TYPES = ['INDIVIDUAL', 'BUSINESS', 'WHOLESALE', 'RETAILER']

const EMPTY_FORM = {
  customerName: '',
  customerCode: '',
  phoneNumber: '',
  alternatePhoneNumber: '',
  email: '',
  customerType: 'INDIVIDUAL',
  cluster: '',
  village: '',
  district: '',
  state: '',
  pincode: '',
  address: '',
  notes: '',
}

export default function CustomersPage() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const canEdit = isManagerOrAdmin(user?.role)

  const [customers, setCustomers] = useState([])
  const [clusters, setClusters] = useState([])
  const [pagination, setPagination] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [activeFilter, setActiveFilter] = useState('')
  const [page, setPage] = useState(1)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)

  const [historyTarget, setHistoryTarget] = useState(null)
  const [historyOrders, setHistoryOrders] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)

  const loadCustomers = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = { page, limit: 12, ...getWorkspaceClusterParams(activeWorkspace) }
      if (search.trim()) params.search = search.trim()
      if (typeFilter) params.customerType = typeFilter
      if (activeFilter !== '') params.isActive = activeFilter
      const { data } = await api.get('/customers', { params })
      setCustomers(data?.data?.customers || [])
      setPagination(data?.data?.pagination || null)
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load customers.'))
    } finally {
      setLoading(false)
    }
  }, [page, search, typeFilter, activeFilter, activeWorkspace?.id])

  useEffect(() => {
    loadCustomers()
  }, [loadCustomers])

  useEffect(() => {
    if (!canEdit) return
    api
      .get('/clusters', { params: { limit: 50, isActive: true } })
      .then(({ data }) => setClusters(data?.data?.clusters || []))
      .catch((err) => setError(extractErrorMessage(err, 'Failed to load customer form clusters.')))
  }, [canEdit])

  const openCreate = () => {
    setEditing(null)
    setForm({
      ...EMPTY_FORM,
      cluster: getWorkspaceClusterParams(activeWorkspace).cluster || clusters[0]?._id || '',
    })
    setModalOpen(true)
  }

  const openEdit = (c) => {
    setEditing(c)
    setForm({
      customerName: c.customerName || '',
      customerCode: c.customerCode || '',
      phoneNumber: c.phoneNumber || '',
      alternatePhoneNumber: c.alternatePhoneNumber || '',
      email: c.email || '',
      customerType: c.customerType || 'INDIVIDUAL',
      cluster: c.cluster?._id || c.cluster || '',
      village: c.village || '',
      district: c.district || '',
      state: c.state || '',
      pincode: c.pincode || '',
      address: c.address || '',
      notes: c.notes || '',
    })
    setModalOpen(true)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const payload = {
        customerName: form.customerName.trim(),
        phoneNumber: form.phoneNumber.trim(),
        customerType: form.customerType,
      }
      if (!editing) payload.customerCode = form.customerCode.trim().toUpperCase()
      if (form.alternatePhoneNumber.trim()) payload.alternatePhoneNumber = form.alternatePhoneNumber.trim()
      if (form.email.trim()) payload.email = form.email.trim()
      if (form.cluster) payload.cluster = form.cluster
      if (form.village.trim()) payload.village = form.village.trim()
      if (form.district.trim()) payload.district = form.district.trim()
      if (form.state.trim()) payload.state = form.state.trim()
      if (form.pincode.trim()) payload.pincode = form.pincode.trim()
      if (form.address.trim()) payload.address = form.address.trim()
      if (form.notes.trim()) payload.notes = form.notes.trim()

      if (editing) {
        await api.put(`/customers/${editing._id}`, payload)
        setNotice(`Customer "${payload.customerName}" updated.`)
      } else {
        await api.post('/customers', payload)
        setNotice(`Customer "${payload.customerName}" created.`)
      }
      setModalOpen(false)
      loadCustomers()
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to save customer.'))
    } finally {
      setSaving(false)
    }
  }

  const handleToggleStatus = async (c) => {
    setError('')
    try {
      await api.patch(`/customers/${c._id}/status`, { isActive: !c.isActive })
      setNotice(`Customer "${c.customerName}" ${c.isActive ? 'deactivated' : 'activated'}.`)
      loadCustomers()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update customer status.'))
    }
  }

  const openOrderHistory = async (c) => {
    setHistoryTarget(c)
    setHistoryOrders([])
    setHistoryLoading(true)
    try {
      const { data } = await api.get(`/customers/${c._id}/orders`, { params: { limit: 20 } })
      setHistoryOrders(data?.data?.orders || [])
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load customer orders.'))
    } finally {
      setHistoryLoading(false)
    }
  }

  return (
    <section className="kt-page">
      <PageHeader
        kicker="Operations / Customers"
        title="Customers"
        subtitle="B2B buyers, retail partners, order history, and account status management."
        actions={
          canEdit && (
            <button type="button" className="kt-btn kt-btn-primary" onClick={openCreate}>
              + New Customer
            </button>
          )
        }
      />

      <AlertBanner tone="error" message={error} onClose={() => setError('')} />
      <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />

      <div className="kt-toolbar">
        <input
          className="kt-input kt-search"
          placeholder="Search name, code, phone, or email…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <select
          className="kt-select"
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All types</option>
          {CUSTOMER_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          className="kt-select"
          value={activeFilter}
          onChange={(e) => {
            setActiveFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>

      {loading ? (
        <div className="kt-card">Loading customers…</div>
      ) : customers.length === 0 ? (
        <EmptyState
          title="No customers found"
          description="Create a customer record or adjust your search filters."
          action={
            canEdit && (
              <button type="button" className="kt-btn kt-btn-primary" onClick={openCreate}>
                + Add Customer
              </button>
            )
          }
        />
      ) : (
        <>
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Type</th>
                  <th>Contact</th>
                  <th>Location</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c._id}>
                    <td>
                      <span className="kt-cell-main">{c.customerName}</span>
                      <span className="kt-cell-sub kt-mono">{c.customerCode}</span>
                    </td>
                    <td>
                      <StatusBadge value={c.customerType} tone="brass" />
                    </td>
                    <td>
                      <span className="kt-cell-main">{c.phoneNumber}</span>
                      <span className="kt-cell-sub">{c.email || 'No email'}</span>
                    </td>
                    <td>
                      <span>{[c.village, c.district, c.state].filter(Boolean).join(', ') || '—'}</span>
                      {c.cluster?.clusterName && (
                        <span className="kt-cell-sub">{c.cluster.clusterName}</span>
                      )}
                    </td>
                    <td>
                      <StatusBadge value={c.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td>
                      <div className="kt-actions">
                        <button
                          type="button"
                          className="kt-btn kt-btn-secondary kt-btn-sm"
                          onClick={() => openOrderHistory(c)}
                        >
                          Orders
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              className="kt-btn kt-btn-secondary kt-btn-sm"
                              onClick={() => openEdit(c)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="kt-btn kt-btn-secondary kt-btn-sm"
                              onClick={() => handleToggleStatus(c)}
                            >
                              {c.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          </>
                        )}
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

      <Modal
        open={modalOpen}
        title={editing ? `Edit ${editing.customerName}` : 'New Customer'}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="customer-form" className="kt-btn kt-btn-primary" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Customer'}
            </button>
          </>
        }
      >
        <form id="customer-form" className="kt-form-grid" onSubmit={handleSave}>
          <div className="kt-field">
            <label>Customer Name *</label>
            <input
              className="kt-input"
              required
              minLength={2}
              value={form.customerName}
              onChange={(e) => setForm({ ...form, customerName: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Customer Code *</label>
            <input
              className="kt-input"
              required
              disabled={Boolean(editing)}
              placeholder="e.g. CUST-001"
              value={form.customerCode}
              onChange={(e) => setForm({ ...form, customerCode: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Phone Number *</label>
            <input
              className="kt-input"
              required
              value={form.phoneNumber}
              onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Email</label>
            <input
              className="kt-input"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Customer Type</label>
            <select
              className="kt-select"
              value={form.customerType}
              onChange={(e) => setForm({ ...form, customerType: e.target.value })}
            >
              {CUSTOMER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Cluster</label>
            <select
              className="kt-select"
              value={form.cluster}
              onChange={(e) => setForm({ ...form, cluster: e.target.value })}
            >
              <option value="">Unassigned</option>
              {clusters.map((cl) => (
                <option key={cl._id} value={cl._id}>
                  {cl.clusterName} ({cl.clusterCode})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Village</label>
            <input
              className="kt-input"
              value={form.village}
              onChange={(e) => setForm({ ...form, village: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>District</label>
            <input
              className="kt-input"
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>State</label>
            <input
              className="kt-input"
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Pincode</label>
            <input
              className="kt-input"
              value={form.pincode}
              onChange={(e) => setForm({ ...form, pincode: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Address</label>
            <input
              className="kt-input"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Notes</label>
            <textarea
              className="kt-textarea"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(historyTarget)}
        title={`Order History · ${historyTarget?.customerName || ''}`}
        size="lg"
        onClose={() => setHistoryTarget(null)}
      >
        {historyLoading ? (
          <p>Loading order history…</p>
        ) : historyOrders.length === 0 ? (
          <EmptyState title="No orders yet" description="This customer has no recorded orders." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Order #</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {historyOrders.map((o) => (
                  <tr key={o._id}>
                    <td className="kt-mono">{o.orderNumber}</td>
                    <td>{formatDate(o.orderDate)}</td>
                    <td>
                      <StatusBadge value={o.status} />
                    </td>
                    <td>{formatCurrency(o.grandTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </section>
  )
}
