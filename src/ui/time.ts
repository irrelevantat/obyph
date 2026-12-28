import { t } from '../i18n'

/** The time of day, for example 03:12. */
export const clockTime = (at: number): string =>
  new Date(at).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' })

/** Minutes and seconds, for example 0:42. */
export const duration = (ms: number): string => {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
