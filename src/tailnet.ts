/**
 * Devices in the same tailnet reach each other without a relay, but only if the browser offers its
 * Tailscale address. Chromium does. Safari, and so every browser on iPhone and iPad, offers just the
 * interface of the default route. It adds the interface of a WebRTC TCP connection, once the page was
 * allowed to capture something. So this opens one to a service that Tailscale runs on the device.
 */

/**
 * Tailscale answers this address on the device itself: DNS on port 53, a settings page on port 80.
 * Neither is a TURN server and nothing is relayed. The URL only makes the browser connect.
 */
const TOUCH: RTCConfiguration = {
  iceServers: [
    {
      urls: [53, 80].map((port) => `turn:100.100.100.100:${port}?transport=tcp`),
      username: 'none',
      credential: 'none',
    },
  ],
}

const GATHER_MS = 2000
/** Nobody may answer the question for the camera. The monitoring must not wait for that. */
const GIVE_UP_MS = 20_000

export const hidesTailnet = (): boolean => navigator.vendor.startsWith('Apple')

/** The ranges Tailscale uses. Some mobile networks use the first one too. */
export const isTailnet = (address: string): boolean =>
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address) || address.startsWith('fd7a:115c:a1e0:')

/** The addresses of this device that the page may use, as far as the browser tells. */
const hostAddresses = async (config?: RTCConfiguration): Promise<string[]> => {
  const connection = new RTCPeerConnection(config)
  const found: string[] = []
  try {
    const gathered = new Promise<void>((resolve) => {
      setTimeout(resolve, GATHER_MS)
      connection.onicecandidate = ({ candidate }) => {
        if (!candidate) resolve()
        else if (candidate.type === 'host' && candidate.address) found.push(candidate.address)
      }
    })
    connection.createDataChannel('')
    await connection.setLocalDescription()
    await gathered
  } finally {
    connection.close()
  }
  return found
}

let allowed = false

/** Not the microphone: Safari refuses it while the page is set to loud playback. */
const askForCamera = async (): Promise<void> => {
  if (allowed) return
  const stream = await navigator.mediaDevices.getUserMedia({ video: true })
  for (const track of stream.getTracks()) track.stop()
  allowed = true
}

/**
 * Makes the Tailscale address usable for all later connections of this page and returns it, or null
 * if there is none. Rejects if the camera was not allowed. `capturing` means that it already is.
 */
export const findTailnet = async (capturing = false): Promise<string | null> => {
  if (!capturing) await askForCamera()
  await hostAddresses(TOUCH)
  const addresses = (await hostAddresses()).filter(isTailnet)
  return addresses.find((address) => address.includes('.')) ?? addresses[0] ?? null
}

/** For the start of the monitoring: never fails and never takes long. */
export const prepareTailnet = (capturing: boolean): Promise<string | null> =>
  Promise.race([
    findTailnet(capturing).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), GIVE_UP_MS)),
  ])
