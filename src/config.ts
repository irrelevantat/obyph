/** Namespaces signaling. Change this in a fork so it does not share topics with other deployments. */
export const APP_ID = 'irrelevantat/obyph/v1'

export const PROTOCOL_VERSION = 1

export const HEARTBEAT_MS = 1000

export const LOSS_SECONDS = { min: 5, max: 60, default: 10 }

/** How long a device looks for its partner before it rebuilds the room and its relay sockets. */
export const REJOIN_MS = 90_000

/** How long a connection attempt runs before the UI explains possible causes. */
export const SLOW_CONNECT_MS = 30_000
