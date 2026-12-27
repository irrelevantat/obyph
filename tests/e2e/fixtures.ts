import { test as base, expect, type BrowserContext, type Page } from '@playwright/test'
import { FakeRelay } from './relay'

export { expect }

/** Set to use the real public relays instead of the fake one. */
export const REAL_RELAYS = Boolean(process.env.E2E_REAL_RELAYS)

interface Devices {
  /** A separate browser profile, which is what the app treats as a separate device. */
  device(): Promise<BrowserContext>
  open(context: BrowserContext, path: string): Promise<Page>
}

export const test = base.extend<{ devices: Devices }>({
  devices: async ({ browser, contextOptions }, use) => {
    const relay = new FakeRelay()
    const contexts: BrowserContext[] = []
    const problems: string[] = []
    await use({
      device: async () => {
        const context = await browser.newContext(contextOptions)
        contexts.push(context)
        if (!REAL_RELAYS) await relay.attach(context)
        return context
      },
      open: async (context, path) => {
        const page = await context.newPage()
        page.on('pageerror', (error) => problems.push(error.message))
        page.on('console', (message) => {
          if (message.text().includes('Content Security Policy')) problems.push(message.text())
        })
        await page.goto(path)
        return page
      },
    })
    for (const context of contexts) await context.close()
    expect(problems, 'page errors and CSP violations').toEqual([])
  },
})

export const startBaby = async (devices: Devices, context: BrowserContext): Promise<Page> => {
  const page = await devices.open(context, '/#baby')
  await page.getByRole('button', { name: 'Starten' }).click()
  await expect(page.getByText('Warte auf Elterngerät')).toBeVisible()
  return page
}

export const pairingLink = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const { roomId, key } = JSON.parse(localStorage.getItem('obyph.v1.baby.pairing') ?? '{}')
    return `/#pair=v1.${roomId}.${key}`
  })

export const connect = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Verbinden' }).click()
}

export const expectLive = async (page: Page): Promise<void> => {
  await expect(page.getByText('Die Überwachung ist aktiv')).toBeVisible()
  await expect
    .poll(() =>
      page.locator('video.live').evaluate((video: HTMLVideoElement) => {
        const stream = video.srcObject as MediaStream
        return (
          video.videoWidth > 0 &&
          !video.paused &&
          !video.muted &&
          stream.getAudioTracks().some((track) => track.readyState === 'live' && !track.muted)
        )
      }),
    )
    .toBe(true)
  const time = () => page.locator('video.live').evaluate((v: HTMLVideoElement) => v.currentTime)
  const before = await time()
  await expect.poll(time).toBeGreaterThan(before)
}

/** Baby and parent, paired and streaming. */
export const pairedDevices = async (devices: Devices) => {
  const babyDevice = await devices.device()
  const parentDevice = await devices.device()
  const baby = await startBaby(devices, babyDevice)
  const link = await pairingLink(baby)
  const parent = await devices.open(parentDevice, link)
  await connect(parent)
  await expectLive(parent)
  return { babyDevice, parentDevice, baby, parent, link }
}
