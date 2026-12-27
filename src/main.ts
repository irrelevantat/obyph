import './style.css'
import { mergePairing, parseLink } from './pairing'
import { loadPairing, savePairing, type Role } from './storage'
import { babyScreen } from './ui/baby'
import { noop } from './ui/components'
import { homeScreen } from './ui/home'
import { parentScreen } from './ui/parent'

const root = document.getElementById('app') as HTMLElement
let dispose: () => void = noop

const goHome = (): void => {
  location.hash = ''
}
const goTo = (role: Role): void => {
  location.hash = role
}

/** Stores a pairing link and removes it from the address bar and the history entry. */
const consumePairingLink = (): void => {
  const pairing = parseLink(location.hash)
  if (!pairing) return
  savePairing('parent', mergePairing(loadPairing('parent'), pairing))
  history.replaceState(null, '', `${location.pathname}${location.search}#parent`)
}

// The role lives in the fragment, so a reload leads straight back to the start button.
const render = (): void => {
  consumePairingLink()
  dispose()
  root.replaceChildren()
  if (location.hash === '#baby') dispose = babyScreen(root, goHome)
  else if (location.hash === '#parent') dispose = parentScreen(root, goHome)
  else dispose = homeScreen(root, goTo)
}

window.addEventListener('hashchange', render)
render()
