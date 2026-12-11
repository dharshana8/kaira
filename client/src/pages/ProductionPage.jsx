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
  isManagerOrAdmin,
} from '../components/ErpUI.jsx'
import { useAuth } from '../context/AuthContext.jsx'

const PLAN_NEXT = {
  DRAFT: ['APPROVED'],
  APPROVED: ['MATERIALS_ALLOCATED', 'IN_PROGRESS'],
  MATERIALS_ALLOCATED: ['IN_PROGRESS'],
  IN_PROGRESS: ['PRODUCTION_COMPLETED'],
  PRODUCTION_COMPLETED: ['QC_PENDING'],
}

const BATCH_NEXT = {
  PLANNED: ['READY', 'IN_PROGRESS', 'CANCELLED'],
  READY: ['IN_PROGRESS', 'ON_HOLD', 'CANCELLED'],
  IN_PROGRESS: ['ON_HOLD', 'PRODUCTION_COMPLETED', 'QC_PENDING'],
  ON_HOLD: ['IN_PROGRESS', 'CANCELLED'],
  PRODUCTION_COMPLETED: ['QC_PENDING'],
}

export default function ProductionPage() {
  const { user } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const canManage = isManagerOrAdmin(user?.role)
  const isArtisan = user?.role === 'ARTISAN'

  const [tab, setTab] = useState(isArtisan ? 'batches' : 'plans')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [plans, setPlans] = useState([])
  const [batches, setBatches] = useState([])
  const [assignments, setAssignments] = useState([])
  const [tasks, setTasks] = useState([])
  const [orders, setOrders] = useState([])
  const [artisans, setArtisans] = useState([])
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState(null)

  // Modals
  const [planModal, setPlanModal] = useState(false)
  const [planForm, setPlanForm] = useState({
    order: '',
    plannedStartDate: '',
    plannedEndDate: '',
    priority: 'NORMAL',
    notes: '',
  })

  const [batchModal, setBatchModal] = useState(false)
  const [batchForm, setBatchForm] = useState({
    productionPlan: '',
    product: '',
    batchType: 'ORIGINAL',
    parentBatch: '',
    plannedQuantity: 1,
    scheduledStartDate: '',
    scheduledEndDate: '',
    notes: '',
  })

  const [assignModal, setAssignModal] = useState(false)
  const [assignForm, setAssignForm] = useState({
    productionBatch: '',
    artisan: '',
    assignedQuantity: 1,
    expectedCompletionDate: '',
    notes: '',
  })

  const [taskModal, setTaskModal] = useState(false)
  const [taskForm, setTaskForm] = useState({
    productionBatch: '',
    taskName: '',
    description: '',
    assignedArtisan: '',
    sequenceOrder: 1,
    deadline: '',
  })

  const [progressBatch, setProgressBatch] = useState(null)
  const [progressHistory, setProgressHistory] = useState([])
  const [progressForm, setProgressForm] = useState({
    goodQuantityDelta: 1,
    rejectedQuantityDelta: 0,
    reworkedQuantityDelta: 0,
    remarks: '',
  })

  const loadTab = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (tab === 'plans' && !isArtisan) {
        const { data } = await api.get('/production/plans', {
          params: { page, limit: 12, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setPlans(data?.data?.plans || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'batches') {
        const { data } = await api.get('/production/batches', {
          params: { page, limit: 12, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setBatches(data?.data?.batches || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'assignments') {
        const { data } = await api.get('/production/assignments', {
          params: { page, limit: 12, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setAssignments(data?.data?.assignments || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'tasks') {
        const { data } = await api.get('/production/tasks', {
          params: { page, limit: 12, ...getWorkspaceClusterParams(activeWorkspace) },
        })
        setTasks(data?.data?.tasks || [])
        setPagination(data?.data?.pagination || null)
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load production data.'))
    } finally {
      setLoading(false)
    }
  }, [tab, page, isArtisan, activeWorkspace?.id])

  useEffect(() => {
    loadTab()
  }, [loadTab])

  useEffect(() => {
    if (!canManage) return
    const clusterParams = getWorkspaceClusterParams(activeWorkspace)
    Promise.allSettled([
      api.get('/orders', { params: { status: 'CONFIRMED', limit: 50, ...clusterParams } }),
      api.get('/artisans', { params: { employmentStatus: 'ACTIVE', limit: 100, ...clusterParams } }),
      api.get('/production/plans', { params: { limit: 50, ...clusterParams } }),
      api.get('/production/batches', { params: { limit: 50, ...clusterParams } }),
    ]).then(([oRes, aRes, pRes, bRes]) => {
      if (oRes.status === 'fulfilled') setOrders(oRes.value.data?.data?.orders || [])
      if (aRes.status === 'fulfilled') setArtisans(aRes.value.data?.data?.artisans || [])
      if (pRes.status === 'fulfilled') setPlans(pRes.value.data?.data?.plans || [])
      if (bRes.status === 'fulfilled') setBatches(bRes.value.data?.data?.batches || [])
    })
  }, [canManage, activeWorkspace?.id])

  const handlePlanTransition = async (planId, status) => {
    setError('')
    try {
      await api.patch(`/production/plans/${planId}/status`, { status })
      setNotice(`Plan updated to ${status}.`)
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, `Failed to move plan to ${status}.`))
    }
  }

  const handleAllocatePlanMaterials = async (planId) => {
    setError('')
    try {
      await api.post(`/production/plans/${planId}/allocate-materials`)
      setNotice('Plan materials reserved.')
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to allocate plan materials.'))
    }
  }

  const handleCreatePlan = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api.post('/production/plans', {
        order: planForm.order,
        plannedStartDate: planForm.plannedStartDate,
        plannedEndDate: planForm.plannedEndDate,
        priority: planForm.priority,
        notes: planForm.notes.trim() || undefined,
      })
      setNotice('Production plan created.')
      setPlanModal(false)
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to create production plan.'))
    }
  }

  const handleCreateBatch = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const payload = {
        productionPlan: batchForm.productionPlan,
        product: batchForm.product,
        batchType: batchForm.batchType,
        plannedQuantity: Number(batchForm.plannedQuantity),
        scheduledStartDate: batchForm.scheduledStartDate,
        scheduledEndDate: batchForm.scheduledEndDate,
        notes: batchForm.notes.trim() || undefined,
      }
      if (batchForm.parentBatch) payload.parentBatch = batchForm.parentBatch
      await api.post('/production/batches', payload)
      setNotice('Production batch created.')
      setBatchModal(false)
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to create production batch.'))
    }
  }

  const handleBatchTransition = async (batchId, status) => {
    setError('')
    try {
      await api.patch(`/production/batches/${batchId}/status`, { status })
      setNotice(`Batch moved to ${status}.`)
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, `Failed to move batch to ${status}.`))
    }
  }

  const handleConsumeBatch = async (batchId) => {
    setError('')
    try {
      await api.post(`/production/batches/${batchId}/consume-materials`)
      setNotice('Batch materials consumed from inventory.')
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to consume batch materials.'))
    }
  }

  const openProgressModal = async (batch) => {
    setProgressBatch(batch)
    setProgressForm({
      goodQuantityDelta: 1,
      rejectedQuantityDelta: 0,
      reworkedQuantityDelta: 0,
      remarks: '',
    })
    try {
      const { data } = await api.get(`/production/batches/${batch._id}/progress`, {
        params: { limit: 20 },
      })
      setProgressHistory(data?.data?.progress || data?.data?.entries || [])
    } catch (err) {
      setProgressHistory([])
      setError(extractErrorMessage(err, 'Failed to load batch progress history.'))
    }
  }

  const handleRecordProgress = async (e) => {
    e.preventDefault()
    if (!progressBatch) return
    setError('')
    try {
      await api.post(`/production/batches/${progressBatch._id}/progress`, {
        goodQuantityDelta: Number(progressForm.goodQuantityDelta || 0),
        rejectedQuantityDelta: Number(progressForm.rejectedQuantityDelta || 0),
        reworkedQuantityDelta: Number(progressForm.reworkedQuantityDelta || 0),
        submissionKey: `ui-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        remarks: progressForm.remarks.trim() || undefined,
      })
      setNotice(`Progress recorded for ${progressBatch.batchNumber}.`)
      setProgressBatch(null)
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record batch progress.'))
    }
  }

  const handleCreateAssignment = async (e) => {
    e.preventDefault()
    setError('')
    try {
      await api.post('/production/assignments', {
        productionBatch: assignForm.productionBatch,
        artisan: assignForm.artisan,
        assignedQuantity: Number(assignForm.assignedQuantity),
        expectedCompletionDate: assignForm.expectedCompletionDate,
        notes: assignForm.notes.trim() || undefined,
      })
      setNotice('Artisan assigned to batch.')
      setAssignModal(false)
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to create assignment.'))
    }
  }

  const handleCreateTask = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const payload = {
        productionBatch: taskForm.productionBatch,
        taskName: taskForm.taskName.trim(),
        description: taskForm.description.trim() || undefined,
        sequenceOrder: Number(taskForm.sequenceOrder || 1),
      }
      if (taskForm.assignedArtisan) payload.assignedArtisan = taskForm.assignedArtisan
      if (taskForm.deadline) payload.deadline = taskForm.deadline
      await api.post('/production/tasks', payload)
      setNotice('Production task created.')
      setTaskModal(false)
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to create production task.'))
    }
  }

  const handleUpdateTaskStatus = async (taskId, status) => {
    setError('')
    try {
      await api.patch(`/production/tasks/${taskId}/status`, { status })
      setNotice(`Task updated to ${status}.`)
      loadTab()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update task status.'))
    }
  }

  const selectedPlanObj = plans.find((p) => p._id === batchForm.productionPlan)

  return (
    <section className="kt-page">
      <PageHeader
        kicker="Operations / Production"
        title="Production"
        subtitle="Production plans, manufacturing batches, material consumption, artisan assignments, and progress logs."
        actions={
          canManage && (
            <>
              {tab === 'plans' && (
                <button
                  type="button"
                  className="kt-btn kt-btn-primary"
                  onClick={() => {
                    const today = new Date().toISOString().slice(0, 10)
                    const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
                    setPlanForm({
                      order: orders[0]?._id || '',
                      plannedStartDate: today,
                      plannedEndDate: nextWeek,
                      priority: 'NORMAL',
                      notes: '',
                    })
                    setPlanModal(true)
                  }}
                >
                  + New Plan
                </button>
              )}
              {tab === 'batches' && (
                <button
                  type="button"
                  className="kt-btn kt-btn-primary"
                  onClick={() => {
                    const today = new Date().toISOString().slice(0, 10)
                    const nextWeek = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
                    const firstPlan = plans[0]
                    setBatchForm({
                      productionPlan: firstPlan?._id || '',
                      product: firstPlan?.items?.[0]?.product || '',
                      batchType: 'ORIGINAL',
                      parentBatch: '',
                      plannedQuantity: 1,
                      scheduledStartDate: today,
                      scheduledEndDate: nextWeek,
                      notes: '',
                    })
                    setBatchModal(true)
                  }}
                >
                  + New Batch
                </button>
              )}
              {tab === 'assignments' && (
                <button
                  type="button"
                  className="kt-btn kt-btn-primary"
                  onClick={() => {
                    const nextWeek = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
                    setAssignForm({
                      productionBatch: batches[0]?._id || '',
                      artisan: artisans[0]?._id || '',
                      assignedQuantity: 1,
                      expectedCompletionDate: nextWeek,
                      notes: '',
                    })
                    setAssignModal(true)
                  }}
                >
                  + Assign Artisan
                </button>
              )}
              {tab === 'tasks' && (
                <button
                  type="button"
                  className="kt-btn kt-btn-primary"
                  onClick={() => {
                    setTaskForm({
                      productionBatch: batches[0]?._id || '',
                      taskName: '',
                      description: '',
                      assignedArtisan: artisans[0]?._id || '',
                      sequenceOrder: 1,
                      deadline: '',
                    })
                    setTaskModal(true)
                  }}
                >
                  + New Task
                </button>
              )}
            </>
          )
        }
      />

      <AlertBanner tone="error" message={error} onClose={() => setError('')} />
      <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />

      <div className="kt-tabs">
        {!isArtisan && (
          <button
            type="button"
            className={`kt-tab${tab === 'plans' ? ' is-active' : ''}`}
            onClick={() => {
              setTab('plans')
              setPage(1)
            }}
          >
            Plans
          </button>
        )}
        <button
          type="button"
          className={`kt-tab${tab === 'batches' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('batches')
            setPage(1)
          }}
        >
          Batches
        </button>
        <button
          type="button"
          className={`kt-tab${tab === 'assignments' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('assignments')
            setPage(1)
          }}
        >
          Assignments
        </button>
        <button
          type="button"
          className={`kt-tab${tab === 'tasks' ? ' is-active' : ''}`}
          onClick={() => {
            setTab('tasks')
            setPage(1)
          }}
        >
          Tasks
        </button>
      </div>

      {loading ? (
        <div className="kt-card">Loading production {tab}…</div>
      ) : tab === 'plans' ? (
        plans.length === 0 ? (
          <EmptyState title="No production plans" description="Create a production plan from any CONFIRMED order." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Plan #</th>
                  <th>Order / Cluster</th>
                  <th>Window</th>
                  <th>Output Progress</th>
                  <th>Status</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => {
                  const ordered = (p.items || []).reduce((s, i) => s + (i.revisedQuantity ?? i.orderedQuantity ?? 0), 0)
                  const good = (p.items || []).reduce((s, i) => s + (i.goodQuantity ?? 0), 0)
                  return (
                    <tr key={p._id}>
                      <td>
                        <span className="kt-cell-main kt-mono">{p.planNumber}</span>
                        <span className="kt-cell-sub">{p.priority}</span>
                      </td>
                      <td>
                        <span className="kt-cell-main">{p.order?.orderNumber || '—'}</span>
                        <span className="kt-cell-sub">{p.cluster?.clusterName || ''}</span>
                      </td>
                      <td>
                        {formatDate(p.plannedStartDate)} → {formatDate(p.plannedEndDate)}
                      </td>
                      <td className="kt-mono">
                        {good} / {ordered} good
                      </td>
                      <td>
                        <StatusBadge value={p.status} />
                      </td>
                      {canManage && (
                        <td>
                          <div className="kt-actions">
                            {['APPROVED', 'DRAFT'].includes(p.status) && (
                              <button
                                type="button"
                                className="kt-btn kt-btn-brass kt-btn-sm"
                                onClick={() => handleAllocatePlanMaterials(p._id)}
                              >
                                Reserve Materials
                              </button>
                            )}
                            {(PLAN_NEXT[p.status] || []).map((next) => (
                              <button
                                key={next}
                                type="button"
                                className="kt-btn kt-btn-secondary kt-btn-sm"
                                onClick={() => handlePlanTransition(p._id, next)}
                              >
                                → {next.replaceAll('_', ' ')}
                              </button>
                            ))}
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'batches' ? (
        batches.length === 0 ? (
          <EmptyState title="No production batches" description="Create a batch under an active production plan." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Batch #</th>
                  <th>Plan / Product</th>
                  <th>Type</th>
                  <th>Quantities</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b._id}>
                    <td>
                      <span className="kt-cell-main kt-mono">{b.batchNumber}</span>
                      <span className="kt-cell-sub">{b.cluster?.clusterName || ''}</span>
                    </td>
                    <td>
                      <span className="kt-cell-main">{b.product?.productName || 'Product'}</span>
                      <span className="kt-cell-sub kt-mono">{b.productionPlan?.planNumber || ''}</span>
                    </td>
                    <td>
                      <StatusBadge value={b.batchType} />
                    </td>
                    <td className="kt-mono">
                      Plan {b.plannedQuantity} · Good {b.goodQuantity ?? 0} · Rej {b.rejectedQuantity ?? 0}
                    </td>
                    <td>
                      <StatusBadge value={b.status} />
                    </td>
                    <td>
                      <div className="kt-actions">
                        {b.status === 'IN_PROGRESS' && (canManage || isArtisan) && (
                          <button
                            type="button"
                            className="kt-btn kt-btn-primary kt-btn-sm"
                            onClick={() => openProgressModal(b)}
                          >
                            Log Progress
                          </button>
                        )}
                        {canManage && ['READY', 'IN_PROGRESS'].includes(b.status) && (
                          <button
                            type="button"
                            className="kt-btn kt-btn-brass kt-btn-sm"
                            onClick={() => handleConsumeBatch(b._id)}
                          >
                            Consume Stock
                          </button>
                        )}
                        {canManage &&
                          (BATCH_NEXT[b.status] || []).slice(0, 2).map((next) => (
                            <button
                              key={next}
                              type="button"
                              className="kt-btn kt-btn-secondary kt-btn-sm"
                              onClick={() => handleBatchTransition(b._id, next)}
                            >
                              → {next.replaceAll('_', ' ')}
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'assignments' ? (
        assignments.length === 0 ? (
          <EmptyState title="No artisan assignments" description="Assign an active cluster artisan to a batch." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Artisan</th>
                  <th>Assigned / Good</th>
                  <th>Due Date</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr key={a._id}>
                    <td className="kt-mono">{a.productionBatch?.batchNumber || '—'}</td>
                    <td>
                      <span className="kt-cell-main">{a.artisan?.user?.name || 'Artisan'}</span>
                      <span className="kt-cell-sub kt-mono">{a.artisan?.artisanCode || ''}</span>
                    </td>
                    <td className="kt-mono">
                      {a.goodQuantity ?? 0} / {a.assignedQuantity}
                    </td>
                    <td>{formatDate(a.expectedCompletionDate)}</td>
                    <td>
                      <StatusBadge value={a.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tasks.length === 0 ? (
        <EmptyState title="No production tasks" description="Create step-by-step tasks for a batch." />
      ) : (
        <div className="kt-table-wrap">
          <table className="kt-table">
            <thead>
              <tr>
                <th>Task</th>
                <th>Batch</th>
                <th>Artisan</th>
                <th>Deadline</th>
                <th>Status</th>
                {(canManage || isArtisan) && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t._id}>
                  <td>
                    <span className="kt-cell-main">
                      #{t.sequenceOrder} · {t.taskName}
                    </span>
                    <span className="kt-cell-sub">{t.description || ''}</span>
                  </td>
                  <td className="kt-mono">{t.productionBatch?.batchNumber || '—'}</td>
                  <td>{t.assignedArtisan?.user?.name || 'Unassigned'}</td>
                  <td>{formatDate(t.deadline)}</td>
                  <td>
                    <StatusBadge value={t.status} />
                  </td>
                  {(canManage || isArtisan) && (
                    <td>
                      <div className="kt-actions">
                        {t.status === 'PENDING' && (
                          <button
                            type="button"
                            className="kt-btn kt-btn-secondary kt-btn-sm"
                            onClick={() => handleUpdateTaskStatus(t._id, 'IN_PROGRESS')}
                          >
                            Start
                          </button>
                        )}
                        {t.status === 'IN_PROGRESS' && (
                          <button
                            type="button"
                            className="kt-btn kt-btn-primary kt-btn-sm"
                            onClick={() => handleUpdateTaskStatus(t._id, 'COMPLETED')}
                          >
                            Complete
                          </button>
                        )}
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

      {/* Create Plan Modal */}
      <Modal
        open={planModal}
        title="Create Production Plan"
        onClose={() => setPlanModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setPlanModal(false)}>
              Cancel
            </button>
            <button type="submit" form="plan-form" className="kt-btn kt-btn-primary">
              Create Plan
            </button>
          </>
        }
      >
        <form id="plan-form" className="kt-form-grid" onSubmit={handleCreatePlan}>
          <div className="kt-field is-full">
            <label>Confirmed Order *</label>
            <select
              className="kt-select"
              required
              value={planForm.order}
              onChange={(e) => setPlanForm({ ...planForm, order: e.target.value })}
            >
              <option value="">Select confirmed order…</option>
              {orders.map((o) => (
                <option key={o._id} value={o._id}>
                  {o.orderNumber} — {o.customer?.customerName || 'Customer'}
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Planned Start *</label>
            <input
              type="date"
              className="kt-input"
              required
              value={planForm.plannedStartDate}
              onChange={(e) => setPlanForm({ ...planForm, plannedStartDate: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Planned End *</label>
            <input
              type="date"
              className="kt-input"
              required
              value={planForm.plannedEndDate}
              onChange={(e) => setPlanForm({ ...planForm, plannedEndDate: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Notes</label>
            <input
              className="kt-input"
              value={planForm.notes}
              onChange={(e) => setPlanForm({ ...planForm, notes: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Create Batch Modal */}
      <Modal
        open={batchModal}
        title="Create Production Batch"
        onClose={() => setBatchModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setBatchModal(false)}>
              Cancel
            </button>
            <button type="submit" form="batch-form" className="kt-btn kt-btn-primary">
              Create Batch
            </button>
          </>
        }
      >
        <form id="batch-form" className="kt-form-grid" onSubmit={handleCreateBatch}>
          <div className="kt-field">
            <label>Production Plan *</label>
            <select
              className="kt-select"
              required
              value={batchForm.productionPlan}
              onChange={(e) => {
                const p = plans.find((x) => x._id === e.target.value)
                setBatchForm({
                  ...batchForm,
                  productionPlan: e.target.value,
                  product: p?.items?.[0]?.product || '',
                })
              }}
            >
              <option value="">Select plan…</option>
              {plans.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.planNumber} ({p.status})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Product *</label>
            <select
              className="kt-select"
              required
              value={batchForm.product}
              onChange={(e) => setBatchForm({ ...batchForm, product: e.target.value })}
            >
              <option value="">Select product…</option>
              {(selectedPlanObj?.items || []).map((it) => (
                <option key={it.product} value={it.product}>
                  {it.productNameSnapshot} (rem: {it.remainingQuantity})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Batch Type</label>
            <select
              className="kt-select"
              value={batchForm.batchType}
              onChange={(e) => setBatchForm({ ...batchForm, batchType: e.target.value })}
            >
              <option value="ORIGINAL">ORIGINAL</option>
              <option value="REWORK">REWORK</option>
              <option value="REPLACEMENT">REPLACEMENT</option>
            </select>
          </div>
          <div className="kt-field">
            <label>Planned Quantity *</label>
            <input
              type="number"
              min={1}
              className="kt-input"
              required
              value={batchForm.plannedQuantity}
              onChange={(e) => setBatchForm({ ...batchForm, plannedQuantity: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Start Date *</label>
            <input
              type="date"
              className="kt-input"
              required
              value={batchForm.scheduledStartDate}
              onChange={(e) => setBatchForm({ ...batchForm, scheduledStartDate: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>End Date *</label>
            <input
              type="date"
              className="kt-input"
              required
              value={batchForm.scheduledEndDate}
              onChange={(e) => setBatchForm({ ...batchForm, scheduledEndDate: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Assign Artisan Modal */}
      <Modal
        open={assignModal}
        title="Assign Artisan to Batch"
        onClose={() => setAssignModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setAssignModal(false)}>
              Cancel
            </button>
            <button type="submit" form="assign-form" className="kt-btn kt-btn-primary">
              Assign
            </button>
          </>
        }
      >
        <form id="assign-form" className="kt-form-grid" onSubmit={handleCreateAssignment}>
          <div className="kt-field">
            <label>Batch *</label>
            <select
              className="kt-select"
              required
              value={assignForm.productionBatch}
              onChange={(e) => setAssignForm({ ...assignForm, productionBatch: e.target.value })}
            >
              <option value="">Select batch…</option>
              {batches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.batchNumber} ({b.status})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Artisan *</label>
            <select
              className="kt-select"
              required
              value={assignForm.artisan}
              onChange={(e) => setAssignForm({ ...assignForm, artisan: e.target.value })}
            >
              <option value="">Select artisan…</option>
              {artisans.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.user?.name} ({a.artisanCode})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Assigned Quantity *</label>
            <input
              type="number"
              min={1}
              className="kt-input"
              required
              value={assignForm.assignedQuantity}
              onChange={(e) => setAssignForm({ ...assignForm, assignedQuantity: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Expected Completion *</label>
            <input
              type="date"
              className="kt-input"
              required
              value={assignForm.expectedCompletionDate}
              onChange={(e) => setAssignForm({ ...assignForm, expectedCompletionDate: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Create Task Modal */}
      <Modal
        open={taskModal}
        title="Create Production Task"
        onClose={() => setTaskModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setTaskModal(false)}>
              Cancel
            </button>
            <button type="submit" form="task-form" className="kt-btn kt-btn-primary">
              Create Task
            </button>
          </>
        }
      >
        <form id="task-form" className="kt-form-grid" onSubmit={handleCreateTask}>
          <div className="kt-field">
            <label>Batch *</label>
            <select
              className="kt-select"
              required
              value={taskForm.productionBatch}
              onChange={(e) => setTaskForm({ ...taskForm, productionBatch: e.target.value })}
            >
              <option value="">Select batch…</option>
              {batches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.batchNumber}
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Task Name *</label>
            <input
              className="kt-input"
              required
              value={taskForm.taskName}
              onChange={(e) => setTaskForm({ ...taskForm, taskName: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Assigned Artisan</label>
            <select
              className="kt-select"
              value={taskForm.assignedArtisan}
              onChange={(e) => setTaskForm({ ...taskForm, assignedArtisan: e.target.value })}
            >
              <option value="">Unassigned</option>
              {artisans.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.user?.name} ({a.artisanCode})
                </option>
              ))}
            </select>
          </div>
          <div className="kt-field">
            <label>Sequence Order</label>
            <input
              type="number"
              min={1}
              className="kt-input"
              value={taskForm.sequenceOrder}
              onChange={(e) => setTaskForm({ ...taskForm, sequenceOrder: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Description</label>
            <input
              className="kt-input"
              value={taskForm.description}
              onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Progress Modal */}
      <Modal
        open={Boolean(progressBatch)}
        title={`Batch Progress · ${progressBatch?.batchNumber || ''}`}
        size="lg"
        onClose={() => setProgressBatch(null)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setProgressBatch(null)}>
              Close
            </button>
            <button type="submit" form="progress-form" className="kt-btn kt-btn-primary">
              Record Progress
            </button>
          </>
        }
      >
        <form id="progress-form" className="kt-form-grid" onSubmit={handleRecordProgress}>
          <div className="kt-field">
            <label>Good Qty Delta</label>
            <input
              type="number"
              min={0}
              className="kt-input"
              value={progressForm.goodQuantityDelta}
              onChange={(e) => setProgressForm({ ...progressForm, goodQuantityDelta: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Rejected Qty Delta</label>
            <input
              type="number"
              min={0}
              className="kt-input"
              value={progressForm.rejectedQuantityDelta}
              onChange={(e) => setProgressForm({ ...progressForm, rejectedQuantityDelta: e.target.value })}
            />
          </div>
          {progressBatch?.batchType === 'REWORK' && (
            <div className="kt-field">
              <label>Reworked Qty Delta</label>
              <input
                type="number"
                min={0}
                className="kt-input"
                value={progressForm.reworkedQuantityDelta}
                onChange={(e) => setProgressForm({ ...progressForm, reworkedQuantityDelta: e.target.value })}
              />
            </div>
          )}
          <div className="kt-field is-full">
            <label>Remarks</label>
            <input
              className="kt-input"
              value={progressForm.remarks}
              onChange={(e) => setProgressForm({ ...progressForm, remarks: e.target.value })}
            />
          </div>
        </form>

        {progressHistory.length > 0 && (
          <div style={{ marginTop: 18 }}>
            <p className="kt-card-title">Append-Only Progress Ledger</p>
            <div className="kt-table-wrap">
              <table className="kt-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Type</th>
                    <th>Good / Rej / Rework</th>
                    <th>Recorded By</th>
                  </tr>
                </thead>
                <tbody>
                  {progressHistory.map((e) => (
                    <tr key={e._id}>
                      <td>{formatDateTime(e.createdAt)}</td>
                      <td>
                        <StatusBadge value={e.entryType} />
                      </td>
                      <td className="kt-mono">
                        +{e.goodQuantityDelta} / +{e.rejectedQuantityDelta} / +{e.reworkedQuantityDelta}
                      </td>
                      <td>{e.recordedBy?.name || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </section>
  )
}
