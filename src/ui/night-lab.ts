import { t } from '../i18n'
import {
  CAMERA_CONTROLS,
  FILTER_RANGES,
  FRAME_RATES,
  type CameraCaps,
  type CameraControl,
  type CameraValues,
  type Filter,
  type NightFrameRate,
} from '../media/night/settings'
import type { BabyState } from '../protocol'
import type { ReceivedVideo } from '../stats'
import type { Settings } from '../storage'
import { button, choice, note, notice, slider, toggle } from './components'
import { h, type Child } from './dom'

export type NightChange = Partial<Pick<Settings, 'night' | 'view' | 'light'>>

type FilterValue = 'gain' | 'gamma' | 'contrast' | 'average'

const filterControls = (
  names: readonly FilterValue[],
  read: () => Filter,
  onChange: (filter: Filter) => void,
): HTMLElement[] => {
  const update = (change: Partial<Filter>) => onChange({ ...read(), ...change })
  return [
    ...names.map((name) =>
      slider({
        ...FILTER_RANGES[name],
        label: t.night.filter[name],
        value: read()[name],
        format: t.night.filterValue[name],
        onInput: (value) => update({ [name]: value }),
      }),
    ),
    toggle({
      label: t.night.filter.grayscale,
      checked: read().grayscale,
      onChange: (grayscale) => update({ grayscale }),
    }),
  ]
}

const describeValues = (values: CameraValues): string =>
  Object.entries(values)
    .map(
      ([name, value]) =>
        `${t.night.controls[name as CameraControl]}: ${t.night.modes[value] ?? value}`,
    )
    .join(' · ')

const mode = (title: string, hint: string, ...content: Child[]): HTMLElement =>
  h(
    'fieldset',
    { className: 'ob-group' },
    h('legend', { className: 'block-title' }, title),
    note(hint).element,
    ...content,
  )

/**
 * The night lab: independent test modes that can be combined freely. `settings` is the live settings
 * object, `change` stores and applies an update and then calls `refresh`.
 */
export const nightLab = (settings: Settings, change: (update: NightChange) => void) => {
  const summary = note()
  const received = note()
  const active = { camera: note(), rate: note(), view: note(), filter: note() }
  const cameraControls = h('div', { className: 'ob-controls' })
  let caps: CameraCaps | null = null
  let state: BabyState | null = null
  let video: ReceivedVideo | null = null

  const setNight = (update: Partial<Settings['night']>) =>
    change({ night: { ...settings.night, ...update } })

  const setCamera = (name: CameraControl, value: number | string) => {
    const camera = { ...settings.night.camera, [name]: value }
    // Exposure time and ISO only work in manual mode.
    const modes = caps?.exposureMode
    const manual = (name === 'exposureTime' || name === 'iso') && Array.isArray(modes)
    const switches =
      manual && modes.includes('manual') && settings.night.camera.exposureMode !== 'manual'
    if (switches) camera.exposureMode = 'manual'
    setNight({ camera })
    // Shows the new mode. Only once, because it replaces the slider that is being dragged.
    if (switches) renderCamera()
  }

  const cameraControl = (name: CameraControl): HTMLElement => {
    const cap = caps?.[name]
    const label = t.night.controls[name]
    if (!cap) return note(`${label}: ${t.night.unsupported}`).element
    const current = settings.night.camera[name] ?? state?.camera[name]
    if (Array.isArray(cap)) {
      return choice({
        label,
        options: cap.map((value) => ({ value, label: t.night.modes[value] ?? value })),
        value: typeof current === 'string' ? current : (cap[0] ?? ''),
        onChange: (value) => setCamera(name, value),
      })
    }
    return slider({
      ...cap,
      label,
      value: typeof current === 'number' ? current : cap.min,
      format: (value) => value.toLocaleString(t.locale),
      onInput: (value) => setCamera(name, value),
    })
  }

  const renderCamera = () =>
    cameraControls.replaceChildren(
      ...(caps ? CAMERA_CONTROLS.map(cameraControl) : [note(t.night.waitingForCaps).element]),
    )

  const activeModes = (): [name: string, details: string][] => {
    const { night, view, light } = settings
    const modes: [string, string | false][] = [
      ['N1', Object.keys(night.camera).length > 0 && describeValues(night.camera)],
      ['N2', night.frameRate > 0 && t.night.rate(night.frameRate)],
      ['N3', view.on && t.night.describeFilter(view.filter)],
      ['N4', night.filterOn && t.night.describeFilter(night.filter)],
      ['N5', light.on && t.night.lightOn(light.intensity)],
    ]
    return modes.filter((entry): entry is [string, string] => entry[1] !== false)
  }

  const refresh = () => {
    const { night, view } = settings
    const size = video && t.night.received(video.width, video.height, video.frameRate)
    received.set(size)
    active.camera.set(state && (describeValues(state.camera) || t.night.nothingReported))
    active.rate.set(state && t.night.cameraRate(state.frameRate))
    active.view.set(view.on ? t.night.describeFilter(view.filter) : null)
    active.filter.set(
      night.filterOn
        ? [
            t.night.describeFilter(night.filter),
            state && t.night.path[state.filterPath](state.filterFps),
          ]
            .filter(Boolean)
            .join(' · ')
        : null,
    )
    const modes = activeModes().map((entry) => entry.join(' '))
    summary.set(modes.length > 0 ? [size, ...modes].filter(Boolean).join(' | ') : null)
  }

  const { titles, hints } = t.night
  summary.element.classList.add('summary')
  const elements = [
    note(t.night.intro).element,
    received.element,
    summary.element,
    mode(
      titles.camera,
      hints.camera,
      cameraControls,
      active.camera.element,
      button({
        label: t.night.resetCamera,
        onClick: () => {
          // Dropping a constraint keeps the last manual value, so the automatic has to be asked for.
          const camera: CameraValues = {}
          for (const name of ['exposureMode', 'whiteBalanceMode'] as const) {
            const modes = caps?.[name]
            if (Array.isArray(modes) && modes.includes('continuous')) camera[name] = 'continuous'
          }
          setNight({ camera })
          renderCamera()
        },
      }),
    ),
    mode(
      titles.rate,
      hints.rate,
      choice({
        label: t.night.rateLabel,
        options: FRAME_RATES.map((rate) => ({ value: String(rate), label: t.night.rate(rate) })),
        value: String(settings.night.frameRate),
        onChange: (rate) => setNight({ frameRate: Number(rate) as NightFrameRate }),
      }),
      active.rate.element,
    ),
    mode(
      titles.view,
      hints.view,
      toggle({
        label: t.night.split,
        checked: settings.view.split,
        onChange: (split) => change({ view: { ...settings.view, split } }),
      }),
      ...filterControls(
        ['gamma', 'contrast', 'average'],
        () => settings.view.filter,
        (filter) => change({ view: { ...settings.view, filter } }),
      ),
      active.view.element,
    ),
    mode(
      titles.filter,
      hints.filter,
      notice('wait', t.night.heat).element,
      toggle({
        label: t.night.enable,
        checked: settings.night.filterOn,
        onChange: (filterOn) => setNight({ filterOn }),
      }),
      ...filterControls(
        ['gain', 'gamma', 'contrast', 'average'],
        () => settings.night.filter,
        (filter) => setNight({ filter }),
      ),
      active.filter.element,
    ),
  ]
  renderCamera()
  refresh()

  return {
    elements,
    refresh,
    /** Short names of the active modes, for example "N1, N4". */
    activeNames: () =>
      activeModes()
        .map(([name]) => name)
        .join(', '),
    setCaps: (next: CameraCaps) => {
      caps = next
      renderCamera()
    },
    setState: (next: BabyState) => {
      const isFirst = state === null
      state = next
      // The controls start at the camera's current values, which are only known now.
      if (isFirst) renderCamera()
      refresh()
    },
    setReceived: (next: ReceivedVideo | null) => {
      video = next
      refresh()
    },
  }
}
