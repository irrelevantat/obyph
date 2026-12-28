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
  await expect(
    page.getByText(/Noch kein Elterngerät|Elterngerät ist nicht|Elterngerät empfängt/),
  ).toBeVisible()
  return page
}

export const pairingLink = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const { roomId, key } = JSON.parse(localStorage.getItem('obyph.v1.baby.pairing') ?? '{}')
    return `/#pair=v1.${roomId}.${key}`
  })

export const connect = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Verbinden', exact: true }).click()
}

export const expectLive = async (page: Page): Promise<void> => {
  // The fake microphone beeps, so the state can be quiet or loud.
  await expect(page.locator('.ob-state')).toHaveAttribute('data-state', /watch|loud/)
  await expect
    .poll(() =>
      page.locator('video').evaluate((video: HTMLVideoElement) => {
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
  const time = () => page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)
  const before = await time()
  await expect.poll(time).toBeGreaterThan(before)
}

/** Opens a settings block by its title. */
export const openTray = async (page: Page, title: string): Promise<void> => {
  await page.locator('summary').filter({ hasText: title }).click()
}

/** Sets the alarm limit in the sound strip. */
export const setLimit = async (page: Page, limit: number): Promise<void> => {
  const line = page.getByRole('slider', { name: 'Grenze' })
  await line.press('Home')
  for (let i = 5; i < limit; i++) await line.press('ArrowUp')
  await expect(line).toHaveAttribute('aria-valuenow', String(limit))
}

/** Baby and parent, paired and streaming. The callbacks run before the pages open. */
export const pairedDevices = async (
  devices: Devices,
  prepareBaby?: (context: BrowserContext) => Promise<void>,
  prepareParent?: (context: BrowserContext) => Promise<unknown>,
) => {
  const babyDevice = await devices.device()
  await prepareBaby?.(babyDevice)
  const parentDevice = await devices.device()
  await prepareParent?.(parentDevice)
  const baby = await startBaby(devices, babyDevice)
  const link = await pairingLink(baby)
  const parent = await devices.open(parentDevice, link)
  await connect(parent)
  await expectLive(parent)
  return { babyDevice, parentDevice, baby, parent, link }
}
