import { baseConfig } from '@stylist/config/eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  ...baseConfig({ tsconfigRootDir: import.meta.dirname }),
  reactHooks.configs.flat['recommended-latest'],
];
