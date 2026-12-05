import { useOutletContext } from 'react-router-dom'

const MODULE_META = {
  orders: {
    section: 'Operations',
    title: 'Orders',
    summary: 'Customer order intake, fulfillment tracking, and material-requirement checks.',
    endpoint: '/api/orders',
  },
  customers: {
    section: 'Operations',
    title: 'Customers',
    summary: 'B2B buyers, retail partners, order history, and account status management.',
    endpoint: '/api/customers',
  },
  production: {
    section: 'Operations',
    title: 'Production',
    summary: 'Production plans, manufacturing batches, artisan task allocation, and progress logs.',
    endpoint: '/api/production',
  },
  quality: {
    section: 'Operations',
    title: 'Quality Control',
    summary: 'Batch inspection checklists, defect tracking, and quality approval gates.',
    endpoint: 'Upcoming module',
  },
  inventory: {
    section: 'Resources',
    title: 'Inventory',
    summary: 'Cluster raw-material balances, stock reservations, low-stock alerts, and ledgers.',
    endpoint: '/api/inventory',
  },
  procurement: {
    section: 'Resources',
    title: 'Procurement',
    summary: 'Supplier directory, purchase orders, approvals, and goods-received intake.',
    endpoint: '/api/purchase-orders',
  },
  artisans: {
    section: 'Resources',
    title: 'Artisans',
    summary: '100+ rural artisan profiles, skill specializations, cluster assignments, and status.',
    endpoint: '/api/artisans',
  },
  attendance: {
    section: 'Workforce & Finance',
    title: 'Attendance',
    summary:
      'Daily artisan check-in/out, breaks, shift policies, and attendance correction workflows.',
    endpoint: '/api/attendance',
  },
  payments: {
    section: 'Workforce & Finance',
    title: 'Payments',
    summary: 'Piece-rate & output-based artisan payout calculations, approvals, and ledgers.',
    endpoint: 'Upcoming module',
  },
}

export default function ModuleView({ moduleId }) {
  const { activeWorkspace } = useOutletContext() || {}
  const meta = MODULE_META[moduleId] || {
    section: 'Workspace',
    title: moduleId,
    summary: 'Module workspace',
    endpoint: '',
  }

  return (
    <section className="kt-mod">
      <style>{moduleCss}</style>
      <p className="kt-mod-k">
        {meta.section} / {meta.title} · {activeWorkspace?.name || 'Kottravai Cluster'}
      </p>
      <h1>{meta.title}</h1>
      <div className="kt-mod-card">
        <span>MODULE ROADMAP</span>
        <p>{meta.summary}</p>
        {meta.endpoint && <code>API: {meta.endpoint}</code>}
      </div>
    </section>
  )
}

const mono = `ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace`
const serif = `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`

const moduleCss = `
.kt-mod-k {
  margin: 0 0 8px;
  font: 500 0.75rem/1 ${mono};
  color: #5b6b61;
}
.kt-mod h1 {
  margin: 0 0 24px;
  font: 400 2.25rem/1.05 ${serif};
  letter-spacing: -0.025em;
  color: #10241c;
}
.kt-mod-card {
  max-width: 680px;
  padding: 24px;
  border: 1px solid #e0d9c8;
  border-radius: 16px;
  background: #fbf9f3;
}
.kt-mod-card span {
  display: block;
  margin-bottom: 10px;
  font: 500 0.75rem/1 ${mono};
  letter-spacing: 0.04em;
  color: #5b6b61;
}
.kt-mod-card p {
  margin: 0 0 14px;
  color: #10241c;
  line-height: 1.55;
}
.kt-mod-card code {
  display: inline-block;
  padding: 5px 10px;
  border-radius: 7px;
  background: #10241c;
  color: #c9a35c;
  font: 500 0.75rem/1 ${mono};
}
`
