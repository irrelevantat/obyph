import { t, type Language } from '../i18n'
import { createPairing } from '../pairing'
import {
  forgetAllConnections,
  loadConnections,
  loadPairing,
  loadSettings,
  savePairing,
  saveSettings,
  type Role,
} from '../storage'
import { findTailnet, hidesTailnet } from '../tailnet'
import {
  button,
  linkButton,
  note,
  notice,
  roleDoor,
  screenName,
  toggle,
  topBar,
  tray,
} from './components'
import { h, noop } from './dom'
import { useDeviceTheme } from './theme'

const statusOf = (role: Role): string => {
  if (role === 'baby') return loadPairing('baby')?.pin === undefined ? '' : t.home.paired
  const { length } = loadConnections()
  return length === 0 ? '' : t.home.connections(length)
}

/** One switch for both places. It looks for the address at once, so the device checks itself. */
const tailscaleTray = (): HTMLElement => {
  const searching = notice('plain')
  const found = notice('watch')
  const missing = notice('wait')
  let run = 0
  const show = async (on: boolean) => {
    const current = ++run
    setValue(t.tailscale.value(on))
    searching.set(on ? t.tailscale.searching : null)
    found.set(null)
    missing.set(null)
    if (!on) return
    const address = await findTailnet().catch(() => null)
    if (current !== run) return
    searching.set(null)
    if (address) found.set(t.tailscale.found(address))
    else missing.set(t.tailscale.missing)
  }
  const { tailscale } = loadSettings()
  const { element, setValue } = tray(
    { title: t.tailscale.title, openLabel: t.common.change, closeLabel: t.common.done },
    h('p', { className: 'body' }, t.tailscale.text),
    toggle({
      label: t.tailscale.use,
      hint: t.tailscale.hint,
      checked: tailscale,
      onChange: (on) => {
        saveSettings({ tailscale: on })
        void show(on)
      },
    }),
    searching.element,
    found.element,
    missing.element,
  )
  setValue(t.tailscale.value(tailscale))
  return element
}

export const homeScreen = (
  root: HTMLElement,
  open: (role: Role) => void,
  changeLanguage: (language: Language) => void,
): (() => void) => {
  useDeviceTheme()
  const doors = (['baby', 'parent'] as const).map((role) => ({
    role,
    ...roleDoor({
      role,
      title: t.places[role],
      hint: role === 'baby' ? t.home.babyHint : t.home.parentHint,
      status: '',
      onClick: () => open(role),
    }),
  }))

  const done = notice('watch')
  const manage = tray(
    { title: t.home.manage, openLabel: t.common.show, closeLabel: t.common.hide },
    h('p', { className: 'body' }, t.home.resetHint),
    button({
      label: t.home.reset,
      kind: 'danger',
      onClick: () => {
        const { length } = loadConnections()
        forgetAllConnections()
        savePairing('baby', createPairing())
        showStatus()
        done.set(t.home.resetDone(length))
      },
    }),
    done.element,
    note(t.home.disclaimer).element,
  )
  const showStatus = () => {
    for (const { role, setStatus } of doors) setStatus(statusOf(role))
    manage.setValue(t.home.manageValue(doors.some(({ role }) => statusOf(role) !== '')))
  }
  showStatus()

  const other = t.locale === 'de' ? 'en' : 'de'
  const language = linkButton(t.home.otherLanguage, () => changeLanguage(other))
  language.lang = other

  root.replaceChildren(
    h(
      'div',
      { className: 'ob-screen ob-setup' },
      topBar(screenName(t.appName), language),
      h(
        'div',
        { className: 'ob-pad ob-intro' },
        h('h1', { className: 'title' }, t.home.title),
        h('p', { className: 'body' }, t.home.intro),
      ),
      h(
        'div',
        { className: 'ob-pile ob-doors ob-bottom' },
        ...doors.map(({ element }) => element),
        hidesTailnet() && tailscaleTray(),
        manage.element,
      ),
    ),
  )
  return noop
}
