export interface AlarmRule {
  /** How long the limit has to be reached. */
  seconds: number
  /** Shorter breaks do not end it. */
  rest: number
  /** After an alarm nothing starts another one for so long. */
  pause: number
}

/**
 * Runs the alarm rule over past values, one per second, and returns the seconds in which an alarm
 * would have started. The detectors see more values than that, so it can be off by one second.
 */
export const replay = (
  values: readonly (number | null)[],
  limit: number,
  { seconds, rest, pause }: AlarmRule,
): number[] => {
  const alarms: number[] = []
  let since: number | null = null
  let last = 0
  let quietUntil = 0
  values.forEach((value, second) => {
    if (value === null || second < quietUntil) {
      since = null
      return
    }
    if (value < limit) {
      if (second - last > rest) since = null
      return
    }
    since ??= second
    last = second
    if (second - since < seconds) return
    alarms.push(second)
    quietUntil = second + pause
    since = null
  })
  return alarms
}
