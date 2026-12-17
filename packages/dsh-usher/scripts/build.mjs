import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const src = join(root, 'src')
const lib = join(root, 'lib')
rmSync(lib, { recursive: true, force: true })
mkdirSync(lib, { recursive: true })
cpSync(src, lib, { recursive: true })
