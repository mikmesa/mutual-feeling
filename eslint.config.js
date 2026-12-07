const js = require('@eslint/js');
const globals = require('globals');
const tseslint = require('typescript-eslint');

const jsRules = {
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
  'no-console': 'off',
  eqeqeq: ['error', 'always', { null: 'ignore' }],
  'no-var': 'error',
  'prefer-const': 'error',
};

module.exports = tseslint.config(
  { ignores: ['node_modules/**', '.vercel/**', '.next/**', 'coverage/**', 'next-env.d.ts'] },
  js.configs.recommended,
  {
    // Root config files (CommonJS, Node).
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: jsRules,
  },
  {
    // Next.js app and React components: ES modules with JSX, run on the server and in the browser.
    // Still JavaScript; they keep the plain rules until they are converted to TypeScript.
    files: ['app/**/*.js', 'components/**/*.js', 'proxy.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      ...jsRules,
      // JSX element usage is not seen by core no-unused-vars without the react plugin.
      'no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', caughtErrors: 'none', varsIgnorePattern: '^[A-Z]' },
      ],
    },
  },
  {
    // Every TypeScript file: strict, type-aware rules. No `any`, no unchecked values from outside.
    files: ['**/*.ts', '**/*.tsx'],
    extends: [...tseslint.configs.strictTypeChecked, ...tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node },
      parserOptions: { projectService: true, tsconfigRootDir: __dirname },
    },
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/explicit-function-return-type': [
        'error',
        {
          // Inline callbacks (map, filter, sort, promise handlers) may infer their return type; every
          // named function, method and const-assigned arrow states it.
          allowExpressions: true,
          allowTypedFunctionExpressions: true,
          allowHigherOrderFunctions: false,
          allowDirectConstAssertionInArrowFunctions: true,
        },
      ],
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          // node:test's test() returns a promise that the runner itself tracks and reports on.
          allowForKnownSafeCalls: [
            { from: 'package', package: 'node:test', name: ['test', 'it', 'describe', 'suite'] },
          ],
        },
      ],
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-check': false,
          'ts-expect-error': 'allow-with-description',
          minimumDescriptionLength: 10,
        },
      ],
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/strict-boolean-expressions': [
        'error',
        {
          // Empty strings are deliberately "missing" across this code base (blank form fields, blank env
          // vars, empty API fields), so a nullable string in a condition is allowed. Numbers are not: a 0
          // that silently counts as missing is the bug this rule exists to catch.
          allowString: true,
          allowNullableString: true,
          allowNumber: false,
          allowNullableNumber: false,
          allowNullableObject: true,
          allowNullableBoolean: true,
          allowAny: false,
        },
      ],
      '@typescript-eslint/prefer-nullish-coalescing': [
        'error',
        {
          // `x || fallback` on strings is intentional (see above: '' must fall back too). Rewriting those
          // to `??` would change behaviour, so string operands are exempt; numbers, objects and booleans
          // still have to use `??`.
          ignorePrimitives: { string: true },
        },
      ],
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        // Numbers in messages and sentences are the point of this app; everything else (objects,
        // unknown, nullable values) must be converted explicitly.
        { allowNumber: true, allowBoolean: false, allowNullish: false, allowAny: false },
      ],
      // Off: the in-memory store implements the async Store interface without awaiting anything. Keeping
      // those methods `async` is deliberate, so a validation error becomes a rejected promise exactly as it
      // does in the database backends, instead of a synchronous throw.
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
    },
  },
);
