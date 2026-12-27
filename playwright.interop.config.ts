import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// Needs a program from `apple/Interop`, given as INTEROP_PROGRAM. See docs/TESTING-APPLE.md.
export default defineConfig(base, { testDir: 'tests/interop' })
