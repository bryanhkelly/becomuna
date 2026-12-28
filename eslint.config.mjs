import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      'node_modules/**',
      'packages/database/**',
      'packages/sdk/src/generated/**',
      'apps/web/vendor/**',
      // Digest-pinned composition release; bytes must not change.
      'packages/website-renderer/bundle/**',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // Request types come from the route's own schema (SchemaTypes); a cast or
    // a route generic would let the two disagree unnoticed.
    files: ['apps/api/src/modules/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "TSAsExpression[expression.type='MemberExpression'][expression.object.name='request'][expression.property.name=/^(body|params|query)$/]",
          message:
            'Type the request from its schema: server.withTypeProvider<SchemaTypes>().',
        },
        {
          selector:
            "CallExpression[typeArguments][callee.object.name='app'][callee.property.name=/^(get|post|put|patch|delete)$/]",
          message:
            'Type the request from its schema: server.withTypeProvider<SchemaTypes>().',
        },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
