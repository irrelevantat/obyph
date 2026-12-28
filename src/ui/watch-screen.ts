import { t } from '../i18n'
import { h, setText, type Child } from './dom'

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
  )
  let open = false
  let hints = 0

  const show = () => {
    grid.dataset.view = open ? 'settings' : 'watch'
    panel.hidden = !open
    facts.hidden = open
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
    /** How many notices wait in the settings. */
    setHints: (count: number) => {
      hints = count
      show()
    },
    /** Height of the picture, if its width is 1. The views leave it as much room as it needs. */
    setRatio: (ratio: number) => grid.style.setProperty('--picture', String(ratio)),
  }
}
