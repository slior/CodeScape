const { packageJest } = require("../../jest.preset.cjs");

const config = packageJest("adr-fitness", __dirname);
// Engine must not resolve @sw3d packages.
delete config.moduleNameMapper["^@sw3d/model$"];
// Fixture trees include sample *.spec.ts files and package.json files that are
// inputs to discovery, not Jest suites.
config.modulePathIgnorePatterns = ["<rootDir>/fixtures"];
module.exports = config;
