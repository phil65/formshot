/** Where formshot itself is: from `src` and from `dist` it is one folder up. */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const HERE = import.meta.dir
export const ROOT = resolve(HERE, '..')
export const PAGES = join(ROOT, 'pages')
/** The command, for whoever starts the daemon. */
export const CLI = HERE.endsWith('dist') ? join(HERE, 'cli.js') : join(ROOT, 'src/cli.ts')
export const VERSION = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version
