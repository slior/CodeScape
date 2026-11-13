const { packageJest } = require("../../jest.preset.cjs");

const config = packageJest("adr-fitness", __dirname);
// Engine must not resolve @sw3d packages.
delete config.moduleNameMapper["^@sw3d/model$"];
module.exports = config;
