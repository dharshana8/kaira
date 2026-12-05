import { useCallback, useEffect, useState } from 'react'
import api from '../api/client.js'
import {
  AlertBanner,
  EmptyState,
  Modal,
  PageHeader,
  PaginationBar,
  StatusBadge,
  extractErrorMessage,
  formatDateTime,
  isManagerOrAdmin,
} from '../components/ErpUI.jsx'
import { useAuth } from '../context/AuthContext.jsx'

const BREAK_TYPES = ['LUNCH', 'TEA', 'PERSONAL', 'OTHER']

export default function AttendancePage() {
  const { user } = useAuth()
  const isArtisan = user?.role === 'ARTISAN'
  const canManage = isManagerOrAdmin(user?.role)

  const [tab, setTab] = useState(isArtisan ? 'my-attendance' : 'records')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [records, setRecords] = useState([])
  const [corrections, setCorrections] = useState([])
  const [clusters, setClusters] = useState([])
  const [selectedClusterId, setSelectedClusterId] = useState('')
  const [policy, setPolicy] = useState(null)
  const [policyForm, setPolicyForm] = useState({
    shiftStartTime: '09:00',
    shiftEndTime: '17:30',
    graceMinutes: 15,
    standardWorkMinutes: 480,
    fullDayThresholdMinutes: 450,
    halfDayThresholdMinutes: 240,
    maxBreakMinutes: 60,
    earlyCheckInBufferMinutes: 120,
    timezone: 'Asia/Kolkata',
  })

  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState(null)
  const [breakType, setBreakType] = useState('LUNCH')
  const [manualCode, setManualCode] = useState('')
  const [artisanProfile, setArtisanProfile] = useState(undefined)
  const [onboardingClusters, setOnboardingClusters] = useState([])
  const [onboardingForm, setOnboardingForm] = useState({
    cluster: '',
    phoneNumber: '',
    address: '',
    skills: '',
    experienceYears: 0,
  })
  const [savingOnboarding, setSavingOnboarding] = useState(false)

  // Correction submission modal (Artisan)
  const [corrModalTarget, setCorrModalTarget] = useState(null)
  const [corrForm, setCorrForm] = useState({
    requestType: 'MISSED_CHECK_OUT',
    checkOutTime: '',
    reason: '',
  })

  // Rejection modal (Manager)
  const [rejectTarget, setRejectTarget] = useState(null)
  const [rejectComments, setRejectComments] = useState('')

  useEffect(() => {
    if (isArtisan && (tab === 'records' || tab === 'corrections' || tab === 'policy')) {
      setTab('my-attendance')
    }
  }, [isArtisan, tab])

  const loadData = useCallback(async () => {
    if (!user) return
    if (tab === 'my-attendance' && isArtisan && artisanProfile === undefined) {
      return
    }
    if (tab === 'my-attendance' && isArtisan && artisanProfile === null) {
      setRecords([])
      setPagination(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      if (tab === 'my-attendance') {
        const { data } = await api.get('/attendance/my', { params: { page, limit: 12 } })
        setRecords(data?.data?.records || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'records') {
        const { data } = await api.get('/attendance', { params: { page, limit: 15 } })
        setRecords(data?.data?.records || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'my-corrections') {
        const { data } = await api.get('/attendance/corrections/my', { params: { page, limit: 12 } })
        setCorrections(data?.data?.corrections || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'corrections') {
        const { data } = await api.get('/attendance/corrections', { params: { page, limit: 15 } })
        setCorrections(data?.data?.corrections || [])
        setPagination(data?.data?.pagination || null)
      } else if (tab === 'policy' && selectedClusterId) {
        const { data } = await api.get(`/attendance/shift-policy/${selectedClusterId}`)
        const p = data?.data?.policy
        setPolicy(p)
        if (p) {
          setPolicyForm({
            shiftStartTime: p.shiftStartTime || '09:00',
            shiftEndTime: p.shiftEndTime || '17:30',
            graceMinutes: p.graceMinutes ?? 15,
            standardWorkMinutes: p.standardWorkMinutes ?? 480,
            fullDayThresholdMinutes: p.fullDayThresholdMinutes ?? 450,
            halfDayThresholdMinutes: p.halfDayThresholdMinutes ?? 240,
            maxBreakMinutes: p.maxBreakMinutes ?? 60,
            earlyCheckInBufferMinutes: p.earlyCheckInBufferMinutes ?? 120,
            timezone: p.timezone || 'Asia/Kolkata',
          })
        }
      }
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load attendance data.'))
    } finally {
      setLoading(false)
    }
  }, [tab, page, selectedClusterId, user, isArtisan, artisanProfile])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    if (!isArtisan) return
    api
      .get('/artisans/me')
      .then(({ data }) => {
        const prof = data?.data?.artisan || null
        const cls = data?.data?.clusters || []
        setArtisanProfile(prof)
        setOnboardingClusters(cls)
        if (prof?.artisanCode) {
          setManualCode((prev) => prev || prof.artisanCode)
        }
        if (!prof && cls.length > 0) {
          setOnboardingForm((f) => ({ ...f, cluster: f.cluster || cls[0]._id }))
        }
      })
      .catch(() => setArtisanProfile(null))
  }, [isArtisan])

  useEffect(() => {
    if (!canManage) return
    api
      .get('/clusters', { params: { limit: 50, isActive: true } })
      .then(({ data }) => {
        const list = data?.data?.clusters || []
        setClusters(list)
        if (list.length > 0) setSelectedClusterId((prev) => prev || list[0]._id)
      })
      .catch(() => {})
  }, [canManage])

  const handleCompleteOnboarding = async (e) => {
    e.preventDefault()
    setSavingOnboarding(true)
    setError('')
    try {
      const skills = onboardingForm.skills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const { data } = await api.post('/artisans/me', {
        cluster: onboardingForm.cluster,
        phoneNumber: onboardingForm.phoneNumber.trim(),
        address: onboardingForm.address.trim(),
        skills,
        experienceYears: Number(onboardingForm.experienceYears || 0),
      })
      setArtisanProfile(data?.data?.artisan || null)
      setNotice('Profile submitted! Waiting for Super Admin / Cluster Manager approval before check-in.')
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to complete artisan profile.'))
    } finally {
      setSavingOnboarding(false)
    }
  }

  const openSession = isArtisan
    ? records.find((r) => r.status === 'CHECKED_IN' || r.status === 'ON_BREAK')
    : null

  const handleShiftAction = async (endpoint, body = {}) => {
    setError('')
    try {
      const { data } = await api.post(`/attendance/${endpoint}`, body)
      setNotice(data?.message || 'Shift updated.')
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Shift action failed.'))
    }
  }

  const handleSubmitCorrection = async (e) => {
    e.preventDefault()
    if (!corrModalTarget) return
    setError('')
    try {
      await api.post('/attendance/corrections', {
        attendance: corrModalTarget._id,
        requestType: corrForm.requestType,
        reason: corrForm.reason.trim(),
        checkOutTime: corrForm.checkOutTime ? new Date(corrForm.checkOutTime).toISOString() : undefined,
      })
      setNotice('Attendance correction request submitted.')
      setCorrModalTarget(null)
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to submit correction request.'))
    }
  }

  const handleCancelCorrection = async (id) => {
    setError('')
    try {
      await api.patch(`/attendance/corrections/${id}/cancel`)
      setNotice('Correction request cancelled.')
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to cancel correction.'))
    }
  }

  const handleApproveCorrection = async (id) => {
    setError('')
    try {
      await api.patch(`/attendance/corrections/${id}/approve`, {
        reviewerComments: 'Approved via workspace',
      })
      setNotice('Correction approved and attendance recalculated.')
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to approve correction.'))
    }
  }

  const handleRejectCorrection = async (e) => {
    e.preventDefault()
    if (!rejectTarget) return
    setError('')
    try {
      await api.patch(`/attendance/corrections/${rejectTarget._id}/reject`, {
        reviewerComments: rejectComments.trim(),
      })
      setNotice('Correction rejected.')
      setRejectTarget(null)
      setRejectComments('')
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to reject correction.'))
    }
  }

  const handleSavePolicy = async (e) => {
    e.preventDefault()
    if (!selectedClusterId) return
    setError('')
    try {
      await api.put(`/attendance/shift-policy/${selectedClusterId}`, {
        shiftStartTime: policyForm.shiftStartTime,
        shiftEndTime: policyForm.shiftEndTime,
        graceMinutes: Number(policyForm.graceMinutes),
        standardWorkMinutes: Number(policyForm.standardWorkMinutes),
        fullDayThresholdMinutes: Number(policyForm.fullDayThresholdMinutes),
        halfDayThresholdMinutes: Number(policyForm.halfDayThresholdMinutes),
        maxBreakMinutes: Number(policyForm.maxBreakMinutes),
        earlyCheckInBufferMinutes: Number(policyForm.earlyCheckInBufferMinutes),
        timezone: policyForm.timezone.trim(),
      })
      setNotice('Cluster shift policy saved.')
      loadData()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to save shift policy.'))
    }
  }

  return (
    <section className="kt-page">
      <PageHeader
        kicker="Workforce & Finance / Attendance"
        title="Attendance & Shifts"
        subtitle="Daily artisan check-in/out, break tracking, shift policies, and correction approvals."
      />

      <AlertBanner tone="error" message={error} onClose={() => setError('')} />
      <AlertBanner tone="success" message={notice} onClose={() => setNotice('')} />

      {isArtisan && artisanProfile === null && (
        <div className="kt-card" style={{ marginBottom: 18 }}>
          <p className="kt-card-title">Complete Your Artisan Profile to Enable Check-In</p>
          <p className="kt-subtitle" style={{ marginBottom: 14 }}>
            Your Google account is signed in. Select your manufacturing cluster and contact details once to link your Artisan profile.
          </p>
          <form className="kt-form-grid" onSubmit={handleCompleteOnboarding}>
            <div className="kt-field">
              <label>Cluster *</label>
              <select
                className="kt-select"
                required
                value={onboardingForm.cluster}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, cluster: e.target.value })}
              >
                <option value="">Select cluster…</option>
                {onboardingClusters.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.clusterName} ({c.clusterCode})
                  </option>
                ))}
              </select>
            </div>
            <div className="kt-field">
              <label>Phone Number *</label>
              <input
                className="kt-input"
                required
                placeholder="+91 9876543210"
                value={onboardingForm.phoneNumber}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, phoneNumber: e.target.value })}
              />
            </div>
            <div className="kt-field">
              <label>Skills (comma-separated)</label>
              <input
                className="kt-input"
                placeholder="Weaving, Dyeing, Pottery"
                value={onboardingForm.skills}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, skills: e.target.value })}
              />
            </div>
            <div className="kt-field">
              <label>Experience (Years)</label>
              <input
                type="number"
                min={0}
                max={80}
                className="kt-input"
                value={onboardingForm.experienceYears}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, experienceYears: e.target.value })}
              />
            </div>
            <div className="kt-field is-full">
              <label>Address *</label>
              <input
                className="kt-input"
                required
                placeholder="Village, District, State"
                value={onboardingForm.address}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, address: e.target.value })}
              />
            </div>
            <div className="is-full" style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="kt-btn kt-btn-primary" disabled={savingOnboarding}>
                {savingOnboarding ? 'Saving Profile…' : 'Save Profile & Unlock Check-In'}
              </button>
            </div>
          </form>
        </div>
      )}

      {(isArtisan || canManage) && (
        <div className="kt-card" style={{ marginBottom: 18 }}>
          <p className="kt-card-title">Worker Code Check-In (Instant — No Approval Needed)</p>
          <p className="kt-cell-sub" style={{ margin: '0 0 12px' }}>
            Enter the manually provided Artisan Code to record check-in or check-out time immediately without pending approval.
          </p>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              className="kt-input kt-mono"
              style={{ maxWidth: 240, textTransform: 'uppercase' }}
              placeholder="Enter Artisan Code (e.g. ART-001)"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value.toUpperCase())}
            />
            <button
              type="button"
              className="kt-btn kt-btn-primary"
              disabled={!manualCode.trim()}
              onClick={() =>
                handleShiftAction('check-in', {
                  source: 'WEB',
                  artisanCode: manualCode.trim().toUpperCase(),
                })
              }
            >
              Check In with Code
            </button>
            <button
              type="button"
              className="kt-btn kt-btn-secondary"
              disabled={!manualCode.trim()}
              onClick={() =>
                handleShiftAction('check-out', {
                  artisanCode: manualCode.trim().toUpperCase(),
                })
              }
            >
              Check Out with Code
            </button>
          </div>
        </div>
      )}

      {isArtisan && artisanProfile && artisanProfile.employmentStatus !== 'ACTIVE' && (
        <AlertBanner
          tone="info"
          message={`Your Artisan profile (${artisanProfile.artisanCode} · ${artisanProfile.cluster?.clusterName || 'Cluster'}) is currently ${artisanProfile.employmentStatus}. A Super Admin or Cluster Manager must activate your account in Artisans & Clusters before you can check in.`}
        />
      )}

      {isArtisan && artisanProfile && artisanProfile.employmentStatus === 'ACTIVE' && (
        <div className="kt-card" style={{ marginBottom: 18 }}>
          <p className="kt-card-title">Live Shift Console</p>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <div>
              <b style={{ fontSize: '1.05rem' }}>
                {openSession
                  ? `Active session (${openSession.attendanceDate})`
                  : 'No active check-in session'}
              </b>
              <span className="kt-cell-sub">
                {openSession
                  ? `Checked in at ${formatDateTime(openSession.checkInTime)} · Break used: ${openSession.totalBreakMinutes ?? 0}m`
                  : 'Clock in when starting your shift'}
              </span>
            </div>
            <div className="kt-actions">
              {!openSession && (
                <button
                  type="button"
                  className="kt-btn kt-btn-primary"
                  onClick={() =>
                    handleShiftAction('check-in', {
                      source: 'WEB',
                      artisanCode: (manualCode || artisanProfile.artisanCode || '').trim().toUpperCase(),
                    })
                  }
                >
                  Check In
                </button>
              )}
              {openSession?.status === 'CHECKED_IN' && (
                <>
                  <select
                    className="kt-select"
                    style={{ width: 'auto' }}
                    value={breakType}
                    onChange={(e) => setBreakType(e.target.value)}
                  >
                    {BREAK_TYPES.map((bt) => (
                      <option key={bt} value={bt}>
                        {bt}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="kt-btn kt-btn-brass"
                    onClick={() => handleShiftAction('breaks/start', { breakType })}
                  >
                    Start Break
                  </button>
                </>
              )}
              {openSession?.status === 'ON_BREAK' && (
                <button
                  type="button"
                  className="kt-btn kt-btn-brass"
                  onClick={() => handleShiftAction('breaks/end')}
                >
                  End Break
                </button>
              )}
              {openSession && (
                <button
                  type="button"
                  className="kt-btn kt-btn-secondary"
                  onClick={() => handleShiftAction('check-out', {})}
                >
                  Check Out
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="kt-tabs">
        {isArtisan ? (
          <>
            <button
              type="button"
              className={`kt-tab${tab === 'my-attendance' ? ' is-active' : ''}`}
              onClick={() => {
                setTab('my-attendance')
                setPage(1)
              }}
            >
              My Attendance
            </button>
            <button
              type="button"
              className={`kt-tab${tab === 'my-corrections' ? ' is-active' : ''}`}
              onClick={() => {
                setTab('my-corrections')
                setPage(1)
              }}
            >
              My Corrections
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`kt-tab${tab === 'records' ? ' is-active' : ''}`}
              onClick={() => {
                setTab('records')
                setPage(1)
              }}
            >
              Attendance Log
            </button>
            <button
              type="button"
              className={`kt-tab${tab === 'corrections' ? ' is-active' : ''}`}
              onClick={() => {
                setTab('corrections')
                setPage(1)
              }}
            >
              Correction Requests
            </button>
            {canManage && (
              <button
                type="button"
                className={`kt-tab${tab === 'policy' ? ' is-active' : ''}`}
                onClick={() => setTab('policy')}
              >
                Shift Policy
              </button>
            )}
          </>
        )}
      </div>

      {loading ? (
        <div className="kt-card">Loading attendance…</div>
      ) : tab === 'my-attendance' || tab === 'records' ? (
        records.length === 0 ? (
          <EmptyState title="No attendance records" description="Attendance sessions will appear once artisans check in." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Date</th>
                  {!isArtisan && <th>Artisan</th>}
                  <th>Check In / Out</th>
                  <th>Breaks &amp; Net</th>
                  <th>Status</th>
                  <th>Approval</th>
                  {isArtisan && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r._id}>
                    <td className="kt-mono">{r.attendanceDate}</td>
                    {!isArtisan && (
                      <td>
                        <span className="kt-cell-main">{r.artisan?.user?.name || r.user?.name || 'Artisan'}</span>
                        <span className="kt-cell-sub kt-mono">{r.artisan?.artisanCode || r.cluster?.clusterName || ''}</span>
                      </td>
                    )}
                    <td>
                      <span>{formatDateTime(r.checkInTime)}</span>
                      <span className="kt-cell-sub">Out: {formatDateTime(r.checkOutTime)}</span>
                    </td>
                    <td className="kt-mono">
                      {r.netWorkedMinutes ?? 0}m net · {r.totalBreakMinutes ?? 0}m break
                      {r.isLate && <span className="kt-cell-sub">Late by {r.lateByMinutes}m</span>}
                    </td>
                    <td>
                      <StatusBadge value={r.status} />
                    </td>
                    <td>
                      <StatusBadge value={r.approvalStatus} />
                    </td>
                    {isArtisan && artisanProfile === null && (
        <div className="kt-card" style={{ marginBottom: 18 }}>
          <p className="kt-card-title">Complete Your Artisan Profile to Enable Check-In</p>
          <p className="kt-subtitle" style={{ marginBottom: 14 }}>
            Your Google account is signed in. Select your manufacturing cluster and contact details once to link your Artisan profile.
          </p>
          <form className="kt-form-grid" onSubmit={handleCompleteOnboarding}>
            <div className="kt-field">
              <label>Cluster *</label>
              <select
                className="kt-select"
                required
                value={onboardingForm.cluster}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, cluster: e.target.value })}
              >
                <option value="">Select cluster…</option>
                {onboardingClusters.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.clusterName} ({c.clusterCode})
                  </option>
                ))}
              </select>
            </div>
            <div className="kt-field">
              <label>Phone Number *</label>
              <input
                className="kt-input"
                required
                placeholder="+91 9876543210"
                value={onboardingForm.phoneNumber}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, phoneNumber: e.target.value })}
              />
            </div>
            <div className="kt-field">
              <label>Skills (comma-separated)</label>
              <input
                className="kt-input"
                placeholder="Weaving, Dyeing, Pottery"
                value={onboardingForm.skills}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, skills: e.target.value })}
              />
            </div>
            <div className="kt-field">
              <label>Experience (Years)</label>
              <input
                type="number"
                min={0}
                max={80}
                className="kt-input"
                value={onboardingForm.experienceYears}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, experienceYears: e.target.value })}
              />
            </div>
            <div className="kt-field is-full">
              <label>Address *</label>
              <input
                className="kt-input"
                required
                placeholder="Village, District, State"
                value={onboardingForm.address}
                onChange={(e) => setOnboardingForm({ ...onboardingForm, address: e.target.value })}
              />
            </div>
            <div className="is-full" style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="kt-btn kt-btn-primary" disabled={savingOnboarding}>
                {savingOnboarding ? 'Saving Profile…' : 'Save Profile & Unlock Check-In'}
              </button>
            </div>
          </form>
        </div>
      )}

      {(isArtisan || canManage) && (
        <div className="kt-card" style={{ marginBottom: 18 }}>
          <p className="kt-card-title">Worker Code Check-In (Instant — No Approval Needed)</p>
          <p className="kt-cell-sub" style={{ margin: '0 0 12px' }}>
            Enter the manually provided Artisan Code to record check-in or check-out time immediately without pending approval.
          </p>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              className="kt-input kt-mono"
              style={{ maxWidth: 240, textTransform: 'uppercase' }}
              placeholder="Enter Artisan Code (e.g. ART-001)"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value.toUpperCase())}
            />
            <button
              type="button"
              className="kt-btn kt-btn-primary"
              disabled={!manualCode.trim()}
              onClick={() =>
                handleShiftAction('check-in', {
                  source: 'WEB',
                  artisanCode: manualCode.trim().toUpperCase(),
                })
              }
            >
              Check In with Code
            </button>
            <button
              type="button"
              className="kt-btn kt-btn-secondary"
              disabled={!manualCode.trim()}
              onClick={() =>
                handleShiftAction('check-out', {
                  artisanCode: manualCode.trim().toUpperCase(),
                })
              }
            >
              Check Out with Code
            </button>
          </div>
        </div>
      )}

      {isArtisan && artisanProfile && artisanProfile.employmentStatus !== 'ACTIVE' && (
        <AlertBanner
          tone="info"
          message={`Your Artisan profile (${artisanProfile.artisanCode} · ${artisanProfile.cluster?.clusterName || 'Cluster'}) is currently ${artisanProfile.employmentStatus}. A Super Admin or Cluster Manager must activate your account in Artisans & Clusters before you can check in.`}
        />
      )}

      {isArtisan && artisanProfile && artisanProfile.employmentStatus === 'ACTIVE' && (
                      <td>
                        {r.approvalStatus !== 'CORRECTION_REQUESTED' && (
                          <button
                            type="button"
                            className="kt-btn kt-btn-secondary kt-btn-sm"
                            onClick={() => {
                              setCorrModalTarget(r)
                              setCorrForm({
                                requestType: 'MISSED_CHECK_OUT',
                                checkOutTime: '',
                                reason: '',
                              })
                            }}
                          >
                            Request Correction
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === 'my-corrections' || tab === 'corrections' ? (
        corrections.length === 0 ? (
          <EmptyState title="No correction requests" description="Submitted missed check-out and break adjustments appear here." />
        ) : (
          <div className="kt-table-wrap">
            <table className="kt-table">
              <thead>
                <tr>
                  <th>Date</th>
                  {!isArtisan && <th>Artisan</th>}
                  <th>Type</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Sync</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {corrections.map((c) => (
                  <tr key={c._id}>
                    <td className="kt-mono">{c.attendanceDate}</td>
                    {!isArtisan && (
                      <td>
                        <span className="kt-cell-main">{c.artisan?.user?.name || 'Artisan'}</span>
                        <span className="kt-cell-sub kt-mono">{c.artisan?.artisanCode || ''}</span>
                      </td>
                    )}
                    <td>
                      <StatusBadge value={c.requestType} tone="brass" />
                    </td>
                    <td>{c.reason}</td>
                    <td>
                      <StatusBadge value={c.status} />
                    </td>
                    <td>
                      <StatusBadge value={c.syncState} />
                    </td>
                    <td>
                      <div className="kt-actions">
                        {isArtisan && c.status === 'PENDING' && (
                          <button
                            type="button"
                            className="kt-btn kt-btn-danger kt-btn-sm"
                            onClick={() => handleCancelCorrection(c._id)}
                          >
                            Cancel
                          </button>
                        )}
                        {canManage && c.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              className="kt-btn kt-btn-primary kt-btn-sm"
                              onClick={() => handleApproveCorrection(c._id)}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="kt-btn kt-btn-danger kt-btn-sm"
                              onClick={() => {
                                setRejectTarget(c)
                                setRejectComments('')
                              }}
                            >
                              Reject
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
        )
      ) : (
        <div className="kt-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
            <p className="kt-card-title" style={{ margin: 0 }}>
              Cluster Shift Policy {policy?.crossesMidnight ? '(Overnight Shift)' : ''}
            </p>
            <select
              className="kt-select"
              style={{ width: 'auto' }}
              value={selectedClusterId}
              onChange={(e) => setSelectedClusterId(e.target.value)}
            >
              {clusters.map((cl) => (
                <option key={cl._id} value={cl._id}>
                  {cl.clusterName} ({cl.clusterCode})
                </option>
              ))}
            </select>
          </div>

          <form className="kt-form-grid" onSubmit={handleSavePolicy}>
            <div className="kt-field">
              <label>Shift Start (HH:mm)</label>
              <input
                className="kt-input kt-mono"
                value={policyForm.shiftStartTime}
                onChange={(e) => setPolicyForm({ ...policyForm, shiftStartTime: e.target.value })}
              />
            </div>
            <div className="kt-field">
              <label>Shift End (HH:mm)</label>
              <input
                className="kt-input kt-mono"
                value={policyForm.shiftEndTime}
                onChange={(e) => setPolicyForm({ ...policyForm, shiftEndTime: e.target.value })}
              />
            </div>
            <div className="kt-field">
              <label>Grace Minutes</label>
              <input
                type="number"
                className="kt-input"
                value={policyForm.graceMinutes}
                onChange={(e) => setPolicyForm({ ...policyForm, graceMinutes: e.target.value })}
              />
            </div>
            <div className="kt-field">
              <label>Max Break Minutes</label>
              <input
                type="number"
                className="kt-input"
                value={policyForm.maxBreakMinutes}
                onChange={(e) => setPolicyForm({ ...policyForm, maxBreakMinutes: e.target.value })}
              />
            </div>
            <div className="kt-field">
              <label>Standard Work Minutes</label>
              <input
                type="number"
                className="kt-input"
                value={policyForm.standardWorkMinutes}
                onChange={(e) => setPolicyForm({ ...policyForm, standardWorkMinutes: e.target.value })}
              />
            </div>
            <div className="kt-field">
              <label>Timezone</label>
              <input
                className="kt-input kt-mono"
                value={policyForm.timezone}
                onChange={(e) => setPolicyForm({ ...policyForm, timezone: e.target.value })}
              />
            </div>
            <div className="is-full" style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="kt-btn kt-btn-primary">
                Save Shift Policy
              </button>
            </div>
          </form>
        </div>
      )}

      {tab !== 'policy' && <PaginationBar pagination={pagination} onPageChange={setPage} />}

      {/* Artisan Correction Modal */}
      <Modal
        open={Boolean(corrModalTarget)}
        title={`Correction Request · ${corrModalTarget?.attendanceDate || ''}`}
        onClose={() => setCorrModalTarget(null)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setCorrModalTarget(null)}>
              Cancel
            </button>
            <button type="submit" form="corr-form" className="kt-btn kt-btn-primary">
              Submit Request
            </button>
          </>
        }
      >
        <form id="corr-form" className="kt-form-grid" onSubmit={handleSubmitCorrection}>
          <div className="kt-field is-full">
            <label>Correction Type</label>
            <select
              className="kt-select"
              value={corrForm.requestType}
              onChange={(e) => setCorrForm({ ...corrForm, requestType: e.target.value })}
            >
              <option value="MISSED_CHECK_OUT">MISSED_CHECK_OUT</option>
            </select>
          </div>
          <div className="kt-field is-full">
            <label>Actual Check-Out Time *</label>
            <input
              type="datetime-local"
              className="kt-input"
              required
              value={corrForm.checkOutTime}
              onChange={(e) => setCorrForm({ ...corrForm, checkOutTime: e.target.value })}
            />
          </div>
          <div className="kt-field is-full">
            <label>Reason * (min 5 chars)</label>
            <textarea
              className="kt-textarea"
              required
              minLength={5}
              value={corrForm.reason}
              onChange={(e) => setCorrForm({ ...corrForm, reason: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {/* Reject Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        title="Reject Correction Request"
        onClose={() => setRejectTarget(null)}
        footer={
          <>
            <button type="button" className="kt-btn kt-btn-secondary" onClick={() => setRejectTarget(null)}>
              Cancel
            </button>
            <button type="submit" form="reject-corr-form" className="kt-btn kt-btn-danger">
              Confirm Reject
            </button>
          </>
        }
      >
        <form id="reject-corr-form" className="kt-field" onSubmit={handleRejectCorrection}>
          <label>Reviewer Comments * (min 5 chars)</label>
          <textarea
            className="kt-textarea"
            required
            minLength={5}
            value={rejectComments}
            onChange={(e) => setRejectComments(e.target.value)}
          />
        </form>
      </Modal>
    </section>
  )
}
