import type { ExpoConfig } from 'expo/config';

// Keep ANDROID_PACKAGE in sync with src/config/app.ts (build spec §13: confirm with client).
const ANDROID_PACKAGE = 'com.pantan.rewards';
const BRAND_RED = '#C8102E';

const config: ExpoConfig = {
  name: 'Pantan Rewards',
  slug: 'pantan-rewards',
  scheme: 'pantan-rewards',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'light',
  backgroundColor: '#F6F4F1',
  ios: {
    supportsTablet: false,
    bundleIdentifier: ANDROID_PACKAGE,
  },
  android: {
    package: ANDROID_PACKAGE,
    versionCode: 1,
    adaptiveIcon: {
      backgroundColor: BRAND_RED,
      foregroundImage: './assets/images/adaptive-icon.png',
    },
    softwareKeyboardLayoutMode: 'resize',
    predictiveBackGestureEnabled: false,
    permissions: ['CAMERA', 'READ_MEDIA_IMAGES', 'WRITE_EXTERNAL_STORAGE'],
  },
  plugins: [
    'expo-font',
    'expo-asset',
    'expo-sharing',
    [
      'expo-splash-screen',
      {
        // Plain black, so the launch flows straight into the splash animation's black opening
        // (src/screens/auth/Splash.tsx) without a red flash. The image is transparent.
        backgroundColor: '#000000',
        image: './assets/images/splash-blank.png',
        imageWidth: 220,
        resizeMode: 'contain',
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission: 'Pantan Rewards uses the camera to scan QR codes on products and at the counter.',
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-media-library',
      {
        photosPermission: 'Pantan Rewards saves your QR code to your gallery.',
        savePhotosPermission: 'Pantan Rewards saves your QR code to your gallery.',
        isAccessMediaLocationEnabled: false,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Pantan Rewards lets you attach photos to your profile, claims and support tickets.',
        cameraPermission: 'Pantan Rewards uses the camera to take photos for your profile and support tickets.',
      },
    ],
    'expo-document-picker',
    // Splash video only: no background playback or picture-in-picture.
    ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
    './plugins/withLongPathCmake',
  ],
  experiments: {
    tsconfigPaths: true,
  },
};

export default config;
