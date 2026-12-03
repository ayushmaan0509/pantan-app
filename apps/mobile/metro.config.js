// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Bundled sample PDFs for Download / Share (build spec §3.1, §9.6).
config.resolver.assetExts.push('pdf');

module.exports = config;
