/**
 * Windows build fix. react-native-gesture-handler 3.x generates C++ object paths over 260
 * characters, which the Android SDK's default CMake 3.22 (ninja 1.10) can't open even with
 * Windows long paths enabled. ninja 1.12+ can. This points Gradle at a newer SDK CMake via
 * android/local.properties `cmake.dir` when one is installed (sdkmanager "cmake;3.31.6").
 * No effect on macOS/Linux or when the newer CMake isn't present.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const CMAKE_VERSION = '3.31.6';

module.exports = function withLongPathCmake(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      if (process.platform !== 'win32') return cfg;
      const sdk = process.env.ANDROID_HOME || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
      const cmakeDir = path.join(sdk, 'cmake', CMAKE_VERSION);
      if (!fs.existsSync(path.join(cmakeDir, 'bin', 'ninja.exe'))) return cfg;
      const file = path.join(cfg.modRequest.platformProjectRoot, 'local.properties');
      const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      const line = `cmake.dir=${cmakeDir.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}`;
      const next = existing.split(/\r?\n/).filter((l) => l && !l.startsWith('cmake.dir=')).concat(line).join('\n') + '\n';
      fs.writeFileSync(file, next);
      return cfg;
    },
  ]);
};
