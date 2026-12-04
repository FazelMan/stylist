import { apiModuleBoundaries, baseConfig } from '@stylist/config/eslint';

export default [
  ...baseConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    // Nest DI reads constructor types at runtime: keep value imports for decorated classes.
    languageOptions: {
      parserOptions: { emitDecoratorMetadata: true, experimentalDecorators: true },
    },
  },
  apiModuleBoundaries,
];
