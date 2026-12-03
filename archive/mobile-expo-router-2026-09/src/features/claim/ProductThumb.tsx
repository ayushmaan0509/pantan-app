import { View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';

import { color } from '../../theme/tokens';

type Props = {
  /** Tile size (88 on ScanResult, 52 on ClaimSubmitted). */
  boxSize: number;
  artSize: number;
  boxRadius: number;
};

/** The prototype's placeholder modular-switch art on a light tile. */
export function ProductThumb({ boxSize, artSize, boxRadius }: Props) {
  return (
    <View
      style={{
        width: boxSize,
        height: boxSize,
        borderRadius: boxRadius,
        backgroundColor: color.surface.fillLight,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={artSize} height={artSize} viewBox="0 0 120 120">
        <Rect x={22} y={22} width={76} height={76} rx={10} fill="#FFFFFF" stroke={color.surface.fillMedium} strokeWidth={2} />
        <Rect x={44} y={34} width={32} height={52} rx={5} fill="#F3F1EE" stroke={color.surface.fillMuted} strokeWidth={2} />
        <Rect x={48} y={38} width={24} height={22} rx={3} fill="#FFFFFF" stroke={color.surface.fillMuted} strokeWidth={1.5} />
        <Circle cx={60} cy={76} r={3} fill={color.brand.primary} />
      </Svg>
    </View>
  );
}
