import { t } from '../i18n'
import {
  CAMERA_CONTROLS,
  FILTER_RANGES,
  FRAME_RATES,
  LIGHT_INTENSITY,
  type CameraCaps,
  type CameraControl,
  type CameraValues,
  type Filter,
  type NightFrameRate,
} from '../media/night/settings'
import type { BabyState } from '../protocol'
import type { ReceivedVideo } from '../stats'
import type { Settings } from '../storage'
import { disclosure, h, notice, select, slider, toggle } from './components'

type NightChange = Partial<Pick<Settings, 'night' | 'view' | 'light'>>

const filterControls = (
  read: () => Filter,
  onChange: (filter: Filter) => void,
): DocumentFragment => {
  const update = (change: Partial<Filter>) => onChange({ ...read(), ...change })
  const fragment = new DocumentFragment()
  for (const name of ['gain', 'gamma', 'contrast', 'average'] as const) {
    fragment.append(
      slider({
        ...FILTER_RANGES[name],
        value: read()[name],
        label: t.night.filter[name],
        onInput: (value) => update({ [name]: value }),
      }),
    )
  }
  fragment.append(
    toggle(t.night.filter.grayscale, read().grayscale, (grayscale) => update({ grayscale })),
  )
  return fragment
}

const describeValues = (values: CameraValues): string =>
  Object.entries(values)
    .map(
      ([name, value]) =>
        `${t.night.controls[name as CameraControl]}: ${t.night.modes[value] ?? value}`,
    )
    .join(' · ')

/**
 * The night lab: independent test modes that can be combined freely. `settings` is the live settings
 * object, `change` stores and applies an update.
 */
export const nightLab = (settings: Settings, change: (update: NightChange) => void) => {
  const summary = notice('muted summary', false)
  const received = notice('muted', false)
  const active = Object.fromEntries(
    ['camera', 'rate', 'view', 'filter', 'light'].map((mode) => [mode, notice('active', false)]),
  ) as Record<'camera' | 'rate' | 'view' | 'filter' | 'light', ReturnType<typeof notice>>
  const cameraControls = h('div')
  let caps: CameraCaps | null = null
  let state: BabyState | null = null
  let video: ReceivedVideo | null = null

  const setNight = (update: Partial<Settings['night']>) =>
    apply({ night: { ...settings.night, ...update } })
  const apply = (update: NightChange) => {
    change(update)
    describe()
  }

  const setCamera = (name: CameraControl, value: number | string) => {
    const camera = { ...settings.night.camera, [name]: value }
    // Exposure time and ISO only work in manual mode.
    const modes = caps?.exposureMode
    const manual = (name === 'exposureTime' || name === 'iso') && Array.isArray(modes)
    if (manual && modes.includes('manual')) camera.exposureMode = 'manual'
    setNight({ camera })
    if (manual) renderCamera()
  }

  const cameraControl = (name: CameraControl): HTMLElement => {
    const cap = caps?.[name]
    const label = t.night.controls[name]
    if (!cap) return h('p', { className: 'muted' }, `${label}: ${t.night.unsupported}`)
    const current = settings.night.camera[name] ?? state?.camera[name]
    if (Array.isArray(cap)) {
      const options = Object.fromEntries(cap.map((mode) => [mode, t.night.modes[mode] ?? mode]))
      const value = typeof current === 'string' ? current : (cap[0] ?? '')
      return select(label, options, value, (mode) => setCamera(name, mode))
    }
    return slider({
      ...cap,
      value: typeof current === 'number' ? current : cap.min,
      label: (value) => `${label}: ${value}`,
      onInput: (value) => setCamera(name, value),
    })
  }

  const renderCamera = () => {
    if (!caps) {
      cameraControls.replaceChildren(h('p', { className: 'muted' }, t.night.waitingForCaps))
      return
    }
    cameraControls.replaceChildren(...CAMERA_CONTROLS.map(cameraControl))
  }

  const describe = () => {
    const { night, view, light } = settings
    const size = video && t.night.received(video.width, video.height, video.frameRate)
    received.set(size)
    active.camera.set(state && (describeValues(state.camera) || t.night.nothingReported))
    active.rate.set(state && t.night.cameraRate(state.frameRate))
    active.view.set(view.on ? t.night.describeFilter(view.filter) : null)
    active.filter.set(
      night.filterOn
        ? `${t.night.describeFilter(night.filter)} · ${
            state ? t.night.path[state.filterPath](state.filterFps) : ''
          }`
        : null,
    )
    active.light.set(
      light.on ? (state?.lightOn ? t.night.lightOn(light.intensity) : t.night.lightWaiting) : null,
    )
    const modes = [
      Object.keys(night.camera).length > 0 && `N1 ${describeValues(night.camera)}`,
      night.frameRate > 0 && `N2 ${t.night.rate(night.frameRate)}`,
      view.on && `N3 ${t.night.describeFilter(view.filter)}`,
      night.filterOn && `N4 ${t.night.describeFilter(night.filter)}`,
      light.on && `N5 ${t.night.lightOn(light.intensity)}`,
    ].filter(Boolean)
    summary.set(modes.length > 0 ? [size, ...modes].filter(Boolean).join(' | ') : null)
  }

  const mode = (title: string, hint: string, ...content: (Node | string)[]): HTMLElement =>
    h('fieldset', {}, h('legend', {}, title), h('p', { className: 'hint' }, hint), ...content)

  const rates = Object.fromEntries(FRAME_RATES.map((rate) => [String(rate), t.night.rate(rate)]))
  const { titles, hints } = t.night
  const element = disclosure(
    t.night.title,
    h('p', { className: 'hint' }, t.night.intro),
    received.element,
    mode(
      titles.camera,
      hints.camera,
      cameraControls,
      active.camera.element,
      h(
        'button',
        {
          type: 'button',
          className: 'secondary',
          onclick: () => {
            // Dropping a constraint keeps the last manual value, so the automatic has to be asked for.
            const camera: CameraValues = {}
            for (const name of ['exposureMode', 'whiteBalanceMode'] as const) {
              const modes = caps?.[name]
              if (Array.isArray(modes) && modes.includes('continuous')) camera[name] = 'continuous'
            }
            setNight({ camera })
            renderCamera()
          },
        },
        t.night.resetCamera,
      ),
    ),
    mode(
      titles.rate,
      hints.rate,
      select(t.night.rateLabel, rates, String(settings.night.frameRate), (rate) =>
        setNight({ frameRate: Number(rate) as NightFrameRate }),
      ),
      active.rate.element,
    ),
    mode(
      titles.view,
      hints.view,
      toggle(t.night.enable, settings.view.on, (on) => apply({ view: { ...settings.view, on } })),
      toggle(t.night.split, settings.view.split, (split) =>
        apply({ view: { ...settings.view, split } }),
      ),
      filterControls(
        () => settings.view.filter,
        (filter) => apply({ view: { ...settings.view, filter } }),
      ),
      active.view.element,
    ),
    mode(
      titles.filter,
      hints.filter,
      h('p', { className: 'warning' }, t.night.heat),
      toggle(t.night.enable, settings.night.filterOn, (filterOn) => setNight({ filterOn })),
      filterControls(
        () => settings.night.filter,
        (filter) => setNight({ filter }),
      ),
      active.filter.element,
    ),
    mode(
      titles.light,
      hints.light,
      toggle(t.night.enable, settings.light.on, (on) =>
        apply({ light: { ...settings.light, on } }),
      ),
      slider({
        ...LIGHT_INTENSITY,
        value: settings.light.intensity,
        label: t.night.intensity,
        onInput: (intensity) => apply({ light: { ...settings.light, intensity } }),
      }),
      active.light.element,
    ),
  )
  renderCamera()
  describe()

  return {
    element,
    /** One line with all active modes, visible while the panel is closed. */
    summary: summary.element,
    setCaps: (next: CameraCaps) => {
      caps = next
      renderCamera()
    },
    setState: (next: BabyState) => {
      const isFirst = state === null
      state = next
      // The controls start at the camera's current values, which are only known now.
      if (isFirst) renderCamera()
      describe()
    },
    setReceived: (next: ReceivedVideo | null) => {
      video = next
      describe()
    },
  }
}
