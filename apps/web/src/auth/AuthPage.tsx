import { Activity, ArrowRight, LoaderCircle } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from './useAuth'

interface AuthPageProps {
  mode: 'login' | 'register'
}

export function AuthPage({ mode }: AuthPageProps) {
  const isRegister = mode === 'register'
  const { user, loading: restoring, initializationError, login, register } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (user) return <Navigate to="/" replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const formData = new FormData(event.currentTarget)
    try {
      if (isRegister) {
        await register({
          email: String(formData.get('email')),
          full_name: String(formData.get('full_name')),
          password: String(formData.get('password')),
          workspace_name: String(formData.get('workspace_name')),
        })
      } else {
        await login({
          email: String(formData.get('email')),
          password: String(formData.get('password')),
        })
      }
      navigate('/', { replace: true })
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Authentication failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span><Activity size={18} /></span> MarketOS</div>
        <p className="auth-eyebrow">{isRegister ? 'Create your workspace' : 'Welcome back'}</p>
        <h1>{isRegister ? 'Start investigating' : 'Sign in to MarketOS'}</h1>
        <p className="auth-subtitle">
          {isRegister ? 'Set up your ShopEase product intelligence workspace.' : 'Continue to your product intelligence workspace.'}
        </p>
        {initializationError && <p className="form-error" role="alert">{initializationError}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}

        <form onSubmit={submit}>
          {isRegister && (
            <>
              <label>
                Full name
                <input name="full_name" autoComplete="name" minLength={2} maxLength={200} required />
              </label>
              <label>
                Workspace name
                <input name="workspace_name" defaultValue="ShopEase" minLength={2} maxLength={200} required />
              </label>
            </>
          )}
          <label>
            Email address
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              minLength={isRegister ? 8 : undefined}
              required
            />
          </label>
          <button className="auth-submit" type="submit" disabled={busy || restoring}>
            {busy ? <><LoaderCircle className="spin" size={16} /> {isRegister ? 'Creating workspace…' : 'Signing in…'}</> :
              <>{isRegister ? 'Create account' : 'Sign in'} <ArrowRight size={16} /></>}
          </button>
        </form>

        <p className="auth-switch">
          {isRegister ? 'Already have an account?' : 'New to MarketOS?'}{' '}
          <Link to={isRegister ? '/login' : '/register'}>{isRegister ? 'Sign in' : 'Create an account'}</Link>
        </p>
      </section>
      <p className="auth-footer">Evidence-backed product decisions start here.</p>
    </main>
  )
}
