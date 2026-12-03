/** Exact tokens from the HTML prototype (build spec §6.1). */
export const colors = {
  red: '#C8102E',
  redTint: '#FDECEE',
  redDark: '#A00D25',
  ink: '#1C1B1A',
  ink2: '#5E5A55',
  placeholder: '#8A847D',
  line: '#E8E4DF',
  fieldBorder: '#D6D0C9',
  pointsBorder: '#CFC6BB',
  bg: '#F6F4F1',
  mute: '#F0EDE9',
  dotInactive: '#CFC8C0',
  white: '#FFFFFF',

  amber: '#9A6412',
  amberStar: '#B7791F',
  amberTint: '#FFF4DF',
  amberBorder: '#F3DFB8',
  amberText: '#7A4E0B',
  amberTextStrong: '#8A5A0E',

  green: '#15803D',
  greenTint: '#E4F4E9',
  greenText: '#166534',
  greenBorder: '#B9E0C5',

  errorTint: '#FBE9E9',
  errorText: '#9B1C1C',

  cameraDark: '#141312',
  pdfCanvas: '#3A3734',
  welcomeDark: '#151312',
  welcomeBottom: '#0E0D0C',

  idCard: '#FAF6EF',
  idStrip: '#F4EEE4',
  idBorder: '#E2DBD2',
  idBorder2: '#E6DDD0',
  idDashed: '#DDD3C5',

  bannerLight: '#EC3A55',
  bannerDark: '#9A0B23',
  livePill: '#FDE68A',
  livePillText: '#7A1020',
  eyebrowGold: '#FCD34D',
  bellDot: '#FFC53D',

  coin: ['#FFF7D6', '#FCE38A', '#F2C14E', '#E3A92E'] as const,
  quickBlue: ['#4C8DF6', '#2563D9'] as const,
  quickGreen: ['#34C27A', '#15935A'] as const,
  quickOrange: ['#FFA53D', '#F07A12'] as const,
  progress: ['#F59E0B', '#C8102E'] as const,

  highlight: '#FDE68A',
  highlightCurrent: '#F59E0B',

  overlay: 'rgba(20,19,18,0.55)',
} as const;

export type ColorToken = keyof typeof colors;
