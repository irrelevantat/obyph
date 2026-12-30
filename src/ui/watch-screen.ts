import { t } from '../i18n'
import { h, setText, type Child } from './dom'
import { raiseAlarm, type AlarmView } from './watching'

export interface WatchScreenOptions {
  stage: HTMLElement
  live: HTMLElement
  facts: HTMLElement
  settings: Child[]
}

/**
 * The running screen of the parent device. The picture is part of every view and never moves in the
 * document: a video that is moved can stop, and the sound with it. Only the grid changes.
 */
export const watchScreen = ({ stage, live, facts, settings }: WatchScreenOptions) => {
  const label = h('span')
  const corner = h('button', { type: 'button', className: 'label ob-corner' }, label)
  const panel = h('div', { className: 'ob-ws-panel' }, ...settings)
  const slot = h('div', { className: 'ob-ws-alarm' })
  const grid = h(
    'div',
    { className: 'ob-ws' },
    h(
      'div',
      { className: 'ob-ws-picture' },
      stage,
      h('div', { className: 'ob-ws-top' }, live, corner),
      facts,
    ),
    panel,
    slot,
  )
  // The words on an empty stage end where the facts begin: above them, or beside them on low screens.
  new ResizeObserver(() => {
    grid.style.setProperty('--facts-height', `${facts.offsetHeight}px`)
    grid.style.setProperty('--facts-width', `${facts.offsetWidth}px`)
  }).observe(facts)
  let open = false
  let hints = 0
  let alarm: AlarmView | null = null

  const show = () => {
    grid.dataset.view = alarm ? 'alarm' : open ? 'settings' : 'watch'
    panel.hidden = !open
    facts.hidden = open || alarm !== null
    corner.hidden = alarm !== null
    corner.ariaExpanded = String(open)
    setText(label, open ? t.common.done : t.parent.settings(hints))
  }
  corner.onclick = () => {
    open = !open
    show()
  }
  show()

  return {
    element: h('div', { className: 'ob-ws-box' }, grid),
    /** The alarm takes the place around the picture and closes the settings. */
    setAlarm: (next: AlarmView | null) => {
      alarm = next
      open = false
      slot.replaceChildren(...(alarm ? [alarm.element] : []))
      // The whole screen is the dialog, with the picture in it.
      raiseAlarm(grid, alarm?.kind ?? null)
      show()
    },
    focus: () => corner.focus(),
    /** How many notices wait in the settings. */
    setHints: (count: number) => {
      hints = count
      show()
    },
    /** Height of the picture, if its width is 1. The views leave it as much room as it needs. */
    setRatio: (ratio: number) => grid.style.setProperty('--picture', String(ratio)),
  }
}
