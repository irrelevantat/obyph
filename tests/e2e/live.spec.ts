import { change, expect, expectLive, pairedDevices, roomCamera, test } from './fixtures'

test('a frozen video with a working heartbeat turns orange within 4 seconds and is not shown', async ({
  devices,
}) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera)
  const tag = parent.locator('.ob-live')
  const video = parent.locator('.ob-stage video')
  // Measured inside the page, so a busy test machine does not count.
  const timing = parent.evaluate(
    () =>
      new Promise<{ took: number; visible: string }>((resolve) => {
        const element = document.querySelector('.ob-stage video') as HTMLVideoElement
        const live = document.querySelector('.ob-live') as HTMLElement
        let last = performance.now()
        const onFrame = () => {
          last = performance.now()
          element.requestVideoFrameCallback(onFrame)
        }
        element.requestVideoFrameCallback(onFrame)
        new MutationObserver(() => {
          if (live.dataset.state !== 'wait') return
          resolve({ took: performance.now() - last, visible: getComputedStyle(element).visibility })
        }).observe(live, { attributes: true })
      }),
  )
  await parent.waitForTimeout(1000)
  await change(baby, { frozen: true })
  const { took } = await timing
  expect(took).toBeLessThanOrEqual(4000)
  expect(took).toBeGreaterThan(2000)
  await expect(tag).toHaveText('Nur Ton')
  await expect(video).toBeHidden()
  await expect(parent.locator('.ob-stage')).toContainText(/Letztes Bild um \d\d:\d\d Uhr/)

  await change(baby, { frozen: false })
  await expectLive(parent)
  await expect(video).toBeVisible()
})

test('the status is green only while picture and sound both arrive', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices, async (context) => {
    // The test can take away one track, and the app cannot get a new one.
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
  const tag = parent.locator('.ob-live')
  await expect(tag).toHaveText('Live')
  const stop = (kind: string) =>
    baby.evaluate((wanted) => {
      const { tracks } = window as unknown as { tracks: MediaStreamTrack[] }
      for (const track of tracks) {
        if (track.kind !== wanted) continue
        track.stop()
        track.dispatchEvent(new Event('ended'))
      }
    }, kind)
  await stop('audio')
  await expect(tag).toHaveText('Kein Ton')
  await expect(tag).toHaveAttribute('data-state', 'lost')
  // Only the sound is gone, so the picture stays.
  await expect(parent.locator('.ob-stage')).toHaveAttribute('data-mode', 'live')
})

test('the disc beats with heartbeats only, and an outage counts up in red', async ({ devices }) => {
  const { baby, parent } = await pairedDevices(devices)
  const tag = parent.locator('.ob-live')
  const beats = (ms: number) =>
    tag.evaluate(async (element, time) => {
      let count = 0
      element.addEventListener('animationstart', () => count++)
      await new Promise((resolve) => setTimeout(resolve, time))
      return count
    }, ms)
  expect(await beats(4000)).toBeGreaterThanOrEqual(3)
  // Only the word is announced, not the seconds.
  await expect(tag.getByRole('status')).toHaveText('Live')
  await baby.close()
  await expect(tag).toHaveText(/^Kein Signal0:0\d$/)
  await expect(tag).toHaveAttribute('data-state', 'lost')
  expect(await beats(2000)).toBe(0)
  await expect(tag.getByRole('status')).toHaveText('Kein Signal')
})
