import { t } from '../i18n'

/** The time of day, for example 03:12. */
export const clockTime = (at: number): string =>
  new Date(at).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' })

/** Minutes and seconds, for example 0:42. */
export const duration = (ms: number): string => {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Day and month, for example 12. Dezember. */
export const dayOf = (at: number): string =>
  new Date(at).toLocaleDateString(t.locale, { day: 'numeric', month: 'long' })

/** How many days ago that was, counted from midnight to midnight. */
export const daysAgo = (at: number, now: number): number => {
  const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0)
  // Days with a clock change have 23 or 25 hours.
  return Math.round((midnight(now) - midnight(at)) / 86_400_000)
}
