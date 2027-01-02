/** The browser that draws, without a window: Chrome on the graphics card, else one that draws in software. */
import { existsSync, readdirSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { join } from 'node:path'
import type { Browser, LaunchOptions } from 'playwright-core'
import { messageOf, ShotError } from './shot-error.js'

/** Colours as they are written, and no way out: a page gets its files from formshot alone (`page-files.ts`). */
const ALWAYS = ['--force-color-profile=srgb', '--host-resolver-rules=MAP * ~NOTFOUND']
const CARD = [...ALWAYS, '--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl']
const SOFTWARE = [...ALWAYS, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
/** Names of drivers that draw without a card. */
const NO_CARD = /swiftshader|llvmpipe|softpipe|software|basic render/i

export interface Opened {
  browser: Browser
  /** `Google Chrome 159.0` or `headless shell 151.0`. */
  name: string
  renderer: string
  /** A graphics card draws. */
  card: boolean
  /** Why it is another one than asked for. */
  notes: string[]
}

interface Way {
  name: string
  options: LaunchOptions
}

/** Playwright's downloads, by the system's usual place for them. */
const downloads = () =>
  process.env.PLAYWRIGHT_BROWSERS_PATH ??
  join(homedir(), platform() === 'darwin' ? 'Library/Caches' : '.cache', 'ms-playwright')

/** The newest headless shell that playwright has put on this computer. */
export function headlessShell(folder = downloads()): string | undefined {
  if (!existsSync(folder)) return undefined
  const shells = readdirSync(folder)
    .filter((name) => name.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
  for (const shell of shells) {
    for (const inner of readdirSync(join(folder, shell))) {
      const file = join(folder, shell, inner, 'chrome-headless-shell')
      if (existsSync(file)) return file
    }
  }
  return undefined
}

function softwareWays(): Way[] {
  const shell = headlessShell()
  return [
    ...(shell ? [{ name: 'headless shell', options: { executablePath: shell, args: SOFTWARE } }] : []),
    { name: 'Google Chrome', options: { channel: 'chrome', args: SOFTWARE } },
  ]
}

async function launch({ name, options }: Way): Promise<Opened> {
  // It takes a second to load, and whoever only asks the daemon doesn't need it.
  const { chromium } = await import('playwright-core')
  // Whoever started it ends it: `Studio.close`. The sandbox is off with playwright unless one asks for it.
  const signals = { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false }
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true, ...signals, ...options })
  try {
    const page = await browser.newPage()
    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null
    })
    await page.close()
    if (!renderer) throw new Error('it has no WebGL')
    return { browser, name: `${name} ${browser.version()}`, renderer, card: !NO_CARD.test(renderer), notes: [] }
  } catch (error) {
    await browser.close()
    throw error
  }
}

/** The one line of a failed start that says why. */
function reason(error: unknown): string {
  const text = messageOf(error)
  if (/sandbox/i.test(text)) return 'this system does not let it have its sandbox'
  const lines = text.split('\n').map((one) => one.trim())
  return lines.find((one) => one && !one.startsWith('Browser logs') && !one.startsWith('╔')) ?? 'no reason given'
}

/** Opens a browser: on the card when there is one, unless `software`. */
export async function openBrowser(software: boolean): Promise<Opened> {
  const notes: string[] = []
  if (!software) {
    try {
      const card = await launch({ name: 'Google Chrome', options: { channel: 'chrome', args: CARD } })
      if (card.card) return card
      await card.browser.close()
      notes.push(`Drawn in software: Chrome found no graphics card here, only "${card.renderer}".`)
    } catch (error) {
      notes.push(`Drawn in software: Chrome did not start on the graphics card (${reason(error)}).`)
    }
  }
  const failed: string[] = []
  for (const way of softwareWays()) {
    try {
      return { ...(await launch(way)), notes }
    } catch (error) {
      failed.push(`${way.name}: ${reason(error)}`)
    }
  }
  throw new ShotError(
    `No browser starts here (${failed.join('; ')}). Install one: \`bunx playwright-core install chromium-headless-shell\`, or Google Chrome. ` +
      'Where the system refuses the headless shell its sandbox (Ubuntu 24 and newer), Google Chrome works.',
  )
}
