import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addConnection,
  parseConnections,
  removeConnection,
  updateConnection,
  type Connection,
} from '../../src/connections'
import {
  changeConnection,
  forgetAllConnections,
  forgetConnection,
  loadConnections,
  loadNewLink,
  loadPairing,
  rememberConnection,
  saveNewLink,
} from '../../src/storage'

const entry = (id: string, lastAt: number | null = null): Connection => ({
  roomId: `room-${id}`,
  key: `key-${id}`,
  pin: `baby-${id}`,
  name: null,
  firstAt: lastAt,
  lastAt,
  turn: 0,
})
const linkOf = ({ roomId, key }: Connection) => ({ roomId, key })
const rooms = (list: readonly Connection[]) => list.map(({ roomId }) => roomId)

describe('the list', () => {
  it('has the latest first, and those without a time last', () => {
    const list = parseConnections([entry('a'), entry('b', 10), entry('c', 30), entry('d', 20)])
    expect(rooms(list)).toEqual(['room-c', 'room-d', 'room-b', 'room-a'])
  })

  it('leaves out damaged entries and repairs damaged values', () => {
    const unpinned = { ...entry('x', 5), pin: undefined }
    const odd = { ...entry('a', 5), name: 7, lastAt: 'today', firstAt: -1, turn: 45, extra: true }
    expect(parseConnections([null, 3, unpinned, odd, { ...entry('b', 9), key: 1 }])).toEqual([
      entry('a'),
    ])
    for (const data of [null, 'x', {}, 4]) expect(parseConnections(data)).toEqual([])
  })

  it('holds eight and drops the oldest', () => {
    let list: Connection[] = []
    for (let i = 1; i <= 10; i++) list = addConnection(list, entry(String(i)), i)
    expect(list).toHaveLength(8)
    expect([list[0]?.roomId, list.at(-1)?.roomId]).toEqual(['room-10', 'room-3'])
  })

  it('takes the same link only once, and none without a pin', () => {
    const list = [{ ...entry('a', 5), name: 'Mia' }]
    expect(addConnection(list, entry('a'), 99)).toEqual(list)
    expect(addConnection(list, linkOf(entry('b')), 99)).toEqual(list)
  })

  it('changes and removes one entry, and does not bring a removed one back', () => {
    const list = [entry('a', 20), entry('b', 10)]
    expect(updateConnection(list, entry('b'), { lastAt: 30 })[0]).toEqual({
      ...entry('b', 10),
      lastAt: 30,
    })
    const [turned] = updateConnection(list, entry('a'), { turn: 270 })
    expect(parseConnections([turned])[0]?.turn).toBe(270)
    expect(updateConnection(list, entry('a'), { name: '  Mia ' })[0]?.name).toBe('Mia')
    expect(updateConnection(list, entry('a'), { name: '   ' })[0]?.name).toBeNull()
    const rest = removeConnection(list, entry('a'))
    expect(rooms(rest)).toEqual(['room-b'])
    expect(updateConnection(rest, entry('a'), { lastAt: 40 })).toEqual(rest)
  })
})

describe('stored', () => {
  const OLD = 'obyph.v1.parent.pairing'
  const LIST = 'obyph.v1.parent.connections'
  let data: Map<string, string>
  let full: boolean

  beforeEach(() => {
    data = new Map()
    full = false
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new Error('full')
        data.set(key, value)
      },
      removeItem: (key: string) => data.delete(key),
    })
  })

  it('moves the single pairing of version 1 into the list', () => {
    const { roomId, key, pin } = entry('a')
    data.set(OLD, JSON.stringify({ roomId, key, pin }))
    expect(loadConnections()).toEqual([entry('a')])
    expect(data.has(OLD)).toBe(false)
    expect(loadConnections()).toEqual([entry('a')])
  })

  it('keeps the old pairing as long as the list cannot be written', () => {
    const { roomId, key, pin } = entry('a')
    data.set(OLD, JSON.stringify({ roomId, key, pin }))
    full = true
    expect(loadConnections()).toEqual([entry('a')])
    expect(data.has(OLD)).toBe(true)
  })

  it('keeps an opened link apart until it has connected', () => {
    const link = linkOf(entry('a'))
    saveNewLink(link)
    expect(loadNewLink()).toEqual(link)
    expect(loadConnections()).toEqual([])
    rememberConnection({ ...link, pin: 'baby-a' })
    expect(loadNewLink()).toBeNull()
    const [saved] = loadConnections()
    expect(saved).toMatchObject({ ...link, pin: 'baby-a', name: null })
    expect(saved?.firstAt).toBe(saved?.lastAt)
    expect(saved?.lastAt).toBeGreaterThan(0)
  })

  it('does not lose the first pairing when another link is opened', () => {
    const { roomId, key, pin } = entry('a')
    data.set(OLD, JSON.stringify({ roomId, key, pin }))
    saveNewLink(linkOf(entry('b')))
    expect(rooms(loadConnections())).toEqual(['room-a'])
    expect(loadNewLink()).toEqual(linkOf(entry('b')))
  })

  it('adds nothing when a known link is opened again', () => {
    data.set(LIST, JSON.stringify([entry('a', 5)]))
    saveNewLink(linkOf(entry('a')))
    expect(loadNewLink()).toBeNull()
    expect(loadConnections()).toEqual([entry('a', 5)])
  })

  it('forgets one or all', () => {
    data.set(LIST, JSON.stringify([entry('a', 5), entry('b', 4)]))
    saveNewLink(linkOf(entry('c')))
    forgetConnection(linkOf(entry('c')))
    expect(loadNewLink()).toBeNull()
    forgetConnection(entry('a'))
    changeConnection(entry('a'), { lastAt: 9 })
    expect(rooms(loadConnections())).toEqual(['room-b'])
    saveNewLink(linkOf(entry('c')))
    forgetAllConnections()
    expect(loadConnections()).toEqual([])
    expect(loadPairing('parent')).toBeNull()
  })
})
