import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import api from '../api/client.js'
import { getAccessibleSections } from '../auth/permissions.js'
import { formatUserRole, useAuth } from '../context/AuthContext.jsx'
import { AlertBanner, extractErrorMessage } from './ErpUI.jsx'
import { DEFAULT_WORKSPACE_ID, getWorkspaceClusterParams } from '../utils/workspace.js'
import { AppSidebarNav, KOTTRAVAI_SECTIONS } from './AppSidebarNav.jsx'
import { fireConfetti } from './ConfettiCannon.jsx'

const DEFAULT_WORKSPACE = {
  id: DEFAULT_WORKSPACE_ID,
  name: 'Kottravai Cluster',
  meta: 'Manufacturing workspace',
  mono: 'KC',
}

function makeMono(name = 'Kottravai Cluster') {
  const words = String(name).trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return 'KC'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

const NAV_ORDER = [
  '/overview', '/copilot', '/ml-insights', '/orders', '/customers', '/production', '/quality-control',
  '/inventory', '/procurement', '/artisans', '/attendance', '/payments',
]

function getDir(from, to) {
  const fi = NAV_ORDER.findIndex(p => from.startsWith(p))
  const ti = NAV_ORDER.findIndex(p => to.startsWith(p))
  if (fi === -1 || ti === -1) return 1
  return ti >= fi ? 1 : -1
}

function PageTransition({ children }) {
  const reduced = useReducedMotion()
  const location = useLocation()
  const prevPath = useRef(location.pathname)
  const dir = useRef(1)

  const from = prevPath.current
  const to = location.pathname
  if (from !== to) {
    dir.current = getDir(from, to)
    prevPath.current = to
  }

  if (reduced) return <>{children}</>
  return (
    <motion.div
      key={location.pathname}
      initial={{ rotateY: dir.current * 90, opacity: 0, scale: 0.95 }}
      animate={{ rotateY: 0, opacity: 1, scale: 1 }}
      exit={{ rotateY: dir.current * -90, opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      style={{ position: 'absolute', inset: 0, minHeight: 0, willChange: 'transform', transformStyle: 'preserve-3d', backfaceVisibility: 'hidden' }}
    >
      {children}
    </motion.div>
  )
}

export default function DashboardLayout() {
  const { user, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  const [workspaces, setWorkspaces] = useState([DEFAULT_WORKSPACE])
  const [workspaceId, setWorkspaceId] = useState(DEFAULT_WORKSPACE.id)
  const [lowStockCount, setLowStockCount] = useState(0)
  const [workspaceError, setWorkspaceError] = useState('')
  const [stockError, setStockError] = useState('')
  const activeWorkspace =
    workspaces.find((w) => w.id === workspaceId) || workspaces[0] || DEFAULT_WORKSPACE

  const activeItem = useMemo(() => {
    const all = getAccessibleSections(KOTTRAVAI_SECTIONS, user?.role).flatMap((s) => s.items)
    return all.find((item) => location.pathname.startsWith(item.path)) || all[0] || {
      id: 'overview',
      label: 'Overview',
      path: '/overview',
    }
  }, [location.pathname, user?.role])

  const activeSection = useMemo(() => {
    const visibleSections = getAccessibleSections(KOTTRAVAI_SECTIONS, user?.role)
    return (
      visibleSections.find((s) => s.items.some((i) => i.id === activeItem.id))?.label ||
      'WORKSPACE'
    )
  }, [activeItem.id, user?.role])

  useEffect(() => {
    if (sessionStorage.getItem('kottravai_just_logged_in') === '1') {
      sessionStorage.removeItem('kottravai_just_logged_in')
      const timer = window.setTimeout(() => {
        fireConfetti({ originX: 0.55, originY: 0.35 })
      }, 220)
      return () => window.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function loadWorkspaces() {
      try {
        let clusters = []
        if (user?.role === 'SUPER_ADMIN' || user?.role === 'CLUSTER_MANAGER') {
          const { data } = await api.get('/clusters', { params: { limit: 50, isActive: true } })
          clusters = data?.data?.clusters || []
        } else if (['FINANCE_MANAGER', 'QUALITY_INSPECTOR'].includes(user?.role)) {
          const { data } = await api.get('/artisans/me')
          clusters = data?.data?.clusters || []
        }

        const mapped = clusters.map((cluster) => ({
          id: cluster._id,
          name: cluster.clusterName || cluster.name || 'Cluster',
          meta:
            [cluster.village, cluster.district, cluster.state].filter(Boolean).join(', ') ||
            cluster.clusterCode ||
            'Manufacturing workspace',
          mono: makeMono(cluster.clusterName || cluster.name || 'KC'),
        }))
        if (!cancelled && mapped.length > 0) {
          setWorkspaces(mapped)
          setWorkspaceId((prev) =>
            mapped.some((workspace) => workspace.id === prev) ? prev : mapped[0].id
          )
        }
        if (!cancelled) setWorkspaceError('')
      } catch (err) {
        if (!cancelled) {
          setWorkspaces([DEFAULT_WORKSPACE])
          setWorkspaceError(extractErrorMessage(err, 'Failed to load cluster workspaces.'))
        }
      }
    }

    loadWorkspaces()
    return () => {
      cancelled = true
    }
  }, [user?.role])

  useEffect(() => {
    let cancelled = false
    api
      .get('/inventory/low-stock', {
        params: { limit: 1, ...getWorkspaceClusterParams(activeWorkspace) },
      })
      .then(({ data }) => {
        const total =
          data?.data?.pagination?.total ??
          data?.data?.total ??
          data?.data?.inventory?.length ??
          data?.data?.items?.length ??
          0
        if (!cancelled) setLowStockCount(Number(total) || 0)
        if (!cancelled) setStockError('')
      })
      .catch((err) => {
        if (!cancelled) {
          setLowStockCount(0)
          const msg = extractErrorMessage(err, 'Failed to load low-stock summary.')
          if (user?.role === 'ARTISAN' && msg.toLowerCase().includes('artisan profile not found')) {
            setStockError('')
          } else {
            setStockError(msg)
          }
        }
      })
    return () => {
      cancelled = true
    }
  }, [activeWorkspace?.id, user?.role])

  const handleNavigate = (item) => {
    if (item?.path) {
      navigate(item.path)
    }
  }

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="kt-shell">
      <style>{shellCss}</style>
      <AppSidebarNav
        workspaces={workspaces}
        workspaceId={workspaceId}
        onWorkspaceChange={setWorkspaceId}
        sections={getAccessibleSections(KOTTRAVAI_SECTIONS, user?.role)}
        activeId={activeItem.id}
        badges={lowStockCount > 0 ? { inventory: lowStockCount } : {}}
        user={{
          name: user?.name || 'Admin User',
          role: formatUserRole(user?.role),
          avatar: user?.avatar || '',
        }}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
      />
      <div className="kt-content-col">
        <header className="kt-topbar" aria-label="Workspace top navigation">
          <div className="kt-topbar-left">
            <span className="kt-topbar-sec">{activeSection}</span>
            <span className="kt-topbar-sep">/</span>
            <b className="kt-topbar-page">{activeItem.label}</b>
          </div>
          <div className="kt-topbar-right">
            <span className="kt-topbar-pill" title={activeWorkspace.meta}>
              <i>{activeWorkspace.mono}</i>
              <span>{activeWorkspace.name}</span>
            </span>
            {lowStockCount > 0 && (
              <button
                type="button"
                className="kt-topbar-alert"
                onClick={() => navigate('/inventory')}
              >
                {lowStockCount} low stock
              </button>
            )}
            <span className="kt-topbar-role">{formatUserRole(user?.role)}</span>
          </div>
        </header>

        {(workspaceError || stockError) && (
          <div style={{ padding: '8px 16px 0' }}>
            <AlertBanner
              tone="error"
              message={[workspaceError, stockError].filter(Boolean).join(' ')}
              onClose={() => {
                setWorkspaceError('')
                setStockError('')
              }}
            />
          </div>
        )}

        <main className="kt-main">
          <AnimatePresence mode="sync" initial={false}>
            <PageTransition key={location.pathname}>
              <Outlet context={{ activeWorkspace, activeItem }} />
            </PageTransition>
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}

const sans = `ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif`
const mono = `ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace`

const shellCss = `
.kt-shell {
  display: flex;
  min-height: 100vh;
  margin: 0;
  padding: 0;
  background: #f3efe5;
  color: #10241c;
  font: 400 14px/1.45 ${sans};
}
.kt-shell *, .kt-shell *::before, .kt-shell *::after {
  box-sizing: border-box;
}
.kt-content-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.kt-topbar {
  position: sticky;
  top: 0;
  z-index: 25;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  height: 58px;
  padding: 0 40px;
  background: rgba(243, 239, 229, 0.88);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid #e0d9c8;
}
.kt-topbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.kt-topbar-sec {
  font: 600 0.7rem/1 ${mono};
  letter-spacing: 0.08em;
  color: #5b6b61;
}
.kt-topbar-sep {
  color: #9aab9f;
}
.kt-topbar-page {
  font: 600 0.9rem/1 ${sans};
  color: #10241c;
}
.kt-topbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.kt-topbar-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 4px 10px 4px 4px;
  border: 1px solid #dfd7c5;
  border-radius: 9999px;
  background: #fbf9f3;
  font: 500 0.78rem/1 ${sans};
  color: #10241c;
}
.kt-topbar-pill i {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 9999px;
  background: #10241c;
  color: #c9a35c;
  font: 700 0.65rem/1 ${mono};
  font-style: normal;
}
.kt-topbar-alert {
  padding: 5px 10px;
  border: 1px solid #dfc99c;
  border-radius: 9999px;
  background: #faeccf;
  color: #6b4e16;
  font: 600 0.72rem/1 ${mono};
  cursor: pointer;
}
.kt-topbar-role {
  font: 500 0.72rem/1 ${mono};
  color: #5b6b61;
  padding: 5px 9px;
  border-radius: 7px;
  background: #eae4d4;
}
.kt-main {
  flex: 1;
  min-width: 0;
  position: relative;
  overflow-x: hidden;
  overflow-y: auto;
  margin: 0;
  padding: 0;
  perspective: 1200px;
}
.kt-main > * {
  padding: 28px 40px 80px;
  overflow-y: auto;
}
@media (max-width: 860px) {
  .kt-shell {
    display: block;
  }
  .kt-topbar {
    padding: 0 16px;
    height: auto;
    min-height: 50px;
    padding-top: 8px;
    padding-bottom: 8px;
  }
  .kt-topbar-role {
    display: none;
  }
  .kt-main {
    padding: 0;
    min-height: calc(100vh - 50px);
  }
  .kt-main > * {
    padding: 20px 16px 60px;
  }
}
`
