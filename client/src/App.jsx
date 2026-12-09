import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import DashboardLayout from './components/DashboardLayout.jsx'
import GreetingOverlay from './components/GreetingOverlay.jsx'
import VoiceAssistant from './components/VoiceAssistant.jsx'
import { AuthProvider, useAuth } from './context/AuthContext.jsx'
import ArtisansPage from './pages/ArtisansPage.jsx'
import AttendancePage from './pages/AttendancePage.jsx'
import CustomersPage from './pages/CustomersPage.jsx'
import CopilotPage from './pages/CopilotPage.jsx'
import DeliveryPage from './pages/DeliveryPage.jsx'
import GoogleCallback from './pages/GoogleCallback.jsx'
import InventoryPage from './pages/InventoryPage.jsx'
import Login from './pages/Login.jsx'
import MLInsightsPage from './pages/MLInsightsPage.jsx'
import OrdersPage from './pages/OrdersPage.jsx'
import Overview from './pages/Overview.jsx'
import PaymentsPage from './pages/PaymentsPage.jsx'
import ProcurementPage from './pages/ProcurementPage.jsx'
import ProductionPage from './pages/ProductionPage.jsx'
import QualityControlPage from './pages/QualityControlPage.jsx'
import { hasPageAccess } from './auth/permissions.js'

function PrivateRoute({ children }) {
  const { isAuthenticated, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div
        style={{
          display: 'grid',
          placeItems: 'center',
          minHeight: '100vh',
          background: '#f3efe5',
          color: '#10241c',
          fontFamily: 'ui-sans-serif, system-ui, sans-serif',
        }}
      >
        Verifying Kottravai session…
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  return children
}

function RoleRoute({ path, children }) {
  const { user } = useAuth()

  if (!hasPageAccess(path, user?.role)) {
    return (
      <section className="kt-page">
        <section className="kt-card" role="alert">
          <h1 className="kt-title">Access denied</h1>
          <p>You do not have permission to view this page.</p>
          <Link className="kt-btn kt-btn-primary" to="/overview">
            Return to overview
          </Link>
        </section>
      </section>
    )
  }

  return children
}

function GlobalVoice() {
  const { isAuthenticated } = useAuth()
  return isAuthenticated ? <VoiceAssistant /> : null
}

export default function App() {
  return (
    <AuthProvider>
      <GreetingOverlay />
      <GlobalVoice />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/auth/google/callback" element={<GoogleCallback />} />

          <Route
            path="/"
            element={
              <PrivateRoute>
                <DashboardLayout />
              </PrivateRoute>
            }
          >
            <Route index element={<Navigate to="/overview" replace />} />
            <Route path="overview" element={<RoleRoute path="/overview"><Overview /></RoleRoute>} />
            <Route path="copilot" element={<RoleRoute path="/copilot"><CopilotPage /></RoleRoute>} />
            <Route path="ml-insights" element={<RoleRoute path="/ml-insights"><MLInsightsPage /></RoleRoute>} />
            <Route path="orders" element={<RoleRoute path="/orders"><OrdersPage /></RoleRoute>} />
            <Route path="customers" element={<RoleRoute path="/customers"><CustomersPage /></RoleRoute>} />
            <Route path="production" element={<RoleRoute path="/production"><ProductionPage /></RoleRoute>} />
            <Route path="quality-control" element={<RoleRoute path="/quality-control"><QualityControlPage /></RoleRoute>} />
            <Route path="delivery" element={<RoleRoute path="/delivery"><DeliveryPage /></RoleRoute>} />
            <Route path="inventory" element={<RoleRoute path="/inventory"><InventoryPage /></RoleRoute>} />
            <Route path="procurement" element={<RoleRoute path="/procurement"><ProcurementPage /></RoleRoute>} />
            <Route path="artisans" element={<RoleRoute path="/artisans"><ArtisansPage /></RoleRoute>} />
            <Route path="attendance" element={<RoleRoute path="/attendance"><AttendancePage /></RoleRoute>} />
            <Route path="payments" element={<RoleRoute path="/payments"><PaymentsPage /></RoleRoute>} />
          </Route>

          <Route path="*" element={<Navigate to="/overview" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
