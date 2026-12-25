import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { apiRequest } from '../../lib/api'

interface Product { id: string; name: string }
interface Feedback {
  id: string
  feedback_id: string
  source: string
  text: string
  submitted_at: string
  is_synthetic: boolean
  sentiment: string
  sentiment_confidence: number
  primary_topic: string
  topics: string[]
  issue_category: string
  feature_key: string | null
  summary: string | null
}
interface FeedbackPage { items: Feedback[]; total: number }
interface Cluster {
  id: string
  title: string
  description: string
  primary_topic: string
  dominant_sentiment: string
  feedback_count: number
  representative_feedback: string[]
  first_seen_at: string
  latest_at: string
}

export default function CustomerVoice() {
  const [products, setProducts] = useState<Product[]>([])
  const [productId, setProductId] = useState('')
  const [page, setPage] = useState<FeedbackPage | null>(null)
  const [clusters, setClusters] = useState<Cluster[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    apiRequest<Product[]>('/products')
      .then((items) => {
        setProducts(items)
        if (items.length) setProductId(items[0].id)
        else setLoading(false)
      })
      .catch((requestError) => {
        setError(requestError instanceof Error ? requestError.message : 'Unable to load feedback')
        setLoading(false)
      })
  }, [])

  useEffect(() => {
    if (!productId) return
    let active = true
    Promise.all([
      apiRequest<FeedbackPage>(`/feedback?product_id=${encodeURIComponent(productId)}&limit=50&offset=0`),
      apiRequest<Cluster[]>(`/feedback/clusters/list?product_id=${encodeURIComponent(productId)}`),
    ])
      .then(([feedback, issueClusters]) => {
        if (!active) return
        setPage(feedback)
        setClusters(issueClusters)
      })
      .catch((requestError) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Unable to load customer voice')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [productId])

  const positive = page?.items.filter((item) => item.sentiment === 'positive').length ?? 0
  const neutral = page?.items.filter((item) => item.sentiment === 'neutral').length ?? 0
  const negative = page?.items.filter((item) => item.sentiment === 'negative').length ?? 0

  return (
    <div className="ri-page">
      <div className="ri-toolbar">
        <div><p>Customer intelligence</p><h2>Customer Voice</h2></div>
        <select aria-label="Feedback product" value={productId} onChange={(event) => {
          setLoading(true)
          setProductId(event.target.value)
        }}>
          {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select>
      </div>
      {error && <div className="ri-error" role="alert">{error}</div>}
      {loading ? (
        <div className="ri-loading"><LoaderCircle className="spin" size={18} /> Loading customer feedback…</div>
      ) : (
        <>
          <div className="ri-metrics">
            <article><span>Total feedback</span><strong>{page?.total ?? 0}</strong><small>Matching records</small></article>
            <article><span>Positive</span><strong>{positive}</strong><small>On current page</small></article>
            <article><span>Neutral</span><strong>{neutral}</strong><small>On current page</small></article>
            <article><span>Negative</span><strong>{negative}</strong><small>On current page</small></article>
          </div>
          <div className="ri-layout">
            <section className="ri-timeline">
              <div className="ri-detail-heading"><h3>Issue clusters</h3></div>
              {clusters.length === 0 ? <p className="ri-detail-empty">No feedback clusters available.</p> : clusters.map((cluster) => (
                <article className="ri-release-row" key={cluster.id}>
                  <span className="ri-release-dot" />
                  <div><strong>{cluster.title}</strong><small>{cluster.feedback_count} records · {cluster.dominant_sentiment}</small></div>
                  <span className="ri-status">{cluster.primary_topic}</span>
                </article>
              ))}
            </section>
            <section className="ri-detail">
              <div className="ri-detail-heading"><h3>Feedback explorer</h3></div>
              {(page?.items.length ?? 0) === 0 ? <p className="ri-detail-empty">No feedback records in this period.</p> : page?.items.map((item) => (
                <article className="ri-list-row" key={item.id}>
                  <strong>{item.summary ?? item.text}</strong>
                  <span>{item.source} · {item.sentiment} · {item.primary_topic}{item.feature_key ? ` · ${item.feature_key}` : ''}{item.is_synthetic ? ' · synthetic' : ''}</span>
                  <p>{item.text}</p>
                </article>
              ))}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
