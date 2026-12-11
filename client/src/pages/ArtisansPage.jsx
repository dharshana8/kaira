import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { SparklesIcon } from 'lucide-react'
import api from '../api/client.js'
import { getWorkspaceClusterParams } from '../utils/workspace.js'
import { ConfettiTrigger, fireConfetti } from '../components/ConfettiCannon.jsx'
import {
  AlertBanner,
  EmptyState,
  Modal,
  PageHeader,
  PaginationBar,
  StatusBadge,
  extractErrorMessage,
  formatDate,
  isManagerOrAdmin,
} from '../components/ErpUI.jsx'
import { useAuth } from '../context/AuthContext.jsx'

const EMPLOYMENT_STATUSES = ['ACTIVE', 'ON_LEAVE', 'INACTIVE', 'SUSPENDED']

const EMPTY_ARTISAN = {
  name: '',
  email: '',
  password: '',
  artisanCode: '',
  cluster: '',
  phoneNumber: '',
  address: '',
  skills: '',
  experienceYears: 0,
  employmentStatus: 'ACTIVE',
}

const EMPTY_CLUSTER = {
  clusterName: '',
  clusterCode: '',
  village: '',
  district: '',
  state: '',
  address: '',
  manager: '',
  contactNumber: '',
}

export default function ArtisansPage() {
  const { user, showGreeting } = useAuth()
  const { activeWorkspace } = useOutletContext() || {}
  const isSuperAdmin = user?.role === 'SUPER_ADMIN'
  const canManage = isManagerOrAdmin(user?.role)
  const isArtisan = user?.role === 'ARTISAN'

  const [tab, setTab] = useState('artisans')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Artisans state
  const [artisans, setArtisans] = useState([])
  const [pagination, setPagination] = useState(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)

  // Clusters state
  const [clusters, setClusters] = useState([])
  const [clustersLoading, setClustersLoading] = useState(false)

  // User Approvals state (SUPER_ADMIN)
  const [usersList, setUsersList] = useState([])
  const [usersLoading, setUsersLoading] = useState(false)
  const [reviewEmail, setReviewEmail] = useState('')
  const [reviewGreeting, setReviewGreeting] = useState(
    'Vanakkam! Welcome to Kottravai Cluster. Your account is approved.'
  )
  const [reviewSubmitting, setReviewSubmitting] = useState(false)

  // Artisan Modal
  const [artisanModal, setArtisanModal] = useState(false)
  const [editingArtisan, setEditingArtisan] = useState(null)
  const [artisanForm, setArtisanForm] = useState(EMPTY_ARTISAN)
  const [savingArtisan, setSavingArtisan] = useState(false)

  // Cluster Modal
  const [clusterModal, setClusterModal] = useState(false)
  const [editingCluster, setEditingCluster] = useState(null)
  const [clusterForm, setClusterForm] = useState(EMPTY_CLUSTER)
  const [savingCluster, setSavingCluster] = useState(false)

  const loadArtisans = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (isArtisan) {
        const { data } = await api.get('/artisans/me')
        const prof = data?.data?.artisan
        setArtisans(prof ? [prof] : [])
      } else {
        const params = { page, limit: 12, ...getWorkspaceClusterParams(activeWorkspace) }
        if (search.trim()) params.search = search.trim()
        if (statusFilter) params.employmentStatus = statusFilter
        const { data } = await api.get('/artisans', { params })
        setArtisans(data?.data?.artisans || [])
        setPagination(data?.data?.pagination || null)
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load artisans.'))
    } finally {
      setLoading(false)
    }
  }, [page, search, statusFilter, isArtisan, activeWorkspace?.id])

  const loadClusters = useCallback(async () => {
    if (!canManage) return
    setClustersLoading(true)
    try {
      const { data } = await api.get('/clusters', { params: { limit: 50 } })
      setClusters(data?.data?.clusters || [])
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load clusters.'))
    } finally {
      setClustersLoading(false)
    }
  }, [canManage])

  const loadUsers = useCallback(async () => {
    if (!isSuperAdmin) return
    setUsersLoading(true)
    try {
      const { data } = await api.get('/auth/users')
      setUsersList(data?.data?.users || [])
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load user approvals.'))
    } finally {
      setUsersLoading(false)
    }
  }, [isSuperAdmin])

  useEffect(() => {
    loadArtisans()
  }, [loadArtisans])

  useEffect(() => {
    loadClusters()
  }, [loadClusters])

  useEffect(() => {
    loadUsers()
  }, [loadUsers])

  const openCreateArtisan = () => {
    setEditingArtisan(null)
    setArtisanForm({
      ...EMPTY_ARTISAN,
      cluster: getWorkspaceClusterParams(activeWorkspace).cluster || clusters[0]?._id || '',
    })
    setArtisanModal(true)
  }

  const openEditArtisan = (a) => {
    setEditingArtisan(a)
    setArtisanForm({
      name: a.user?.name || '',
      email: a.user?.email || '',
      password: '',
      artisanCode: a.artisanCode || '',
      cluster: a.cluster?._id || a.cluster || '',
      phoneNumber: a.phoneNumber || '',
      address: a.address || '',
      skills: (a.skills || []).join(', '),
      experienceYears: a.experienceYears ?? 0,
      employmentStatus: a.employmentStatus || 'ACTIVE',
    })
    setArtisanModal(true)
  }

  const handleSaveArtisan = async (e) => {
    e.preventDefault()
    setSavingArtisan(true)
    setError('')
    try {
      const skillsArray = artisanForm.skills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)

      if (editingArtisan) {
        await api.put(`/artisans/${editingArtisan._id}`, {
          phoneNumber: artisanForm.phoneNumber.trim(),
          address: artisanForm.address.trim(),
          skills: skillsArray,
          experienceYears: Number(artisanForm.experienceYears || 0),
        })
        setNotice(`Artisan "${editingArtisan.artisanCode}" updated.`)
      } else {
        await api.post('/artisans', {
          name: artisanForm.name.trim(),
          email: artisanForm.email.trim(),
          password: artisanForm.password,
          artisanCode: artisanForm.artisanCode.trim().toUpperCase(),
          cluster: artisanForm.cluster,
          phoneNumber: artisanForm.phoneNumber.trim(),
          address: artisanForm.address.trim(),
          skills: skillsArray,
          experienceYears: Number(artisanForm.experienceYears || 0),
          employmentStatus: artisanForm.employmentStatus,
        })
        setNotice(`Artisan "${artisanForm.name}" registered.`)
      }
      setArtisanModal(false)
      loadArtisans()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save artisan.'))
    } finally {
      setSavingArtisan(false)
    }
  }

  const handleArtisanStatusChange = async (artisanId, employmentStatus) => {
    setError('')
    try {
      await api.patch(`/artisans/${artisanId}/status`, { employmentStatus })
      setNotice(`Employment status updated to ${employmentStatus}.`)
      loadArtisans()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update employment status.'))
    }
  }

  const openCreateCluster = () => {
    setEditingCluster(null)
    setClusterForm(EMPTY_CLUSTER)
    setClusterModal(true)
  }

  const openEditCluster = (c) => {
    setEditingCluster(c)
    setClusterForm({
      clusterName: c.clusterName || '',
      clusterCode: c.clusterCode || '',
      village: c.village || '',
      district: c.district || '',
      state: c.state || '',
      address: c.address || '',
      manager: c.manager?._id || c.manager || '',
      contactNumber: c.contactNumber || '',
    })
    setClusterModal(true)
  }

  const handleSaveCluster = async (e) => {
    e.preventDefault()
    setSavingCluster(true)
    setError('')
    try {
      if (editingCluster) {
        await api.put(`/clusters/${editingCluster._id}`, {
          clusterName: clusterForm.clusterName.trim(),
          village: clusterForm.village.trim(),
          district: clusterForm.district.trim(),
          state: clusterForm.state.trim(),
          address: clusterForm.address.trim(),
          contactNumber: clusterForm.contactNumber.trim(),
        })
        setNotice(`Cluster "${clusterForm.clusterName}" updated.`)
      } else {
        await api.post('/clusters', {
          clusterName: clusterForm.clusterName.trim(),
          clusterCode: clusterForm.clusterCode.trim().toUpperCase(),
          village: clusterForm.village.trim(),
          district: clusterForm.district.trim(),
          state: clusterForm.state.trim(),
          address: clusterForm.address.trim(),
          manager: clusterForm.manager.trim(),
          contactNumber: clusterForm.contactNumber.trim(),
        })
        setNotice(`Cluster "${clusterForm.clusterName}" created.`)
      }
      setClusterModal(false)
      loadClusters()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save cluster.'))
    } finally {
      setSavingCluster(false)
    }
  }

  const handleToggleClusterStatus = async (c) => {
    setError('')
    try {
      await api.patch(`/clusters/${c._id}/status`, { isActive: !c.isActive })
      setNotice(`Cluster "${c.clusterName}" ${c.isActive ? 'deactivated' : 'activated'}.`)
      loadClusters()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to toggle cluster status.'))
    }
  }

  const handleUserApprovalDecision = async (targetUser, action) => {
    setError('')
    try {
      const isApprove = action === 'APPROVE'
      const greeting =
        reviewGreeting.trim() ||
        (isApprove
          ? 'Vanakkam! Welcome to Kottravai Cluster. Your account is approved.'
          : 'Your access request was denied by an administrator.')

      await api.patch(`/auth/users/${targetUser._id}/status`, {
        isActive: isApprove,
        approvalStatus: isApprove ? 'APPROVED' : 'DENIED',
        approvalGreeting: greeting,
      })
      if (isApprove) {
        fireConfetti({ preset: 'side-cannons' })
      }
      showGreeting({
        badge: isApprove ? 'Approved with Greeting' : 'Access Denied',
        title: isApprove ? `${targetUser.name || targetUser.email} Approved!` : 'Access Denied',
        email: targetUser.email,
        greeting,
        tone: isApprove ? 'success' : 'danger',
      })
      setNotice(
        isApprove
          ? `Approved "${targetUser.email}" — Greeting: "${greeting}"`
          : `Denied "${targetUser.email}".`
      )
      loadUsers()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update user approval status.'))
    }
  }

  const handleUserRoleChange = async (targetUser, newRole) => {
    setError('')
    try {
      await api.patch(`/auth/users/${targetUser._id}/status`, { role: newRole })
      setNotice(`Updated role for "${targetUser.email}" to ${newRole}.`)
      loadUsers()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update user role.'))
    }
  }

  const handleReviewByEmail = async (action) => {
    if (!reviewEmail.trim()) {
      setError('Please enter an email address to approve or deny.')
      return
    }
    setReviewSubmitting(true)
    setError('')
    try {
      const greeting =
        reviewGreeting.trim() ||
        (action === 'APPROVE'
          ? 'Vanakkam! Welcome to Kottravai Cluster. Your account is approved.'
          : 'Your access request was denied by an administrator.')

      const { data } = await api.post('/auth/users/review-email', {
        email: reviewEmail.trim(),
        action,
        greeting,
      })
      if (action === 'APPROVE') {
        fireConfetti({ preset: 'side-cannons' })
      }
      showGreeting({
        badge: action === 'APPROVE' ? 'Approved with Greeting' : 'Access Denied',
        title: action === 'APPROVE' ? 'User Approved!' : 'Access Denied',
        email: reviewEmail.trim(),
        greeting,
        tone: action === 'APPROVE' ? 'success' : 'danger',
      })
      setNotice(
        data?.message ||
          (action === 'APPROVE'
            ? `Approved ${reviewEmail.trim()} with greeting.`
            : `Denied ${reviewEmail.trim()}.`)
      )
      setReviewEmail('')
      loadUsers()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to process email approval.'))
    } finally {
      setReviewSubmitting(false)
    }
  }

  return (
    <section className="kt-page">
      <PageHeader
        kicker="Resources / Workforce"
        title="Artisans & Clusters"
        subtitle="Rural artisan directory, skill specializations, employment status, and cluster governance."
        actions={
          <>
            {tab === 'artisans' && canManage && (
              <button type="button" className="kt-btn kt-btn-primary" onClick={openCreateArtisan}>
                + Register Artisan
              </button>
            )}
            {tab === 'clusters' && isSuperAdmin && (
              <button type="button" className="kt-btn kt-btn-primary" onClick={openCreateCluster}>
                + New Cluster
              </button>
            )}
          </>
        }
      />

      <AlertBanner tone="error" message={error} onClose={() => setError('')} />
      <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />

      {canManage && (
        <div className="kt-tabs">
          <button
            type="button"
            className={`kt-tab${tab === 'artisans' ? ' is-active' : ''}`}
            onClick={() => setTab('artisans')}
          >
            Artisans
          </button>
          <button
            type="button"
            className={`kt-tab${tab === 'clusters' ? ' is-active' : ''}`}
            onClick={() => setTab('clusters')}
          >
            Clusters ({clusters.length})
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              className={`kt-tab${tab === 'users' ? ' is-active' : ''}`}
              onClick={() => setTab('users')}
            >
              User Approvals ({usersList.filter((u) => !u.isActive).length} pending)
            </button>
          )}
        </div>
      )}

      {tab === 'artisans' ? (
        <>
          {!isArtisan && (
            <div className="kt-toolbar">
              <input
                className="kt-input kt-search"
                placeholder="Search artisan name, code, or skill…"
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
                <option value="">All employment statuses</option>
                {EMPLOYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}

          {loading ? (
            <div className="kt-card">Loading artisans…</div>
          ) : artisans.length === 0 ? (
            <EmptyState
              title="No artisan profiles found"
              description={
                isArtisan
                  ? 'Your artisan profile is managed by your cluster administrator.'
                  : 'Register an artisan to link their user account and cluster.'
              }
            />
          ) : (
            <>
              <div className="kt-table-wrap">
                <table className="kt-table">
                  <thead>
                    <tr>
                      <th>Artisan</th>
                      <th>Cluster</th>
                      <th>Skills &amp; Experience</th>
                      <th>Joined</th>
                      <th>Status</th>
                      {canManage && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {artisans.map((a) => (
                      <tr key={a._id}>
                        <td>
                          <span className="kt-cell-main">{a.user?.name || 'Artisan'}</span>
                          <span className="kt-cell-sub kt-mono">
                            {a.artisanCode} · {a.phoneNumber}
                          </span>
                        </td>
                        <td>
                          <span className="kt-cell-main">{a.cluster?.clusterName || '—'}</span>
                          <span className="kt-cell-sub">{a.cluster?.village || ''}</span>
                        </td>
                        <td>
                          <span>{(a.skills || []).join(', ') || 'General craft'}</span>
                          <span className="kt-cell-sub">{a.experienceYears ?? 0} yrs experience</span>
                        </td>
                        <td>{formatDate(a.joiningDate)}</td>
                        <td>
                          <StatusBadge value={a.employmentStatus} />
                        </td>
                        {canManage && (
                          <td>
                            <div className="kt-actions">
                              {a.employmentStatus === 'INACTIVE' && (
                                <button
                                  type="button"
                                  className="kt-btn kt-btn-brass kt-btn-sm"
                                  onClick={() => handleArtisanStatusChange(a._id, 'ACTIVE')}
                                >
                                  Approve
                                </button>
                              )}
                              <button
                                type="button"
                                className="kt-btn kt-btn-secondary kt-btn-sm"
                                onClick={() => openEditArtisan(a)}
                              >
                                Edit
                              </button>
                              <select
                                className="kt-select"
                                style={{ height: 30, fontSize: '0.75rem', width: 'auto' }}
                                value={a.employmentStatus}
                                onChange={(e) => handleArtisanStatusChange(a._id, e.target.value)}
                              >
                                {EMPLOYMENT_STATUSES.map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar pagination={pagination} onPageChange={setPage} />
            </>
          )}
        </>
      ) : tab === 'clusters' ? (
        <>
          {clustersLoading ? (
            <div className="kt-card">Loading clusters…</div>
          ) : clusters.length === 0 ? (
            <EmptyState title="No clusters found" description="Create a manufacturing cluster to begin." />
          ) : (
            <div className="kt-table-wrap">
              <table className="kt-table">
                <thead>
                  <tr>
                    <th>Cluster</th>
                    <th>Location</th>
                    <th>Manager</th>
                    <th>Contact</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {clusters.map((c) => (
                    <tr key={c._id}>
                      <td>
                        <span className="kt-cell-main">{c.clusterName}</span>
                        <span className="kt-cell-sub kt-mono">{c.clusterCode}</span>
                      </td>
                      <td>{[c.village, c.district, c.state].filter(Boolean).join(', ')}</td>
                      <td>
                        <span className="kt-cell-main">{c.manager?.name || '—'}</span>
                        <span className="kt-cell-sub">{c.manager?.email || ''}</span>
                      </td>
                      <td>{c.contactNumber}</td>
                      <td>
                        <StatusBadge value={c.isActive ? 'ACTIVE' : 'INACTIVE'} />
                      </td>
                      <td>
                        <div className="kt-actions">
                          <button
                            type="button"
                            className="kt-btn kt-btn-secondary kt-btn-sm"
                            onClick={() => openEditCluster(c)}
                          >
                            Edit
                          </button>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              className="kt-btn kt-btn-secondary kt-btn-sm"
                              onClick={() => handleToggleClusterStatus(c)}
                            >
                              {c.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="kt-card" style={{ marginBottom: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                marginBottom: 12,
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem' }}>Approve or Deny Login by Email</h3>
                <p className="kt-cell-sub" style={{ margin: '4px 0 0' }}>
                  Enter a user&apos;s Gmail / email and a greeting message to approve or deny access.
                </p>
              </div>
              <ConfettiTrigger variant="outline" confetti={{ preset: 'side-cannons' }}>
                <SparklesIcon size={16} />
                Fire side cannons
              </ConfettiTrigger>
            </div>

            <div className="kt-form-grid" style={{ alignItems: 'end' }}>
              <div className="kt-field">
                <label>User Email *</label>
                <input
                  type="email"
                  className="kt-input"
                  placeholder="artisan@gmail.com"
                  value={reviewEmail}
                  onChange={(e) => setReviewEmail(e.target.value)}
                />
              </div>
              <div className="kt-field">
                <label>Greeting / Decision Message</label>
                <input
                  type="text"
                  className="kt-input"
                  placeholder="Vanakkam! Welcome to Kottravai Cluster."
                  value={reviewGreeting}
                  onChange={(e) => setReviewGreeting(e.target.value)}
                />
              </div>
              <div className="kt-actions" style={{ paddingBottom: 2 }}>
                <button
                  type="button"
                  className="kt-btn kt-btn-brass"
                  disabled={reviewSubmitting}
                  onClick={() => handleReviewByEmail('APPROVE')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <SparklesIcon size={15} />
                  {reviewSubmitting ? 'Saving…' : 'Approve with Greeting'}
                </button>
                <button
                  type="button"
                  className="kt-btn kt-btn-secondary"
                  disabled={reviewSubmitting}
                  onClick={() => handleReviewByEmail('DENY')}
                >
                  Deny
                </button>
              </div>
            </div>
          </div>

          {usersLoading ? (
            <div className="kt-card">Loading user approvals…</div>
          ) : usersList.length === 0 ? (
            <EmptyState
              title="No users found"
              description="First-time Google sign-ups will appear here for Super Admin approval."
            />
          ) : (
            <div className="kt-table-wrap">
              <table className="kt-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Auth Provider</th>
                    <th>Role</th>
                    <th>Greeting / Note</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {usersList.map((u) => {
                    const approvalLabel =
                      u.approvalStatus || (u.isActive ? 'APPROVED' : 'PENDING')
                    return (
                      <tr key={u._id}>
                        <td>
                          <span className="kt-cell-main">{u.name}</span>
                          <span className="kt-cell-sub">{u.email}</span>
                        </td>
                        <td>
                          <span className="kt-mono">{(u.authProvider || 'LOCAL').toUpperCase()}</span>
                        </td>
                        <td>
                          {u._id !== user?._id ? (
                            <select
                              className="kt-select"
                              aria-label={`Role for ${u.email}`}
                              value={u.role}
                              onChange={(e) => handleUserRoleChange(u, e.target.value)}
                              style={{ padding: '4px 8px', fontSize: 12 }}
                            >
                              {['SUPER_ADMIN', 'CLUSTER_MANAGER', 'ARTISAN', 'QUALITY_INSPECTOR', 'FINANCE_MANAGER'].map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="kt-mono">{u.role}</span>
                          )}
                        </td>
                        <td>
                          <span className="kt-cell-sub">
                            {u.approvalGreeting || '—'}
                          </span>
                        </td>
                        <td>
                          <StatusBadge value={approvalLabel} />
                        </td>
                        <td>
                          <div className="kt-actions">
                            {!u.isActive ? (
                              <>
                                <button
                                  type="button"
                                  className="kt-btn kt-btn-brass kt-btn-sm"
                                  onClick={() => handleUserApprovalDecision(u, 'APPROVE')}
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                                >
                                  <SparklesIcon size={14} />
                                  Approve
                                </button>
                                {approvalLabel !== 'DENIED' && u._id !== user?._id && (
                                  <button
                                    type="button"
                                    className="kt-btn kt-btn-secondary kt-btn-sm"
                                    onClick={() => handleUserApprovalDecision(u, 'DENY')}
                                  >
                                    Deny
                                  </button>
                                )}
                              </>
                            ) : u._id !== user?._id ? (
                              <button
                                type="button"
                                className="kt-btn kt-btn-secondary kt-btn-sm"
                                onClick={() => handleUserApprovalDecision(u, 'DENY')}
                              >
                                Deny / Deactivate
                              </button>
                            ) : (
                              <span className="kt-cell-sub">Current Super Admin</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Artisan Create/Edit Modal */}
      <Modal
        open={artisanModal}
        title={editingArtisan ? `Edit ${editingArtisan.artisanCode}` : 'Register New Artisan'}
        onClose={() => setArtisanModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setArtisanModal(false)}>
              Cancel
            </button>
            <button type="submit" form="artisan-form" className="kt-btn kt-btn-primary" disabled={savingArtisan}>
              {savingArtisan ? 'Saving…' : editingArtisan ? 'Save Changes' : 'Register Artisan'}
            </button>
          </>
        }
      >
        <form id="artisan-form" className="kt-form-grid" onSubmit={handleSaveArtisan}>
          {!editingArtisan && (
            <>
              <div className="kt-field">
                <label>Full Name *</label>
                <input
                  className="kt-input"
                  required
                  value={artisanForm.name}
                  onChange={(e) => setArtisanForm({ ...artisanForm, name: e.target.value })}
                />
              </div>
              <div className="kt-field">
                <label>Email *</label>
                <input
                  type="email"
                  className="kt-input"
                  required
                  value={artisanForm.email}
                  onChange={(e) => setArtisanForm({ ...artisanForm, email: e.target.value })}
                />
              </div>
              <div className="kt-field">
                <label>Password * (Aa1! min 8)</label>
                <input
                  type="password"
                  className="kt-input"
                  required
                  value={artisanForm.password}
                  onChange={(e) => setArtisanForm({ ...artisanForm, password: e.target.value })}
                />
              </div>
              <div className="kt-field">
                <label>Artisan Code *</label>
                <input
                  className="kt-input"
                  required
                  placeholder="ART-001"
                  value={artisanForm.artisanCode}
                  onChange={(e) => setArtisanForm({ ...artisanForm, artisanCode: e.target.value })}
                />
              </div>
              <div className="kt-field">
                <label>Cluster *</label>
                <select
                  className="kt-select"
                  required
                  value={artisanForm.cluster}
                  onChange={(e) => setArtisanForm({ ...artisanForm, cluster: e.target.value })}
                >
                  <option value="">Select cluster…</option>
                  {clusters.map((cl) => (
                    <option key={cl._id} value={cl._id}>
                      {cl.clusterName} ({cl.clusterCode})
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          <div className="kt-field">
            <label>Phone Number *</label>
            <input
              className="kt-input"
              required
              value={artisanForm.phoneNumber}
              onChange={(e) => setArtisanForm({ ...artisanForm, phoneNumber: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Experience (Years)</label>
            <input
              type="number"
              min={0}
              max={80}
              className="kt-input"
              value={artisanForm.experienceYears}
              onChange={(e) => setArtisanForm({ ...artisanForm, experienceYears: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Skills (comma-separated)</label>
            <input
              className="kt-input"
              placeholder="Weaving, Natural Dyeing, Terracotta"
              value={artisanForm.skills}
              onChange={(e) => setArtisanForm({ ...artisanForm, skills: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Address *</label>
            <input
              className="kt-input"
              required
              value={artisanForm.address}
              onChange={(e) => setArtisanForm({ ...artisanForm, address: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Cluster Modal */}
      <Modal
        open={clusterModal}
        title={editingCluster ? `Edit ${editingCluster.clusterName}` : 'New Cluster'}
        onClose={() => setClusterModal(false)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setClusterModal(false)}>
              Cancel
            </button>
            <button type="submit" form="cluster-form" className="kt-btn kt-btn-primary" disabled={savingCluster}>
              {savingCluster ? 'Saving…' : editingCluster ? 'Save Changes' : 'Create Cluster'}
            </button>
          </>
        }
      >
        <form id="cluster-form" className="kt-form-grid" onSubmit={handleSaveCluster}>
          <div className="kt-field">
            <label>Cluster Name *</label>
            <input
              className="kt-input"
              required
              value={clusterForm.clusterName}
              onChange={(e) => setClusterForm({ ...clusterForm, clusterName: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Cluster Code *</label>
            <input
              className="kt-input"
              required
              disabled={Boolean(editingCluster)}
              placeholder="CL-TN-01"
              value={clusterForm.clusterCode}
              onChange={(e) => setClusterForm({ ...clusterForm, clusterCode: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Village *</label>
            <input
              className="kt-input"
              required
              value={clusterForm.village}
              onChange={(e) => setClusterForm({ ...clusterForm, village: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>District *</label>
            <input
              className="kt-input"
              required
              value={clusterForm.district}
              onChange={(e) => setClusterForm({ ...clusterForm, district: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>State *</label>
            <input
              className="kt-input"
              required
              value={clusterForm.state}
              onChange={(e) => setClusterForm({ ...clusterForm, state: e.target.value })}
            />
          </div>
          <div className="kt-field">
            <label>Contact Number *</label>
            <input
              className="kt-input"
              required
              value={clusterForm.contactNumber}
              onChange={(e) => setClusterForm({ ...clusterForm, contactNumber: e.target.value })}
            />
          </div>
          {!editingCluster && (
            <div className="kt-field is-full">
              <label>Cluster Manager User ID *</label>
              <input
                className="kt-input kt-mono"
                required
                placeholder="Mongo ObjectId of a CLUSTER_MANAGER user"
                value={clusterForm.manager}
                onChange={(e) => setClusterForm({ ...clusterForm, manager: e.target.value })}
              />
            </div>
          )}
          <div className="kt-field is-full">
            <label>Address *</label>
            <input
              className="kt-input"
              required
              value={clusterForm.address}
              onChange={(e) => setClusterForm({ ...clusterForm, address: e.target.value })}
            />
          </div>
        </form>
      </Modal>
    </section>
  )
}
