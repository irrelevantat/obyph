import type { BrowserContext, WebSocketRoute } from '@playwright/test'

interface NostrEvent {
  id: string
  kind: number
  tags: string[][]
}

const topicOf = (event: NostrEvent): string | undefined =>
  event.tags.find(([name]) => name === 'x')?.[1]

/**
 * A minimal in-memory Nostr relay. It answers every `wss:` connection of the attached contexts, so
 * the tests need no internet. It covers only what Trystero uses.
 *
 * Trystero sends ephemeral events, and relays do not store those (NIP-01). An old offer that comes
 * again blocks a device that returns to the room for about 20 seconds.
 */
export class FakeRelay {
  private readonly seen = new Set<string>()
  private readonly subscriptions = new Map<WebSocketRoute, Map<string, string[]>>()
  private online = true

  async attach(context: BrowserContext): Promise<void> {
    await context.routeWebSocket(/^wss:/, (socket) => {
      const topics = new Map<string, string[]>()
      this.subscriptions.set(socket, topics)
      socket.onClose(() => this.subscriptions.delete(socket))
      socket.onMessage((data) => {
        if (this.online) this.handle(socket, topics, String(data))
      })
    })
  }

  setOnline(online: boolean): void {
    this.online = online
  }

  private handle(socket: WebSocketRoute, topics: Map<string, string[]>, data: string): void {
    const [type, first, filter] = JSON.parse(data)
    if (type === 'REQ') {
      topics.set(first, filter['#x'])
      socket.send(JSON.stringify(['EOSE', first]))
    } else if (type === 'CLOSE') {
      topics.delete(first)
    } else if (type === 'EVENT') {
      socket.send(JSON.stringify(['OK', first.id, true, '']))
      // Every page talks to five "relays", which are all this one.
      if (first.kind < 20_000 || first.kind > 29_999)
        throw new Error('Stored events are not covered.')
      if (this.seen.has(first.id)) return
      this.seen.add(first.id)
      for (const [target, subscribed] of this.subscriptions) {
        for (const [id, wanted] of subscribed) this.deliver(target, id, wanted, first)
      }
    }
  }

  private deliver(socket: WebSocketRoute, id: string, wanted: string[], event: NostrEvent): void {
    if (wanted.includes(topicOf(event) ?? '')) socket.send(JSON.stringify(['EVENT', id, event]))
  }
}
