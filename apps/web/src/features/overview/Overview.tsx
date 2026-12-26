import { ArrowRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ErrorNote, Loading, NoProduct } from '../../components/ui'
import { useApi } from '../../components/useApi'
import { day, number, percent, points } from '../../lib/format'
import { useProducts } from '../../products/product-context'

interface Metric { key: string; label: string; kind: 'count' | 'rate'; good: 'up' | 'down'; value: number | null; previous: number | null; detail: string; significant: boolean | null }
interface OverviewData {
  has_data: boolean
  compared_days: number
  metrics: Metric[]
  daily: Array<{ day: string; active_users: number; purchasers: number; payment_failures: number }>
  deployments: Array<{ version: string; name: string; deployed_at: string }>
  findings: Array<{ severity: 'high' | 'medium'; title: string; text: string; question: string }>
}

const AXIS = { fontSize: 12, fill: '#5b6779' }

function change(metric: Metric) {
  if (metric.value === null || metric.previous === null) return 'No earlier data'
  const difference = metric.value - metric.previous
  if (metric.kind === 'rate') return `${points(difference)} on the week before${metric.significant === false ? ', within normal variation' : ''}`
  if (difference === 0) return 'Same as the week before'
  return `${difference > 0 ? '+' : '−'}${number(Math.abs(difference))} on the week before`
}

export default function Overview() {
  const { products, productId, loading } = useProducts()
  const navigate = useNavigate()
  const { data, error } = useApi<OverviewData>(productId ? `/overview?product_id=${encodeURIComponent(productId)}` : null)
  if (!loading && products.length === 0) return <div className="page"><NoProduct /></div>
  if (error) return <div className="page"><ErrorNote>{error}</ErrorNote></div>
  if (!data) return <Loading>Loading the overview…</Loading>
  if (!data.has_data) return <div className="page"><p className="quiet">This product has no events yet. Add some under Data.</p></div>

  return (
    <div className="page">
      {data.findings.length > 0 && (
        <section className="findings" aria-label="Worth a look">
          {data.findings.map((item) => (
            <article key={item.title} className={item.severity}>
              <div><h3>{item.title}</h3><p>{item.text}</p></div>
              <button onClick={() => navigate('/', { state: { question: item.question } })}>Investigate <ArrowRight size={15} /></button>
            </article>
          ))}
        </section>
      )}
      <h3 className="block-title">Last {data.compared_days} days</h3>
      <div className="tiles">{data.metrics.map((metric) => (
        <article key={metric.key}><span>{metric.label}</span>
          <strong>{metric.value === null ? '–' : metric.kind === 'rate' ? percent(metric.value) : number(metric.value)}</strong>
          <small>{metric.detail}</small><small>{change(metric)}</small></article>
      ))}</div>
      <div className="chart-pair">
        <DailyLine title="Active users a day" name="Users" field="active_users" data={data} />
        <DailyLine title="Users with a failed payment a day" name="Users" field="payment_failures" data={data} />
      </div>
      <p className="section-note">Dashed lines mark production deployments. Today is left out until it is complete.</p>
    </div>
  )
}

function DailyLine({ title, name, field, data }: { title: string; name: string; field: 'active_users' | 'payment_failures'; data: OverviewData }) {
  return (
    <figure className="chart card"><figcaption>{title}</figcaption>
      <ResponsiveContainer width="100%" height={230}>
        <LineChart data={data.daily.slice(0, -1)} margin={{ top: 20, right: 14, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e8ecf0" />
          <XAxis dataKey="day" tickFormatter={(item: string) => day(item)} tick={AXIS} tickLine={false} axisLine={{ stroke: '#d6dde5' }} minTickGap={34} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={40} allowDecimals={false} />
          <Tooltip labelFormatter={(item) => day(String(item), { weekday: 'short', month: 'short', day: 'numeric' })} formatter={(item) => [number(Number(item)), name]} />
          {data.deployments.map((item, index) => (
            <ReferenceLine key={item.version} x={item.deployed_at.slice(0, 10)} stroke="#8a4a12" strokeDasharray="4 3"
              label={(props: { viewBox?: { x?: number; y?: number } }) => (
                <text x={(props.viewBox?.x ?? 0) + 4} y={(props.viewBox?.y ?? 0) + (index % 2 ? 24 : 10)} fill="#8a4a12" fontSize={11}>{item.version}</text>
              )} />
          ))}
          <Line dataKey={field} stroke="#1a8a70" strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  )
}
