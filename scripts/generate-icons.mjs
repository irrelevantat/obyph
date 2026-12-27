// Renders public/icon.svg to the PNG sizes that iOS and Android need. Run after changing the icon:
// node scripts/generate-icons.mjs
import { readFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'

const folder = new URL('../public/', import.meta.url)
const svg = await readFile(new URL('icon.svg', folder), 'utf8')
const browser = await chromium.launch()
for (const size of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`)
  await page.screenshot({ path: new URL(`icon-${size}.png`, folder).pathname })
}
await browser.close()
