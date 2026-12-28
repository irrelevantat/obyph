import { replay, type AlarmRule } from '../replay'
import { h, setText, shape } from './dom'

const COLUMNS = 60

const KEY_STEPS: Record<string, number> = {
  ArrowUp: 1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
  PageUp: 10,
  PageDown: -10,
}

export interface LimitStripOptions {
  /** Decides the color of the columns over the limit and the shape of the alarms. */
  kind: 'loud' | 'motion'
  label: string
  limitLabel: string
  min: number
  max: number
  step: number
  /** Value at the upper edge. */
  top: number
  /** The root spreads small values, where they matter most. */
  root?: boolean
  limit: number
  format: (value: number) => string
  /** One value per second, oldest first, and the current one as text. */
  read: () => { values: readonly (number | null)[]; now: string }
  rule: () => AlarmRule
  /** The time on the left edge, and what the limit would have done since then. */
  from: (seconds: number) => string
  to: string
  verdict: (alarms: number, seconds: number) => string
  empty: string
  onLimit: (limit: number) => void
}

/** The last 30 minutes with the alarm limit on top. Shapes show when it would have alerted. */
export const limitStrip = (options: LimitStripOptions) => {
  const { kind, min, max, step, top, root, limitLabel, format, onLimit } = options
  let { limit } = options

  /** From 0 to 1, from the bottom to the top. */
  const placeOf = (value: number) => {
    const part = Math.min(1, Math.max(0, value / top))
    return root ? Math.sqrt(part) : part
  }
  const valueAt = (place: number) => {
    const part = Math.min(1, Math.max(0, place))
    return (root ? part ** 2 : part) * top
  }

  const now = h('span', { className: 'note ob-soft ob-num' })
  const columns = h('div', { className: 'ob-strip-cols', ariaHidden: 'true' })
  const tag = h('span', { className: 'note ob-num ob-strip-tag' })
  const from = h('span')
  const verdict = h('p', { className: 'label ob-num ob-strip-verdict' })
  const line = h(
    'div',
    {
      className: 'ob-strip-limit',
      role: 'slider',
      tabIndex: 0,
      ariaOrientation: 'vertical',
      ariaLabel: limitLabel,
      ariaValueMin: String(min),
      ariaValueMax: String(max),
    },
    tag,
  )
  const plot = h('div', { className: 'ob-strip-plot' }, columns, line)

  const column = (values: readonly (number | null)[], alarm: boolean): HTMLElement => {
    const measured = values.filter((value) => value !== null)
    if (measured.length === 0) return h('span', { className: 'ob-col ob-col-gap' })
    const peak = Math.max(...measured)
    const bar = h('i')
    bar.style.height = `${Math.max(2, placeOf(peak) * 100)}%`
    const className = peak >= limit ? 'ob-col ob-col-over' : 'ob-col'
    return h('span', { className }, bar, alarm && shape(kind, 's'))
  }

  const draw = () => {
    const { values, now: text } = options.read()
    const alarms = replay(values, limit, options.rule())
    const size = Math.max(1, Math.ceil(values.length / COLUMNS))
    const marked = new Set(alarms.map((second) => Math.floor(second / size)))
    columns.replaceChildren(
      ...Array.from({ length: Math.ceil(values.length / size) }, (_, i) =>
        column(values.slice(i * size, (i + 1) * size), marked.has(i)),
      ),
    )
    const measured = values.some((value) => value !== null)
    const result = measured ? options.verdict(alarms.length, values.length) : options.empty
    setText(verdict, result)
    setText(now, text)
    setText(from, values.length > 0 ? options.from(values.length) : '')
    setText(tag, `${limitLabel} ${format(limit)}`)
    line.style.bottom = `${placeOf(limit) * 100}%`
    line.ariaValueNow = String(limit)
    line.ariaValueText = `${format(limit)}. ${result}`
  }

  const move = (value: number) => {
    // Steps of 0.005 are not exact in binary, so the rest is cut off.
    const stepped = Number((Math.round(value / step) * step).toFixed(3))
    const next = Math.min(max, Math.max(min, stepped))
    if (next === limit) return
    limit = next
    onLimit(next)
    draw()
  }

  line.onkeydown = (event) => {
    const steps = KEY_STEPS[event.key]
    if (event.key === 'Home') move(min)
    else if (event.key === 'End') move(max)
    else if (steps) move(limit + steps * step)
    else return
    event.preventDefault()
  }
  line.onpointerdown = (event) => {
    line.setPointerCapture(event.pointerId)
    line.focus()
    event.preventDefault()
  }
  line.onpointermove = (event) => {
    if (!line.hasPointerCapture(event.pointerId)) return
    const { bottom, height } = plot.getBoundingClientRect()
    move(valueAt((bottom - event.clientY) / height))
  }

  const element = h(
    'section',
    { className: 'ob-strip' },
    h('div', { className: 'ob-row-between' }, h('h2', { className: 'label' }, options.label), now),
    plot,
    h(
      'div',
      { className: 'ob-row-between ob-strip-ends note ob-soft' },
      from,
      h('span', {}, options.to),
    ),
    verdict,
  )
  element.dataset.kind = kind

  /** 1,800 values are only looked at while somebody sees them. */
  const refresh = () => {
    if (element.checkVisibility()) draw()
  }
  // It gets a size when its settings are opened.
  new ResizeObserver(refresh).observe(plot)

  return { element, refresh }
}
