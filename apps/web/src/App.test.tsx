import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { setCsrfToken } from './lib/api'

const userPayload = {
  id: 'user-1',
  email: 'analyst@shopease.demo',
  full_name: 'Demo Analyst',
  is_active: true,
  created_at: '2026-12-23T12:00:00Z',
}
const authPayload = {
  token_type: 'bearer',
  user: userPayload,
  workspace: { id: 'workspace-1', name: 'ShopEase', slug: 'shopease' },
  csrf_token: 'csrf-token',
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('authentication routes', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/login')
  })

  afterEach(() => {
    cleanup()
    setCsrfToken(null)
    vi.unstubAllGlobals()
  })

  it('registers, protects the app, and logs out', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrf_token: 'csrf-token' })
      if (url.endsWith('/auth/me')) return jsonResponse({ detail: 'Not authenticated' }, 401)
      if (url.endsWith('/auth/register')) return jsonResponse(authPayload, 201)
      if (url.endsWith('/auth/logout')) return new Response(null, { status: 204 })
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('link', { name: 'Create an account' }))
    await user.type(screen.getByLabelText('Full name'), 'Demo Analyst')
    await user.type(screen.getByLabelText('Email address'), 'analyst@shopease.demo')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText('What changed, and why?')).toBeInTheDocument()
    const registrationCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/auth/register'))
    const registrationHeaders = new Headers(registrationCall?.[1]?.headers)
    expect(registrationCall?.[1]?.credentials).toBe('include')
    expect(registrationHeaders.get('X-MarketOS-Cookie-Auth')).toBe('true')
    expect(registrationHeaders.get('X-MarketOS-CSRF-Token')).toBe('csrf-token')
    expect(registrationHeaders.has('Authorization')).toBe(false)

    await user.click(screen.getByRole('button', { name: /sign out/i }))
    expect(await screen.findByRole('heading', { name: 'Sign in to MarketOS' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/logout'),
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    )
  })

  it('logs in with a valid account', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrf_token: 'csrf-token' })
      if (url.endsWith('/auth/me')) return jsonResponse({ detail: 'Not authenticated' }, 401)
      if (url.endsWith('/auth/login')) return jsonResponse(authPayload)
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<App />)

    await user.type(await screen.findByLabelText('Email address'), 'analyst@shopease.demo')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('What changed, and why?')).toBeInTheDocument()
  })

  it('restores a valid cookie session on page load', async () => {
    window.history.replaceState({}, '', '/')
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrf_token: 'csrf-token' })
      if (url.endsWith('/auth/me')) return jsonResponse(userPayload)
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)

    expect(await screen.findByText('What changed, and why?')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/me'),
      expect.objectContaining({ credentials: 'include' }),
    )
  })

  it('renders Product Intelligence values returned by the analytics APIs', async () => {
    window.history.replaceState({}, '', '/')
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrf_token: 'csrf-token' })
      if (url.endsWith('/auth/me')) return jsonResponse(userPayload)
      if (url.endsWith('/products')) return jsonResponse([{ id: 'product-1', name: 'ShopEase Store', slug: 'store' }])
      if (url.includes('/events?')) return jsonResponse({ items: [], total: 42, limit: 8, offset: 0 })
      if (url.endsWith('/analytics/funnel')) {
        return jsonResponse({
          steps: [{ event_name: 'app_opened', users: 21, conversion_from_previous: null, dropoff_users: null, dropoff_rate: null }],
          entered_users: 21,
          converted_users: 7,
          overall_conversion_rate: 1 / 3,
        })
      }
      if (url.endsWith('/analytics/trends')) return jsonResponse({ points: [] })
      if (url.endsWith('/analytics/segments')) return jsonResponse({ segments: [] })
      if (url.endsWith('/analytics/cohorts')) return jsonResponse({ cohorts: [] })
      if (url.endsWith('/analytics/anomalies')) {
        return jsonResponse({
          metric: 'funnel_conversion',
          steps: ['app_opened', 'payment_completed'],
          points: [],
          anomalies: [],
          interpretation: 'No anomalies.',
        })
      }
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Product Intelligence' }))
    expect(await screen.findByRole('heading', { name: 'Product performance' })).toBeInTheDocument()
    expect(await screen.findByText('42')).toBeInTheDocument()
    expect(screen.getByText('33.3%')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/analytics/funnel'),
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    )

    await user.selectOptions(screen.getByLabelText('Date range'), '7')
    await waitFor(() => {
      const call = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/analytics/funnel')).at(-1)
      expect(call).toBeDefined()
    })
    const funnelCall = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/analytics/funnel')).at(-1)
    const funnelBody = JSON.parse(String(funnelCall?.[1]?.body)) as { start_at: string; end_at: string }
    const endDay = `${funnelBody.end_at.slice(0, 10)}T00:00:00.000Z`
    expect((Date.parse(endDay) - Date.parse(funnelBody.start_at)) / 86_400_000).toBe(6)

    await user.selectOptions(screen.getByLabelText('Cohort definition'), 'registration')
    await waitFor(() => {
      const call = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/analytics/cohorts')).at(-1)
      expect(JSON.parse(String(call?.[1]?.body)).cohort_definition).toBe('registration')
    })
  })

  it('renders Release Intelligence from real API responses', async () => {
    window.history.replaceState({}, '', '/')
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrf_token: 'csrf-token' })
      if (url.endsWith('/auth/me')) return jsonResponse(userPayload)
      if (url.endsWith('/products')) {
        return jsonResponse([{ id: 'product-1', name: 'ShopEase Store', slug: 'store' }])
      }
      if (url.includes('/releases?')) {
        return jsonResponse([{
          id: 'release-1',
          name: 'Checkout Release',
          version: '2.4.0',
          description: 'Checkout handoff update.',
          status: 'deployed',
          released_at: '2026-12-15T12:00:00Z',
        }])
      }
      if (url.endsWith('/releases/release-1')) {
        return jsonResponse({
          id: 'release-1',
          name: 'Checkout Release',
          version: '2.4.0',
          description: 'Checkout handoff update.',
          status: 'deployed',
          released_at: '2026-12-15T12:00:00Z',
          pull_requests: [{ id: 'pr-1', number: 42, title: 'Improve checkout', description: '', status: 'merged', author: 'engineer-1', labels: ['checkout'], affected_platforms: ['android'] }],
          features: [{ id: 'feature-1', key: 'checkout', name: 'Checkout', area: 'Checkout', owner: 'checkout-team', affected_platforms: ['android'] }],
          deployments: [{ id: 'deploy-1', environment: 'production', status: 'succeeded', deployed_at: '2026-12-15T12:00:00Z', commit_sha: 'abcdef123456' }],
        })
      }
      if (url.endsWith('/releases/release-1/impact')) {
        return jsonResponse({
          release_id: 'release-1',
          release_name: 'Checkout Release',
          release_version: '2.4.0',
          deployment_environment: 'production',
          deployment_at: '2026-12-15T12:00:00Z',
          before: { start_at: '2026-12-01T12:00:00Z', end_at: '2026-12-15T12:00:00Z', entered_users: 56, converted_users: 28, conversion_rate: 0.5 },
          after: { start_at: '2026-12-15T12:00:00Z', end_at: '2026-12-29T12:00:00Z', entered_users: 40, converted_users: 12, conversion_rate: 0.3 },
          absolute_change: -0.2,
          relative_change: -0.4,
          related_pull_requests: [],
          related_features: [{ id: 'feature-1', key: 'checkout', name: 'Checkout', area: 'Checkout', owner: 'checkout-team', affected_platforms: ['android'] }],
          segment_before: [],
          segment_after: [],
          evidence: 'Temporal association only: the observed difference does not establish causation.',
        })
      }
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Releases' }))
    expect(await screen.findByRole('heading', { name: 'Release timeline' })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /Checkout Release/i }))
    expect(await screen.findByRole('heading', { name: 'Checkout Release' })).toBeInTheDocument()
    expect(await screen.findByText('#42 Improve checkout')).toBeInTheDocument()
    expect(screen.getByText(/Temporal association only/i)).toBeInTheDocument()
  })

  it('returns to login when a protected API request reports an expired session', async () => {
    window.history.replaceState({}, '', '/')
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrf_token: 'csrf-token' })
      if (url.endsWith('/auth/me')) return jsonResponse(userPayload)
      if (url.endsWith('/products')) return jsonResponse({ detail: 'Not authenticated' }, 401)
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Product Intelligence' }))
    expect(await screen.findByRole('heading', { name: 'Sign in to MarketOS' })).toBeInTheDocument()
  })

  it('rejects invalid credentials with a readable error', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrf_token: 'csrf-token' })
      if (url.endsWith('/auth/me')) return jsonResponse({ detail: 'Not authenticated' }, 401)
      if (url.endsWith('/auth/login')) return jsonResponse({ detail: 'Invalid credentials' }, 401)
      if (url.endsWith('/auth/logout')) return new Response(null, { status: 204 })
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<App />)

    await user.type(await screen.findByLabelText('Email address'), 'analyst@shopease.demo')
    await user.type(screen.getByLabelText('Password'), 'incorrect-pass')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Invalid credentials'))
    expect(screen.queryByText('What changed, and why?')).not.toBeInTheDocument()
  })

  it('renders one parameterized investigation result with evidence provenance', async () => {
    window.history.replaceState({}, '', '/')
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrf_token: 'csrf-token' })
      if (url.endsWith('/auth/me')) return jsonResponse(userPayload)
      if (url.endsWith('/products')) return jsonResponse([{ id: 'product-1' }])
      if (url.endsWith('/investigations/run')) {
        return jsonResponse({
          status: 'completed',
          user_input: {
            product_id: 'product-1',
            question: 'Why did checkout conversion decrease for mobile users?',
          },
          period: { start_at: '2026-12-01T00:00:00Z', end_at: '2026-12-20T00:00:00Z' },
          period_source: 'model_interpreted',
          evidence: [{
            source: 'events',
            metric: 'segment_conversion',
            label: 'device=mobile',
            value: { entered_users: 20, converted_users: 5, conversion_rate: 0.25 },
            reference_ids: ['product_event:event-1'],
            status: 'observed',
            classification: 'database_observation',
          }],
          statistical_findings: [],
          clarification_questions: [],
          hypothesis_evaluation: 'not_performed',
          limitations: ['These observations are not causal conclusions.'],
          product_id: 'product-1',
          interpretation: {
            objective: 'Understand a checkout conversion change',
            product_area: 'Checkout',
            metrics: ['funnel_conversion'],
            time_range: { start_at: '2026-12-01T00:00:00Z', end_at: '2026-12-20T00:00:00Z' },
            event_names: [],
            funnel_steps: ['app_opened', 'checkout_started', 'payment_completed'],
            segments: [{ dimension: 'device', value: 'mobile' }],
            cohorts: ['first_activity'],
            cohort_periods: 6,
            feature_keys: ['checkout'],
            release_ids: [],
            hypotheses: [{
              hypothesis: 'The change may be specific to mobile checkout.',
              evidence_to_check: ['Compare device-level funnel conversion'],
            }],
            missing_information: [],
            ambiguities: [],
          },
        })
      }
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<App />)

    await user.type(
      await screen.findByPlaceholderText('Why did checkout conversion decrease after the latest release?'),
      'Why did checkout conversion decrease for mobile users?',
    )
    await user.click(screen.getByRole('button', { name: 'Interpret & retrieve evidence' }))

    expect(await screen.findByRole('heading', { name: /Model-generated interpretation.*unverified/i })).toBeInTheDocument()
    expect(await screen.findByText('The change may be specific to mobile checkout.')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: /Database-observed evidence/i })).toBeInTheDocument()
    expect(await screen.findByText('device=mobile')).toBeInTheDocument()
    expect(await screen.findByText(/product_event:event-1/)).toBeInTheDocument()
    expect(screen.getByText(/Hypothesis evaluation: not performed/i)).toBeInTheDocument()
    const runCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/investigations/run'))
    expect(JSON.parse(String(runCall?.[1]?.body))).toEqual({
      product_id: 'product-1',
      question: 'Why did checkout conversion decrease for mobile users?',
    })
  })

  it('does not present evidence when interpretation is unavailable', async () => {
    window.history.replaceState({}, '', '/')
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth/csrf')) return jsonResponse({ csrf_token: 'csrf-token' })
      if (url.endsWith('/auth/me')) return jsonResponse(userPayload)
      if (url.endsWith('/products')) return jsonResponse([{ id: 'product-1' }])
      if (url.endsWith('/investigations/run')) {
        return jsonResponse({ detail: 'Gemini is not configured. Set GEMINI_API_KEY.' }, 503)
      }
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    render(<App />)

    await user.type(
      await screen.findByPlaceholderText('Why did checkout conversion decrease after the latest release?'),
      'Investigate feedback for checkout',
    )
    await user.click(screen.getByRole('button', { name: 'Interpret & retrieve evidence' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini is not configured')
    expect(screen.queryByRole('heading', { name: /Database-observed evidence/i })).not.toBeInTheDocument()
  })
})
