/** Namespaces signaling. Change this in a fork so it does not share topics with other deployments. */
export const APP_ID = 'irrelevantat/obyph/v1'

export const PROTOCOL_VERSION = 1

export const HEARTBEAT_MS = 1000

export const LOSS_SECONDS = { min: 5, max: 60, default: 10 }

export const NOISE_LEVEL = { min: 5, max: 95, default: 60, step: 1 }
export const NOISE_SECONDS = { min: 0.5, max: 10, step: 0.5, default: 1.5 }
/** Share of the picture that has to change. */
export const MOTION_LEVEL = { min: 0.005, max: 0.25, default: 0.03, step: 0.005 }
export const MOTION_SECONDS = { min: 1, max: 10, step: 0.5, default: 2 }

/** Without a heartbeat for this long, the parent no longer claims to be watching. */
export const FRESH_MS = 3500

/** Up to this age the last sound or movement is shown big. */
export const FACT_FRESH_MS = 2 * 60_000
/** Beyond this age it steps back. */
export const FACT_OLD_MS = 30 * 60_000

/** Time to reach the baby before the noise or motion alarm can start again. */
export const ALARM_PAUSE_MS = 60_000

/** How long a device looks for its partner before it rebuilds the room and its relay sockets. */
export const REJOIN_MS = 90_000

/** How long a connection attempt runs before the UI explains possible causes. */
export const SLOW_CONNECT_MS = 30_000
