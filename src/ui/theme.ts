import type { Theme } from '../theme'

const prefersLight = matchMedia('(prefers-color-scheme: light)')
let followsDevice = true

const apply = (theme: Theme): void => {
  const root = document.documentElement
  root.dataset.theme = theme
  // Colors the browser bars like the page.
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', getComputedStyle(root).getPropertyValue('--ground').trim())
}

/** Running screens have a fixed theme. */
export const useTheme = (theme: Theme): void => {
  followsDevice = false
  apply(theme)
}

/** Start and pairing screens are light or dark like the device. */
export const useDeviceTheme = (): void => {
  followsDevice = true
  apply(prefersLight.matches ? 'day' : 'night')
}

prefersLight.addEventListener('change', () => {
  if (followsDevice) useDeviceTheme()
})
