import type { PropsWithChildren } from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

/**
 * Stroke icons ported path-for-path from xyz-rewards-prototype.html. The prototype mixes a few
 * exact Lucide icons (Bell, ChevronRight, ArrowRight) with custom paths drawn in the same style
 * (Home, Camera, Points, Scan...), so these are copied verbatim rather than pulled from an icon
 * library — a library would render several of them subtly differently.
 */
type IconProps = {
  size?: number;
  color: string;
  strokeWidth?: number;
};

function StrokeIcon({ size = 24, color, strokeWidth = 2, children }: PropsWithChildren<IconProps>) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <G
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </G>
    </Svg>
  );
}

export function BellIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <Path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </StrokeIcon>
  );
}

/** Star inside a circle — the prototype's "points" mark. */
export function PointsIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="12" cy="12" r="9.5" />
      <Path d="m12 6.8 1.6 3.3 3.6.5-2.6 2.5.6 3.6L12 15l-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z" />
    </StrokeIcon>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 7v5l3 2" />
    </StrokeIcon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="m9 18 6-6-6-6" />
    </StrokeIcon>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M5 12h14" />
      <Path d="m12 5 7 7-7 7" />
    </StrokeIcon>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M19 12H5" />
      <Path d="m12 19-7-7 7-7" />
    </StrokeIcon>
  );
}

export function CameraIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <Circle cx="12" cy="13.5" r="3.5" />
    </StrokeIcon>
  );
}

export function GridIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Rect x="3" y="3" width="7" height="7" rx="1.5" />
      <Rect x="14" y="3" width="7" height="7" rx="1.5" />
      <Rect x="3" y="14" width="7" height="7" rx="1.5" />
      <Rect x="14" y="14" width="7" height="7" rx="1.5" />
    </StrokeIcon>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <Path d="M3 3v5h5" />
      <Path d="M12 7v5l3 2" />
    </StrokeIcon>
  );
}

export function TagIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" />
      <Circle cx="7.5" cy="7.5" r="1.5" />
    </StrokeIcon>
  );
}

export function HomeIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M3 10.5 12 3l9 7.5" />
      <Path d="M5 9.5V21h14V9.5" />
      <Path d="M10 21v-6h4v6" />
    </StrokeIcon>
  );
}

export function ScanIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Rect x="4" y="4" width="6" height="6" rx="1" />
      <Rect x="14" y="4" width="6" height="6" rx="1" />
      <Rect x="4" y="14" width="6" height="6" rx="1" />
      <Path d="M14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2M16 16h2v2" />
    </StrokeIcon>
  );
}

export function GiftIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Rect x="3" y="8" width="18" height="4" rx="1" />
      <Path d="M12 8v13" />
      <Path d="M19 12v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8" />
      <Path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </StrokeIcon>
  );
}

export function UserIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="12" cy="8" r="4" />
      <Path d="M4 21a8 8 0 0 1 16 0" />
    </StrokeIcon>
  );
}

export function GlobeIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </StrokeIcon>
  );
}

export function StoreIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M3 9 4.5 4h15L21 9" />
      <Path d="M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" />
      <Path d="M5 13v8h14v-8" />
      <Path d="M10 21v-5h4v5" />
    </StrokeIcon>
  );
}

export function FlashlightIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M8 2h8v4l-2 4v12h-4V10L8 6z" />
      <Path d="M12 13v2" />
    </StrokeIcon>
  );
}

export function KeyboardIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Rect x="2" y="6" width="20" height="12" rx="2" />
      <Path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
    </StrokeIcon>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M20 6 9 17l-5-5" />
    </StrokeIcon>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 11v6M12 7.5h.01" />
    </StrokeIcon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M18 6 6 18M6 6l12 12" />
    </StrokeIcon>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="11" cy="11" r="7" />
      <Path d="m20 20-3.5-3.5" />
    </StrokeIcon>
  );
}

/** Page with a folded corner and text lines (product spec sheet). */
export function DocumentIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
      <Path d="M9 13h6M9 17h4" />
    </StrokeIcon>
  );
}

export function ShareIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="18" cy="5" r="3" />
      <Circle cx="6" cy="12" r="3" />
      <Circle cx="18" cy="19" r="3" />
      <Path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
    </StrokeIcon>
  );
}

/** Page with a folded corner — used for brochures. */
export function BrochureIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
      <Path d="M14 3v5h5" />
      <Path d="M9 13h6M9 17h6" />
    </StrokeIcon>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M12 3v12" />
      <Path d="m7 10 5 5 5-5" />
      <Path d="M5 21h14" />
    </StrokeIcon>
  );
}

export function ZoomOutIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="11" cy="11" r="7" />
      <Path d="m20 20-3.5-3.5M8 11h6" />
    </StrokeIcon>
  );
}

export function ZoomInIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="11" cy="11" r="7" />
      <Path d="m20 20-3.5-3.5M8 11h6M11 8v6" />
    </StrokeIcon>
  );
}

/** Radiating rays — the prototype's "new launch" / highlight mark. */
export function BurstIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
    </StrokeIcon>
  );
}

export function MegaphoneIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M3 11v2a1 1 0 0 0 1 1h3l6 5V5L7 10H4a1 1 0 0 0-1 1z" />
      <Path d="M17 8a5 5 0 0 1 0 8" />
    </StrokeIcon>
  );
}

export function ShieldCheckIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" />
      <Path d="m9 12 2 2 4-4" />
    </StrokeIcon>
  );
}

export function EditIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M12 20h9" />
      <Path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </StrokeIcon>
  );
}

export function PhoneIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
    </StrokeIcon>
  );
}

export function IdCardIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Rect x="3" y="5" width="18" height="14" rx="2" />
      <Circle cx="9" cy="11" r="2" />
      <Path d="M6 16a3 3 0 0 1 6 0M15 10h3M15 14h3" />
    </StrokeIcon>
  );
}

export function MapPinIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z" />
      <Circle cx="12" cy="10" r="3" />
    </StrokeIcon>
  );
}

export function HelpCircleIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" />
      <Path d="M12 17h.01" />
    </StrokeIcon>
  );
}

export function LogOutIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="M9 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h4" />
      <Path d="m16 17 5-5-5-5" />
      <Path d="M21 12H9" />
    </StrokeIcon>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <Path d="m6 9 6 6 6-6" />
    </StrokeIcon>
  );
}

/** Filled, unlike the rest — not from the prototype (Home footer, screens.yaml Main). */
export function HeartIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        fill={color}
        d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.1 0 3.6 1.1 5.2 3 1.6-1.9 3.1-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21Z"
      />
    </Svg>
  );
}
