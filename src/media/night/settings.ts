import { inRange } from '../../validate'

/** Camera settings the night lab may change. The torch is left out on purpose. */
export const CAMERA_CONTROLS = [
  'exposureMode',
  'exposureCompensation',
  'exposureTime',
  'iso',
  'brightness',
  'contrast',
  'whiteBalanceMode',
] as const
export type CameraControl = (typeof CAMERA_CONTROLS)[number]

export interface ControlRange {
  min: number
  max: number
  step: number
}

/** What a camera supports: a list of modes or a range per control. */
export type CameraCaps = Partial<Record<CameraControl, ControlRange | string[]>>
export type CameraValues = Partial<Record<CameraControl, number | string>>

/** 0 keeps the frame rate of the quality preset. */
export const FRAME_RATES = [0, 30, 15, 10, 5] as const
export type NightFrameRate = (typeof FRAME_RATES)[number]

export interface Filter {
  gain: number
  gamma: number
  contrast: number
  grayscale: boolean
  /** Number of frames in the moving average. 1 turns it off. */
  average: number
}

export const FILTER_RANGES = {
  gain: { min: 1, max: 16, step: 0.5 },
  gamma: { min: 0.5, max: 4, step: 0.1 },
  contrast: { min: 0.5, max: 3, step: 0.1 },
  average: { min: 1, max: 16, step: 1 },
}

export const DEFAULT_FILTER: Filter = {
  gain: 2,
  gamma: 1.5,
  contrast: 1,
  grayscale: false,
  average: 4,
}

/** Modes that run on the baby device. */
export interface NightSettings {
  /** N1 */
  camera: CameraValues
  /** N2 */
  frameRate: NightFrameRate
  /** N4 */
  filterOn: boolean
  filter: Filter
}

/** N3, runs on the parent device. */
export interface ViewSettings {
  on: boolean
  split: boolean
  filter: Filter
}

/** N5 */
export interface LightSettings {
  on: boolean
  intensity: number
}

export const LIGHT_INTENSITY = { min: 1, max: 100 }

export const DEFAULT_NIGHT: NightSettings = {
  camera: {},
  frameRate: 0,
  filterOn: false,
  filter: DEFAULT_FILTER,
}
export const DEFAULT_VIEW: ViewSettings = { on: false, split: false, filter: DEFAULT_FILTER }
export const DEFAULT_LIGHT: LightSettings = { on: false, intensity: 20 }

const fieldsOf = (data: unknown): Record<string, unknown> =>
  typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {}

const isMode = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z-]{1,40}$/.test(value)

export const parseCameraValues = (data: unknown): CameraValues => {
  const fields = fieldsOf(data)
  const values: CameraValues = {}
  for (const name of CAMERA_CONTROLS) {
    const value = fields[name]
    if (isMode(value) || Number.isFinite(value)) values[name] = value as string | number
  }
  return values
}

/** Keeps known and well-formed capabilities only. */
export const parseCameraCaps = (data: unknown): CameraCaps => {
  const fields = fieldsOf(data)
  const caps: CameraCaps = {}
  for (const name of CAMERA_CONTROLS) {
    const value = fields[name]
    if (Array.isArray(value)) {
      const modes = value.filter(isMode).slice(0, 20)
      if (modes.length > 0) caps[name] = modes
      continue
    }
    const { min, max, step } = fieldsOf(value)
    if (Number.isFinite(min) && Number.isFinite(max) && (min as number) < (max as number)) {
      const range = { min: min as number, max: max as number }
      // Some browsers report no step or a step of 0.
      const usable = typeof step === 'number' && step > 0
      caps[name] = { ...range, step: usable ? step : (range.max - range.min) / 100 }
    }
  }
  return caps
}

export const parseFilter = (data: unknown): Filter | null => {
  const { gain, gamma, contrast, grayscale, average } = fieldsOf(data)
  const { gain: g, gamma: y, contrast: c, average: a } = FILTER_RANGES
  return inRange(gain, g.min, g.max) &&
    inRange(gamma, y.min, y.max) &&
    inRange(contrast, c.min, c.max) &&
    inRange(average, a.min, a.max) &&
    typeof grayscale === 'boolean'
    ? { gain, gamma, contrast, grayscale, average }
    : null
}

export const parseNight = (data: unknown): NightSettings | null => {
  const { camera, frameRate, filterOn, filter } = fieldsOf(data)
  const parsed = parseFilter(filter)
  const rate = FRAME_RATES.find((known) => known === frameRate)
  return parsed && rate !== undefined && typeof filterOn === 'boolean'
    ? { camera: parseCameraValues(camera), frameRate: rate, filterOn, filter: parsed }
    : null
}

export const parseView = (data: unknown): ViewSettings | null => {
  const { on, split, filter } = fieldsOf(data)
  const parsed = parseFilter(filter)
  return parsed && typeof on === 'boolean' && typeof split === 'boolean'
    ? { on, split, filter: parsed }
    : null
}

export const parseLight = (data: unknown): LightSettings | null => {
  const { on, intensity } = fieldsOf(data)
  return typeof on === 'boolean' && inRange(intensity, LIGHT_INTENSITY.min, LIGHT_INTENSITY.max)
    ? { on, intensity }
    : null
}
