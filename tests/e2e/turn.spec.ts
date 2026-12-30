import type { Page } from '@playwright/test'
import { connect, expect, expectLive, openTray, pairedDevices, test, trayOf } from './fixtures'

/** Boxes on the screen, which include all transforms. */
const boxes = (page: Page) =>
  page.locator('.ob-stage').evaluate((stage) => {
    const box = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return [x, y, width, height].map(Math.round)
    }
    const video = stage.querySelector('video') as HTMLVideoElement
    const { a, b } = new DOMMatrix(getComputedStyle(video).transform)
    return {
      stage: box(stage),
      video: box(video),
      canvas: box(stage.querySelector('canvas') as HTMLCanvasElement),
      angle: Math.round((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
    }
  })

const expectTurn = async (page: Page, angle: number) => {
  await expect.poll(async () => (await boxes(page)).angle).toBe(angle)
  // Turned or not, the picture covers exactly the stage, and its bars are inside.
  await expect
    .poll(async () => {
      const { stage, video } = await boxes(page)
      return Math.max(...stage.map((side, i) => Math.abs(side - (video[i] ?? NaN))))
    })
    .toBeLessThanOrEqual(1)
}

test('the picture turns in steps, and the connection remembers it', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  await expectTurn(parent, 0)
  await openTray(parent, 'Bild')
  const button = parent.getByRole('button', { name: 'Um 90° drehen' })
  for (const angle of [90, 180, 270, 0, 90]) {
    await button.click()
    await expectTurn(parent, angle)
  }
  await expect(trayOf(parent, 'Bild').locator('summary')).toContainText('um 90° gedreht')
  await expectLive(parent)

  // Turning an enlarged picture shows all of it again.
  await parent.locator('.ob-stage').press('+')
  await expect(parent.locator('.ob-stage')).toHaveClass(/ob-enlarged/)
  await button.click()
  await expectTurn(parent, 180)
  await button.click()
  await expectTurn(parent, 270)

  await parent.reload()
  await connect(parent)
  await expectLive(parent)
  await expectTurn(parent, 270)
})

test('the brightened copy turns too, and the comparison keeps its sides', async ({ devices }) => {
  const { parent } = await pairedDevices(devices)
  await openTray(parent, 'Dunkles Zimmer')
  await parent.getByLabel('Bild aufhellen').fill('3')
  await openTray(parent, 'Technik')
  await parent.getByLabel(/^Vergleich/).check()
  const canvas = parent.locator('.ob-stage canvas')
  await expect(canvas).toBeVisible()
  await openTray(parent, 'Bild')
  for (const angle of [90, 180, 270]) {
    await parent.getByRole('button', { name: 'Um 90° drehen' }).click()
    await expectTurn(parent, angle)
    const { canvas: copy, video } = await boxes(parent)
    expect(copy).toEqual(video)
    // Only the clipped canvas can be hit, so this finds the side on which it is seen.
    const sides = await parent.locator('.ob-stage').evaluate((stage) => {
      const { x, y, width, height } = stage.getBoundingClientRect()
      return [0.25, 0.75].map((share) =>
        document
          .elementsFromPoint(x + width * share, y + height / 2)
          .some((element) => element instanceof HTMLCanvasElement),
      )
    })
    expect(sides).toEqual([false, true])
  }
})
