/**
 * Lint rules. The site's own scripts are classic ES5-style scripts (they must
 * run from file:// without modules), the tools and tests are modern ESM, so
 * each gets its own language settings. Only correctness rules are on;
 * formatting is left to the author.
 */
import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/", "docs/assets/js/data/search-index.js"] },
  js.configs.recommended,
  {
    files: ["docs/assets/**/*.js"],
    languageOptions: { ecmaVersion: 2017, sourceType: "script", globals: globals.browser },
    rules: {
      strict: ["error", "function"],
      eqeqeq: "error",
      "no-var": "off",
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
      "no-restricted-globals": ["error", { name: "fetch", message: "fetch() fails from file://; ship data as a script." }],
      "no-redeclare": "off",
      // Declaring with a safe starting value is the habit in these scripts.
      "no-useless-assignment": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
  {
    files: ["docs/assets/js/data/*.js"],
    rules: { strict: "off" },
  },
  {
    files: ["tools/**/*.mjs", "tests/**/*.mjs", "*.mjs"],
    // Browser globals too: many callbacks run inside a Playwright page.
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals.node, ...globals.browser } },
    rules: { eqeqeq: "error", "prefer-const": "error", "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }] },
  },
];
