const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Allow bundling ExecuTorch model files (.pte) and binary weights (.bin)
config.resolver.assetExts.push("pte", "bin");

module.exports = config;
