import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import api, { clearStoredToken, getStoredToken, setStoredToken } from '../api/client.js'

const AuthContext = createContext(null)

const OAUTH_STATE_KEY = 'kottravai_oauth_state'
const OAUTH_REDIRECT_KEY = 'kottravai_oauth_redirect_uri'

const ROLE_LABELS = {
  SUPER_ADMIN: 'Administrator',
  CLUSTER_MANAGER: 'Cluster Manager',
  FINANCE_MANAGER: 'Finance Manager',
  QUALITY_INSPECTOR: 'Quality Inspector',
  ARTISAN: 'Artisan',
}

export function formatUserRole(role) {
  return ROLE_LABELS[role] || 'Workspace Member'
}

function createOAuthState() {
  const bytes = new Uint8Array(16)
  window.crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sessionError, setSessionError] = useState(null)
  const [greetingPopup, setGreetingPopup] = useState(null)
  const [googleConfig, setGoogleConfig] = useState({
    loaded: false,
    enabled: false,
    codeFlowEnabled: false,
    clientId: null,
    redirectUri: null,
  })

  const loadSession = useCallback(async () => {
    setLoading(true)
    setSessionError(null)
    const token = getStoredToken()
    if (!token) {
      setUser(null)
      setLoading(false)
      return
    }

    try {
      const { data } = await api.get('/auth/me')
      setUser(data?.data?.user || null)
    } catch (err) {
      setUser(null)
      if (err.response?.status === 401) {
        clearStoredToken()
        setSessionError({
          message: 'Your session expired. Please sign in again.',
          retryable: false,
        })
      } else {
        setSessionError({
          message: 'Unable to verify your saved session. Check your connection and retry.',
          retryable: true,
        })
      }
    } finally {
      setLoading(false)
    }
  }, [])

  const loadGoogleConfig = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/google/config')
      const cfg = data?.data || {}
      setGoogleConfig({
        loaded: true,
        enabled: Boolean(cfg.enabled),
        codeFlowEnabled: Boolean(cfg.codeFlowEnabled),
        clientId: cfg.clientId || null,
        redirectUri: cfg.redirectUri || null,
      })
    } catch {
      setGoogleConfig({
        loaded: true,
        enabled: false,
        codeFlowEnabled: false,
        clientId: null,
        redirectUri: null,
      })
    }
  }, [])

  useEffect(() => {
    loadSession()
    loadGoogleConfig()
  }, [loadSession, loadGoogleConfig])

  useEffect(() => {
    const onExpired = () => {
      setUser(null)
      setLoading(false)
      setSessionError({
        message: 'Your session expired. Please sign in again.',
        retryable: false,
      })
    }
    window.addEventListener('kottravai:auth-expired', onExpired)
    return () => window.removeEventListener('kottravai:auth-expired', onExpired)
  }, [])

  const loginWithPassword = useCallback(async ({ email, password }) => {
    const { data } = await api.post('/auth/login', { email, password })
    const token = data?.data?.token
    const authedUser = data?.data?.user
    if (!token || !authedUser) {
      throw new Error('Unexpected authentication response from server.')
    }
    setStoredToken(token)
    setSessionError(null)
    sessionStorage.setItem('kottravai_just_logged_in', '1')
    setUser(authedUser)
    return authedUser
  }, [])

  const registerWithPassword = useCallback(async ({ name, email, password }) => {
    const { data } = await api.post('/auth/register', { name, email, password })
    const token = data?.data?.token
    const authedUser = data?.data?.user
    if (!token || !authedUser) {
      throw new Error('Unexpected registration response from server.')
    }
    setStoredToken(token)
    setSessionError(null)
    sessionStorage.setItem('kottravai_just_logged_in', '1')
    setUser(authedUser)
    return authedUser
  }, [])

  const startGoogleLogin = useCallback(() => {
    if (!googleConfig.clientId || !googleConfig.codeFlowEnabled) {
      throw new Error(
        'Google OAuth is not configured on the backend yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env.'
      )
    }

    const state = createOAuthState()
    const redirectUri =
      googleConfig.redirectUri || `${window.location.origin}/auth/google/callback`

    sessionStorage.setItem(OAUTH_STATE_KEY, state)
    sessionStorage.setItem(OAUTH_REDIRECT_KEY, redirectUri)

    const params = new URLSearchParams({
      client_id: googleConfig.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      prompt: 'select_account',
      access_type: 'online',
      state,
    })

    window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`)
  }, [googleConfig])

  const completeGoogleCallback = useCallback(async ({ code, state }) => {
    const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY)
    const redirectUri =
      sessionStorage.getItem(OAUTH_REDIRECT_KEY) ||
      `${window.location.origin}/auth/google/callback`

    sessionStorage.removeItem(OAUTH_STATE_KEY)
    sessionStorage.removeItem(OAUTH_REDIRECT_KEY)

    if (!expectedState || state !== expectedState) {
      throw new Error('Security state verification failed. Please start Google sign-in again.')
    }

    const { data } = await api.post('/auth/google', { code, redirectUri })
    if (data?.data?.pendingApproval) {
      return {
        pendingApproval: true,
        message: data?.message,
        user: data?.data?.user || null,
      }
    }
    const token = data?.data?.token
    const authedUser = data?.data?.user
    if (!token || !authedUser) {
      throw new Error('Unexpected Google sign-in response from server.')
    }
    setStoredToken(token)
    setSessionError(null)
    sessionStorage.setItem('kottravai_just_logged_in', '1')
    setUser(authedUser)
    return { pendingApproval: false, user: authedUser }
  }, [])

  const logout = useCallback(() => {
    clearStoredToken()
    setUser(null)
    setSessionError(null)
  }, [])

  const showGreeting = useCallback((payload) => {
    setGreetingPopup(payload)
  }, [])

  const clearGreeting = useCallback(() => {
    setGreetingPopup(null)
  }, [])

  const value = useMemo(
    () => ({
      user,
      loading,
      sessionError,
      isAuthenticated: Boolean(user),
      googleConfig,
      greetingPopup,
      showGreeting,
      clearGreeting,
      loginWithPassword,
      registerWithPassword,
      startGoogleLogin,
      completeGoogleCallback,
      logout,
      refreshSession: loadSession,
    }),
    [
      user,
      loading,
      sessionError,
      googleConfig,
      greetingPopup,
      showGreeting,
      clearGreeting,
      loginWithPassword,
      registerWithPassword,
      startGoogleLogin,
      completeGoogleCallback,
      logout,
      loadSession,
    ]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider')
  }
  return ctx
}
