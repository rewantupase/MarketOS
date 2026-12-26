import { ArrowRight, LoaderCircle } from 'lucide-react'
import { lazy, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ErrorNote, Loading, NoProduct } from '../../components/ui'
import { useApi } from '../../components/useApi'
import { apiRequest } from '../../lib/api'
import { message } from '../../lib/format'
import type { Report } from '../../lib/types'
import { useProducts } from '../../products/product-context'

// Charts are large, so they load only when there is a report to show.
const ReportView = lazy(async () => ({ default: (await import('./ReportView')).ReportView }))

const FALLBACK = [
  'Why did checkout conversion decrease after the latest release?',
  'Which product areas have the most negative feedback?',
  'Did a deployment coincide with the increase in payment failures?',
]

export default function Investigate() {
  const { products, productId, loading } = useProducts()
  const navigate = useNavigate()
  const location = useLocation()
  const handedOver = (location.state as { question?: string } | null)?.question ?? ''
  const [question, setQuestion] = useState(handedOver)
  const [report, setReport] = useState<Report | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const overview = useApi<{ questions?: string[] }>(productId ? `/overview?product_id=${encodeURIComponent(productId)}` : null)

  async function run(text: string) {
    if (!text.trim() || running || !productId) return
    setQuestion(text)
    setRunning(true)
    setError('')
    setReport(null)
    try {
      const result = await apiRequest<Report>('/investigations/run', {
        method: 'POST', body: JSON.stringify({ product_id: productId, question: text }),
      })
      if (result.id && result.status !== 'clarification_required') navigate(`/investigations/${result.id}`, { state: { report: result } })
      else setReport(result)
    } catch (requestError) {
      setError(message(requestError, 'Unable to run the investigation'))
    } finally {
      setRunning(false)
    }
  }

  if (!loading && products.length === 0) return <div className="page"><h2 className="ask-title">What changed, and why?</h2><NoProduct /></div>
  const questions = overview.data?.questions?.length ? overview.data.questions : FALLBACK

  return (
    <div className="page ask">
      <h2 className="ask-title">What changed, and why?</h2>
      <p className="ask-lead">Ask about a metric. You get an answer, the evidence for and against each explanation, and what is still unknown.</p>
      <form className="question-box" onSubmit={(event) => { event.preventDefault(); void run(question) }}>
        <textarea
          aria-label="Your question"
          value={question}
          maxLength={2000}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void run(question) }
          }}
          placeholder="Why did checkout conversion decrease after the latest release?"
        />
        <button type="submit" disabled={!question.trim() || running || !productId}>
          {running ? <><LoaderCircle className="spin" size={16} /> Checking the data…</> : <>Investigate <ArrowRight size={16} /></>}
        </button>
      </form>
      <ErrorNote>{error}</ErrorNote>
      {running ? <Loading>Measuring, comparing and testing explanations…</Loading> : report ? <ReportView report={report} /> : productId && !overview.loading && (
        <section className="try"><h3>Try one of these</h3>
          <ul>{questions.map((item) => <li key={item}><button onClick={() => void run(item)} disabled={!productId}>{item}<ArrowRight size={15} /></button></li>)}</ul>
        </section>
      )}
    </div>
  )
}
