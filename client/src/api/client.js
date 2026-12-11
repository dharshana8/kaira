import axios from 'axios'

export const TOKEN_STORAGE_KEY = 'kottravai_token'

export function getStoredToken() {
  return localStorage.getItem(TOKEN_STORAGE_KEY) || localStorage.getItem('token')
}

export function setStoredToken(token) {
  localStorage.setItem(TOKEN_STORAGE_KEY, token)
  localStorage.removeItem('token')
}

export function clearStoredToken() {
  localStorage.removeItem(TOKEN_STORAGE_KEY)
  localStorage.removeItem('token')
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 15000,
})

api.interceptors.request.use((config) => {
  const token = getStoredToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const requestUrl = err.config?.url || ''
    const isAuthEndpoint =
      requestUrl.includes('/auth/login') ||
      requestUrl.includes('/auth/register') ||
      requestUrl.includes('/auth/google')

    if (err.response?.status === 401 && !isAuthEndpoint) {
      clearStoredToken()
      window.dispatchEvent(new CustomEvent('kottravai:auth-expired'))
    }
    return Promise.reject(err)
  }
)

export default api
