import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/coverage/**",
      "**/node_modules/**",
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ["**/*.cjs"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    files: ["tools/adr-fitness/**/*.{ts,tsx,js,mjs,cjs}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["@sw3d/*", "@sw3d"],
          message: "adr-fitness must stay portable; do not import @sw3d packages.",
        }],
      }],
    },
  },
);
