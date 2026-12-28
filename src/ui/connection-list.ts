import type { Connection } from '../connections'
import { t } from '../i18n'
import type { Pairing } from '../pairing'
import { h } from './dom'
import { clockTime, dayOf, daysAgo } from './time'

export const nameOf = ({ name, firstAt }: Connection): string =>
  name ?? (firstAt === null ? t.connections.unnamed : t.connections.since(dayOf(firstAt)))

const lastOf = ({ lastAt }: Connection): string => {
  if (lastAt === null) return t.connections.earlier
  const days = daysAgo(lastAt, Date.now())
  const time = clockTime(lastAt)
  if (days === 0) return t.connections.today(time)
  return days === 1 ? t.connections.yesterday(time) : t.connections.before(dayOf(lastAt), time)
}

export interface ConnectionListOptions {
  /** Opened, but never connected. It comes first, because somebody has just scanned it. */
  newLink: Pairing | null
  /** Latest first. */
  connections: readonly Connection[]
  onConnect: (pairing: Pairing) => void
  onEdit: (connection: Connection) => void
  onRemove: (pairing: Pairing) => void
}

/** The baby devices this device can connect to with one tap. The first one has the go button. */
export const connectionList = (options: ConnectionListOptions): HTMLElement => {
  const { newLink, connections, onConnect, onEdit, onRemove } = options
  const item = (
    pairing: Pairing,
    name: string,
    last: string,
    other: string,
    onOther: () => void,
    first: boolean,
  ) =>
    h(
      'li',
      { className: 'ob-block ob-connection' },
      h(
        'div',
        { className: 'ob-connection-text' },
        h('strong', { className: 'block-title' }, name),
        h('span', { className: 'note ob-soft ob-num' }, last),
      ),
      h(
        'div',
        { className: 'ob-actions' },
        h(
          'button',
          {
            type: 'button',
            className: `action ob-button ob-button-${first ? 'go' : 'quiet'}`,
            ariaLabel: `${t.parent.connect}: ${name}`,
            onclick: () => onConnect(pairing),
          },
          t.parent.connect,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'label ob-link',
            ariaLabel: `${other}: ${name}`,
            onclick: onOther,
          },
          other,
        ),
      ),
    )
  return h(
    'ul',
    // Safari takes the role away from lists without bullets.
    { className: 'ob-connections ob-pile', role: 'list' },
    newLink &&
      item(
        newLink,
        t.connections.newOne,
        t.connections.never,
        t.connections.removeNew,
        () => onRemove(newLink),
        true,
      ),
    ...connections.map((connection, i) =>
      item(
        connection,
        nameOf(connection),
        lastOf(connection),
        t.connections.edit,
        () => onEdit(connection),
        i === 0 && !newLink,
      ),
    ),
  )
}
