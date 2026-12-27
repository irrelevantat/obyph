export const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

export const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && value >= min && value <= max

export const isShortText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 100
