module.exports = {
    preset: "react-native",
    testEnvironment: "node",
    moduleFileExtensions: ["ts", "tsx", "js", "jsx", "json"],
    testMatch: ["**/__tests__/**/*.test.(ts|tsx|js|jsx)"],
    transformIgnorePatterns: [
        "node_modules/(?!(?:\\.pnpm/)?(?:@?react-native|@react-navigation|@sudoblessed|jest-react-native|zod))",
    ],
    moduleNameMapper: {
        "^@sudoblessed/gateway-pay-core$": "<rootDir>/../core/src/index.ts",
    },
};