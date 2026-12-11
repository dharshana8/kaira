import { useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import api from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'

function messageFromError(error) {
  return error?.response?.data?.message || error?.message || 'Copilot request failed. Please try again.'
}

function formatAmount(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(value) || 0)
}

function countText(values = {}) {
  const entries = Object.entries(values)
  return entries.length
    ? entries.map(([label, count]) => `${label.replaceAll('_', ' ')}: ${count}`    ).join(' | ')
    : 'No records'
}

function MetricCard({ label, value, detail }) {
  return (
    <article className="kt-copilot-metric">
      <p>{label}</p>
      <strong>{value}</strong>
      {detail && <span>{detail}</span>}
    </article>
  )
}

export default function CopilotPage() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const [insights, setInsights] = useState(null)
  const [messages, setMessages] = useState([])
  const [question, setQuestion] = useState('')
  const [loadingInsights, setLoadingInsights] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const endOfMessages = useRef(null)
  const isArtisan = user?.role === 'ARTISAN'
  const canViewBusiness = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'FINANCE_MANAGER'].includes(user?.role)
  const canViewQuality = ['SUPER_ADMIN', 'CLUSTER_MANAGER', 'QUALITY_INSPECTOR'].includes(user?.role)
  const quickPrompts = [
    'What needs attention in inventory?',
    'Summarize production progress and delays.',
    ...(canViewBusiness ? ['How are orders and sales doing?'] : []),
    ...(canViewQuality ? ['Summarize quality issues and rework.'] : []),
    ...(canViewBusiness || isArtisan ? [
      isArtisan ? 'Summarize my payroll status.' : 'Give me a payroll status summary.',
    ] : []),
  ]
  const clusterId =
    activeWorkspace?.id && activeWorkspace.id !== 'kottravai-default'
      ? activeWorkspace.id
      : undefined
  const clusterParams = useMemo(
    () => (clusterId ? { cluster: clusterId } : {}),
    [clusterId]
  )

  useEffect(() => {
    let cancelled = false
    setLoadingInsights(true)
    setError('')
    api.get('/copilot/insights', { params: clusterParams })
      .then(({ data }) => {
        if (!cancelled) setInsights(data?.data || null)
      })
      .catch((requestError) => {
        if (!cancelled) setError(messageFromError(requestError))
      })
      .finally(() => {
        if (!cancelled) setLoadingInsights(false)
      })
    return () => {
      cancelled = true
    }
  }, [clusterParams])

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages, sending])

  async function sendMessage(rawQuestion) {
    const text = rawQuestion.trim()
    if (!text || sending) return
    const currentHistory = messages.slice(-8).map(({ role, content }) => ({ role, content }))
    setMessages((current) => [...current, { role: 'user', content: text }])
    setQuestion('')
    setError('')
    setSending(true)
    try {
      const { data } = await api.post(
        '/copilot/chat',
        { question: text, history: currentHistory, ...clusterParams },
        { timeout: 25000 }
      )
      setInsights(data?.data?.insights || insights)
      setMessages((current) => [
        ...current,
        { role: 'assistant', content: data?.data?.answer || 'No answer was returned.' },
      ])
    } catch (requestError) {
      setError(messageFromError(requestError))
    } finally {
      setSending(false)
    }
  }

  const cards = insights
    ? [
        insights.orders && {
          label: 'Orders',
          value: insights.orders.total,
          detail: countText(insights.orders.byStatus),
        },
        insights.orders?.completedSales && {
          label: 'Completed sales',
          value: formatAmount(insights.orders.completedSales.amount),
          detail: `${insights.orders.completedSales.orders} completed orders`,
        },
        insights.customers && {
          label: 'Customers',
          value: insights.customers.unique,
          detail: `${insights.customers.returning} returning customers`,
        },
        {
          label: 'Low-stock materials',
          value: insights.inventory.lowStockCount,
          detail: 'At or below their reorder level',
        },
        {
          label: 'Production',
          value: insights.production.goodQuantity,
          detail: [
            `${insights.production.rejectedQuantity} rejected`,
            insights.production.delayedBatches !== null &&
              `${insights.production.delayedBatches} delayed batches`,
          ].filter(Boolean).join(' | '),
        },
        insights.payroll && {
          label: isArtisan ? 'My payroll' : 'Payroll',
          value: formatAmount(insights.payroll.totalNetAmount),
          detail: countText(
            Object.fromEntries(
              Object.entries(insights.payroll.byStatus).map(([status, value]) => [
                status,
                `${value.count} (${formatAmount(value.netAmount)})`,
              ])
            )
          ),
        },
        insights.quality && {
          label: 'Quality inspections',
          value: Object.values(insights.quality.byDecision).reduce((sum, count) => sum + count, 0),
          detail: `${insights.quality.reworkRequired} units requiring rework`,
        },
      ].filter(Boolean)
    : []

  return (
    <div className="kt-page kt-copilot">
      <style>{copilotCss}</style>
      <header className="kt-page-head">
        <div>
          <p className="kt-kicker">AI-POWERED OPERATIONS</p>
          <h1 className="kt-title">AI Copilot</h1>
          <p className="kt-subtitle">
            Ask about the business using current records available to your role.
          </p>
        </div>
        <button
          className="kt-btn kt-btn-secondary"
          type="button"
          onClick={() => setMessages([])}
          disabled={messages.length === 0 || sending}
        >
          Clear conversation
        </button>
      </header>

      <section className="kt-copilot-insights" aria-label="Verified business insights">
        {loadingInsights && <p className="kt-copilot-muted">Loading verified workspace insights...</p>}
        {!loadingInsights && insights && cards.map((card) => (
          <MetricCard key={card.label} {...card} />
        ))}
        {!loadingInsights && insights?.inventory?.lowStockItems?.length > 0 && (
          <article className="kt-copilot-detail">
            <h2>Restocking suggestions</h2>
            <ul>
              {insights.inventory.lowStockItems.slice(0, 5).map((item) => (
                <li key={item.materialName}>
                  <strong>{item.materialName}</strong>
                  <span>
                    {item.availableQuantity} {item.unit || 'units'} available | suggest{' '}
                    {item.suggestedRestockQuantity} to reach reorder target
                  </span>
                </li>
              ))}
            </ul>
          </article>
        )}
        {!loadingInsights && insights?.quality?.defects?.length > 0 && (
          <article className="kt-copilot-detail">
            <h2>Recurring defects</h2>
            <ul>
              {insights.quality.defects.slice(0, 5).map((defect) => (
                <li key={defect.defectType}>
                  <strong>{defect.defectType}</strong>
                  <span>{defect.occurrences} inspections | {defect.affectedQuantity} affected units</span>
                </li>
              ))}
            </ul>
          </article>
        )}
        {!loadingInsights && insights?.production?.artisanOutput?.length > 0 && (
          <article className="kt-copilot-detail">
            <h2>Production by artisan</h2>
            <ul>
              {insights.production.artisanOutput.slice(0, 5).map((artisan) => (
                <li key={artisan.artisanName}>
                  <strong>{artisan.artisanName}</strong>
                  <span>{artisan.goodQuantity} good | {artisan.rejectedQuantity} rejected</span>
                </li>
              ))}
            </ul>
          </article>
        )}
      </section>

      <section className="kt-copilot-chat" aria-label="Copilot chat">
        <div className="kt-copilot-chat-head">
          <div>
            <h2>Ask KAIRA</h2>
            <p>
              {insights?.scope?.clusterCount ?? 0} cluster
              {(insights?.scope?.clusterCount ?? 0) === 1 ? '' : 's'} in scope
              {isArtisan ? ' | your production and shared inventory only' : ''}
            </p>
          </div>
          <span className="kt-copilot-readonly">READ-ONLY | DATABASE-GROUNDED</span>
        </div>

        <div className="kt-copilot-thread" aria-live="polite">
          {messages.length === 0 && (
            <div className="kt-copilot-welcome">
              <span aria-hidden="true">*</span>
              <h3>What would you like to understand?</h3>
              <p>Answers use verified KAIRA records available to your role.</p>
            </div>
          )}
          {messages.map((message, index) => (
            <article
              className={`kt-copilot-message kt-copilot-message-${message.role}`}
              key={`${index}-${message.role}`}
            >
              <b>{message.role === 'user' ? 'You' : 'KAIRA Copilot'}</b>
              <p>{message.content}</p>
            </article>
          ))}
          {sending && <p className="kt-copilot-typing">Checking records and preparing an answer...</p>}
          <div ref={endOfMessages} />
        </div>

        {messages.length === 0 && (
          <div className="kt-copilot-prompts" aria-label="Suggested questions">
            {quickPrompts.map((prompt) => (
              <button
                type="button"
                key={prompt}
                onClick={() => sendMessage(prompt)}
                disabled={sending || loadingInsights || !insights}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        {error && <p role="alert" className="kt-copilot-error">{error}</p>}
        <form
          className="kt-copilot-compose"
          onSubmit={(event) => {
            event.preventDefault()
            sendMessage(question)
          }}
        >
          <label className="kt-copilot-sr" htmlFor="copilot-question">Ask a question</label>
          <textarea
            id="copilot-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about orders, stock, production, payroll or quality..."
            maxLength={2000}
            rows={2}
            disabled={sending || loadingInsights || !insights}
          />
          <button type="submit" disabled={sending || !question.trim() || !insights}>
            {sending ? 'Thinking...' : 'Send'}
          </button>
        </form>
        <p className="kt-copilot-footnote">
          Copilot can make mistakes. Verify important decisions against the underlying records.
        </p>
      </section>
    </div>
  )
}

const copilotCss = `
.kt-copilot { max-width: 1280px; margin: 0 auto; padding: 26px 34px 40px; }
.kt-copilot-insights { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:12px; margin-bottom:18px; }
.kt-copilot-metric,.kt-copilot-detail,.kt-copilot-chat { border:1px solid var(--kt-border); border-radius:16px; background:var(--kt-card); }
.kt-copilot-metric { min-height:116px; padding:16px; }
.kt-copilot-metric p { margin:0 0 10px; color:var(--kt-muted); font-size:.75rem; font-weight:700; letter-spacing:.04em; text-transform:uppercase; }
.kt-copilot-metric strong { display:block; font:500 1.55rem/1.15 var(--kt-serif); overflow-wrap:anywhere; }
.kt-copilot-metric span { display:block; margin-top:7px; color:var(--kt-muted); font-size:.76rem; }
.kt-copilot-muted { grid-column:1/-1; color:var(--kt-muted); }
.kt-copilot-detail { grid-column:1/-1; padding:16px 18px; }
.kt-copilot-detail h2 { margin:0 0 10px; font-size:.9rem; }
.kt-copilot-detail ul { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:8px 20px; margin:0; padding:0; list-style:none; }
.kt-copilot-detail li { display:flex; flex-direction:column; gap:3px; }
.kt-copilot-detail li strong { font-size:.82rem; }
.kt-copilot-detail li span { color:var(--kt-muted); font-size:.75rem; }
.kt-copilot-chat { overflow:hidden; }
.kt-copilot-chat-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:16px 20px; border-bottom:1px solid var(--kt-border-soft); }
.kt-copilot-chat-head h2 { margin:0; font:500 1.2rem var(--kt-serif); }
.kt-copilot-chat-head p { margin:4px 0 0; color:var(--kt-muted); font-size:.78rem; }
.kt-copilot-readonly { flex:none; padding:6px 9px; border-radius:20px; background:#e9f1e8; color:#315638; font:600 .62rem var(--kt-mono); letter-spacing:.04em; }
.kt-copilot-thread { display:flex; flex-direction:column; gap:12px; min-height:290px; max-height:430px; overflow:auto; padding:20px; }
.kt-copilot-welcome { margin:auto; max-width:420px; text-align:center; }
.kt-copilot-welcome>span { color:var(--kt-brass); font-size:1.6rem; }
.kt-copilot-welcome h3 { margin:5px 0; font:500 1.35rem var(--kt-serif); }
.kt-copilot-welcome p,.kt-copilot-typing { color:var(--kt-muted); font-size:.82rem; }
.kt-copilot-message { max-width:min(82%,720px); padding:12px 15px; border:1px solid var(--kt-border-soft); border-radius:14px; background:#fffdf8; white-space:pre-wrap; overflow-wrap:anywhere; }
.kt-copilot-message-user { align-self:flex-end; background:#eaf0e8; border-color:#dbe5d8; }
.kt-copilot-message b { display:block; margin-bottom:5px; font-size:.7rem; color:#52665a; }
.kt-copilot-message p { margin:0; line-height:1.55; }
.kt-copilot-typing { margin:0; }
.kt-copilot-prompts { display:flex; flex-wrap:wrap; gap:8px; padding:0 20px 14px; }
.kt-copilot-prompts button { border:1px solid var(--kt-border); border-radius:18px; background:#fffdf8; padding:7px 10px; color:var(--kt-forest); font-size:.75rem; cursor:pointer; }
.kt-copilot-prompts button:hover:not(:disabled) { border-color:var(--kt-brass); }
.kt-copilot-prompts button:disabled { opacity:.55; cursor:not-allowed; }
.kt-copilot-error { margin:0 20px 12px; color:#9d302a; font-size:.82rem; }
.kt-copilot-compose { display:flex; gap:10px; align-items:flex-end; padding:14px 20px; border-top:1px solid var(--kt-border-soft); }
.kt-copilot-compose textarea { flex:1; resize:vertical; min-height:48px; max-height:150px; border:1px solid var(--kt-border); border-radius:11px; padding:11px 12px; background:#fffdf8; color:var(--kt-ink); font:inherit; }
.kt-copilot-compose button { min-width:88px; height:44px; border:0; border-radius:10px; background:var(--kt-forest); color:#fff; font-weight:700; cursor:pointer; }
.kt-copilot-compose button:disabled { opacity:.55; cursor:not-allowed; }
.kt-copilot-footnote { margin:0; padding:0 20px 14px; color:var(--kt-muted); font-size:.7rem; }
.kt-copilot-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; }
@media(max-width:640px) { .kt-copilot{padding:18px 14px 28px}.kt-copilot-chat-head{align-items:flex-start;flex-direction:column}.kt-copilot-thread{padding:14px;max-height:55vh}.kt-copilot-compose{padding:12px}.kt-copilot-compose button{min-width:68px}.kt-copilot-message{max-width:96%} }
`
