import { describe, expect, it } from 'vitest'
import { isTailnet } from '../../src/tailnet'

describe('isTailnet', () => {
  it.each(['100.64.0.1', '100.100.7.8', '100.127.255.254', 'fd7a:115c:a1e0::1'])(
    'knows %s',
    (address) => expect(isTailnet(address)).toBe(true),
  )

  it.each(['100.63.0.1', '100.128.0.1', '192.168.100.64', '10.100.64.1', 'fd00::1', 'a.local'])(
    'leaves out %s',
    (address) => expect(isTailnet(address)).toBe(false),
  )
})
