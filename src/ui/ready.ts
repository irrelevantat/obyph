import { t } from '../i18n'
import type { Role } from '../storage'
import { linkButton, screenName, topBar } from './components'
import { h, type Child } from './dom'
import { useDeviceTheme } from './theme'

export interface ReadyOptions {
  place: Role
  title: string
  text: string
  goHome: () => void
  /** Blocks above the buttons. */
  list?: HTMLElement
  /** Ends with the go button, unless the list has it. */
  actions: Child[]
}

/** The moment before something starts: one title, what matters now, and one step forward. */
export const readyScreen = (options: ReadyOptions, ...content: Child[]): HTMLElement => {
  const { place, title, text, goHome, list, actions } = options
  useDeviceTheme()
  return h(
    'div',
    { className: 'ob-screen ob-setup' },
    topBar(screenName(t.places[place]), linkButton(t.common.back, goHome)),
    h(
      'div',
      { className: 'ob-pad ob-intro' },
      h('h1', { className: 'title' }, title),
      h('p', { className: 'body' }, text),
      ...content,
    ),
    list && h('div', { className: 'ob-pile ob-bottom' }, list),
    h(
      'div',
      { className: `ob-pad ob-actions-pad ob-buttons${list ? '' : ' ob-bottom'}` },
      ...actions,
    ),
  )
}
