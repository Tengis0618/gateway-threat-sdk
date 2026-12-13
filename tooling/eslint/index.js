// Shared flat config. Each package's eslint.config.js calls createConfig(import.meta.dirname)
// so type-aware rules resolve that package's own tsconfig.json.
const tseslint = require("typescript-eslint")
const eslint = require("@eslint/js")

const ignores = { ignores: ["dist/**", "build/**", "lib/**", "coverage/**", "node_modules/**"] }

/**
 * @param {string} tsconfigRootDir The package directory.
 * @param {{ allowConsole?: boolean }} [options] allowConsole: for servers, never for SDK code.
 */
function createConfig(tsconfigRootDir, options = {}) {
    return tseslint.config(
        ignores,
        eslint.configs.recommended,
        ...tseslint.configs.strictTypeChecked,
        {
            languageOptions: {
                parserOptions: { projectService: true, tsconfigRootDir },
            },
            rules: {
                "@typescript-eslint/consistent-type-imports": "error",
                "@typescript-eslint/no-misused-promises": "error",
                "@typescript-eslint/no-floating-promises": "error",
                // SDK code must not log (T5); servers opt out with allowConsole.
                "no-console": options.allowConsole ? "off" : "error",
                // Numbers read naturally in messages such as `HTTP ${status}`.
                "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
                // A leading underscore marks a value that is deliberately unused, e.g. one taken out
                // of an object so the rest can be passed on.
                "@typescript-eslint/no-unused-vars": ["error", {
                    argsIgnorePattern: "^_",
                    varsIgnorePattern: "^_",
                    caughtErrorsIgnorePattern: "^_",
                    ignoreRestSiblings: true,
                }],
            },
        },
        {
            // Tests drive the code through mocks and fixtures, where these rules mostly add noise.
            files: ["**/__tests__/**", "**/*.test.ts", "**/*.test.tsx", "test/**"],
            rules: {
                "@typescript-eslint/no-non-null-assertion": "off",
                "@typescript-eslint/no-unsafe-assignment": "off",
                "@typescript-eslint/no-unsafe-member-access": "off",
                "@typescript-eslint/no-unsafe-call": "off",
                "@typescript-eslint/no-unsafe-argument": "off",
                "@typescript-eslint/no-unsafe-return": "off",
                "@typescript-eslint/unbound-method": "off",
                "@typescript-eslint/no-extraneous-class": "off",
            },
        },
    )
}

module.exports = { createConfig }
