import './styles/tokens.css'
import './styles/components.css'
import './styles/layout.css'
import { setLanguage, type Language } from './i18n'
import { parseLink } from './pairing'
import {
  loadConnections,
  loadPairing,
  loadSettings,
  saveNewLink,
  saveSettings,
  type Role,
} from './storage'
import { babyScreen } from './ui/baby'
import { noop } from './ui/dom'
import { homeScreen } from './ui/home'
import { parentScreen } from './ui/parent'

const root = document.getElementById('app') as HTMLElement
let dispose: () => void = noop

const goHome = (): void => {
  location.hash = ''
}
/** Renders at once: a first start asks for the camera, which has to happen inside the tap. */
const open = (role: Role): void => {
  history.pushState(null, '', `#${role}`)
  render(true)
}

const changeLanguage = (language: Language): void => {
  saveSettings({ language })
  setLanguage(language)
  render()
}

/** Stores a pairing link and removes it from the address bar and the history entry. */
const consumePairingLink = (): void => {
  const pairing = parseLink(location.hash)
  if (!pairing) return
  saveNewLink(pairing)
  history.replaceState(null, '', `${location.pathname}${location.search}#parent`)
}

/** Once paired, a device keeps its place, so the app opens with the start button. */
const returnToPlace = (): void => {
  const { place } = loadSettings()
  const paired = place === 'parent' ? loadConnections().length > 0 : loadPairing('baby')?.pin
  if (location.hash === '' && place && paired) {
    history.replaceState(null, '', `#${place}`)
  }
}

// The role lives in the fragment, so a reload leads straight back to the start button.
const render = (chosen = false): void => {
  consumePairingLink()
  dispose()
  root.replaceChildren()
  if (location.hash === '#baby') dispose = babyScreen(root, goHome, chosen)
  else if (location.hash === '#parent') dispose = parentScreen(root, goHome)
  else dispose = homeScreen(root, open, changeLanguage)
}

window.addEventListener('hashchange', () => render())
setLanguage(loadSettings().language)
returnToPlace()
render()
