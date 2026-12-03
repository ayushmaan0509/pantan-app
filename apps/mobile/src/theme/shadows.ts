import type { ViewStyle } from 'react-native';

/**
 * Box-shadows copied from the HTML. React Native 0.76+ renders `boxShadow` natively on both
 * platforms, so these map 1:1. For a one-off shadow, copy the HTML value into `boxShadow`
 * directly rather than adding a token here.
 */
export const shadows = {
  centerTab: { boxShadow: '0 8px 18px rgba(200,16,46,0.35)' },
  tabBar: { boxShadow: '0 -4px 16px rgba(28,27,26,0.05)' },
  banner: { boxShadow: '0 14px 28px rgba(200,16,46,0.28)' },
  bannerCta: { boxShadow: '0 6px 16px rgba(80,0,10,0.25)' },
  coin: { boxShadow: '0 10px 22px rgba(80,0,10,0.35), inset 0 -4px 10px rgba(180,110,10,0.25)' },
  scanCard: { boxShadow: '0 10px 22px rgba(200,16,46,0.24)' },
  redButton: { boxShadow: '0 4px 10px rgba(200,16,46,0.25)' },
  quickBlue: { boxShadow: '0 4px 10px rgba(37,99,217,0.28)' },
  quickGreen: { boxShadow: '0 4px 10px rgba(21,147,90,0.28)' },
  quickOrange: { boxShadow: '0 4px 10px rgba(240,122,18,0.30)' },
  tile: { boxShadow: '0 2px 6px rgba(28,27,26,0.06)' },
  soft: { boxShadow: '0 2px 8px rgba(28,27,26,0.04)' },
  idCard: { boxShadow: '0 8px 20px rgba(28,27,26,0.10)' },
  drawer: { boxShadow: '10px 0 30px rgba(0,0,0,0.2)' },
  sheet: { boxShadow: '0 10px 30px rgba(0,0,0,0.35)' },
  toast: { boxShadow: '0 6px 18px rgba(0,0,0,0.18)' },
  scanLine: { boxShadow: '0 0 16px 3px rgba(200,16,46,0.7)' },
} satisfies Record<string, ViewStyle>;
