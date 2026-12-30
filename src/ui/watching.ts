import type { FactAge } from '../last-seen'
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
  kind: 'loud' | 'motion'
  label: string
  value: string
  age: FactAge
}

const FACT_TYPE: Record<FactAge, string> = {
  now: 'fresh',
  fresh: 'fresh',
  recent: 'label',
  old: 'note',
  none: 'note',
}

/**
 * The last sound and the last movement. All the main screen says besides the live status. The order
 * never changes, only the size: the fresher, the bigger.
 */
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
        ...facts.map(({ kind, label, value, age }) => {
          const fact = h(
            'p',
            { className: 'ob-fact' },
            age === 'now' && shape(kind, 'm'),
            h(
              'span',
              { className: 'ob-fact-text' },
              h('span', { className: 'note' }, label),
              h('strong', { className: `${FACT_TYPE[age]} ob-num` }, value),
            ),
          )
          fact.dataset.age = age
          if (age === 'now') fact.dataset.now = kind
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
