import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import api from '../api/client.js'
import { ConfettiTrigger, fireConfetti } from '../components/ConfettiCannon.jsx'
import {
  AlertBanner,
  EmptyState,
  PageHeader,
  StatusBadge,
  extractErrorMessage,
  formatCurrency,
  formatDate,
} from '../components/ErpUI.jsx'
import { Tilt } from '../components/Tilt.jsx'
import { useAuth } from '../context/AuthContext.jsx'

export default function PaymentsPage() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const canApprovePO = user?.role === 'SUPER_ADMIN' || user?.role === 'FINANCE_MANAGER'
  const isArtisan = user?.role === 'ARTISAN'

  const [pendingPOs, setPendingPOs] = useState([])
  const [approvedPOs, setApprovedPOs] = useState([])
  const [attendanceCount, setAttendanceCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadFinance = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (isArtisan) {
        const res = await api.get('/attendance/my', { params: { limit: 20 } }).catch(() => null)
        setAttendanceCount(res?.data?.data?.pagination?.total ?? res?.data?.data?.records?.length ?? 0)
      } else {
        const [reqRes, appRes, attRes] = await Promise.all([
          api.get('/purchase-orders', { params: { status: 'REQUESTED', limit: 20 } }).catch(() => null),
          api.get('/purchase-orders', { params: { status: 'APPROVED', limit: 20 } }).catch(() => null),
          api.get('/attendance', { params: { limit: 1 } }).catch(() => null),
        ])
        setPendingPOs(reqRes?.data?.data?.purchaseOrders || [])
        setApprovedPOs(appRes?.data?.data?.purchaseOrders || [])
        setAttendanceCount(attRes?.data?.data?.pagination?.total ?? 0)
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load financial overview.'))
    } finally {
      setLoading(false)
    }
  }, [isArtisan])

  useEffect(() => {
    loadFinance()
  }, [loadFinance])

  const handleApprovePO = async (po, e) => {
    setError('')
    try {
      await api.patch(`/purchase-orders/${po._id}/approve`)
      setNotice(`Payment authorization approved for ${po.purchaseOrderNumber} (${formatCurrency(po.grandTotal)}).`)
      const rect = e.currentTarget.getBoundingClientRect()
      fireConfetti({
        originX: (rect.left + rect.width / 2) / window.innerWidth,
        originY: (rect.top + rect.height / 2) / window.innerHeight,
      })
      loadFinance()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to approve purchase order.'))
    }
  }

  const pendingTotal = pendingPOs.reduce((s, po) => s + (po.grandTotal || 0), 0)
  const approvedTotal = approvedPOs.reduce((s, po) => s + (po.grandTotal || 0), 0)

  return (
    <section className="kt-page">
      <style>{payCss}</style>

      <PageHeader
        kicker="Workforce & Finance / Payments"
        title="Payments & Treasury"
        subtitle="Cluster disbursement overview, purchase order approvals, and Milestone 9 artisan payout readiness."
        actions={
          <ConfettiTrigger
            onClick={() => setNotice('Cluster treasury snapshot reconciled.')}
          >
            Celebrate Milestone
          </ConfettiTrigger>
        }
      />

      <AlertBanner tone="error" message={error} onClose={() => setError('')} />
      <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />

      {/* Adapted HeroFintechCard + Tilt Credit/Treasury Card */}
      <div className="kt-pay-hero">
        <div className="kt-pay-card-wrap">
          <Tilt glare glareOpacity={0.38} maxTilt={15} scale={1.04} className="kt-metal-card">
            <div className="kt-metal-top">
              <span className="kt-metal-brand">KOTTRAVAI TREASURY</span>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path
                  d="M7.5 8.5a5 5 0 0 1 0 7M11 6a9 9 0 0 1 0 12M14.5 3.5a13 13 0 0 1 0 17"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div className="kt-metal-chip">
              <i />
              <i />
              <i />
            </div>
            <div className="kt-metal-bottom">
              <div>
                <span className="kt-metal-num">•••• •••• •••• 4021</span>
                <span className="kt-metal-holder">{(user?.name || 'CLUSTER LEAD').toUpperCase()}</span>
                <span className="kt-metal-co">{activeWorkspace?.name || 'Kottravai Cluster'}</span>
              </div>
              <div className="kt-metal-net">
                <b />
                <span>INR PAYOUT</span>
              </div>
            </div>
          </Tilt>
        </div>

        <div className="kt-pay-panel">
          <p className="kt-card-title">CLUSTER SETTLEMENT SUMMARY</p>
          <h2 className="kt-pay-h2">Every cluster disbursement, tracked in one ledger.</h2>
          <dl className="kt-pay-stats">
            <div>
              <dt>Pending PO Approvals</dt>
              <dd>{loading ? '—' : formatCurrency(pendingTotal)}</dd>
            </div>
            <div>
              <dt>Approved Procurement</dt>
              <dd>{loading ? '—' : formatCurrency(approvedTotal)}</dd>
            </div>
            <div>
              <dt>Verified Attendance Logs</dt>
              <dd>{loading ? '—' : attendanceCount}</dd>
            </div>
            <div>
              <dt>Artisan Payout Engine</dt>
              <dd style={{ fontSize: '1.1rem' }}>Milestone 9 Next</dd>
            </div>
          </dl>
        </div>
      </div>

      {!isArtisan && (
        <div style={{ marginTop: 22 }}>
          <p className="kt-card-title">Purchase Orders Awaiting Financial Approval ({pendingPOs.length})</p>
          {pendingPOs.length === 0 ? (
            <EmptyState
              title="All purchase orders are settled"
              description="Submitted purchase orders in REQUESTED status appear here for Finance/Admin approval."
            />
          ) : (
            <div className="kt-table-wrap">
              <table className="kt-table">
                <thead>
                  <tr>
                    <th>PO #</th>
                    <th>Supplier</th>
                    <th>Order Date</th>
                    <th>Amount</th>
                    <th>Status</th>
                    {canApprovePO && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {pendingPOs.map((po) => (
                    <tr key={po._id}>
                      <td className="kt-mono">{po.purchaseOrderNumber}</td>
                      <td>{po.supplier?.supplierName || '—'}</td>
                      <td>{formatDate(po.orderDate)}</td>
                      <td className="kt-mono">{formatCurrency(po.grandTotal)}</td>
                      <td>
                        <StatusBadge value={po.status} />
                      </td>
                      {canApprovePO && (
                        <td>
                          <button
                            type="button"
                            className="kt-btn kt-btn-brass kt-btn-sm"
                            onClick={(e) => handleApprovePO(po, e)}
                          >
                            Approve Payment
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

const payCss = `
.kt-pay-hero {
  display: grid;
  grid-template-columns: minmax(280px, 370px) 1fr;
  gap: 24px;
  align-items: center;
  padding: 24px;
  border: 1px solid #e0d9c8;
  border-radius: 20px;
  background: #fbf9f3;
}
.kt-pay-card-wrap {
  display: grid;
  place-items: center;
}
.kt-metal-card {
  width: 100%;
  max-width: 350px;
  aspect-ratio: 1.586;
  padding: 22px;
  border-radius: 18px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  color: #ede7d6;
  background:
    linear-gradient(145deg, rgba(201,163,92,0.18), transparent 45%),
    radial-gradient(120% 130% at 0% 0%, #234739 0%, #10241c 58%, #091510 100%);
  box-shadow:
    inset 0 0 0 1px rgba(237,231,214,0.14),
    0 24px 48px -20px rgba(10, 22, 16, 0.55);
}
.kt-metal-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: #c9a35c;
}
.kt-metal-brand {
  font: 700 0.72rem/1 ui-sans-serif, system-ui, sans-serif;
  letter-spacing: 0.24em;
}
.kt-metal-chip {
  position: relative;
  width: 44px;
  height: 32px;
  border-radius: 6px;
  background: linear-gradient(135deg, #f3e2b4 0%, #c9a35c 45%, #a8853f 100%);
  box-shadow: inset 0 0 0 1px rgba(80,55,10,0.35);
}
.kt-metal-chip i {
  position: absolute;
  display: block;
  background: rgba(90,62,15,0.35);
}
.kt-metal-chip i:nth-child(1) { left: 0; right: 0; top: 34%; height: 1px; }
.kt-metal-chip i:nth-child(2) { left: 0; right: 0; top: 66%; height: 1px; }
.kt-metal-chip i:nth-child(3) { top: 0; bottom: 0; left: 38%; width: 1px; }
.kt-metal-bottom {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
}
.kt-metal-num {
  display: block;
  font: 500 0.85rem/1.2 ui-monospace, SF Mono, Menlo, monospace;
  letter-spacing: 0.12em;
  color: #ede7d6;
}
.kt-metal-holder {
  display: block;
  margin-top: 6px;
  font: 600 0.72rem/1.1 ui-sans-serif, system-ui, sans-serif;
  letter-spacing: 0.1em;
}
.kt-metal-co {
  display: block;
  margin-top: 2px;
  font-size: 0.68rem;
  color: #9aab9f;
}
.kt-metal-net {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font: 600 0.62rem/1 ui-monospace, Menlo, monospace;
  letter-spacing: 0.14em;
  color: #c9a35c;
}
.kt-metal-net b {
  display: block;
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: conic-gradient(from 210deg, #c9a35c, #ede7d6, #5b8c71, #c9a35c);
}
.kt-pay-h2 {
  margin: 0 0 16px;
  font: 400 1.65rem/1.15 "Iowan Old Style", Palatino, Georgia, serif;
  color: #10241c;
}
.kt-pay-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 20px;
  margin: 0;
}
.kt-pay-stats div {
  padding-top: 10px;
  border-top: 1px solid #ebe5d6;
}
.kt-pay-stats dt {
  font-size: 0.78rem;
  color: #5b6b61;
}
.kt-pay-stats dd {
  margin: 4px 0 0;
  font: 400 1.45rem/1.1 "Iowan Old Style", Palatino, Georgia, serif;
  color: #10241c;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 900px) {
  .kt-pay-hero {
    grid-template-columns: 1fr;
  }
}
`
