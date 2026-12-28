import type { BrowserContext, Page } from '@playwright/test'
import {
  change,
  closeSettings,
  expect,
  expectLive,
  openTray,
  pairedDevices,
  pairingLink,
  roomCamera,
  startBaby,
  test,
} from './fixtures'

/** Keeps the alarm's element, which is not part of the page, and counts Web Audio tones. */
const observe = (context: BrowserContext, blocked = false) =>
  context.addInitScript((isBlocked) => {
    const seen = { audio: null as HTMLAudioElement | null, tones: 0 }
    Object.assign(window, { seen })
    const { play } = HTMLMediaElement.prototype
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement) {
        seen.audio = this
        if (isBlocked) return Promise.reject(new DOMException('', 'NotAllowedError'))
      }
      return play.call(this)
    }
    const { start } = OscillatorNode.prototype
    OscillatorNode.prototype.start = function (when) {
      seen.tones++
      start.call(this, when)
    }
  }, blocked)

const read = (page: Page) =>
  page.evaluate(async () => {
    const { seen } = window as unknown as {
      seen: { audio: HTMLAudioElement | null; tones: number }
    }
    const { audio, tones } = seen
    const before = audio?.currentTime
    await new Promise((resolve) => setTimeout(resolve, 200))
    const playing = !!audio && !audio.paused && !audio.muted && audio.currentTime !== before
    return { playing, duration: audio?.duration, tones }
  })

const openReady = async (
  devices: Parameters<typeof startBaby>[0],
  blocked: boolean,
): Promise<Page> => {
  const link = await pairingLink(await startBaby(devices, await devices.device()))
  const context = await devices.device()
  await observe(context, blocked)
  const page = await devices.open(context, link)
  await page.getByRole('button', { name: 'Alarm testen' }).click()
  return page
}

test('the test alarm repeats through an audio element until acknowledged', async ({ devices }) => {
  const page = await openReady(devices, false)
  await expect.poll(async () => (await read(page)).playing).toBe(true)
  await page.waitForTimeout(4000)
  expect(await read(page)).toEqual({ playing: true, duration: 1.5, tones: 0 })
  await page.getByRole('button', { name: 'Alarm ausschalten' }).click()
  expect((await read(page)).playing).toBe(false)
})

test('Web Audio steps in when the audio element is refused', async ({ devices }) => {
  const page = await openReady(devices, true)
  await expect.poll(async () => (await read(page)).tones).toBeGreaterThan(4)
})

test('the loss alarm sounds through the element that "Verbinden" unlocked', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices, undefined, observe)
  expect((await read(parent)).playing).toBe(false)
  await baby.close()
  await expect(parent.getByRole('alertdialog', { name: 'Kein Signal' })).toBeVisible()
  await expect.poll(() => read(parent)).toEqual({ playing: true, duration: 1.5, tones: 0 })
})

test('a noise alarm soon leaves gaps in which the baby can be heard', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera, observe)
  await openTray(parent, 'Geräuschalarm')
  await parent.getByLabel('Alarm bei Geräuschen').check()
  await closeSettings(parent)
  await change(baby, { sound: 0.8 })
  await expect(parent.getByRole('alertdialog', { name: 'Es ist laut' })).toBeVisible()
  const start = Date.now()
  await expect.poll(() => read(parent)).toEqual({ playing: true, duration: 1.5, tones: 0 })
  await expect
    .poll(async () => (await read(parent)).duration, { intervals: [100], timeout: 15_000 })
    .toBe(4)
  expect(Date.now() - start).toBeGreaterThan(9000)
  await expect.poll(async () => (await read(parent)).playing).toBe(true)
  // The sound of the baby goes on all the time.
  await expectLive(parent)
})
