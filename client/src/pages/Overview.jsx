import { useEffect, useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import api from '../api/client.js'
import { AlertBanner, extractErrorMessage } from '../components/ErpUI.jsx'
import { formatUserRole, useAuth } from '../context/AuthContext.jsx'

export default function Overview() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const navigate = useNavigate()
  const isArtisan = user?.role === 'ARTISAN'
  const isQualityInspector = user?.role === 'QUALITY_INSPECTOR'

  const [loading, setLoading] = useState(true)
  const [dashboardError, setDashboardError] = useState('')
  const [needsArtisanProfile, setNeedsArtisanProfile] = useState(false)
  const [metrics, setMetrics] = useState({
    totalOrders: null,
    activeBatches: null,
    totalArtisans: null,
    lowStockItems: null,
    recentOrders: [],
    lowStockList: [],
    productionSummary: null,
    myAssignments: [],
    myAttendance: [],
    pendingCorrections: 0,
    pendingPOs: 0,
    delayedBatches: 0,
    pendingPayments: 0,
  })

  useEffect(() => {
    let cancelled = false

    async function loadOverview() {
      setLoading(true)
      setDashboardError('')
      setNeedsArtisanProfile(false)

      if (isArtisan) {
        try {
          const { data: meRes } = await api.get('/artisans/me')
          if (!meRes?.data?.artisan) {
            if (!cancelled) {
              setNeedsArtisanProfile(true)
              setMetrics(next)
              setLoading(false)
            }
            return
          }
        } catch (err) {
          if (!cancelled) {
            setDashboardError(extractErrorMessage(err, 'Failed to load your artisan profile.'))
            setLoading(false)
          }
          return
        }
      }
      const next = {
        totalOrders: null,
        activeBatches: null,
        totalArtisans: null,
        lowStockItems: null,
        recentOrders: [],
        lowStockList: [],
        productionSummary: null,
        myAssignments: [],
        myAttendance: [],
        pendingCorrections: 0,
        pendingPOs: 0,
        delayedBatches: 0,
        pendingPayments: 0,
      }

      const clusterParam =
        activeWorkspace?.id && activeWorkspace.id !== 'kottravai-default'
          ? activeWorkspace.id
          : undefined

      const calls = []
      const errors = []
      const track = (request, label, apply) => {
        calls.push(
          request
            .then(({ data }) => apply(data?.data || {}))
            .catch((err) => {
              errors.push(`${label}: ${extractErrorMessage(err, 'Request failed.')}`)
            })
        )
      }

      if (isArtisan) {
        track(
          api.get('/production/assignments', { params: { limit: 5 } }),
          'Assignments',
          (payload) => {
            next.myAssignments = payload.assignments || []
            next.activeBatches = payload.pagination?.total ?? next.myAssignments.length
          }
        )
        track(
          api.get('/attendance/my', { params: { limit: 5 } }),
          'Attendance',
          (payload) => {
            next.myAttendance = payload.records || []
          }
        )
        track(
          api.get('/attendance/corrections/my', {
            params: { status: 'PENDING', limit: 1 },
          }),
          'Attendance corrections',
          (payload) => {
            next.pendingCorrections = payload.pagination?.total ?? 0
          }
        )
      } else {
        if (['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'].includes(user?.role)) {
          track(
            api.get('/orders', {
              params: { limit: 5, ...(clusterParam ? { cluster: clusterParam } : {}) },
            }),
            'Orders',
            (payload) => {
              next.totalOrders = payload.pagination?.total ?? payload.orders?.length ?? 0
              next.recentOrders = payload.orders || []
            }
          )
        }

        track(
          api.get('/production/reports/summary', {
            params: clusterParam ? { cluster: clusterParam } : {},
          }),
          'Production summary',
          (summary) => {
            next.productionSummary = summary
            const batches = summary.batchesByStatus || summary.batches || {}
            next.activeBatches =
              (batches.IN_PROGRESS ?? batches.inProgress ?? 0) +
              (batches.PLANNED ?? batches.planned ?? 0) +
              (batches.READY ?? 0)
          }
        )

        if (['SUPER_ADMIN', 'CLUSTER_MANAGER'].includes(user?.role)) {
          track(
            api.get('/artisans', {
              params: { limit: 1, ...(clusterParam ? { cluster: clusterParam } : {}) },
            }),
            'Artisan count',
            (payload) => {
              next.totalArtisans = payload.pagination?.total ?? payload.artisans?.length ?? 0
            }
          )
        }

        if (['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'].includes(user?.role)) {
          track(
            api.get('/purchase-orders', {
              params: {
                status: 'REQUESTED',
                limit: 1,
                ...(clusterParam ? { cluster: clusterParam } : {}),
              },
            }),
            'Purchase orders',
            (payload) => {
              next.pendingPOs = payload.pagination?.total ?? payload.purchaseOrders?.length ?? 0
            }
          )
        }

        if (
          ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'QUALITY_INSPECTOR'].includes(
            user?.role
          )
        ) {
          track(
            api.get('/attendance/corrections', {
              params: {
                status: 'PENDING',
                limit: 1,
                ...(clusterParam ? { cluster: clusterParam } : {}),
              },
            }),
            'Attendance corrections',
            (payload) => {
              next.pendingCorrections = payload.pagination?.total ?? 0
            }
          )
        }

        if (['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'].includes(user?.role)) {
          track(
            api.get('/payments/summary', {
              params: clusterParam ? { cluster: clusterParam } : {},
            }),
            'Payment summary',
            (payload) => {
              next.pendingPayments = payload.pending ?? 0
            }
          )
        }

        if (
          ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER', 'QUALITY_INSPECTOR'].includes(
            user?.role
          )
        ) {
          track(
            api.get('/production/batches', {
              params: { limit: 50, ...(clusterParam ? { cluster: clusterParam } : {}) },
            }),
            'Production batches',
            (payload) => {
              const batches = payload.batches || []
              const nowMs = Date.now()
              next.delayedBatches = batches.filter(
                (batch) =>
                  ['PLANNED', 'READY', 'IN_PROGRESS', 'ON_HOLD'].includes(batch.status) &&
                  batch.scheduledEndDate &&
                  new Date(batch.scheduledEndDate).getTime() < nowMs
              ).length
            }
          )
        }
      }

      track(
        api.get('/inventory/low-stock', {
          params: {
            limit: 5,
            ...(clusterParam ? { cluster: clusterParam } : {}),
          },
        }),
        'Low-stock items',
        (payload) => {
          const items = payload.inventory || payload.items || []
          next.lowStockItems =
            payload.pagination?.total ?? payload.total ?? items.length
          next.lowStockList = items
        }
      )

      await Promise.all(calls)
      if (!cancelled) {
        setMetrics(next)
        setDashboardError([...new Set(errors)].join(' '))
        setLoading(false)
      }
    }

    loadOverview()
    return () => {
      cancelled = true
    }
  }, [activeWorkspace?.id, isArtisan, user?.role])

  const pipelineBars = isArtisan
    ? [
        { label: 'Assignments', primary: Math.min(100, Math.max(16, metrics.myAssignments.length * 18)), secondary: 40 },
        { label: 'Shifts Logged', primary: Math.min(100, Math.max(16, metrics.myAttendance.length * 18)), secondary: 55 },
        { label: 'Stock Alerts', primary: Math.min(100, Math.max(10, metrics.lowStockItems * 15)), secondary: 20 },
        { label: 'Active', primary: metrics.myAttendance[0]?.status === 'CHECKED_IN' ? 92 : 32, secondary: 48 },
      ]
    : [
        { label: 'Orders', primary: Math.min(100, Math.max(12, (metrics.totalOrders || 0) * 12)), secondary: 28 },
        { label: 'Batches', primary: Math.min(100, Math.max(12, (metrics.activeBatches || 0) * 14)), secondary: 42 },
        { label: 'Artisans', primary: Math.min(100, Math.max(16, (metrics.totalArtisans || 0) * 8)), secondary: 55 },
        { label: 'Stock Alerts', primary: Math.min(100, Math.max(10, (metrics.lowStockItems || 0) * 15)), secondary: 20 },
      ]

  const latestShift = metrics.myAttendance[0]

  return (
    <div className="kt-ov">
      <style>{overviewCss}</style>

      <header className="kt-ov-head">
        <div>
          <p className="kt-ov-k">
            Workspace / Overview · {activeWorkspace?.name || 'Kottravai Cluster'}
          </p>
          <h1>Welcome back, {user?.name || 'Admin User'}</h1>
        </div>
        <button
          type="button"
          className="kt-ov-btn"
          onClick={() =>
            navigate(isArtisan ? '/attendance' : isQualityInspector ? '/quality-control' : '/orders')
          }
        >
          {isArtisan
            ? needsArtisanProfile
              ? 'Complete Artisan Profile'
              : 'Open Shift Attendance'
            : isQualityInspector
              ? 'Review Quality Queue'
              : `Review Orders · ${metrics.totalOrders ?? '—'}`}
        </button>
      </header>

      {needsArtisanProfile && (
        <AlertBanner
          tone="info"
          message="Welcome! Complete your Artisan profile in Attendance & Shifts to link your cluster and unlock check-ins and assignments."
        />
      )}

      {dashboardError && (
        <AlertBanner tone="error" message={`Some dashboard data could not be loaded. ${dashboardError}`} />
      )}

      <section className="kt-ov-kpis" aria-label="Cluster snapshot">
        {isArtisan ? (
          <>
            <article className="kt-ov-stat">
              <span>TODAY&apos;S SHIFT · இன்றைய வருகை</span>
              <b>{loading ? '—' : latestShift?.status?.replaceAll('_', ' ') || 'NOT STARTED'}</b>
              <small>{latestShift?.attendanceDate || 'Check in from Attendance'}</small>
            </article>
            <article className="kt-ov-stat">
              <span>MY ASSIGNMENTS · என் வேலை</span>
              <b>{loading ? '—' : metrics.activeBatches ?? '—'}</b>
              <small>Production batch allocations</small>
            </article>
            <article className="kt-ov-stat">
              <span>RECENT SHIFTS · வருகை பதிவு</span>
              <b>{loading ? '—' : metrics.myAttendance.length}</b>
              <small>Attendance logs recorded</small>
            </article>
            <article className="kt-ov-stat">
              <span>LOW STOCK ALERTS · குறைந்த பொருள்</span>
              <b>{loading ? '—' : metrics.lowStockItems ?? '—'}</b>
              <small>Cluster materials below reorder</small>
            </article>
            <article className="kt-ov-stat">
              <span>CORRECTIONS · திருத்தங்கள்</span>
              <b>{loading ? '—' : metrics.pendingCorrections}</b>
              <small>Attendance correction requests</small>
            </article>
          </>
        ) : (
          <>
            <article className="kt-ov-stat">
              <span>ACTIVE ORDERS</span>
              <b>{loading ? '—' : metrics.totalOrders ?? '—'}</b>
              <small>Customer fulfillment queue</small>
            </article>
            <article className="kt-ov-stat">
              <span>PRODUCTION BATCHES</span>
              <b>{loading ? '—' : metrics.activeBatches ?? '—'}</b>
              <small>Planned, ready &amp; in-progress runs</small>
            </article>
            <article className="kt-ov-stat">
              <span>ARTISAN WORKFORCE</span>
              <b>{loading ? '—' : metrics.totalArtisans ?? '—'}</b>
              <small>Registered cluster makers</small>
            </article>
            <article className="kt-ov-stat">
              <span>LOW STOCK ALERTS</span>
              <b>{loading ? '—' : metrics.lowStockItems ?? '—'}</b>
              <small>Raw materials below reorder</small>
            </article>
            <article className="kt-ov-stat">
              <span>PENDING APPROVALS</span>
              <b>
                {loading
                  ? '—'
                  : metrics.pendingPOs + metrics.pendingCorrections + metrics.pendingPayments}
              </b>
              <small>POs, corrections &amp; payments</small>
            </article>
          </>
        )}
      </section>

      <section className="kt-ov-grid">
        <div className="kt-ov-card kt-ov-maincard">
          <span>CLUSTER OPERATIONS PULSE</span>
          <b className="kt-ov-hero-num">
            {loading
              ? 'Loading…'
              : isArtisan
                ? `${metrics.activeBatches ?? '—'} assignments`
                : `${metrics.totalArtisans ?? '—'} artisans`}
            <small> · {formatUserRole(user?.role)}</small>
          </b>
          <em>
            Signed in as {user?.email} (
            {user?.authProvider === 'google' || user?.authProvider === 'both'
              ? 'Google verified'
              : 'Cluster credentials'}
            )
          </em>

          <div className="kt-ov-bars" aria-label="Cluster operational load">
            {pipelineBars.map((b) => (
              <div key={b.label}>
                <i style={{ height: `${b.primary}%` }} />
                <i style={{ height: `${b.secondary}%` }} data-brass="" />
                <span>{b.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="kt-ov-card">
          <span>{isArtisan ? 'MY RECENT ASSIGNMENTS' : 'ATTENTION QUEUE'}</span>
          {isArtisan ? (
            metrics.myAssignments.length > 0 ? (
              <ul>
                {metrics.myAssignments.map((a) => (
                  <li key={a._id}>
                    <div>
                      <b>{a.productionBatch?.batchNumber || 'Batch'}</b>
                      <small>Assigned qty: {a.assignedQuantity}</small>
                    </div>
                    <div>
                      <b>{a.status}</b>
                      <small>Good: {a.goodQuantity ?? 0}</small>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="kt-ov-empty">
                <b>Artisan workspace ready</b>
                <p>
                  Track your daily check-in/out and breaks in Attendance, or view your
                  assigned production batches in Production.
                </p>
              </div>
            )
          ) : (() => {
            const alerts = []
            const qcPending = metrics.productionSummary?.batchesByStatus?.QC_PENDING ?? 0
            if (!loading && metrics.delayedBatches > 0)
              alerts.push({ key: 'delayed', label: 'Delayed production batches past due date', count: metrics.delayedBatches, path: '/production', badge: 'DELAYED' })
            if (!loading && qcPending > 0)
              alerts.push({ key: 'qc', label: 'Batches awaiting QC inspection', count: qcPending, path: '/quality-control', badge: 'QC QUEUE' })
            if (!loading && metrics.pendingPOs > 0)
              alerts.push({ key: 'po', label: 'Purchase Orders awaiting approval', count: metrics.pendingPOs, path: '/procurement', badge: 'APPROVAL' })
            if (!loading && metrics.pendingPayments > 0)
              alerts.push({ key: 'pay', label: 'Artisan payments pending approval', count: metrics.pendingPayments, path: '/payments', badge: 'PAYMENTS' })
            if (!loading && metrics.pendingCorrections > 0)
              alerts.push({ key: 'corr', label: 'Attendance corrections pending review', count: metrics.pendingCorrections, path: '/attendance', badge: 'REVIEW' })
            if (!loading && metrics.lowStockItems > 0)
              alerts.push({ key: 'stock', label: 'Raw materials below reorder level', count: metrics.lowStockItems, path: '/inventory', badge: 'LOW STOCK' })
            if (!loading && metrics.recentOrders.some(o => o.status === 'PENDING'))
              alerts.push({ key: 'orders', label: 'Orders awaiting confirmation', count: metrics.recentOrders.filter(o => o.status === 'PENDING').length, path: '/orders', badge: 'PENDING' })

            return alerts.length > 0 ? (
              <ul>
                {alerts.map((a) => (
                  <li key={a.key} className="kt-ov-alert-row" onClick={() => navigate(a.path)} style={{ cursor: 'pointer' }}>
                    <div>
                      <b>{a.label}</b>
                      <small>Click to review</small>
                    </div>
                    <div>
                      <b className="kt-ov-alert-count">{a.count}</b>
                      <small className="kt-ov-alert-badge">{a.badge}</small>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="kt-ov-empty">
                <b>All clear</b>
                <p>No pending approvals, low stock alerts, or corrections requiring attention.</p>
              </div>
            )
          })()}
        </div>
      </section>
    </div>
  )
}

const sans = `ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif`
const mono = `ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace`
const serif = `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`

const overviewCss = `
.kt-ov-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 20px;
  margin: 0 0 24px;
}
.kt-ov-k {
  margin: 0 0 8px;
  font: 500 0.75rem/1 ${mono};
  color: #5b6b61;
}
.kt-ov h1 {
  margin: 0;
  font: 400 2.25rem/1.05 ${serif};
  letter-spacing: -0.025em;
  color: #10241c;
}
.kt-ov-btn {
  margin: 0;
  padding: 11px 16px;
  border: 0;
  border-radius: 10px;
  background: #10241c;
  color: #ede7d6;
  font: 600 0.8125rem/1 ${sans};
  cursor: pointer;
  white-space: nowrap;
}
.kt-ov-btn:hover {
  background: #163026;
}
.kt-ov-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin: 0 0 18px;
}
.kt-ov-stat {
  padding: 18px 20px;
  border: 1px solid #e0d9c8;
  border-radius: 16px;
  background: #fbf9f3;
}
.kt-ov-stat span {
  display: block;
  font: 500 0.7rem/1 ${mono};
  letter-spacing: 0.06em;
  color: #5b6b61;
}
.kt-ov-stat b {
  display: block;
  margin: 10px 0 6px;
  font: 400 1.85rem/1.05 ${serif};
  font-variant-numeric: tabular-nums;
  color: #10241c;
}
.kt-ov-stat small {
  display: block;
  font-size: 0.75rem;
  color: #5b6b61;
}
.kt-ov-grid {
  display: grid;
  grid-template-columns: 1.3fr 1fr;
  gap: 16px;
}
.kt-ov-card {
  margin: 0;
  padding: 20px;
  border: 1px solid #e0d9c8;
  border-radius: 16px;
  background: #fbf9f3;
}
.kt-ov-card > span {
  display: block;
  margin: 0 0 10px;
  font: 500 0.75rem/1 ${mono};
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #5b6b61;
}
.kt-ov-hero-num {
  display: block;
  font: 400 2.35rem/1.05 ${serif};
  letter-spacing: -0.025em;
  font-variant-numeric: tabular-nums;
}
.kt-ov-hero-num small {
  font-size: 0.48em;
  color: #7a877e;
}
.kt-ov-maincard em {
  display: block;
  margin: 8px 0 20px;
  font: 500 0.8125rem/1.3 ${mono};
  font-style: normal;
  color: #2f7a4b;
}
.kt-ov-bars {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 14px;
  height: 150px;
  padding: 0 0 22px;
  border-bottom: 1px solid #e0d9c8;
}
.kt-ov-bars div {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 6px;
}
.kt-ov-bars i {
  display: block;
  width: 16px;
  border-radius: 4px 4px 0 0;
  background: #10241c;
}
.kt-ov-bars i[data-brass] {
  background: #c9a35c;
}
.kt-ov-bars span {
  position: absolute;
  bottom: -20px;
  font: 400 0.6875rem/1 ${mono};
  color: #5b6b61;
  white-space: nowrap;
}
.kt-ov-card ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.kt-ov-card li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid #ebe5d6;
}
.kt-ov-card li:first-child {
  border-top: 0;
}
.kt-ov-card li div {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.kt-ov-card li div:last-child {
  text-align: right;
  flex: none;
}
.kt-ov-card li b {
  font: 600 0.875rem/1.2 ${sans};
  font-variant-numeric: tabular-nums;
}
.kt-ov-card li small {
  font: 400 0.75rem/1.2 ${sans};
  color: #5b6b61;
}
.kt-ov-empty {
  padding: 18px 0 6px;
}
.kt-ov-empty b {
  display: block;
  margin-bottom: 6px;
  font-size: 0.95rem;
}
.kt-ov-empty p {
  margin: 0;
  color: #5b6b61;
  line-height: 1.5;
}
.kt-ov-alert-row:hover {
  background: #f5f0e8;
  border-radius: 8px;
  margin: 0 -8px;
  padding-left: 8px;
  padding-right: 8px;
}
.kt-ov-alert-count {
  color: #B4232F !important;
}
.kt-ov-alert-badge {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 6px;
  background: #fef2f2;
  color: #B4232F !important;
  font-size: 0.65rem !important;
  font-weight: 700;
  letter-spacing: 0.04em;
}
@media (max-width: 1080px) {
  .kt-ov-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 860px) {
  .kt-ov-head {
    flex-direction: column;
    align-items: flex-start;
  }
  .kt-ov h1 {
    font-size: 1.75rem;
  }
  .kt-ov-grid {
    grid-template-columns: 1fr;
  }
  .kt-ov-hero-num {
    font-size: 1.9rem;
  }
}
`
