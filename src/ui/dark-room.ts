import { t } from '../i18n'
import { LIGHT_INTENSITY } from '../media/night/settings'
import type { BabyState } from '../protocol'
import type { Settings } from '../storage'
import { note, slider, toggle, tray } from './components'
import type { NightChange } from './night-lab'

/** 1× shows the original picture. */
const BRIGHTEN = { min: 1, max: 8, step: 0.5 }

/** Older versions allowed more brightening than the slider can show. */
export const limitBrightening = (settings: Settings): void => {
  const { view } = settings
  const gain = Math.min(view.filter.gain, BRIGHTEN.max)
  settings.view = { ...view, filter: { ...view.filter, gain } }
}

/** The two aids for a dark room. `settings` is live, `change` stores and applies an update. */
export const darkRoom = (settings: Settings, change: (update: NightChange) => void) => {
  const active = note()
  let lightOn = false

  const panel = tray(
    { title: t.dark.title, openLabel: t.common.change, closeLabel: t.common.done },
    slider({
      ...BRIGHTEN,
      label: t.dark.brighten,
      value: settings.view.on ? settings.view.filter.gain : BRIGHTEN.min,
      format: (gain) => (gain > BRIGHTEN.min ? t.dark.times(gain) : t.dark.off),
      onInput: (gain) => {
        const on = gain > BRIGHTEN.min
        const { view } = settings
        const filter = on ? { ...view.filter, gain } : view.filter
        change({ view: { ...view, on, filter } })
      },
    }),
    toggle({
      label: t.dark.light,
      hint: t.dark.lightHint,
      checked: settings.light.on,
      onChange: (on) => change({ light: { ...settings.light, on } }),
    }),
    slider({
      ...LIGHT_INTENSITY,
      label: t.dark.strength,
      value: settings.light.intensity,
      format: t.dark.percent,
      onInput: (intensity) => change({ light: { ...settings.light, intensity } }),
    }),
    active.element,
    note(t.dark.brightnessHint).element,
  )

  const refresh = () => {
    const { view, light } = settings
    const parts = [
      view.on && t.dark.brightened(view.filter.gain),
      light.on && t.dark.lightValue,
    ].filter(Boolean)
    panel.setValue(parts.join(', ') || t.dark.off)
    active.set(light.on ? (lightOn ? t.dark.lightOn(light.intensity) : t.dark.lightWaiting) : null)
  }
  refresh()

  return {
    element: panel.element,
    refresh,
    setState: (state: BabyState) => {
      lightOn = state.lightOn
      refresh()
    },
  }
}
