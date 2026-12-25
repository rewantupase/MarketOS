import {
  Activity,
  BarChart3,
  ChevronRight,
  History,
  Lightbulb,
  LogOut,
  Search,
  Settings,
  Sparkles,
  TestTube2,
  Users,
} from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AuthPage } from './auth/AuthPage'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/useAuth'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { apiRequest } from './lib/api'
import './App.css'

const ProductIntelligence = lazy(() => import('./features/product-intelligence/ProductIntelligence'))
const ReleaseIntelligence = lazy(() => import('./features/release-intelligence/ReleaseIntelligence'))
const CustomerVoice = lazy(() => import('./features/customer-voice/CustomerVoice'))
const Experiments = lazy(() => import('./features/experiments/Experiments'))

interface InvestigationEvidence {
  source: string
  metric: string
  label: string
  value: Record<string, unknown>
  reference_ids: string[]
  status: 'observed' | 'insufficient_evidence'
  classification: 'database_observation'
}

interface InvestigationQuestionIntent {
  objective: string
  product_area: string | null
  metrics: string[]
  time_range: { start_at: string; end_at: string } | null
  event_names: string[]
  funnel_steps: string[]
  segments: Array<{ dimension: string; value: string | null }>
  cohorts: string[]
  cohort_periods: number
  feature_keys: string[]
  release_ids: string[]
  hypotheses: Array<{ hypothesis: string; evidence_to_check: string[] }>
  missing_information: string[]
  ambiguities: string[]
}

interface InvestigationStatisticalFinding {
  metric: string
  event_name: string
  day: string
  observed_value: number
  baseline_mean: number
  baseline_stddev: number
  z_score: number | null
  direction: 'increase' | 'decrease'
  classification: 'observed_statistical_anomaly'
  confirmed_product_issue: false
}

interface InvestigationRunResponse {
  status: 'completed' | 'clarification_required' | 'insufficient_evidence'
  user_input: { product_id: string; question: string }
  interpretation: InvestigationQuestionIntent | null
  period: { start_at: string; end_at: string } | null
  period_source: 'model_interpreted' | 'default_last_30_days' | null
  evidence: InvestigationEvidence[]
  statistical_findings: InvestigationStatisticalFinding[]
  clarification_questions: string[]
  hypothesis_evaluation: 'not_performed'
  limitations: string[]
}

const navigation = [
  { label: 'Investigate', icon: Search },
  { label: 'Product Intelligence', icon: BarChart3 },
  { label: 'Releases', icon: History },
  { label: 'Customer Voice', icon: Users },
  { label: 'Experiments', icon: TestTube2 },
  { label: 'Investigation History', icon: History },
]

function AppShell() {
  const [active, setActive] = useState('Investigate')
  const [question, setQuestion] = useState('')
  const [logoutError, setLogoutError] = useState('')
  const [investigation, setInvestigation] = useState<InvestigationRunResponse | null>(null)
  const [investigating, setInvestigating] = useState(false)
  const [investigationError, setInvestigationError] = useState('')
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : 'Unable to log out. Please retry.')
    }
  }

  async function runInvestigation() {
    if (!question.trim()) return
    setInvestigating(true)
    setInvestigationError('')
    setInvestigation(null)
    try {
      const products = await apiRequest<Array<{ id: string }>>('/products')
      if (products.length === 0) {
        setInvestigationError('Create a product before running an investigation.')
        return
      }
      const productId = products[0].id
      const result = await apiRequest<InvestigationRunResponse>('/investigations/run', {
        method: 'POST',
        body: JSON.stringify({ product_id: productId, question }),
      })
      setInvestigation(result)
    } catch (error) {
      setInvestigationError(error instanceof Error ? error.message : 'Unable to run investigation')
    } finally {
      setInvestigating(false)
    }
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Activity size={17} /></div>
          <span>MarketOS</span>
        </div>
        <nav aria-label="Primary navigation">
          {navigation.map(({ label, icon: Icon }) => (
            <button
              key={label}
              className={active === label ? 'nav-item active' : 'nav-item'}
              onClick={() => setActive(label)}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace">
            <div className="workspace-avatar">{user?.full_name.slice(0, 2).toUpperCase() ?? 'MO'}</div>
            <div>
              <strong>{user?.full_name ?? 'MarketOS user'}</strong>
              <span>{user?.email}</span>
            </div>
            <Settings size={16} />
          </div>
          <button className="logout-button" onClick={handleLogout}><LogOut size={16} /> Sign out</button>
        </div>
      </aside>

      <section className="workspace-main">
        <header className="topbar">
          <div>
            <span className="eyebrow">Investigation workspace</span>
            <h1>{active}</h1>
          </div>
          <div className="status-pill"><span /> Systems connected</div>
        </header>
        {logoutError && <p className="shell-error" role="alert">{logoutError}</p>}

        {active === 'Investigate' ? (
          <div className="investigate-layout">
            <div className="question-panel">
              <div className="ai-icon"><Sparkles size={20} /></div>
              <h2>What changed, and why?</h2>
              <p>Ask a product question to begin a verified investigation.</p>
              <div className="question-box">
                <textarea
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder="Why did checkout conversion decrease after the latest release?"
                />
                <button disabled={!question.trim() || investigating} onClick={() => void runInvestigation()}>
                  {investigating ? 'Interpreting…' : 'Interpret & retrieve evidence'} <ChevronRight size={16} />
                </button>
              </div>
              <div className="suggestions">
                {['Checkout decline', 'Android segmentation', 'Payment failures'].map((item) => (
                  <button key={item} onClick={() => setQuestion(`Investigate ${item.toLowerCase()} for ShopEase`)}>
                    <Lightbulb size={14} /> {item}
                  </button>
                ))}
              </div>
              {investigationError && <p className="shell-error" role="alert">{investigationError}</p>}
              {investigation?.status === 'clarification_required' && (
                <section className="investigation-results" aria-labelledby="clarification-heading">
                  <h3 id="clarification-heading">Clarification needed</h3>
                  <p><strong>Your question:</strong> {investigation.user_input.question}</p>
                  {investigation.clarification_questions.map((item) => <p key={item}>{item}</p>)}
                </section>
              )}
              {investigation?.interpretation && (
                <section className="investigation-results" aria-labelledby="intent-heading">
                  <h3 id="intent-heading">Model-generated interpretation — unverified</h3>
                  <p><strong>User-provided question:</strong> {investigation.user_input.question}</p>
                  <p><strong>Objective:</strong> {investigation.interpretation.objective}</p>
                  {investigation.interpretation.product_area && (
                    <p><strong>Product area:</strong> {investigation.interpretation.product_area}</p>
                  )}
                  {investigation.interpretation.metrics.length > 0 && (
                    <p><strong>Metrics queried:</strong> {investigation.interpretation.metrics.join(', ')}</p>
                  )}
                  {investigation.period && (
                    <p>
                      <strong>Evidence period:</strong>{' '}
                      {new Date(investigation.period.start_at).toLocaleDateString()} –{' '}
                      {new Date(investigation.period.end_at).toLocaleDateString()}
                      {' '}({investigation.period_source === 'model_interpreted' ? 'interpreted from your question' : 'default'})
                    </p>
                  )}
                  {investigation.interpretation.event_names.length > 0 && (
                    <p><strong>Event names:</strong> {investigation.interpretation.event_names.join(', ')}</p>
                  )}
                  {investigation.interpretation.funnel_steps.length > 0 && (
                    <p><strong>Funnel steps:</strong> {investigation.interpretation.funnel_steps.join(' → ')}</p>
                  )}
                  {investigation.interpretation.segments.length > 0 && (
                    <p>
                      <strong>Segments:</strong>{' '}
                      {investigation.interpretation.segments.map((segment) =>
                        `${segment.dimension}${segment.value ? `: ${segment.value}` : ''}`,
                      ).join(', ')}
                    </p>
                  )}
                  {investigation.interpretation.cohorts.length > 0 && (
                    <p><strong>Cohorts:</strong> {investigation.interpretation.cohorts.join(', ')} ({investigation.interpretation.cohort_periods} periods)</p>
                  )}
                  {investigation.interpretation.feature_keys.length > 0 && (
                    <p><strong>Features:</strong> {investigation.interpretation.feature_keys.join(', ')}</p>
                  )}
                  {investigation.interpretation.release_ids.length > 0 && (
                    <p><strong>Releases:</strong> {investigation.interpretation.release_ids.join(', ')}</p>
                  )}
                  {investigation.interpretation.hypotheses.length > 0 && (
                    <>
                      <h4>Model-generated hypotheses — not evaluated</h4>
                      {investigation.interpretation.hypotheses.map((item, index) => (
                        <article key={`${item.hypothesis}-${index}`}>
                          <span>Hypothesis · proposed</span>
                          <p>{item.hypothesis}</p>
                          <small>Evidence to check: {item.evidence_to_check.join('; ')}</small>
                        </article>
                      ))}
                    </>
                  )}
                  {investigation.interpretation.missing_information.length > 0 && (
                    <>
                      <h4>Missing information</h4>
                      {investigation.interpretation.missing_information.map((item) => <p key={item}>{item}</p>)}
                    </>
                  )}
                  {investigation.interpretation.ambiguities.length > 0 && (
                    <>
                      <h4>Ambiguities</h4>
                      {investigation.interpretation.ambiguities.map((item) => <p key={item}>{item}</p>)}
                    </>
                  )}
                  <p>Hypothesis evaluation: {investigation.hypothesis_evaluation.replaceAll('_', ' ')}.</p>
                </section>
              )}
              {investigation && (
                <section className="investigation-results" aria-labelledby="evidence-heading">
                  <h3 id="evidence-heading">Database-observed evidence</h3>
                  {investigation.status === 'insufficient_evidence' && (
                    <p role="status">Insufficient matching data was found for this request. Zero counts are not treated as findings.</p>
                  )}
                  {investigation.evidence.map((item, index) => (
                    <article key={`${item.source}-${index}`}>
                      <span>{item.source} · {item.metric} · {item.status.replaceAll('_', ' ')}</span>
                      <strong>{item.label}</strong>
                      <pre>{JSON.stringify(item.value, null, 2)}</pre>
                      {item.reference_ids.length > 0 && (
                        <small>Source records: {item.reference_ids.join(', ')}</small>
                      )}
                    </article>
                  ))}
                  {investigation.statistical_findings.length > 0 && (
                    <>
                      <h4>Statistical observations — not confirmed product issues</h4>
                      {investigation.statistical_findings.map((item) => (
                        <article key={`${item.event_name}-${item.day}`}>
                          <span>{item.classification.replaceAll('_', ' ')}</span>
                          <p>
                            {item.event_name} had an observed {item.direction} on{' '}
                            {new Date(item.day).toLocaleDateString()} ({item.observed_value}; rolling
                            baseline {item.baseline_mean}; z-score {item.z_score ?? 'undefined'}).
                          </p>
                          <small>Confirmed product issue: no</small>
                        </article>
                      ))}
                    </>
                  )}
                  {investigation.evidence.length === 0 && investigation.statistical_findings.length === 0 && (
                    <p>No evidence was queried.</p>
                  )}
                  <h4>Limitations</h4>
                  {investigation.limitations.map((limitation) => <p key={limitation}>{limitation}</p>)}
                  {investigation.clarification_questions.map((item) => <p key={item}>{item}</p>)}
                </section>
              )}
            </div>
          </div>
        ) : active === 'Product Intelligence' ? (
          <Suspense fallback={<div className="pi-loading">Loading Product Intelligence…</div>}>
            <ProductIntelligence />
          </Suspense>
        ) : active === 'Releases' ? (
          <Suspense fallback={<div className="pi-loading">Loading Release Intelligence…</div>}>
            <ReleaseIntelligence />
          </Suspense>
        ) : active === 'Customer Voice' ? (
          <Suspense fallback={<div className="pi-loading">Loading Customer Voice…</div>}>
            <CustomerVoice />
          </Suspense>
        ) : active === 'Experiments' ? (
          <Suspense fallback={<div className="pi-loading">Loading Experiments…</div>}>
            <Experiments />
          </Suspense>
        ) : (
          <div className="empty-state">
            <div className="empty-icon"><BarChart3 size={22} /></div>
            <h2>{active}</h2>
            <p>This workspace is ready. Module implementation begins in the corresponding phase.</p>
          </div>
        )}
      </section>
    </main>
  )
}

function ApplicationRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/" element={<ProtectedRoute><AppShell /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ApplicationRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
