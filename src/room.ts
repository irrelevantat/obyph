import { joinRoom, type MessageAction, type Room } from 'trystero'
import { APP_ID, REJOIN_MS } from './config'
import { isForeign, type Pairing } from './pairing'
import { encode, parseMessage, type Message, type WireMessage } from './protocol'
import type { Role } from './storage'

export interface LinkHandlers {
  /** The partner is ready. Can fire again for the same connection if a greeting was lost. */
  onConnected(): void
  onDisconnected(): void
  onMessage(message: Message): void
  onStream?(stream: MediaStream): void
  /** Called once, when an unpaired device has pinned its partner. */
  onPinned(pairing: Pairing): void
  onError(code: string): void
  /** The browser cannot store this device's identity, so the pin breaks with the next reload. */
  onTemporaryIdentity(): void
}

const MAINTENANCE_MS = 1000

/**
 * The connection to the one partner device.
 *
 * A peer becomes the partner only after a verified `userId` (pin) and a hello with the opposite
 * role. Everyone else gets no stream, and nothing they send is processed.
 */
export class PartnerLink {
  private room: Room | null = null
  private ctl: MessageAction<WireMessage> | null = null
  private partner: string | null = null
  private readonly early = new Map<string, MediaStream>()
  private stream: MediaStream | null = null
  private timer = 0
  private joinedAt = 0
  private seatLimit = false

  constructor(
    private readonly role: Role,
    private pairing: Pairing,
    private readonly handlers: LinkHandlers,
  ) {}

  start(): void {
    this.join()
    this.timer = window.setInterval(() => this.maintain(), MAINTENANCE_MS)
  }

  stop(): void {
    clearInterval(this.timer)
    this.leave()
  }

  /** For impatient users. Does nothing while connected. */
  reconnect(): void {
    if (!this.partner) this.rejoin()
  }

  get connected(): boolean {
    return this.partner !== null
  }

  /** The connection to the partner, for statistics and encoder parameters. */
  get connection(): RTCPeerConnection | null {
    return this.partner ? this.connectionOf(this.partner) : null
  }

  send(message: Message): void {
    if (this.partner) this.sendTo(this.partner, message)
  }

  /** Sets the stream for the current and every future connection. */
  setStream(stream: MediaStream): void {
    this.stream = stream
    this.pushStream()
  }

  async replaceTrack(oldTrack: MediaStreamTrack, newTrack: MediaStreamTrack): Promise<void> {
    await this.room?.replaceTrack(oldTrack, newTrack)
  }

  private join(): void {
    this.joinedAt = Date.now()
    this.seatLimit = !this.pairing.pin
    const { roomId, key } = this.pairing
    const room = joinRoom(
      {
        appId: APP_ID,
        password: key,
        relayConfig: { warnOnRelayFailure: false },
        // Once pinned, the pin decides who may talk to us. A seat limit would then only help
        // someone who has the link to keep the real partner out.
        ...(this.seatLimit && { maxUsers: 2 }),
      },
      roomId,
    )
    this.room = room
    this.ctl = room.makeAction<WireMessage>('ctl')
    this.ctl.onMessage((data, { peerId, userId }) => this.receive(data, peerId, userId))
    room.onPeerJoin(({ peerId, userId }) => {
      if (!isForeign(this.pairing, userId)) this.greet(peerId, false)
      // Foreign peers are ignored, not disconnected. They would reconnect at once, and that churn
      // measurably delays the real partner. But if one takes the only free seat, the room has to be
      // rebuilt without a limit. Never do that without need: it also cuts off a partner who is just
      // reconnecting.
      else if (this.seatLimit && !this.partner) this.rejoin()
    })
    room.onPeerLeave(({ peerId }) => this.drop(peerId))
    room.onPeerStream((stream, { peerId, userId }) => {
      if (isForeign(this.pairing, userId)) return
      if (peerId === this.partner) this.handlers.onStream?.(stream)
      else this.early.set(peerId, stream)
    })
    room.onError(({ code }) => this.handlers.onError(code))
    void room.getSelf().then(
      ({ identityPersistence }) => {
        if (identityPersistence === 'none') this.handlers.onTemporaryIdentity()
      },
      // Setup failures are reported through onError.
      () => undefined,
    )
  }

  private leave(): void {
    const { room, partner } = this
    this.room = null
    this.ctl = null
    this.partner = null
    this.early.clear()
    void room?.leave().catch(() => undefined)
    if (partner) this.handlers.onDisconnected()
  }

  private maintain(): void {
    if (this.partner) return
    for (const [peerId, { userId }] of Object.entries(this.room?.getPeers() ?? {})) {
      if (!isForeign(this.pairing, userId)) this.greet(peerId, false)
    }
    // Relay sockets can die silently, for example while iOS had the page suspended.
    if (Date.now() - this.joinedAt > REJOIN_MS) {
      this.rejoin()
    }
  }

  private rejoin(): void {
    this.leave()
    this.join()
  }

  private receive(data: unknown, peerId: string, userId: string): void {
    if (isForeign(this.pairing, userId)) return
    const message = parseMessage(data)
    if (!message) return
    if (message.type === 'hello') this.meet(peerId, userId, message)
    else if (peerId === this.partner) this.handlers.onMessage(message)
  }

  private meet(peerId: string, userId: string, hello: Extract<Message, { type: 'hello' }>): void {
    if (hello.role === this.role) {
      // Two devices with the same role would fill a room with a seat limit and block the partner.
      if (this.seatLimit && peerId !== this.partner) this.connectionOf(peerId)?.close()
      return
    }
    // One partner at a time. A newcomer takes over only if the old connection is broken, for
    // example when the partner page crashed and was opened again.
    if (this.partner && peerId !== this.partner) {
      if (this.connection?.connectionState === 'connected') return
      this.drop(this.partner)
    }
    const isNew = this.partner === null
    if (!isNew && hello.seen) return
    if (!hello.seen) this.greet(peerId, true)
    if (isNew) {
      this.partner = peerId
      this.watchIce(peerId)
      if (!this.pairing.pin) {
        this.pairing = { ...this.pairing, pin: userId }
        this.handlers.onPinned(this.pairing)
      }
    }
    this.handlers.onConnected()
    this.pushStream()
    const early = this.early.get(peerId)
    this.early.delete(peerId)
    if (early) this.handlers.onStream?.(early)
  }

  private watchIce(peerId: string): void {
    const connection = this.connectionOf(peerId)
    connection?.addEventListener('iceconnectionstatechange', () => {
      if (connection.iceConnectionState === 'failed') this.drop(peerId)
    })
  }

  private drop(peerId: string): void {
    this.early.delete(peerId)
    if (peerId !== this.partner) return
    this.partner = null
    this.joinedAt = Date.now()
    this.handlers.onDisconnected()
  }

  private connectionOf(peerId: string): RTCPeerConnection | null {
    return this.room?.getPeers()[peerId]?.connection ?? null
  }

  private greet(peerId: string, seen: boolean): void {
    this.sendTo(peerId, { type: 'hello', role: this.role, seen })
  }

  private sendTo(peerId: string, message: Message): void {
    // A failed send means the peer is going away. onPeerLeave and the heartbeat handle that.
    void this.ctl?.send(encode(message), { target: peerId }).catch(() => undefined)
  }

  private pushStream(): void {
    if (!this.stream || !this.partner) return
    void this.room?.addStream(this.stream, { target: this.partner }).catch(() => undefined)
  }
}
