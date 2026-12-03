import { StyleSheet, Text, type TextProps, type TextStyle } from 'react-native';

import { colors, type FontWeight, fontFamily } from '@/theme';

type Props = TextProps & {
  /** Font size in dp (HTML px 1:1). Default 15. */
  s?: number;
  /** Weight 400–800. Default 400. */
  w?: FontWeight;
  /** Colour. Default ink. */
  c?: string;
  /** Line height as a multiplier of the size, like CSS `line-height: 1.4`. */
  lh?: number;
  /** Letter spacing in em, like CSS `letter-spacing: .1em`. */
  ls?: number;
  align?: TextStyle['textAlign'];
  upper?: boolean;
  strike?: boolean;
};

/**
 * All app text. Uses the theme font family per weight (Android ignores fontWeight for custom
 * fonts) and turns off Android's extra font padding so line heights match the HTML.
 */
export function Txt({ s = 15, w = 400, c = colors.ink, lh, ls, align, upper, strike, style, ...rest }: Props) {
  return (
    <Text
      allowFontScaling={false}
      {...rest}
      style={[
        styles.base,
        {
          fontSize: s,
          fontFamily: fontFamily[w],
          color: c,
          lineHeight: lh ? s * lh : undefined,
          letterSpacing: ls ? ls * s : undefined,
          textAlign: align,
          textTransform: upper ? 'uppercase' : undefined,
          textDecorationLine: strike ? 'line-through' : undefined,
        },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  base: { includeFontPadding: false },
});
