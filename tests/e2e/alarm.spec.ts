import { devices as phones, type Page } from '@playwright/test'
import {
  change,
  closeSettings,
  expect,
  expectLive,
  openSettings,
  openTray,
  pairedDevices,
  roomCamera,
  startBaby,
  test,
} from './fixtures'

const { viewport, userAgent, isMobile, hasTouch } = phones['iPhone 15']

const alarmOf = (page: Page) => page.getByRole('alertdialog')
const ack = (page: Page) => page.getByRole('button', { name: 'Alarm ausschalten' })

/** What lies over the picture, looked up in a grid of points. */
const above = (page: Page) =>
  page.locator('.ob-stage').evaluate((stage) => {
    const { left, top, width, height } = stage.getBoundingClientRect()
    const found = new Set<string>()
    for (let x = 0.06; x < 1; x += 0.08) {
      for (let y = 0.06; y < 1; y += 0.08) {
        const element = document.elementFromPoint(left + width * x, top + height * y)
        if (!element) found.add('outside the window')
        else if (element.closest('.ob-live')) found.add('live status')
        else if (!element.closest('.ob-stage') && !element.closest('.ob-ws-top')) {
          found.add(element.className)
        }
      }
    }
    return [...found]
  })

const expectUncovered = async (page: Page) => {
  await expectLive(page)
  await expect(page.locator('.ob-stage video')).toBeVisible()
  expect(await above(page)).toEqual(['live status'])
}

test.describe('on a phone', () => {
  test.use({ viewport, userAgent, isMobile, hasTouch })

  test('noise and motion alarms keep the same video visible, playing and uncovered', async ({
    devices,
  }) => {
    const { baby, parent } = await pairedDevices(devices, roomCamera)
    const alarm = alarmOf(parent)
    // Counts what could stop the picture: a moved or replaced element, and a pause.
    await parent.locator('.ob-stage video').evaluate((video: HTMLVideoElement) => {
      const seen = { video, moved: 0, paused: 0 }
      Object.assign(window, { seen })
      video.addEventListener('pause', () => seen.paused++)
      new MutationObserver((changes) => {
        for (const { addedNodes, removedNodes } of changes) {
          for (const node of [...addedNodes, ...removedNodes]) {
            if (node.contains(video)) seen.moved++
          }
        }
      }).observe(document.body, { childList: true, subtree: true })
    })
    const expectSame = async () =>
      expect(
        await parent.evaluate(() => {
          const { seen } = window as unknown as {
            seen: { video: Element; moved: number; paused: number }
          }
          const same = document.querySelector('.ob-stage video') === seen.video
          return { same, moved: seen.moved, paused: seen.paused }
        }),
      ).toEqual({ same: true, moved: 0, paused: 0 })

    await openTray(parent, 'Bewegungsalarm')
    await parent.getByLabel('Alarm bei Bewegung').check()
    await openTray(parent, 'Geräuschalarm')
    await parent.getByLabel('Alarm bei Geräuschen').check()
    await change(baby, { moving: true })
    await expect(alarm).toHaveAttribute('data-kind', 'motion')
    await expectUncovered(parent)
    await expectSame()

    // Also on its side and on a big screen.
    for (const size of [
      { width: 667, height: 375 },
      { width: 734, height: 331 },
      { width: 1280, height: 800 },
      { width: 360, height: 560 },
      viewport,
    ]) {
      await parent.setViewportSize(size)
      await expect(ack(parent)).toBeInViewport({ ratio: 1 })
      await expect(alarm.getByRole('heading')).toBeInViewport({ ratio: 1 })
      expect(await above(parent), `at ${size.width}`).toEqual(['live status'])
    }

    await change(baby, { sound: 0.8 })
    await expect(alarm).toHaveAttribute('data-kind', 'loud')
    await expectUncovered(parent)
    await expect(ack(parent)).toBeFocused()
    await expect(parent.getByRole('button')).toHaveCount(1)
    await ack(parent).click()
    await expect(alarm).toHaveCount(0)
    await expect(parent.locator('.ob-ws')).toHaveAttribute('data-view', 'watch')
    await expectLive(parent)
    await expectSame()
  })
})

test('with reduced motion nothing flashes, and a frame surrounds the picture', async ({
  devices,
}) => {
  const { parent } = await pairedDevices(devices)
  const alarm = alarmOf(parent)
  const stage = parent.locator('.ob-stage')
  const test = async () => {
    await openSettings(parent)
    await parent.getByRole('button', { name: 'Alarm testen' }).click()
  }
  await test()
  await expect(alarm).toHaveCSS('animation-name', 'ob-flash-lost')
  await expect(alarm).toHaveCSS('animation-duration', '1s')
  await expectUncovered(parent)
  await ack(parent).click()

  await parent.emulateMedia({ reducedMotion: 'reduce' })
  await test()
  await expect(alarm).toHaveCSS('animation-name', 'none')
  await expect(stage).toHaveCSS('outline-width', '10px')
  await expect(stage).toHaveCSS('outline-style', 'solid')
})

test('loss shows no old picture, and the new one comes back while the alarm goes on', async ({
  devices,
}) => {
  const { babyDevice, baby, parent } = await pairedDevices(devices)
  const alarm = parent.getByRole('alertdialog', { name: 'Kein Signal' })
  await openTray(parent, 'Geräuschalarm')
  await baby.close()
  await expect(alarm).toBeVisible()
  await expect(parent.locator('.ob-stage video')).toBeHidden()
  await expect(parent.locator('.ob-stage')).toContainText('Kein aktuelles Bild')
  await expect(parent.locator('.ob-stage')).toContainText(/Letztes Bild um \d\d:\d\d Uhr/)
  await expect(parent.getByRole('button')).toHaveCount(1)

  await startBaby(devices, babyDevice)
  await expect(alarm).toContainText('Die Verbindung ist wieder da.', { timeout: 40_000 })
  await expectUncovered(parent)
  await expect(alarm).toBeVisible()
  await ack(parent).click()
  // Not back to the settings that were open before.
  await expect(parent.locator('.ob-ws')).toHaveAttribute('data-view', 'watch')
  await expect(parent.getByRole('button', { name: /^Einstellungen/ })).toBeFocused()
  await openSettings(parent)
  await closeSettings(parent)
})

test('a broken microphone raises the alarm, but the live picture stays', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices, async (context) => {
    await context.addInitScript(() => {
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      const tracks: MediaStreamTrack[] = []
      Object.assign(window, { tracks })
      navigator.mediaDevices.getUserMedia = async (wanted) => {
        if (tracks.some(({ readyState }) => readyState === 'ended')) throw new Error('gone')
        const stream = await real(wanted)
        tracks.push(...stream.getTracks())
        return stream
      }
    })
  })
  await baby.evaluate(() => {
    const { tracks } = window as unknown as { tracks: MediaStreamTrack[] }
    for (const track of tracks.filter(({ kind }) => kind === 'audio')) {
      track.stop()
      track.dispatchEvent(new Event('ended'))
    }
  })
  await expect(alarmOf(parent)).toContainText('Das Mikrofon des Babygeräts liefert keinen Ton.')
  await expect(parent.locator('.ob-stage')).toHaveAttribute('data-mode', 'live')
  await expect(parent.locator('.ob-stage video')).toBeVisible()
  expect(await above(parent)).toEqual(['live status'])
})
