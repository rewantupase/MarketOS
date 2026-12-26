import {
  Activity, BadgeCheck, BarChart3, Database, FlaskConical, Gauge, History, LogOut, Menu, MessageSquareText, Rocket, Search, X,
} from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { BrowserRouter, Link, MemoryRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AuthPage } from './auth/AuthPage'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/useAuth'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { Loading } from './components/ui'
import Investigate from './features/investigate/Investigate'
import { inBrowserDemo } from './lib/env'
import { message } from './lib/format'
import { ProductProvider } from './products/ProductProvider'
import { useProducts } from './products/product-context'
import './App.css'

const Overview = lazy(() => import('./features/overview/Overview'))
const InvestigationPage = lazy(() => import('./features/investigate/InvestigationPage'))
const HistoryPage = lazy(() => import('./features/history/HistoryPage'))
const ProductIntelligence = lazy(() => import('./features/product-intelligence/ProductIntelligence'))
const ReleaseIntelligence = lazy(() => import('./features/release-intelligence/ReleaseIntelligence'))
const CustomerVoice = lazy(() => import('./features/customer-voice/CustomerVoice'))
const Experiments = lazy(() => import('./features/experiments/Experiments'))
const Quality = lazy(() => import('./features/quality/Quality'))
const DataPage = lazy(() => import('./features/data/DataPage'))

const navigation = [
  { path: '/', label: 'Investigate', icon: Search },
  { path: '/overview', label: 'Overview', icon: Gauge },
  { path: '/product', label: 'Product Intelligence', icon: BarChart3 },
  { path: '/releases', label: 'Releases', icon: Rocket },
  { path: '/voice', label: 'Customer Voice', icon: MessageSquareText },
  { path: '/experiments', label: 'Experiments', icon: FlaskConical },
  { path: '/history', label: 'Investigation History', icon: History },
  { path: '/quality', label: 'Quality', icon: BadgeCheck },
  { path: '/data', label: 'Data', icon: Database },
]

function AppShell() {
  const { user, logout } = useAuth()
  const { products, productId, select } = useProducts()
  const [open, setOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const title = pathname.startsWith('/investigations/') ? 'Report' : navigation.find((item) => item.path === pathname)?.label ?? 'MarketOS'

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch (error) {
      setLogoutError(message(error, 'Unable to log out. Please retry.'))
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#content">Skip to content</a>
      <aside className={open ? 'sidebar open' : 'sidebar'}>
        <div className="brand">
          <div className="brand-mark"><Activity size={17} /></div>
          <span>MarketOS</span>
          <button className="menu-button" aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
        </div>
        <nav aria-label="Primary navigation">
          {navigation.map(({ path, label, icon: Icon }) => (
            <NavLink key={path} to={path} end className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'} onClick={() => setOpen(false)}>
              <Icon size={18} aria-hidden="true" /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace">
            <div className="workspace-avatar" aria-hidden="true">{user?.full_name.slice(0, 2).toUpperCase() ?? 'MO'}</div>
            <div><strong>{user?.full_name ?? 'MarketOS user'}</strong>{!user?.email.endsWith('.invalid') && <span>{user?.email}</span>}</div>
          </div>
          <button className="logout-button" onClick={() => void handleLogout()}><LogOut size={16} aria-hidden="true" /> Sign out</button>
        </div>
      </aside>
      <main className="workspace-main" id="content" tabIndex={-1}>
        <header className="topbar">
          <h1>{title}</h1>
          <div className="topbar-tools">
          {pathname !== '/' && <Link className="ask-link" to="/"><span className="round"><Search size={17} aria-hidden="true" /></span> Ask a question</Link>}
          {products.length > 0 && (
            <label className="product-switch"><span>Product</span>
              <select value={productId} onChange={(event) => select(event.target.value)}>
                {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
              </select>
            </label>
          )}
          </div>
        </header>
        {logoutError && <p className="shell-error" role="alert">{logoutError}</p>}
        <Suspense fallback={<Loading>Loading…</Loading>}>
          <Routes>
            <Route index element={<Investigate />} />
            <Route path="overview" element={<Overview />} />
            <Route path="investigations/:id" element={<InvestigationPage />} />
            <Route path="product" element={<ProductIntelligence />} />
            <Route path="releases" element={<ReleaseIntelligence />} />
            <Route path="voice" element={<CustomerVoice />} />
            <Route path="experiments" element={<Experiments />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="quality" element={<Quality />} />
            <Route path="data" element={<DataPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  )
}

function ApplicationRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/*" element={<ProtectedRoute><ProductProvider><AppShell /></ProductProvider></ProtectedRoute>} />
    </Routes>
  )
}

// The in-browser demo is embedded in a page that owns the address bar.
const Router = inBrowserDemo ? MemoryRouter : BrowserRouter

export default function App() {
  return (
    <Router>
      <AuthProvider>
        <ApplicationRoutes />
      </AuthProvider>
    </Router>
  )
}
