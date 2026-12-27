import type { BrowserContext } from '@playwright/test'

interface NostrEvent {
  id: string
  tags: string[][]
}

/** The relay's end of a connection. */
export interface RelayClient {
  send(data: string): void
}

const topicOf = (event: NostrEvent): string | undefined =>
  event.tags.find(([name]) => name === 'x')?.[1]

/**
 * A minimal in-memory Nostr relay. It answers every `wss:` connection of the attached contexts, so
 * the tests need no internet. It covers only what Trystero uses.
 */
export class FakeRelay {
  private readonly events: NostrEvent[] = []
  private readonly subscriptions = new Map<RelayClient, Map<string, string[]>>()
  private online = true

  async attach(context: BrowserContext): Promise<void> {
    await context.routeWebSocket(/^wss:/, (socket) => {
      const { receive, close } = this.connect(socket)
      socket.onClose(close)
      socket.onMessage((data) => receive(String(data)))
    })
  }

  /** Any kind of connection can share this relay, also one of a native app. */
  connect(client: RelayClient): { receive(data: string): void; close(): void } {
    const topics = new Map<string, string[]>()
    this.subscriptions.set(client, topics)
    return {
      receive: (data) => {
        if (this.online) this.handle(client, topics, data)
      },
      close: () => this.subscriptions.delete(client),
    }
  }

  setOnline(online: boolean): void {
    this.online = online
  }

  private handle(socket: RelayClient, topics: Map<string, string[]>, data: string): void {
    const [type, first, filter] = JSON.parse(data)
    if (type === 'REQ') {
      topics.set(first, filter['#x'])
      for (const event of this.events) this.deliver(socket, first, filter['#x'], event)
      socket.send(JSON.stringify(['EOSE', first]))
    } else if (type === 'CLOSE') {
      topics.delete(first)
    } else if (type === 'EVENT') {
      socket.send(JSON.stringify(['OK', first.id, true, '']))
      // Every page talks to five "relays", which are all this one.
      if (this.events.some(({ id }) => id === first.id)) return
      this.events.push(first)
      for (const [target, subscribed] of this.subscriptions) {
        for (const [id, wanted] of subscribed) this.deliver(target, id, wanted, first)
      }
    }
  }

  private deliver(socket: RelayClient, id: string, wanted: string[], event: NostrEvent): void {
    if (wanted.includes(topicOf(event) ?? '')) socket.send(JSON.stringify(['EVENT', id, event]))
  }
}
