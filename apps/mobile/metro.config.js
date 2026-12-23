// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Bundled sample PDFs for Download / Share (build spec §3.1, §9.6).
config.resolver.assetExts.push('pdf');
// The in-app PDF viewer page (ADR-0017), built by scripts/build-pdf-viewer.mjs.
config.resolver.assetExts.push('html');

module.exports = config;
