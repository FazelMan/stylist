// Shared ESLint flat config for every TS package (CLAUDE.md: strict TS, no `any` without a reason).
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** @param {{ tsconfigRootDir: string }} opts */
export function baseConfig({ tsconfigRootDir }) {
  return tseslint.config(
    { ignores: ['dist/**', '.next/**', 'src/generated/**', 'coverage/**', 'next-env.d.ts'] },
    js.configs.recommended,
    ...tseslint.configs.strictTypeChecked,
    {
      languageOptions: {
        globals: { ...globals.node },
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      linterOptions: { reportUnusedDisableDirectives: 'error' },
      rules: {
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/consistent-type-imports': [
          'error',
          { fixStyle: 'inline-type-imports' },
        ],
        '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
        '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
        'no-console': 'error',
      },
    },
    {
      files: ['**/*.config.{js,mjs,ts}', 'eslint.config.mjs'],
      ...tseslint.configs.disableTypeChecked,
    },
    prettier,
  );
}

/**
 * API module boundaries (CLAUDE.md rule 2): a module may import another module only through its
 * public `index.ts`, never its internal files. Shared code in src/common, src/config, src/infra and
 * src/health is not a module and may be imported directly.
 */
export const apiModuleBoundaries = {
  files: ['src/modules/**/*.ts'],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            regex:
              '^(?:\\.\\./)+(?!(?:common|config|infra|health)/)(?!integrations/[^/]+(?:/index)?$)[^/.][^/]*/(?!index$).+',
            message:
              'Import another API module only through its public index.ts (CLAUDE.md, module boundaries).',
          },
        ],
      },
    ],
  },
};
