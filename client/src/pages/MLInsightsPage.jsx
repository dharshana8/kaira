import { useEffect, useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import api from '../api/client.js'

function errorMessage(error) {
  return error?.response?.data?.message || error?.message || 'Could not load ML insights.'
}

function formatAmount(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0)
}

function formatQuantity(value, unit = '') {
  if (value === null || value === undefined) return 'Not available'
  return `${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ''}`
}

function Panel({ title, method, children, className = '' }) {
  return (
    <section className={`kt-ml-panel ${className}`}>
      <header className="kt-ml-panel-head">
        <h2>{title}</h2>
        {method && <p>{method}</p>}
      </header>
      {children}
    </section>
  )
}

function EmptyState({ children, warning = false }) {
  return (
    <p className={`kt-ml-empty${warning ? ' kt-ml-warning' : ''}`} role={warning ? 'status' : undefined}>
      {children}
    </p>
  )
}

function SalesBars({ history, forecast }) {
  const values = [
    ...history.map((point) => ({ ...point, estimated: false })),
    ...forecast.map((point) => ({ month: point.month, amount: point.amount, estimated: true })),
  ]
  const maximum = Math.max(1, ...values.map((point) => point.amount))

  if (values.length === 0) return <EmptyState>No completed sales history is available.</EmptyState>

  return (
    <div className="kt-ml-chart" aria-label="Monthly actual sales and estimates">
      {values.map((point) => (
        <div className="kt-ml-chart-column" key={`${point.month}-${point.estimated ? 'estimate' : 'actual'}`}>
          <strong>{formatAmount(point.amount)}</strong>
          <div className="kt-ml-chart-track">
            <span
              className={point.estimated ? 'kt-ml-chart-estimate' : 'kt-ml-chart-actual'}
              style={{ height: `${Math.max(4, (point.amount / maximum) * 100)}%` }}
            />
          </div>
          <span>{point.month}</span>
          <small>{point.estimated ? 'Estimate' : 'Actual'}</small>
        </div>
      ))}
    </div>
  )
}

export default function MLInsightsPage() {
  const { activeWorkspace } = useOutletContext() || {}
  const [horizonDays, setHorizonDays] = useState(30)
  const [insights, setInsights] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const clusterId =
    activeWorkspace?.id && activeWorkspace.id !== 'kottravai-default'
      ? activeWorkspace.id
      : undefined
  const params = useMemo(
    () => ({
      horizonDays,
      ...(clusterId ? { cluster: clusterId } : {}),
    }),
    [clusterId, horizonDays]
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    api.get('/ml-insights', { params, timeout: 60000 })
      .then(({ data }) => {
        if (!cancelled) setInsights(data?.data || null)
      })
      .catch((requestError) => {
        if (!cancelled) {
          setInsights(null)
          setError(errorMessage(requestError))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [params, refreshKey])

  const inventoryWarnings = (insights?.inventoryPrediction?.items || [])
    .filter((item) => ['LOW_STOCK_NOW', 'LIKELY_STOCKOUT', 'LIKELY_LOW_STOCK'].includes(item.status))
  const priorities = insights?.productionPlan?.priorities || []

  return (
    <div className="kt-page kt-ml-page">
      <style>{mlInsightsCss}</style>
      <header className="kt-page-head">
        <div>
          <p className="kt-kicker">M12 · EXPLAINABLE BASELINES</p>
          <h1 className="kt-title">ML Insights</h1>
          <p className="kt-subtitle">
            Estimates use scoped KAIRA orders, stock movements and production records.
          </p>
        </div>
        <div className="kt-ml-actions">
          <label>
            Forecast period
            <select
              value={horizonDays}
              onChange={(event) => setHorizonDays(Number(event.target.value))}
              disabled={loading}
            >
              <option value={30}>30 days</option>
              <option value={60}>60 days</option>
              <option value={90}>90 days</option>
            </select>
          </label>
          <button
            className="kt-btn kt-btn-secondary"
            type="button"
            onClick={() => setRefreshKey((value) => value + 1)}
            disabled={loading}
          >
            Refresh
          </button>
        </div>
      </header>

      <p className="kt-ml-disclaimer">
        Forecasts are explainable baseline estimates, not guaranteed outcomes. Production suggestions are advisory and never change ERP records.
        {insights?.scope && ` Data scope: ${insights.scope.clusterCount} cluster${insights.scope.clusterCount === 1 ? '' : 's'}.`}
      </p>

      {loading && <div className="kt-ml-state" role="status">Analyzing available history…</div>}
      {!loading && error && (
        <div className="kt-ml-state kt-ml-error" role="alert">
          <strong>ML insights could not be loaded.</strong>
          <span>{error}</span>
          <span>Check that the FastAPI service is running, then retry.</span>
        </div>
      )}
      {!loading && !error && !insights && (
        <div className="kt-ml-state">No ML insight response was returned.</div>
      )}

      {!loading && !error && insights && (
        <>
          <div className="kt-ml-summary">
            <article>
              <span>Products forecastable</span>
              <strong>
                {insights.demandForecast
                  ? insights.demandForecast.products.filter((item) => item.sufficientData).length
                  : 'Restricted'}
              </strong>
            </article>
            <article>
              <span>Sales history</span>
              <strong>
                {insights.salesForecast
                  ? insights.salesForecast.sufficientData ? 'Ready' : 'Insufficient'
                  : 'Restricted'}
              </strong>
            </article>
            <article>
              <span>Inventory warnings</span>
              <strong>{inventoryWarnings.length}</strong>
            </article>
            <article>
              <span>Production priorities</span>
              <strong>{priorities.length}</strong>
            </article>
          </div>

          <div className="kt-ml-grid">
            <Panel
              title="Demand forecast"
              method={insights.demandForecast?.method}
            >
              {!insights.demandForecast ? (
                <EmptyState>Product demand forecasts are not available for this role.</EmptyState>
              ) : !insights.demandForecast.sufficientData ? (
                <EmptyState warning>{insights.demandForecast.message}</EmptyState>
              ) : (
                <>
                  <p className="kt-ml-period">
                    Estimated period: {insights.demandForecast.forecastPeriod.from} to {insights.demandForecast.forecastPeriod.through}
                  </p>
                  <div className="kt-ml-table-wrap">
                    <table className="kt-ml-table">
                      <thead>
                        <tr><th>Product</th><th>Observed months</th><th>Estimated demand</th></tr>
                      </thead>
                      <tbody>
                        {insights.demandForecast.products.map((product) => (
                          <tr key={product.productId}>
                            <td>
                              <strong>{product.productName}</strong>
                              {!product.sufficientData && <small>{product.reason}</small>}
                            </td>
                            <td>{product.actualMonths}</td>
                            <td>
                              {product.sufficientData
                                ? product.forecast.map((point) => (
                                    <span className="kt-ml-forecast-value" key={point.month}>
                                      {point.month}: {formatQuantity(point.quantity, product.unit)}
                                    </span>
                                  ))
                                : 'Insufficient history'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </Panel>

            <Panel
              title="Sales forecast"
              method={insights.salesForecast?.method}
            >
              {!insights.salesForecast ? (
                <EmptyState>Sales estimates are not available for this role.</EmptyState>
              ) : !insights.salesForecast.sufficientData ? (
                <EmptyState warning>{insights.salesForecast.message}</EmptyState>
              ) : (
                <>
                  <p className="kt-ml-period">
                    Actual completed sales and estimates · {insights.salesForecast.forecastPeriod.from} to {insights.salesForecast.forecastPeriod.through}
                  </p>
                  <SalesBars
                    history={insights.salesForecast.history}
                    forecast={insights.salesForecast.forecast}
                  />
                </>
              )}
            </Panel>

            <Panel
              title="Inventory prediction"
              method={insights.inventoryPrediction.method}
              className="kt-ml-wide"
            >
              {insights.inventoryPrediction.items.length === 0 ? (
                <EmptyState>No inventory records are available in this scope.</EmptyState>
              ) : (
                <div className="kt-ml-table-wrap">
                  <table className="kt-ml-table">
                    <thead>
                      <tr>
                        <th>Material</th>
                        <th>Available</th>
                        <th>Outlook</th>
                        <th>Days to reorder</th>
                        <th>Suggested restock</th>
                      </tr>
                    </thead>
                    <tbody>
                      {insights.inventoryPrediction.items.map((item) => (
                        <tr key={item.materialId}>
                          <td><strong>{item.materialName}</strong><small>{item.reason}</small></td>
                          <td>{formatQuantity(item.projectedAvailableQuantity, item.unit)} projected</td>
                          <td>
                            <span className={`kt-ml-badge kt-ml-${item.status.toLowerCase().replaceAll('_', '-')}`}>
                              {item.status.replaceAll('_', ' ')}
                            </span>
                          </td>
                          <td>{item.daysUntilReorder === null ? 'Insufficient history' : `${item.daysUntilReorder} days`}</td>
                          <td>{item.suggestedRestockQuantity === null
                            ? 'Not estimated'
                            : formatQuantity(item.suggestedRestockQuantity, item.unit)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel
              title="Production priorities"
              method={insights.productionPlan.method}
              className="kt-ml-wide"
            >
              {!insights.productionPlan.dataAvailable ? (
                <EmptyState>{insights.productionPlan.message}</EmptyState>
              ) : (
                <div className="kt-ml-table-wrap">
                  <table className="kt-ml-table">
                    <thead>
                      <tr><th>Rank</th><th>Order / product</th><th>Priority</th><th>Due</th><th>Remaining</th><th>Why</th></tr>
                    </thead>
                    <tbody>
                      {insights.productionPlan.priorities.map((item) => (
                        <tr key={item.itemId}>
                          <td>{item.rank}</td>
                          <td><strong>{item.orderNumber}</strong><small>{item.productName}</small></td>
                          <td>{item.priority}</td>
                          <td>{item.dueDate || 'No due date'}</td>
                          <td>{item.remainingQuantity.toLocaleString('en-IN')}</td>
                          <td>{item.reasons.join(' · ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {insights.productionPlan.workloadSuggestions.length > 0 && (
                <div className="kt-ml-workload">
                  <h3>Suggested workload allocation</h3>
                  <p>{insights.productionPlan.workloadNote}</p>
                  <ul>
                    {insights.productionPlan.workloadSuggestions.map((item) => (
                      <li key={item.itemId}>
                        <strong>{item.orderNumber} · {item.productName}</strong>
                        <span>
                          {formatQuantity(item.unassignedQuantity)} unassigned → {item.suggestedArtisanName}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Panel>
          </div>
          <p className="kt-ml-generated">
            Generated {new Date(insights.generatedAt).toLocaleString()}
          </p>
        </>
      )}
    </div>
  )
}

const mlInsightsCss = `
.kt-ml-page{max-width:1400px;margin:0 auto;padding:26px 34px 40px}
.kt-ml-actions{display:flex;align-items:flex-end;gap:10px}
.kt-ml-actions label{display:grid;gap:5px;color:var(--kt-muted);font-size:.72rem;font-weight:700}
.kt-ml-actions select{height:40px;padding:0 10px;border:1px solid var(--kt-border);border-radius:9px;background:var(--kt-card);color:var(--kt-ink);font:inherit}
.kt-ml-disclaimer{margin:0 0 16px;padding:11px 14px;border:1px solid var(--kt-border);border-radius:10px;background:#f8f3e7;color:var(--kt-muted);font-size:.78rem;line-height:1.5}
.kt-ml-state{display:flex;flex-direction:column;gap:6px;margin:18px 0;padding:20px;border:1px solid var(--kt-border);border-radius:14px;background:var(--kt-card);color:var(--kt-muted)}
.kt-ml-error{border-color:#e7bbb2;color:#8f3329}
.kt-ml-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:14px}
.kt-ml-summary article{display:grid;gap:8px;padding:15px;border:1px solid var(--kt-border);border-radius:13px;background:var(--kt-card)}
.kt-ml-summary span{color:var(--kt-muted);font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.04em}
.kt-ml-summary strong{font:500 1.3rem var(--kt-serif)}
.kt-ml-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.kt-ml-panel{min-width:0;overflow:hidden;border:1px solid var(--kt-border);border-radius:15px;background:var(--kt-card)}
.kt-ml-wide{grid-column:1/-1}
.kt-ml-panel-head{padding:15px 17px 11px;border-bottom:1px solid var(--kt-border-soft)}
.kt-ml-panel-head h2{margin:0;font:500 1.12rem var(--kt-serif)}
.kt-ml-panel-head p{margin:5px 0 0;color:var(--kt-muted);font-size:.72rem;line-height:1.45}
.kt-ml-empty{margin:0;padding:18px;color:var(--kt-muted);font-size:.82rem}
.kt-ml-warning{color:#805b16}
.kt-ml-period{margin:12px 16px;color:var(--kt-muted);font-size:.76rem}
.kt-ml-table-wrap{width:100%;overflow:auto}
.kt-ml-table{width:100%;border-collapse:collapse;font-size:.78rem;text-align:left}
.kt-ml-table th,.kt-ml-table td{padding:10px 12px;border-bottom:1px solid var(--kt-border-soft);vertical-align:top}
.kt-ml-table th{color:var(--kt-muted);font-size:.67rem;text-transform:uppercase;letter-spacing:.04em;white-space:nowrap}
.kt-ml-table td strong,.kt-ml-table td small{display:block}
.kt-ml-table td small{max-width:310px;margin-top:4px;color:var(--kt-muted);font-size:.7rem;line-height:1.4}
.kt-ml-forecast-value{display:block;white-space:nowrap}
.kt-ml-chart{display:flex;align-items:flex-end;gap:8px;min-height:200px;margin:0 12px 16px;padding:10px 4px 0;overflow:auto}
.kt-ml-chart-column{display:flex;flex:1;min-width:65px;height:176px;flex-direction:column;align-items:center;justify-content:flex-end;gap:5px;text-align:center}
.kt-ml-chart-column strong{font-size:.61rem;font-weight:600;white-space:nowrap}
.kt-ml-chart-track{display:flex;align-items:flex-end;justify-content:center;width:34px;height:108px;border-bottom:1px solid var(--kt-border)}
.kt-ml-chart-track span{display:block;width:100%;min-height:4px;border-radius:5px 5px 0 0}
.kt-ml-chart-actual{background:#668b6f}
.kt-ml-chart-estimate{background:var(--kt-brass)}
.kt-ml-chart-column>span{font-size:.66rem}
.kt-ml-chart-column small{color:var(--kt-muted);font-size:.58rem}
.kt-ml-badge{display:inline-block;padding:4px 7px;border-radius:12px;background:#eee;color:#555;font-size:.64rem;font-weight:700;white-space:nowrap}
.kt-ml-low-stock-now,.kt-ml-likely-stockout{background:#f8dfda;color:#96392e}
.kt-ml-likely-low-stock{background:#f7ecd0;color:#7a5815}
.kt-ml-insufficient-history{background:#ece8dd;color:#625b4b}
.kt-ml-stocked{background:#e5efe5;color:#315d3b}
.kt-ml-workload{padding:14px 16px 16px;border-top:1px solid var(--kt-border-soft)}
.kt-ml-workload h3{margin:0;font-size:.86rem}
.kt-ml-workload p{margin:5px 0 10px;color:var(--kt-muted);font-size:.72rem}
.kt-ml-workload ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:9px;margin:0;padding:0;list-style:none}
.kt-ml-workload li{display:flex;flex-direction:column;gap:4px;padding:10px;border-radius:9px;background:#f4f0e5;font-size:.75rem}
.kt-ml-workload li span{color:var(--kt-muted)}
.kt-ml-generated{margin:12px 0 0;color:var(--kt-muted);font-size:.68rem;text-align:right}
@media(max-width:760px){.kt-ml-page{padding:18px 14px 28px}.kt-ml-grid{grid-template-columns:1fr}.kt-ml-wide{grid-column:auto}.kt-ml-actions{width:100%;justify-content:space-between}.kt-ml-table{min-width:650px}}
`
