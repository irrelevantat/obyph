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

/** Connects to the baby device at the top of the list. */
export const connect = async (page: Page): Promise<void> => {
  await page
    .getByRole('button', { name: /^Verbinden: / })
    .first()
    .click()
}

export const expectLive = async (page: Page): Promise<void> => {
  await expect(page.locator('.ob-live')).toHaveAttribute('data-state', 'watch')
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

/** Opens the settings of the running parent device. */
export const openSettings = async (page: Page): Promise<void> => {
  const corner = page.getByRole('button', { name: /^Einstellungen/ })
  if (await corner.isVisible()) await corner.click()
}

export const closeSettings = (page: Page): Promise<void> =>
  page.locator('.ob-corner', { hasText: 'Fertig' }).click()

/** A settings block by its title. */
export const trayOf = (page: Page, title: string) =>
  page.locator('.ob-tray', {
    has: page.locator('summary .block-title', { hasText: exactly(title) }),
  })

const exactly = (text: string) => new RegExp(`^${text}$`)

export const openTray = async (page: Page, title: string): Promise<void> => {
  await openSettings(page)
  const tray = trayOf(page, title)
  if ((await tray.getAttribute('open')) === null) await tray.locator('summary').click()
}

/** The line with the alarm limit in one of the two histories. */
export const limitOf = (page: Page, title: string) =>
  trayOf(page, title).getByRole('slider', { name: 'Grenze' })

/** Sets the limit of the noise alarm. */
export const setLimit = async (page: Page, limit: number): Promise<void> => {
  await openTray(page, 'Geräuschalarm')
  const line = limitOf(page, 'Geräuschalarm')
  await line.press('Home')
  for (let i = 5; i < limit; i++) await line.press('ArrowUp')
  await expect(line).toHaveAttribute('aria-valuenow', String(limit))
}

/** Turns the motion alarm on, from 1 % of the picture. */
export const watchMotion = async (page: Page): Promise<void> => {
  await openTray(page, 'Bewegungsalarm')
  const line = limitOf(page, 'Bewegungsalarm')
  await line.press('Home')
  await line.press('ArrowUp')
  await expect(line).toHaveAttribute('aria-valuenow', '0.01')
  await page.getByLabel('Alarm bei Bewegung').check()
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

interface Scene {
  moving: boolean
  light: number
  frozen: boolean
  /** Amplitude of a steady tone, from 0 to 1. */
  sound: number
}

type SceneWindow = typeof window & { scene: Scene }

/**
 * Chrome's fake camera always moves. This one films a cot in a noisy, dim room and hears nothing, and
 * the test decides what happens there.
 */
export const roomCamera = async (device: BrowserContext): Promise<void> => {
  await device.addInitScript(() => {
    const scene: Scene = { moving: false, light: 1, frozen: false, sound: 0 }
    ;(window as SceneWindow).scene = scene
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 })
    const context = canvas.getContext('2d') as CanvasRenderingContext2D
    let step = 0
    const draw = () => {
      if (scene.frozen) return
      if (scene.moving) step++
      const fill = (gray: number, ...box: [number, number, number, number]) => {
        const value = Math.min(255, gray * scene.light)
        context.fillStyle = `rgb(${value} ${value} ${value})`
        context.fillRect(...box)
      }
      fill(50, 0, 0, 640, 480)
      fill(90, 80, 160, 480, 240)
      fill(150, 160 + 120 * (1 + Math.sin(step / 5)), 240, 90, 90)
      for (let i = 0; i < 3000; i++) {
        fill(40 + Math.random() * 60, Math.random() * 640, Math.random() * 480, 2, 2)
      }
    }
    setInterval(draw, 66)
    const microphone = () => {
      const audio = new AudioContext()
      const gain = new GainNode(audio, { gain: 0 })
      const output = audio.createMediaStreamDestination()
      const tone = new OscillatorNode(audio, { frequency: 440 })
      tone.connect(gain).connect(output)
      tone.start()
      setInterval(() => (gain.gain.value = scene.sound), 50)
      return output.stream
    }
    navigator.mediaDevices.getUserMedia = async ({ video, audio } = {}) => {
      const stream = audio ? microphone() : new MediaStream()
      if (video) for (const track of canvas.captureStream().getTracks()) stream.addTrack(track)
      return stream
    }
  })
}

export const change = (baby: Page, update: Partial<Scene>) =>
  baby.evaluate((next) => {
    Object.assign((window as SceneWindow).scene, next)
  }, update)
