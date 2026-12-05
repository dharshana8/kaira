import { useEffect, useState } from 'react'
import api from '../api/client.js'
import {
  AlertBanner,
  EmptyState,
  PageHeader,
  StatusBadge,
  formatDate,
} from '../components/ErpUI.jsx'

export default function QualityControlPage() {
  const [plans, setPlans] = useState([])
  const [batches, setBatches] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.get('/production/plans', { params: { status: 'QC_PENDING', limit: 20 } }).catch(() => null),
      api.get('/production/batches', { params: { status: 'QC_PENDING', limit: 20 } }).catch(() => null),
    ]).then(([pRes, bRes]) => {
      if (cancelled) return
      setPlans(pRes?.data?.data?.plans || [])
      setBatches(bRes?.data?.data?.batches || [])
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <section className="kt-page">
      <PageHeader
        kicker="Operations / Quality Control"
        title="Quality Control"
        subtitle="Batches and production plans awaiting Milestone 10 quality inspection gates."
      />

      <AlertBanner
        tone="info"
        message="Milestone 10 QC approval (QC_APPROVED / REWORK_REQUIRED) is scheduled next on the backend. Below is the live queue of items currently in QC_PENDING."
      />

      <div className="kt-stat-strip">
        <div className="kt-stat-box">
          <span>PLANS AWAITING QC</span>
          <b>{loading ? '—' : plans.length}</b>
          <small>Production plans in QC_PENDING</small>
        </div>
        <div className="kt-stat-box">
          <span>BATCHES AWAITING QC</span>
          <b>{loading ? '—' : batches.length}</b>
          <small>Completed batches queued for inspection</small>
        </div>
      </div>

      {loading ? (
        <div className="kt-card">Loading QC queue…</div>
      ) : batches.length === 0 ? (
        <EmptyState
          title="No batches pending QC"
          description="When production batches finish and transition to QC_PENDING, they appear here."
        />
      ) : (
        <div className="kt-table-wrap">
          <table className="kt-table">
            <thead>
              <tr>
                <th>Batch #</th>
                <th>Product</th>
                <th>Good / Rejected</th>
                <th>Completed Window</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b._id}>
                  <td className="kt-mono">{b.batchNumber}</td>
                  <td>{b.product?.productName || 'Product'}</td>
                  <td className="kt-mono">
                    {b.goodQuantity ?? 0} good · {b.rejectedQuantity ?? 0} rejected
                  </td>
                  <td>{formatDate(b.scheduledEndDate)}</td>
                  <td>
                    <StatusBadge value={b.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
