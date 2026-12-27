import { expect, test } from 'vitest'
import { t } from '../../src/i18n'

test('has an app name', () => {
  expect(t.appName).toBeTruthy()
})
