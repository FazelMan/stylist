import nextPlugin from '@next/eslint-plugin-next';
import { baseConfig } from '@stylist/config/eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  { ignores: ['playwright-report/**', 'test-results/**', 'public/**'] },
  ...baseConfig({ tsconfigRootDir: import.meta.dirname }),
  reactHooks.configs.flat['recommended-latest'],
  {
    plugins: { '@next/next': nextPlugin },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
    },
  },
];
