import type { StageMode } from '../live'
import { h, noop, setText, shape, type Child, type State } from './dom'

/** Call it once per heartbeat that really arrived. The movement is the proof of life. */
const beat = (element: HTMLElement): void => {
  element.classList.remove('ob-beat')
  // Reading the size restarts the animation. The style sheet turns it off for reduced motion.
  void element.offsetWidth
  element.classList.add('ob-beat')
}

export interface StateView {
  state: State
  word: string
  detail: string
  /** The one action that helps. Pass the same element every time, or it loses the focus. */
  action?: HTMLElement | null
}

/** Answers "is it still watching?" with one shape, one word and one line. */
export const stateBlock = () => {
  const slot = h('span')
  const word = h('strong', { className: 'state', role: 'status' })
  const detail = h('span', { className: 'body ob-state-detail' })
  const actions = h('div', { className: 'ob-state-action' })
  const element = h(
    'section',
    { className: 'ob-state' },
    slot,
    h('div', { className: 'ob-state-text' }, word, detail),
    actions,
  )
  return {
    element,
    set: (next: StateView) => {
      if (element.dataset.state !== next.state) {
        element.dataset.state = next.state
        slot.replaceChildren(shape(next.state, 'l'))
      }
      setText(word, next.word)
      setText(detail, next.detail)
      const action = next.action ?? null
      if (actions.firstChild !== action) actions.replaceChildren(...(action ? [action] : []))
    },
    beat: () => beat(slot),
  }
}

export interface LiveView {
  /** Green, orange, red. */
  state: 'watch' | 'wait' | 'lost'
  word: string
  /** A number that changes. It is not announced. */
  detail?: string
}

/** Is what I see and hear happening now? Always on the picture. */
export const liveTag = () => {
  const slot = h('span')
  const word = h('span', { className: 'label', role: 'status' })
  const detail = h('span', { className: 'label ob-num' })
  const element = h('div', { className: 'ob-live' }, slot, word, detail)
  return {
    element,
    set: (next: LiveView) => {
      if (element.dataset.state !== next.state) {
        element.dataset.state = next.state
        slot.replaceChildren(shape(next.state, 's'))
      }
      setText(word, next.word)
      setText(detail, next.detail ?? '')
    },
    beat: () => beat(slot),
  }
}

export const STAGE_SHAPES: Record<StageMode, State> = {
  live: 'watch',
  waiting: 'wait',
  stale: 'lost',
  audio: 'watch',
}

export interface Fact {
  label: string
  value: string
  /** Set while it is happening. */
  now?: 'loud' | 'motion' | false
}

/** The last sound and the last movement. All the main screen says besides the live status. */
export const lastSeen = () => {
  const list = h('div', { className: 'ob-facts-list' })
  const actions = h('div', { className: 'ob-facts-action' })
  const element = h('div', { className: 'ob-facts' }, list, actions)
  let shown = ''
  return {
    element,
    /** `action` is only for what keeps the parent from hearing the baby. */
    set: (facts: Fact[], text: string | null, action: HTMLElement | null) => {
      if (actions.firstChild !== action) actions.replaceChildren(...(action ? [action] : []))
      const next = JSON.stringify([facts, text])
      if (shown === next) return
      shown = next
      list.replaceChildren(
        ...facts.map(({ label, value, now }) => {
          const fact = h(
            'p',
            { className: 'ob-fact' },
            now && shape(now, 's'),
            h('span', { className: 'note' }, label),
            h('strong', { className: 'label ob-num' }, value),
          )
          if (now) fact.dataset.now = now
          return fact
        }),
        ...(text ? [h('p', { className: 'ob-fact note ob-num' }, text)] : []),
      )
    },
  }
}

export interface StageDetails {
  /** Since when, and what to do about it. One line each. */
  details?: readonly (string | null)[]
  /** The one action that helps. Pass the same element every time, or it loses the focus. */
  action?: HTMLElement | null
}

/** The picture. Unless it is live it disappears: a frozen frame must never pass for a live one. */
export const stage = (...picture: Child[]) => {
  const content = h('div', { className: 'ob-stage-picture' }, ...picture)
  const title = h('span')
  const caption = h('figcaption', { className: 'ob-stage-caption label' }, title)
  const symbol = h('span')
  const reason = h('p', { className: 'block-title' })
  const more = h('div', { className: 'ob-stage-details body ob-num' })
  const help = h('div', { className: 'ob-stage-help' })
  const cover = h('div', { className: 'ob-stage-off' }, symbol, reason, more, help)
  const element = h('figure', { className: 'ob-stage' }, content, caption, cover)
  let shown = ''
  return {
    element,
    content,
    set: (mode: StageMode, text: string, { details = [], action = null }: StageDetails = {}) => {
      const live = mode === 'live'
      if (help.firstChild !== action) help.replaceChildren(...(action ? [action] : []))
      const lines = details.filter((line) => line !== null)
      const next = [mode, text, ...lines].join('\n')
      if (shown === next) return
      shown = next
      element.dataset.mode = mode
      title.textContent = live ? text : ''
      caption.hidden = !title.textContent
      cover.hidden = live
      if (live) return
      symbol.replaceChildren(shape(STAGE_SHAPES[mode], 'l'))
      setText(reason, text)
      more.replaceChildren(...lines.map((line) => h('p', {}, line)))
    },
  }
}

export type Stage = ReturnType<typeof stage>

/** A button on the picture. It is as high as any other, but only its label covers the picture. */
export const stageButton = (label: string, onClick: () => void): HTMLButtonElement =>
  h(
    'button',
    { type: 'button', className: 'label ob-stage-button', onclick: onClick },
    h('span', {}, label),
  )

export interface SoundStripOptions {
  label: string
  limitLabel: string
  from: string
  to: string
  min: number
  max: number
  limit: number
  onLimit: (limit: number) => void
}

const KEY_STEPS: Record<string, number> = {
  ArrowUp: 1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
  PageUp: 10,
  PageDown: -10,
}

/** Recent loudness with the alarm limit on top. The limit is set here, against real sound. */
export const soundStrip = (options: SoundStripOptions) => {
  const { min, max, limitLabel } = options
  let { limit } = options
  let values: readonly (number | null)[] = []
  const now = h('span', { className: 'note ob-soft ob-num' })
  const columns = h('div', { className: 'ob-strip-cols', ariaHidden: 'true' })
  const tag = h('span', { className: 'note ob-num ob-strip-tag' })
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

  const column = (value: number | null): HTMLElement => {
    if (value === null) return h('span', { className: 'ob-col ob-col-gap' })
    const bar = h('i')
    bar.style.height = `${Math.max(2, value)}%`
    return h('span', { className: value >= limit ? 'ob-col ob-col-loud' : 'ob-col' }, bar)
  }
  const draw = () => {
    columns.replaceChildren(...values.map(column))
    line.style.bottom = `${limit}%`
    line.ariaValueNow = String(limit)
    tag.textContent = `${limitLabel} ${limit}`
  }
  const move = (value: number) => {
    const next = Math.min(max, Math.max(min, Math.round(value)))
    if (next === limit) return
    limit = next
    draw()
    options.onLimit(next)
  }

  line.onkeydown = (event) => {
    const step = KEY_STEPS[event.key]
    if (event.key === 'Home') move(min)
    else if (event.key === 'End') move(max)
    else if (step) move(limit + step)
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
    move(((bottom - event.clientY) / height) * 100)
  }
  draw()

  return {
    element: h(
      'section',
      { className: 'ob-block ob-strip' },
      h(
        'div',
        { className: 'ob-row-between' },
        h('h2', { className: 'block-title' }, options.label),
        now,
      ),
      plot,
      h(
        'div',
        { className: 'ob-row-between note ob-soft' },
        h('span', {}, options.from),
        h('span', {}, options.to),
      ),
    ),
    set: (next: readonly (number | null)[], nowText: string) => {
      values = next
      now.textContent = nowText
      draw()
    },
  }
}

/** Shares above this fill the whole meter. */
const METER_MAX = 0.25

/** The movement of the last second against the limit of the alarm. The numbers stand next to it. */
export const motionMeter = () => {
  const bar = h('i')
  const limit = h('b')
  const element = h('div', { className: 'ob-meter', ariaHidden: 'true' }, bar, limit)
  // The root spreads the small shares, which matter most.
  const place = (share: number) => `${Math.sqrt(Math.min(1, share / METER_MAX)) * 100}%`
  return {
    element,
    set: (share: number | null, from: number) => {
      bar.style.width = place(share ?? 0)
      limit.style.left = place(from)
      element.classList.toggle('ob-meter-over', share !== null && share >= from)
    },
  }
}

export interface AlarmOptions {
  kind: 'loud' | 'lost' | 'motion'
  title: string
  hint: string
  since: string
  ackLabel: string
  onAck: () => void
  /** Fills the screen. Only for the test before connecting, when there is no picture yet. */
  full: boolean
}

const ALARM_TITLE = 'ob-alarm-title'

/** Makes an element an alarm that flashes and that Tab cannot leave, or takes that back. */
export const raiseAlarm = (element: HTMLElement, kind: AlarmOptions['kind'] | null): void => {
  element.classList.toggle('ob-flash', kind !== null)
  element.role = kind && 'alertdialog'
  element.ariaModal = kind && 'true'
  if (kind) {
    element.dataset.kind = kind
    element.setAttribute('aria-labelledby', ALARM_TITLE)
  } else {
    delete element.dataset.kind
    element.removeAttribute('aria-labelledby')
  }
  // The button is the only control. Tab must not lead out of the alarm.
  element.onkeydown =
    kind &&
    ((event) => {
      if (event.key === 'Tab') event.preventDefault()
    })
}

export type AlarmView = ReturnType<typeof alarmView>

/** The words and the button. While the picture is there, `watchScreen` puts them around it. */
export const alarmView = (options: AlarmOptions) => {
  const { kind, title, hint, since, ackLabel, onAck, full } = options
  const extra = h('p', { className: 'label ob-alarm-extra', role: 'status' })
  const ack = h(
    'button',
    { type: 'button', className: 'action ob-alarm-ack', onclick: onAck },
    ackLabel,
  )
  const element = h(
    'div',
    { className: full ? 'ob-alarm ob-alarm-full' : 'ob-alarm' },
    h(
      'div',
      { className: 'ob-alarm-words' },
      h(
        'div',
        { className: 'ob-alarm-title' },
        shape(kind, 'l'),
        h('h2', { className: 'alarm', id: ALARM_TITLE }, title),
      ),
      h('p', { className: 'body ob-num' }, hint, ' ', h('span', { className: 'ob-nowrap' }, since)),
      extra,
    ),
    ack,
  )
  if (full) raiseAlarm(element, kind)
  return {
    kind,
    element,
    focus: () => ack.focus(),
    setRecovered: (text: string) => setText(extra, text),
  }
}

/** Black, with one dim line, or red as a night light. The whole surface wakes the device. */
export const sleepScreen = (label: string, onWake: () => void = noop) => {
  const element = h(
    'button',
    { type: 'button', className: 'ob-sleep', hidden: true, onclick: onWake },
    h('span', { className: 'note' }, label),
  )
  return {
    element,
    /** A page cannot change the screen brightness. All it can do is show a darker color. */
    setLight: (percent: number) => {
      element.classList.toggle('ob-sleep-lit', percent > 0)
      const red = Math.round((percent / 100) * 255)
      element.style.backgroundColor = percent > 0 ? `rgb(${red} 0 0)` : ''
    },
  }
}
