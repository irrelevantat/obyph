import { t, type Language } from '../i18n'
import { createPairing } from '../pairing'
import { clearPairing, loadPairing, savePairing, type Role } from '../storage'
import { button, disclosure, h, noop, notice } from './components'

const pairingStatus = (role: Role): string => {
  const pairing = loadPairing(role)
  if (!pairing) return t.home.unpaired
  return pairing.pin ? t.home.paired : t.home.waiting
}

export const homeScreen = (
  root: HTMLElement,
  navigate: (role: Role) => void,
  changeLanguage: (language: Language) => void,
): (() => void) => {
  const statuses = new Map<Role, HTMLElement>()
  const showStatus = () => {
    for (const [role, element] of statuses) element.textContent = pairingStatus(role)
  }

  const choice = (role: Role, title: string, hint: string): HTMLElement => {
    const status = h('small')
    statuses.set(role, status)
    return h(
      'button',
      { type: 'button', className: 'choice', onclick: () => navigate(role) },
      h('strong', {}, title),
      h('span', {}, hint),
      status,
    )
  }

  const done = notice('success')
  const reset = button(
    t.home.reset,
    () => {
      clearPairing('parent')
      savePairing('baby', createPairing())
      showStatus()
      done.set(t.home.resetDone)
    },
    'danger',
  )

  const other = t.locale === 'de' ? 'en' : 'de'
  const language = button(t.home.otherLanguage, () => changeLanguage(other), 'link language')
  language.lang = other

  root.append(
    language,
    h('h1', {}, t.appName),
    h('p', {}, t.home.intro),
    choice('baby', t.home.baby, t.home.babyHint),
    choice('parent', t.home.parent, t.home.parentHint),
    disclosure(t.home.manage, h('p', {}, t.home.resetHint), reset, done.element),
    h('p', { className: 'muted' }, t.home.disclaimer),
  )
  showStatus()
  return noop
}
