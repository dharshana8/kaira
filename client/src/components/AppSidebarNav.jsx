import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'

export const KOTTRAVAI_SECTIONS = [
  {
    id: 'workspace',
    label: 'WORKSPACE',
    items: [
      { id: 'overview', label: 'Overview', icon: 'overview', path: '/overview' },
      { id: 'copilot', label: 'AI Copilot', icon: 'copilot', path: '/copilot' },
      { id: 'ml-insights', label: 'ML Insights', icon: 'ml-insights', path: '/ml-insights' },
    ],
  },
  {
    id: 'operations',
    label: 'OPERATIONS',
    items: [
      { id: 'orders', label: 'Orders', icon: 'orders', path: '/orders' },
      { id: 'customers', label: 'Customers', icon: 'customers', path: '/customers' },
      { id: 'production', label: 'Production', icon: 'production', path: '/production' },
      { id: 'quality', label: 'Quality Control', icon: 'quality', path: '/quality-control' },
      { id: 'delivery', label: 'Delivery', icon: 'delivery', path: '/delivery' },
    ],
  },
  {
    id: 'resources',
    label: 'RESOURCES',
    items: [
      { id: 'inventory', label: 'Inventory', icon: 'inventory', path: '/inventory' },
      { id: 'procurement', label: 'Procurement', icon: 'procurement', path: '/procurement' },
      { id: 'artisans', label: 'Artisans', icon: 'artisans', path: '/artisans' },
    ],
  },
  {
    id: 'workforce-finance',
    label: 'WORKFORCE & FINANCE',
    items: [
      { id: 'attendance', label: 'Attendance', icon: 'attendance', path: '/attendance' },
      { id: 'payments', label: 'Payments', icon: 'payments', path: '/payments' },
    ],
  },
]

const DEFAULT_WORKSPACES = [
  {
    id: 'kottravai-default',
    name: 'Kottravai Cluster',
    meta: 'Manufacturing workspace',
    mono: 'KC',
  },
]

function Icon({ name }) {
  const p = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }

  const icons = {
    overview: (
      <>
        <path d="M3.5 8.5 10 3.5l6.5 5V16a.5.5 0 0 1-.5.5h-3.5v-5h-5v5H4a.5.5 0 0 1-.5-.5z" {...p} />
      </>
    ),
    copilot: (
      <>
        <path d="m10 2.5 1.6 5.2 5.2 1.6-5.2 1.6-1.6 5.2-1.6-5.2-5.2-1.6 5.2-1.6L10 2.5z" {...p} />
        <path d="m15.5 2.5.7 2.3 2.3.7-2.3.7-.7 2.3-.7-2.3-2.3-.7 2.3-.7.7-2.3z" {...p} />
      </>
    ),
    'ml-insights': (
      <>
        <path d="M3.5 16.5h13M5.5 14V9.5M10 14V5.5M14.5 14V7.5" {...p} />
        <path d="m4.5 7.5 4-2 4 2.5 4-3" {...p} />
      </>
    ),
    orders: (
      <>
        <path d="M5 2.5h7l3.5 3.5v11a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z" {...p} />
        <path d="M12 2.5V6h3.5M7.5 10h5M7.5 13h3.5" {...p} />
      </>
    ),
    customers: (
      <>
        <circle cx="8" cy="7" r="2.75" {...p} />
        <path d="M3.5 16c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" {...p} />
        <path d="M13.5 5.5a2.25 2.25 0 0 1 0 4.5M16.5 16c0-1.9-1.2-3.3-3-3.8" {...p} />
      </>
    ),
    production: (
      <>
        <path d="M3 16.5h14M4.5 16.5V9l4 2.5V9l4 2.5V5.5h3v11" {...p} />
      </>
    ),
    quality: (
      <>
        <path d="M10 2.75 15.75 5v4.5c0 3.6-2.45 6.45-5.75 7.75-3.3-1.3-5.75-4.15-5.75-7.75V5L10 2.75z" {...p} />
        <path d="M7.5 10.25 9.25 12l3.5-3.75" {...p} />
      </>
    ),
    delivery: (
      <>
        <path d="M2.75 6h9v7.5h-9zM11.75 8.5h3l2.5 2.5v2.5h-5.5" {...p} />
        <circle cx="6" cy="14.5" r="1.5" {...p} />
        <circle cx="14" cy="14.5" r="1.5" {...p} />
      </>
    ),
    inventory: (
      <>
        <path d="M10 2.75 16.25 6.25v7.5L10 17.25l-6.25-3.5v-7.5L10 2.75z" {...p} />
        <path d="M3.75 6.25 10 9.75l6.25-3.5M10 9.75v7.5" {...p} />
      </>
    ),
    procurement: (
      <>
        <path d="M3.5 5h2l1.6 7.5h7.9l1.5-5H6.2" {...p} />
        <circle cx="8.25" cy="15.5" r="1.25" {...p} />
        <circle cx="14.25" cy="15.5" r="1.25" {...p} />
      </>
    ),
    artisans: (
      <>
        <circle cx="10" cy="6.75" r="3" {...p} />
        <path d="M4.25 16.5c0-2.9 2.55-4.75 5.75-4.75s5.75 1.85 5.75 4.75" {...p} />
      </>
    ),
    attendance: (
      <>
        <rect x="3" y="4.5" width="14" height="12.5" rx="2" {...p} />
        <path d="M6.75 2.75v3M13.25 2.75v3M3 8.5h14M7.5 12.25l1.75 1.75 3.25-3.25" {...p} />
      </>
    ),
    payments: (
      <>
        <path d="M3.5 7h12M12.5 4l3 3-3 3M16.5 13h-12M7.5 10l-3 3 3 3" {...p} />
      </>
    ),
    logout: (
      <>
        <path d="M8.5 3.5H5a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 5 16.5h3.5" {...p} />
        <path d="M12.5 6.75 16 10l-3.5 3.25M7.5 10H16" {...p} />
      </>
    ),
  }

  return (
    <svg className="fd-asn-ico" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      {icons[name] || icons.overview}
    </svg>
  )
}

function Chevron({ cls = '' }) {
  return (
    <svg className={cls} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M6 4l4 4-4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function getInitials(name = 'Admin User') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'AU'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function AppSidebarNav({
  workspaces = DEFAULT_WORKSPACES,
  workspaceId,
  onWorkspaceChange,
  sections = KOTTRAVAI_SECTIONS,
  user = { name: 'Admin User', role: 'Administrator', avatar: '' },
  activeId = 'overview',
  onNavigate,
  onLogout,
  collapsed: collapsedProp,
  defaultCollapsed = false,
  onCollapsedChange,
  badges = {},
  className = '',
}) {
  const uid = useId()
  const [railState, setRail] = useState(defaultCollapsed)
  const rail = collapsedProp ?? railState
  const [ws, setWs] = useState(workspaceId ?? workspaces[0].id)
  const [wsOpen, setWsOpen] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [open, setOpen] = useState({})
  const [tip, setTip] = useState(null)

  const navRef = useRef(null)
  const indRef = useRef(null)
  const wsBtn = useRef(null)
  const wsMenu = useRef(null)
  const asideRef = useRef(null)
  const burger = useRef(null)

  const flatItems = useMemo(
    () => sections.flatMap((section) => section.items),
    [sections]
  )

  useEffect(() => {
    if (workspaceId) {
      setWs(workspaceId)
    }
  }, [workspaceId])

  const workspace = workspaces.find((w) => w.id === ws) ?? workspaces[0]
  const parentOf = useCallback(
    (id) => flatItems.find((i) => i.children?.some((c) => c.id === id)),
    [flatItems]
  )

  const place = useCallback(() => {
    const nav = navRef.current
    const ind = indRef.current
    if (!nav || !ind) return
    const par = parentOf(activeId)
    const targetId = par && (!open[par.id] || rail) ? par.id : activeId
    const el = nav.querySelector(`[data-id="${targetId}"]`)
    if (!el) {
      ind.style.opacity = '0'
      return
    }
    const n = nav.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    ind.style.opacity = '1'
    ind.style.transform = `translateY(${r.top - n.top + nav.scrollTop}px)`
    ind.style.height = `${r.height}px`
    if (par && targetId === activeId) ind.dataset.child = ''
    else delete ind.dataset.child
  }, [activeId, open, rail, parentOf])

  useLayoutEffect(() => {
    place()
    let raf = 0
    const t0 = performance.now()
    const loop = () => {
      place()
      if (performance.now() - t0 < 460) {
        raf = requestAnimationFrame(loop)
      }
    }
    raf = requestAnimationFrame(loop)
    const ro = new ResizeObserver(place)
    if (navRef.current) ro.observe(navRef.current)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [place])

  const go = (item) => {
    onNavigate?.(item)
    setDrawer(false)
  }

  const toggleRail = () => {
    const n = !rail
    setRail(n)
    onCollapsedChange?.(n)
    setTip(null)
    setWsOpen(false)
  }

  useEffect(() => {
    const on = (e) => {
      const t = e.target
      if (e.key !== '[' || e.metaKey || e.ctrlKey || e.altKey) return
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (!window.matchMedia('(min-width: 861px)').matches) return
      setRail((r) => {
        onCollapsedChange?.(!r)
        return !r
      })
      setTip(null)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [onCollapsedChange])

  useEffect(() => {
    if (!wsOpen) return
    const m = wsMenu.current
    const sel =
      m?.querySelector('[aria-checked="true"]') ??
      m?.querySelector('[role^=menuitem]')
    sel?.focus()
    const out = (e) => {
      if (!m?.contains(e.target) && !wsBtn.current?.contains(e.target)) {
        setWsOpen(false)
      }
    }
    document.addEventListener('pointerdown', out)
    return () => document.removeEventListener('pointerdown', out)
  }, [wsOpen])

  const onWsKey = (e) => {
    const list = Array.from(wsMenu.current?.querySelectorAll('[role^=menuitem]') ?? [])
    const i = list.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      list[(i + 1) % list.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      list[(i - 1 + list.length) % list.length]?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      list[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      list[list.length - 1]?.focus()
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      setWsOpen(false)
      wsBtn.current?.focus()
    }
  }

  const pickWs = (id) => {
    setWs(id)
    onWorkspaceChange?.(id)
    setWsOpen(false)
    wsBtn.current?.focus()
  }

  const onNavKey = (e) => {
    const root = asideRef.current
    if (!root) return
    const list = Array.from(root.querySelectorAll('[data-nav]')).filter(
      (el) => el.offsetParent !== null && !el.closest('[inert]')
    )
    const cur = document.activeElement
    const i = list.indexOf(cur)
    if (i < 0) return
    const id = cur.dataset.id ?? ''
    const group = flatItems.find((x) => x.id === id && x.children)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      list[Math.min(list.length - 1, i + 1)]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      list[Math.max(0, i - 1)]?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      list[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      list[list.length - 1]?.focus()
    } else if (e.key === 'ArrowRight' && group && !rail) {
      e.preventDefault()
      if (!open[id]) setOpen((o) => ({ ...o, [id]: true }))
      else list[i + 1]?.focus()
    } else if (e.key === 'ArrowLeft' && !rail) {
      e.preventDefault()
      if (group && open[id]) setOpen((o) => ({ ...o, [id]: false }))
      else {
        const par = parentOf(id)
        if (par) root.querySelector(`[data-id="${par.id}"]`)?.focus()
      }
    }
  }

  useEffect(() => {
    if (!drawer) return
    const a = asideRef.current
    const timer = window.setTimeout(() => a?.querySelector('[data-nav]')?.focus(), 40)
    const on = (e) => {
      if (e.key === 'Escape' && !wsOpen) {
        setDrawer(false)
        burger.current?.focus()
      }
      if (e.key === 'Tab' && a) {
        const f = Array.from(a.querySelectorAll('button,a')).filter(
          (el) => el.offsetParent !== null && !el.closest('[inert]')
        )
        const i = f.indexOf(document.activeElement)
        if (e.shiftKey && i <= 0) {
          e.preventDefault()
          f[f.length - 1]?.focus()
        } else if (!e.shiftKey && i === f.length - 1) {
          e.preventDefault()
          f[0]?.focus()
        }
      }
    }
    const mq = window.matchMedia('(min-width: 861px)')
    const onMq = () => mq.matches && setDrawer(false)
    document.addEventListener('keydown', on)
    mq.addEventListener('change', onMq)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', on)
      mq.removeEventListener('change', onMq)
    }
  }, [drawer, wsOpen])

  const showTip = (el, label, badge) => {
    if (!rail || !asideRef.current) return
    const a = asideRef.current.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    setTip({ label, y: r.top - a.top + r.height / 2, badge })
  }

  const row = (it, depth = 0) => {
    const isGroup = Boolean(it.children?.length)
    const isOpen = Boolean(open[it.id]) && !rail
    const childActive = it.children?.some((c) => c.id === activeId)
    const current = it.id === activeId
    const badgeVal = badges[it.id] ?? it.badge
    const badgeTone = it.badgeTone ?? (typeof badgeVal === 'number' && badgeVal > 0 ? 'alert' : 'quiet')
    const panelId = `${uid}-${it.id}`

    return (
      <li key={it.id} className="fd-asn-li">
        <button
          type="button"
          data-nav=""
          data-id={it.id}
          className={`fd-asn-row${depth ? ' fd-asn-sub' : ''}`}
          aria-current={current ? 'page' : undefined}
          aria-expanded={isGroup && !rail ? isOpen : undefined}
          aria-controls={isGroup ? panelId : undefined}
          data-on={current || (childActive && (!isOpen || rail)) ? '' : undefined}
          data-within={childActive ? '' : undefined}
          onClick={() => {
            if (isGroup) {
              if (rail) {
                const target = it.children.find((c) => c.id === activeId) ?? it.children[0]
                go(target)
              } else {
                setOpen((o) => ({ ...o, [it.id]: !o[it.id] }))
              }
            } else {
              go(it)
            }
          }}
          onPointerEnter={(e) => showTip(e.currentTarget, it.label, badgeVal)}
          onPointerLeave={() => setTip(null)}
          onFocus={(e) => showTip(e.currentTarget, it.label, badgeVal)}
          onBlur={() => setTip(null)}
        >
          {depth === 0 && it.icon && <Icon name={it.icon} />}
          {depth > 0 && <span className="fd-asn-tick" aria-hidden="true" />}
          <span className="fd-asn-label">{it.label}</span>
          {it.meta && <span className="fd-asn-meta">{it.meta}</span>}
          {badgeVal !== undefined && badgeVal !== 0 && !(isGroup && isOpen) && (
            <span className="fd-asn-badge" data-tone={badgeTone}>
              {badgeVal}
              {typeof badgeVal === 'number' && (
                <span className="fd-asn-sr">
                  {' '}
                  {badgeTone === 'alert' ? 'need attention' : 'items'}
                </span>
              )}
            </span>
          )}
          {isGroup && <Chevron cls="fd-asn-chev" />}
        </button>
        {isGroup && (
          <div
            id={panelId}
            className="fd-asn-group"
            data-open={isOpen ? '' : undefined}
            inert={!isOpen ? '' : undefined}
          >
            <ul className="fd-asn-ul">{it.children.map((c) => row(c, depth + 1))}</ul>
          </div>
        )}
      </li>
    )
  }

  const userInitials = getInitials(user?.name)

  return (
    <div
      className={`fd-asn${className ? ` ${className}` : ''}`}
      data-rail={rail ? '' : undefined}
      data-drawer={drawer ? '' : undefined}
    >
      <style>{css}</style>

      <div className="fd-asn-top">
        <button
          ref={burger}
          type="button"
          className="fd-asn-burger"
          aria-label="Open navigation"
          aria-expanded={drawer}
          aria-controls={`${uid}-side`}
          onClick={() => setDrawer(true)}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M3.5 6h13M3.5 10h13M3.5 14h8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <span className="fd-asn-mono" aria-hidden="true">
          {workspace.mono}
        </span>
        <span className="fd-asn-topname">{workspace.name}</span>
        {user?.avatar ? (
          <img className="fd-asn-av" src={user.avatar} alt={user.name} width={32} height={32} referrerPolicy="no-referrer" />
        ) : (
          <span className="fd-asn-av-init" aria-hidden="true">
            {userInitials}
          </span>
        )}
      </div>

      <div className="fd-asn-scrim" aria-hidden="true" onClick={() => setDrawer(false)} />

      <aside
        ref={asideRef}
        id={`${uid}-side`}
        className="fd-asn-side"
        aria-label="Sidebar"
        onKeyDown={onNavKey}
      >
        <div className="fd-asn-head">
          <button
            ref={wsBtn}
            type="button"
            className="fd-asn-ws"
            aria-haspopup="menu"
            aria-expanded={wsOpen}
            aria-controls={`${uid}-ws`}
            aria-label={`Workspace: ${workspace.name}. Switch workspace`}
            onClick={() => setWsOpen((o) => !o)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && !wsOpen) {
                e.preventDefault()
                e.stopPropagation()
                setWsOpen(true)
              }
            }}
          >
            <span className="fd-asn-mono" aria-hidden="true">
              {workspace.mono}
            </span>
            <span className="fd-asn-wst">
              <b>{workspace.name}</b>
              <small>{workspace.meta}</small>
            </span>
            <svg className="fd-asn-updown" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M5 6l3-3 3 3M5 10l3 3 3-3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          {wsOpen && (
            <div
              ref={wsMenu}
              id={`${uid}-ws`}
              className="fd-asn-wsmenu"
              role="menu"
              aria-label="Workspaces"
              onKeyDown={onWsKey}
            >
              <p className="fd-asn-wsh">Clusters</p>
              {workspaces.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={w.id === ws}
                  tabIndex={-1}
                  className="fd-asn-wsitem"
                  onClick={() => pickWs(w.id)}
                >
                  <span className="fd-asn-mono" aria-hidden="true">
                    {w.mono}
                  </span>
                  <span className="fd-asn-wst">
                    <b>{w.name}</b>
                    <small>{w.meta}</small>
                  </span>
                  {w.id === ws && (
                    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                      <path
                        d="M3.5 8.5l3 3 6-7"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        <nav className="fd-asn-nav" aria-label="Main">
          <div ref={navRef} className="fd-asn-scroll">
            <span ref={indRef} className="fd-asn-ind" aria-hidden="true" />
            {sections.map((section) => (
              <div key={section.id} className="fd-asn-sec">
                <p className="fd-asn-sec-h">{section.label}</p>
                <ul className="fd-asn-ul">{section.items.map((it) => row(it, 0))}</ul>
              </div>
            ))}
          </div>
        </nav>

        <div className="fd-asn-foot">
          <div className="fd-asn-user">
            {user?.avatar ? (
              <img src={user.avatar} alt="" width={32} height={32} referrerPolicy="no-referrer" />
            ) : (
              <span className="fd-asn-av-init" aria-hidden="true">
                {userInitials}
              </span>
            )}
            <span className="fd-asn-wst">
              <b>{user?.name || 'Admin User'}</b>
              <small>{user?.role || 'Administrator'}</small>
            </span>
          </div>

          {onLogout && (
            <button
              type="button"
              className="fd-asn-row fd-asn-logout"
              data-nav=""
              data-id="__logout"
              onClick={onLogout}
              onPointerEnter={(e) => showTip(e.currentTarget, 'Sign out')}
              onPointerLeave={() => setTip(null)}
              onFocus={(e) => showTip(e.currentTarget, 'Sign out')}
              onBlur={() => setTip(null)}
            >
              <Icon name="logout" />
              <span className="fd-asn-label">Sign out</span>
            </button>
          )}

          <button
            type="button"
            className="fd-asn-collapse"
            data-nav=""
            data-id="__collapse"
            aria-pressed={rail}
            aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={toggleRail}
            onPointerEnter={(e) => showTip(e.currentTarget, rail ? 'Expand sidebar' : 'Collapse sidebar')}
            onPointerLeave={() => setTip(null)}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <rect x="2.5" y="3.5" width="15" height="13" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M7.5 3.5v13" stroke="currentColor" strokeWidth="1.5" />
              <path
                className="fd-asn-carr"
                d="M13 8l-2 2 2 2"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="fd-asn-label">Collapse</span>
            <kbd>[</kbd>
          </button>
        </div>

        {tip && rail && (
          <span className="fd-asn-tip" role="tooltip" style={{ top: tip.y }}>
            {tip.label}
            {tip.badge !== undefined && tip.badge !== 0 && <i>{tip.badge}</i>}
          </span>
        )}
      </aside>
    </div>
  )
}

const sans = `ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, sans-serif`
const mono = `ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace`

const css = `
.fd-asn {
  --fd-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --fd-ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
  --fd-spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  --fd-dur-1: 120ms; --fd-dur-2: 240ms; --fd-dur-3: 420ms;
  --fd-asn-bg: #10241c;
  --fd-asn-bg2: #163026;
  --fd-asn-line: rgba(237,231,214,0.1);
  --fd-asn-ink: #ede7d6;
  --fd-asn-dim: #9aab9f;
  --fd-asn-brass: #c9a35c;
  --fd-asn-w: 264px;
  position: sticky; top: 0; z-index: 40; display: block; height: 100vh; height: 100dvh; margin: 0; padding: 0;
  font: 400 14px/1.4 ${sans};
  color: var(--fd-asn-ink); background: transparent;
}
.fd-asn[data-rail] { --fd-asn-w: 72px; }
.fd-asn, .fd-asn *, .fd-asn *::before, .fd-asn *::after { box-sizing: border-box; }
.fd-asn button:focus-visible { outline: 2px solid color-mix(in srgb, var(--fd-asn-brass) 80%, transparent); outline-offset: -2px; }
.fd-asn-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.fd-asn-ul { margin: 0; padding: 0; list-style: none; }
.fd-asn-li { margin: 0; padding: 0; }

.fd-asn-side { position: relative; display: flex; flex-direction: column; width: var(--fd-asn-w); height: 100%; margin: 0; padding: 12px; background: var(--fd-asn-bg); border-right: 1px solid #0b1a14; transition: width var(--fd-dur-3) var(--fd-ease-in-out); }
.fd-asn-head { position: relative; margin: 0 0 10px; padding: 0; }
.fd-asn-ws { display: flex; align-items: center; gap: 10px; width: 100%; margin: 0; padding: 6px; border: 1px solid transparent; border-radius: 12px; background: none; color: var(--fd-asn-ink); text-align: left; cursor: pointer; appearance: none; -webkit-appearance: none; transition: background var(--fd-dur-1) linear, border-color var(--fd-dur-1) linear; }
.fd-asn-ws:hover, .fd-asn-ws[aria-expanded="true"] { background: var(--fd-asn-bg2); border-color: var(--fd-asn-line); }
.fd-asn-mono { display: grid; place-items: center; flex: none; width: 34px; height: 34px; border-radius: 9px; font: 700 0.75rem/1 ${sans}; letter-spacing: 0.02em; color: #10241c; background: var(--fd-asn-brass); box-shadow: inset 0 -2px 0 rgba(0,0,0,0.15); }
.fd-asn-wst { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; overflow: hidden; }
.fd-asn-wst b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 600 0.875rem/1.15 ${sans}; color: var(--fd-asn-ink); }
.fd-asn-wst small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 0.75rem/1.1 ${mono}; color: var(--fd-asn-dim); }
.fd-asn-updown { display: block; flex: none; color: var(--fd-asn-dim); }
.fd-asn-wsmenu { position: absolute; left: 0; top: calc(100% + 6px); z-index: 5; width: 288px; margin: 0; padding: 6px; border: 1px solid rgba(237,231,214,0.14); border-radius: 14px; background: #1a362b; box-shadow: 0 24px 50px rgba(3,10,7,0.5); animation: fd-asn-pop var(--fd-dur-2) var(--fd-ease-out); transform-origin: top left; }
@keyframes fd-asn-pop { from { opacity: 0; transform: scale(0.97) translateY(-4px); } }
.fd-asn-wsh { margin: 0; padding: 8px 8px 6px; font: 500 0.6875rem/1 ${mono}; letter-spacing: 0.08em; text-transform: uppercase; color: var(--fd-asn-dim); }
.fd-asn-wsitem { display: flex; align-items: center; gap: 10px; width: 100%; margin: 0; padding: 7px 8px; border: 0; border-radius: 9px; background: none; color: var(--fd-asn-ink); text-align: left; cursor: pointer; appearance: none; -webkit-appearance: none; }
.fd-asn-wsitem:hover, .fd-asn-wsitem:focus-visible { background: rgba(237,231,214,0.07); outline: none; }
.fd-asn-wsitem svg { display: block; flex: none; color: var(--fd-asn-brass); }
.fd-asn-wsitem .fd-asn-mono { width: 30px; height: 30px; border-radius: 8px; }
.fd-asn-wsitem:not([aria-checked="true"]) .fd-asn-mono { background: #2b4a3d; color: var(--fd-asn-ink); box-shadow: none; }

.fd-asn-nav { position: relative; flex: 1; min-height: 0; margin: 0; padding: 0; }
.fd-asn-scroll { position: relative; height: 100%; overflow-y: auto; overflow-x: hidden; margin: 0 -4px; padding: 0 4px; scrollbar-width: thin; scrollbar-color: #2b4a3d transparent; }
.fd-asn-sec { margin: 0 0 12px; }
.fd-asn-sec:last-child { margin-bottom: 4px; }
.fd-asn-sec-h { margin: 8px 10px 6px; font: 600 0.65rem/1 ${mono}; letter-spacing: 0.1em; text-transform: uppercase; color: rgba(154,171,159,0.72); white-space: nowrap; overflow: hidden; transition: opacity var(--fd-dur-2) linear; }
.fd-asn[data-rail] .fd-asn-sec-h { opacity: 0; height: 0; margin: 4px 0; }

.fd-asn-ind { position: absolute; left: 4px; right: 4px; top: 0; height: 36px; border-radius: 10px; background: var(--fd-asn-bg2); box-shadow: inset 0 0 0 1px rgba(237,231,214,0.08); opacity: 0; pointer-events: none; transition: transform var(--fd-dur-3) var(--fd-spring), height var(--fd-dur-2) var(--fd-ease-out), opacity var(--fd-dur-1) linear; }
.fd-asn-ind::before { content: ""; position: absolute; left: -4px; top: 9px; bottom: 9px; width: 3px; border-radius: 0 3px 3px 0; background: var(--fd-asn-brass); }
.fd-asn-ind[data-child] { background: transparent; box-shadow: none; }
.fd-asn-ind[data-child]::before { left: 26px; top: 10px; bottom: 10px; width: 2px; border-radius: 2px; }

.fd-asn-row { position: relative; z-index: 1; display: flex; align-items: center; gap: 12px; width: 100%; height: 36px; margin: 0 0 2px; padding: 0 10px; border: 0; border-radius: 10px; background: none; font: 500 0.875rem/1 ${sans}; color: #c3cdc4; text-align: left; white-space: nowrap; cursor: pointer; appearance: none; -webkit-appearance: none; transition: color var(--fd-dur-1) linear, background var(--fd-dur-1) linear; }
.fd-asn-row:hover { color: var(--fd-asn-ink); background: rgba(237,231,214,0.04); }
.fd-asn-row[data-on] { color: var(--fd-asn-ink); }
.fd-asn-row[data-on] .fd-asn-ico { color: var(--fd-asn-brass); }
.fd-asn-ico { display: block; flex: none; color: var(--fd-asn-dim); transition: color var(--fd-dur-2) linear; }
.fd-asn-row:hover .fd-asn-ico { color: var(--fd-asn-ink); }
.fd-asn-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; transition: opacity var(--fd-dur-2) linear; }
.fd-asn-sub { height: 32px; padding-left: 42px; font-weight: 400; font-size: 0.8125rem; }
.fd-asn-tick { position: absolute; left: 20px; top: -2px; bottom: -2px; width: 1px; background: rgba(237,231,214,0.12); }
.fd-asn-sub[aria-current="page"] { color: var(--fd-asn-ink); font-weight: 500; }
.fd-asn-meta { font: 400 0.75rem/1 ${mono}; color: var(--fd-asn-dim); }
.fd-asn-badge { display: inline-grid; place-items: center; min-width: 20px; height: 20px; margin: 0; padding: 0 6px; border-radius: 9999px; font: 600 0.6875rem/1 ${mono}; color: var(--fd-asn-ink); background: rgba(237,231,214,0.1); }
.fd-asn-badge[data-tone="alert"] { color: #10241c; background: var(--fd-asn-brass); }
.fd-asn-chev { display: block; flex: none; color: var(--fd-asn-dim); transition: transform var(--fd-dur-3) var(--fd-spring); }
.fd-asn-row[aria-expanded="true"] .fd-asn-chev { transform: rotate(90deg); }
.fd-asn-group { display: grid; grid-template-rows: 0fr; margin: 0; padding: 0; transition: grid-template-rows var(--fd-dur-3) var(--fd-ease-in-out), opacity var(--fd-dur-2) linear; opacity: 0; }
.fd-asn-group[data-open] { grid-template-rows: 1fr; opacity: 1; }
.fd-asn-group > .fd-asn-ul { min-height: 0; overflow: hidden; }

.fd-asn-foot { margin: 8px 0 0; padding: 10px 0 0; border-top: 1px solid var(--fd-asn-line); }
.fd-asn-user { display: flex; align-items: center; gap: 10px; margin: 2px 0 6px; padding: 6px 8px; border-radius: 10px; }
.fd-asn-user img { display: block; flex: none; width: 32px; height: 32px; border-radius: 9999px; object-fit: cover; background: #2b4a3d; border: 1px solid rgba(201,163,92,0.35); }
.fd-asn-av-init { display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 9999px; background: #2b4a3d; color: var(--fd-asn-brass); border: 1px solid rgba(201,163,92,0.35); font: 700 0.72rem/1 ${sans}; letter-spacing: 0.03em; }
.fd-asn-logout { color: var(--fd-asn-dim); }
.fd-asn-logout:hover { color: #f6c7b6; background: rgba(237,231,214,0.04); }
.fd-asn-collapse { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; height: 36px; margin: 0; padding: 0 10px; border: 0; border-radius: 10px; background: none; font: 500 0.8125rem/1 ${sans}; color: var(--fd-asn-dim); cursor: pointer; appearance: none; -webkit-appearance: none; white-space: nowrap; }
.fd-asn-collapse:hover { color: var(--fd-asn-ink); background: rgba(237,231,214,0.04); }
.fd-asn-collapse svg { display: block; flex: none; }
.fd-asn-carr { transition: transform var(--fd-dur-3) var(--fd-spring); transform-origin: 12px 10px; }
.fd-asn[data-rail] .fd-asn-carr { transform: scaleX(-1); }
.fd-asn-collapse kbd { margin: 0; padding: 2px 6px; border: 1px solid var(--fd-asn-line); border-radius: 5px; background: none; font: 500 0.6875rem/1.2 ${mono}; color: var(--fd-asn-dim); }

.fd-asn[data-rail] .fd-asn-label, .fd-asn[data-rail] .fd-asn-meta, .fd-asn[data-rail] .fd-asn-chev, .fd-asn[data-rail] .fd-asn-wst, .fd-asn[data-rail] .fd-asn-updown, .fd-asn[data-rail] .fd-asn-collapse kbd { opacity: 0; width: 0; flex: 0 0 0; overflow: hidden; pointer-events: none; }
.fd-asn[data-rail] .fd-asn-row { gap: 0; padding: 0 14px; }
.fd-asn[data-rail] .fd-asn-badge { position: absolute; right: 6px; top: 3px; min-width: 8px; height: 8px; padding: 0; font-size: 0; }
.fd-asn[data-rail] .fd-asn-badge[data-tone="quiet"] { display: none; }
.fd-asn[data-rail] .fd-asn-ws { gap: 0; padding: 6px 4px; }
.fd-asn[data-rail] .fd-asn-user { padding: 6px 8px; gap: 0; }
.fd-asn[data-rail] .fd-asn-collapse { gap: 0; padding: 0 14px; }
.fd-asn[data-rail] .fd-asn-wsmenu { left: 0; }
.fd-asn-tip { position: absolute; left: calc(100% + 8px); z-index: 6; display: inline-flex; align-items: center; gap: 8px; margin: 0; padding: 7px 10px; border-radius: 8px; background: #ede7d6; color: #10241c; font: 600 0.8125rem/1 ${sans}; white-space: nowrap; transform: translateY(-50%); pointer-events: none; box-shadow: 0 8px 20px rgba(3,10,7,0.25); animation: fd-asn-tip var(--fd-dur-2) var(--fd-ease-out); }
.fd-asn-tip::before { content: ""; position: absolute; left: -4px; top: 50%; width: 8px; height: 8px; margin-top: -4px; background: inherit; transform: rotate(45deg); }
.fd-asn-tip i { font: 600 0.6875rem/1 ${mono}; font-style: normal; padding: 3px 6px; border-radius: 9999px; background: #10241c; color: #ede7d6; }
@keyframes fd-asn-tip { from { opacity: 0; transform: translate(-4px, -50%); } }

.fd-asn-top, .fd-asn-scrim { display: none; }
.fd-asn-burger { display: grid; place-items: center; width: 40px; height: 40px; margin: 0 0 0 -8px; padding: 0; border: 0; border-radius: 10px; background: none; color: var(--fd-asn-ink); cursor: pointer; appearance: none; -webkit-appearance: none; }
.fd-asn-burger svg { display: block; }
.fd-asn-topname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 600 0.9375rem/1 ${sans}; color: var(--fd-asn-ink); }
.fd-asn-av { display: block; width: 32px; height: 32px; border-radius: 9999px; object-fit: cover; border: 1px solid rgba(201,163,92,0.35); }

@media (max-width: 860px) {
  .fd-asn { --fd-asn-w: min(300px, 86vw); height: auto; position: sticky; top: 0; z-index: 40; }
  .fd-asn-top { display: flex; align-items: center; gap: 10px; height: 56px; margin: 0; padding: 0 16px; background: var(--fd-asn-bg); }
  .fd-asn-top .fd-asn-mono { width: 28px; height: 28px; border-radius: 7px; font-size: 0.6875rem; }
  .fd-asn-side { position: fixed; left: 0; top: 0; bottom: 0; z-index: 2; height: 100vh; height: 100dvh; transform: translateX(-102%); transition: transform var(--fd-dur-3) var(--fd-ease-out); visibility: hidden; }
  .fd-asn[data-drawer] .fd-asn-side { transform: none; visibility: visible; box-shadow: 20px 0 60px rgba(3,10,7,0.35); }
  .fd-asn-scrim { display: block; position: fixed; inset: 0; z-index: 1; background: rgba(6,14,10,0.5); opacity: 0; pointer-events: none; transition: opacity var(--fd-dur-3) linear; }
  .fd-asn[data-drawer] .fd-asn-scrim { opacity: 1; pointer-events: auto; }
  .fd-asn-collapse { display: none; }
  .fd-asn-row { height: 42px; }
  .fd-asn-sub { height: 38px; }
  .fd-asn-wsmenu { width: 100%; }
}
@media (min-width: 861px) { .fd-asn[data-rail] .fd-asn-side { overflow: visible; } }
@media (prefers-reduced-motion: reduce) {
  .fd-asn-side, .fd-asn-ind, .fd-asn-group, .fd-asn-chev, .fd-asn-carr, .fd-asn-scrim { transition: none; }
  .fd-asn-wsmenu, .fd-asn-tip { animation: none; }
}
@media (prefers-contrast: more) { .fd-asn { --fd-asn-dim: #c9d3cb; --fd-asn-line: rgba(237,231,214,0.35); } }
`
