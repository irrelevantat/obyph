import { devices as phones, type Locator, type Page } from '@playwright/test'
import {
  change,
  connect,
  expect,
  expectLive,
  limitOf,
  openSettings,
  openTray,
  pairedDevices,
  roomCamera,
  test,
  trayOf,
} from './fixtures'

const { viewport, userAgent, isMobile, hasTouch } = phones['iPhone 15']

const STRIPS = [
  { title: 'Geräuschalarm', min: '5', next: '6', max: '95', middle: [45, 55] },
  // The scale is a root, so the middle of the height is a quarter of 25 %.
  { title: 'Bewegungsalarm', min: '0.005', next: '0.01', max: '0.25', middle: [0.05, 0.075] },
] as const

const valueOf = (line: Locator) => line.getAttribute('aria-valuenow')

/** Where the line has to be held, and a place on the plot from 0 (bottom) to 1 (top). */
const grip = async (tray: Locator) => {
  await tray.locator('.ob-strip-plot').scrollIntoViewIfNeeded()
  const line = await tray.locator('.ob-strip-limit').boundingBox()
  const plot = await tray.locator('.ob-strip-plot').boundingBox()
  if (!line || !plot) throw new Error('not visible')
  return {
    x: plot.x + 40,
    y: line.y + line.height / 2,
    at: (place: number) => plot.y + plot.height * (1 - place),
  }
}

const expectMiddle = async (line: Locator, [low, high]: readonly [number, number]) => {
  const value = Number(await valueOf(line))
  expect(value).toBeGreaterThanOrEqual(low)
  expect(value).toBeLessThanOrEqual(high)
}

test.describe('on a phone', () => {
  test.use({ viewport, userAgent, isMobile, hasTouch })

  test('both limits follow a finger', async ({ devices }) => {
    const { parent } = await pairedDevices(devices, roomCamera)
    const cdp = await parent.context().newCDPSession(parent)
    for (const { title, middle } of STRIPS) {
      await openTray(parent, title)
      const { x, y, at } = await grip(trayOf(parent, title))
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', to?: number) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: to === undefined ? [] : [{ x, y: to }],
        })
      await touch('touchStart', y)
      for (let i = 1; i <= 10; i++) await touch('touchMove', y + ((at(0.5) - y) * i) / 10)
      await touch('touchEnd')
      await expectMiddle(limitOf(parent, title), middle)
    }
  })
})

test('both strips look and work the same with mouse and keyboard', async ({ devices }) => {
  const { parent } = await pairedDevices(devices, roomCamera)
  const looks: unknown[] = []
  for (const { title, min, next, max, middle } of STRIPS) {
    await openTray(parent, title)
    const line = limitOf(parent, title)
    const { x, y, at } = await grip(trayOf(parent, title))
    await parent.mouse.move(x, y)
    await parent.mouse.down()
    await parent.mouse.move(x, at(0.5), { steps: 5 })
    await parent.mouse.up()
    await expectMiddle(line, middle)
    await expect(line).toBeFocused()

    await line.press('Home')
    expect(await valueOf(line)).toBe(min)
    await line.press('ArrowDown')
    expect(await valueOf(line)).toBe(min)
    await line.press('ArrowUp')
    expect(await valueOf(line)).toBe(next)
    await line.press('End')
    await line.press('PageUp')
    expect(await valueOf(line)).toBe(max)
    await expect(line).toHaveAttribute('aria-valuetext', /Mit dieser Grenze: /)
    looks.push(
      await trayOf(parent, title)
        .locator('.ob-strip')
        .evaluate((strip) =>
          [strip, ...strip.children].map((part) => {
            const { width, height } = part.getBoundingClientRect()
            return [part.className, width, height]
          }),
        ),
    )
  }
  expect(looks[0]).toEqual(looks[1])
})

test('dragging counts the alarms at once, and the limit applies to the real alarm', async ({
  devices,
}) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera)
  const tray = trayOf(parent, 'Geräuschalarm')
  const line = limitOf(parent, 'Geräuschalarm')
  const verdict = tray.locator('.ob-strip-verdict')
  const shapes = tray.locator('.ob-col .ob-shape')
  await change(baby, { sound: 0.8 })
  await expect(parent.locator('.ob-facts [data-now="loud"]')).toBeVisible()
  await parent.waitForTimeout(4000)
  await change(baby, { sound: 0 })
  await expect(parent.locator('.ob-facts [data-now="loud"]')).toBeHidden()

  await openTray(parent, 'Geräuschalarm')
  await expect(verdict).toHaveText(/^Mit dieser Grenze: 1 Alarm in \d+ Sekunden\.$/)
  await expect(shapes).toHaveCount(1)
  await expect(tray.locator('.ob-col-over')).not.toHaveCount(0)

  // Everything changes within the same key press.
  const press = (key: string) =>
    line.evaluate((element, name) => {
      element.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
      const strip = element.closest('.ob-strip') as HTMLElement
      return {
        text: strip.querySelector('.ob-strip-verdict')?.textContent,
        shapes: strip.querySelectorAll('.ob-col .ob-shape').length,
      }
    }, key)
  // The tone is not as loud as the highest limit.
  await change(baby, { sound: 0.02 })
  const high = await press('End')
  const low = await press('Home')
  expect(low.shapes).toBeGreaterThanOrEqual(1)
  expect(low.text).toMatch(/1 Alarm|Alarme/)
  expect(high.shapes).toBeLessThanOrEqual(low.shapes)

  // A longer time that it must be loud redraws the strip too.
  await line.press('Home')
  for (let i = 0; i < 5; i++) await line.press('PageUp')
  await expect(verdict).toContainText('1 Alarm in')
  await tray.getByLabel('Mindestens so lange laut').fill('10')
  await expect(verdict).toContainText('kein Alarm in')
  await tray.getByLabel('Mindestens so lange laut').fill('1.5')

  // The real alarm: below the limit nothing, and with a lower one it starts.
  const alarm = parent.getByRole('alertdialog', { name: 'Es ist laut' })
  await line.press('End')
  await tray.getByLabel('Alarm bei Geräuschen').check()
  await change(baby, { sound: 0.1 })
  await parent.waitForTimeout(3000)
  await expect(alarm).toBeHidden()
  await line.press('Home')
  await expect(alarm).toContainText('deine Grenze ist 5.')
})

test('the history is there when the settings are opened for the first time', async ({
  devices,
}) => {
  const { baby, parent } = await pairedDevices(devices, roomCamera)
  await change(baby, { moving: true, sound: 0.8 })
  await expect(parent.locator('.ob-facts [data-now="motion"]')).toBeVisible()
  await parent.waitForTimeout(3000)
  await change(baby, { moving: false, sound: 0 })
  await parent.waitForTimeout(4000)

  await openSettings(parent)
  for (const { title } of STRIPS) {
    await openTray(parent, title)
    const tray = trayOf(parent, title)
    await expect(tray.locator('.ob-col-over')).not.toHaveCount(0)
    // One column per second, back to the first heartbeat.
    expect(await tray.locator('.ob-col').count(), title).toBeGreaterThanOrEqual(8)
    await expect(tray.locator('.ob-strip-ends')).toHaveText(/^vor \d+ Sekundenjetzt$/)
  }
})

const storedLimit = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('obyph.v1.settings') ?? '{}').motionLevel)

test('the old sensitivity becomes a limit', async ({ devices }) => {
  const { parent } = await pairedDevices(devices, undefined, (context) =>
    context.addInitScript(() => {
      if (localStorage.getItem('obyph.v1.settings')) return
      const old = { motionAlarm: false, motionSensitivity: 'low', noiseLevel: 45 }
      localStorage.setItem('obyph.v1.settings', JSON.stringify(old))
    }),
  )
  await openTray(parent, 'Bewegungsalarm')
  await expect(limitOf(parent, 'Bewegungsalarm')).toHaveAttribute('aria-valuenow', '0.08')
  await openTray(parent, 'Geräuschalarm')
  await expect(limitOf(parent, 'Geräuschalarm')).toHaveAttribute('aria-valuenow', '45')
  expect(await storedLimit(parent)).toBe(0.08)
  await parent.reload()
  await connect(parent)
  await expectLive(parent)
  expect(await storedLimit(parent)).toBe(0.08)
})
