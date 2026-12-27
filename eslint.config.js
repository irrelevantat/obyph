import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'playwright-report', 'test-results'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  prettier,
  { files: ['scripts/**'], languageOptions: { globals: { URL: 'readonly' } } },
  {
    rules: {
      'no-console': 'error',
      eqeqeq: 'error',
    },
  },
)
