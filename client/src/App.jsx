import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import DashboardLayout from './components/DashboardLayout.jsx'
import GreetingOverlay from './components/GreetingOverlay.jsx'
import VoiceAssistant from './components/VoiceAssistant.jsx'
import { AuthProvider, useAuth } from './context/AuthContext.jsx'
import ArtisansPage from './pages/ArtisansPage.jsx'
import AttendancePage from './pages/AttendancePage.jsx'
import CustomersPage from './pages/CustomersPage.jsx'
import GoogleCallback from './pages/GoogleCallback.jsx'
import InventoryPage from './pages/InventoryPage.jsx'
import Login from './pages/Login.jsx'
import OrdersPage from './pages/OrdersPage.jsx'
import Overview from './pages/Overview.jsx'
import PaymentsPage from './pages/PaymentsPage.jsx'
import ProcurementPage from './pages/ProcurementPage.jsx'
import ProductionPage from './pages/ProductionPage.jsx'
import QualityControlPage from './pages/QualityControlPage.jsx'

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
            <Route path="overview" element={<Overview />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="production" element={<ProductionPage />} />
            <Route path="quality-control" element={<QualityControlPage />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="procurement" element={<ProcurementPage />} />
            <Route path="artisans" element={<ArtisansPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route path="payments" element={<PaymentsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/overview" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
