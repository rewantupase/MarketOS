import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { apiRequest } from '../../lib/api'

interface Product { id: string; name: string }
interface Experiment {
  id: string
  experiment_key: string
  name: string
  hypothesis: string
  status: string
  primary_metric: string
  control_group: string
  treatment_groups: string[]
  start_at: string
  end_at: string | null
}

export default function Experiments() {
  const [products, setProducts] = useState<Product[]>([])
  const [productId, setProductId] = useState('')
  const [experiments, setExperiments] = useState<Experiment[]>([])
  const [selected, setSelected] = useState<Experiment | null>(null)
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
        setError(requestError instanceof Error ? requestError.message : 'Unable to load products')
        setLoading(false)
      })
  }, [])

  useEffect(() => {
    if (!productId) return
    let active = true
    apiRequest<Experiment[]>(`/experiments?product_id=${encodeURIComponent(productId)}&limit=200&offset=0`)
      .then((items) => {
        if (!active) return
        setExperiments(items)
        setSelected(items[0] ?? null)
      })
      .catch((requestError) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Unable to load experiments')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [productId])

  return (
    <div className="ri-page">
      <div className="ri-toolbar">
        <div><p>Experimental intelligence</p><h2>Experiments & Impact</h2></div>
        <select aria-label="Experiment product" value={productId} onChange={(event) => {
          setLoading(true)
          setProductId(event.target.value)
        }}>
          {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select>
      </div>
      {error && <div className="ri-error" role="alert">{error}</div>}
      {loading ? (
        <div className="ri-loading"><LoaderCircle className="spin" size={18} /> Loading experiments…</div>
      ) : (
        <>
          <div className="ri-metrics">
            <article><span>Total experiments</span><strong>{experiments.length}</strong><small>For selected product</small></article>
            <article><span>Running</span><strong>{experiments.filter((item) => item.status === 'running').length}</strong><small>Active observations</small></article>
            <article><span>Completed</span><strong>{experiments.filter((item) => item.status === 'completed').length}</strong><small>Ready for interpretation</small></article>
            <article><span>Selected metric</span><strong>{selected?.primary_metric ?? 'None'}</strong><small>Primary outcome</small></article>
          </div>
          {experiments.length === 0 ? (
            <section className="ri-empty"><h3>No experiments found</h3><p>Create or seed experiments to compare control and treatment outcomes.</p></section>
          ) : (
            <div className="ri-layout">
              <section className="ri-timeline">
                {experiments.map((experiment) => (
                  <button
                    key={experiment.id}
                    className={selected?.id === experiment.id ? 'ri-release-row active' : 'ri-release-row'}
                    onClick={() => setSelected(experiment)}
                  >
                    <span className="ri-release-dot" />
                    <div><strong>{experiment.name}</strong><small>{experiment.experiment_key} · {experiment.primary_metric}</small></div>
                    <span className="ri-status">{experiment.status}</span>
                  </button>
                ))}
              </section>
              {selected && (
                <section className="ri-detail">
                  <div className="ri-detail-heading"><div><p>{selected.experiment_key}</p><h3>{selected.name}</h3></div><span className="ri-status">{selected.status}</span></div>
                  <p className="ri-description">{selected.hypothesis}</p>
                  <div className="ri-detail-grid">
                    <article><h4>Control</h4><div className="ri-list-row"><strong>{selected.control_group}</strong><span>Baseline population</span></div></article>
                    <article><h4>Treatments</h4>{selected.treatment_groups.map((group) => <div className="ri-list-row" key={group}><strong>{group}</strong><span>Comparison population</span></div>)}</article>
                  </div>
                  <section className="ri-impact"><h4>Statistical analysis</h4><p>Use the experiment analysis API with control/treatment counts to calculate uplift, confidence intervals and p-values. Synthetic outcomes must remain labelled as such.</p></section>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
