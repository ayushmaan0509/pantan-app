import { memo, type ReactNode } from 'react';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

import { describeProduct, FINISHES, type ArtInput, type ArtSpec, type Finish } from './productArtSpec';

export type { ArtInput } from './productArtSpec';

/**
 * A flat, product-like picture of a Pantan product, drawn from its group, name and series
 * (the catalogue sheet has no photos). Plates show their module count and finish, sockets their
 * pin pattern, MCBs their poles. Pure: no state, only simple shapes, so lists of ~90 stay fast.
 *
 * Drawn in a 100×100 box; looks right from ~56 dp (rows) to ~180 dp (ProductDetail).
 */
export const ProductArt = memo(function ProductArt({ product, size }: { product: ArtInput; size: number }) {
  const spec = describeProduct(product);
  const f = FINISHES[spec.finish];
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="paFace" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={f.hi} />
          <Stop offset="0.55" stopColor={f.face} />
          <Stop offset="1" stopColor={f.shade} />
        </LinearGradient>
        <LinearGradient id="paChrome" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#F5F7F9" />
          <Stop offset="0.5" stopColor="#A3AAB3" />
          <Stop offset="1" stopColor="#E4E8EC" />
        </LinearGradient>
      </Defs>
      {draw(spec, f)}
    </Svg>
  );
});

const HOLE = '#2B2724';
const RED = '#C8102E';
const BRASS = '#C9A646';
const CORD = '#3A3836';

function draw(s: ArtSpec, f: Finish): ReactNode {
  switch (s.t) {
    case 'plate':
      return <Plate s={s} f={f} />;
    case 'switch':
    case 'socket':
    case 'reg':
      return <Module s={s} f={f} />;
    case 'mcb':
      return <Mcb s={s} f={f} />;
    case 'box':
      return <Box cols={s.cols} rows={s.rows} surface={s.surface} f={f} />;
    case 'acc':
      return <Accessory s={s} f={f} />;
  }
}

// ------------------------------------------------------------------ shared pieces

function Shadow({ y, w }: { y: number; w: number }) {
  return <Ellipse cx={50} cy={y} rx={w * 0.46} ry={3} fill="#000" opacity={0.1} />;
}

/** A body with a little thickness under it. */
function Body({
  x,
  y,
  w,
  h,
  r,
  f,
  fill = 'url(#paFace)',
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  f: Finish;
  fill?: string;
}) {
  return (
    <>
      <Rect x={x} y={y + 2.2} width={w} height={h} rx={r} fill={f.edge} />
      <Rect x={x} y={y} width={w} height={h} rx={r} fill={fill} stroke={f.edge} strokeWidth={0.7} />
    </>
  );
}

function Grain({ x, y, w, h, f }: { x: number; y: number; w: number; h: number; f: Finish }) {
  const n = Math.max(3, Math.round(h / 7));
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const gy = y + ((i + 0.5) * h) / n;
        const d = (i % 2 ? 1 : -1) * 1.6;
        return (
          <Path
            key={i}
            d={`M${x + 2} ${gy} C${x + w * 0.3} ${gy + d} ${x + w * 0.6} ${gy - d} ${x + w - 2} ${gy + d * 0.5}`}
            stroke={i % 3 === 1 ? f.hi : f.mark}
            strokeWidth={0.8}
            opacity={0.55}
            fill="none"
          />
        );
      })}
    </>
  );
}

function Screw({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <>
      <Circle cx={cx} cy={cy} r={r} fill="url(#paChrome)" stroke="#8E959D" strokeWidth={0.5} />
      <Line x1={cx - r * 0.6} y1={cy} x2={cx + r * 0.6} y2={cy} stroke="#5E646B" strokeWidth={0.8} />
    </>
  );
}

/** Indian 3-pin and friends, centred on (cx, cy), `s` = face size. */
function Holes({
  cx,
  cy,
  s,
  pins,
  heavy,
  shutter,
  f,
}: {
  cx: number;
  cy: number;
  s: number;
  pins: string;
  heavy: boolean;
  shutter: boolean;
  f: Finish;
}) {
  const k = heavy ? 1.2 : 1;
  const disc = shutter ? (
    <Circle cx={cx} cy={cy} r={s * 0.44} fill={f.shade} stroke={f.edge} strokeWidth={0.6} />
  ) : null;
  switch (pins) {
    case 'two':
      return (
        <>
          {shutter ? (
            <Rect
              x={cx - s * 0.34}
              y={cy - s * 0.17}
              width={s * 0.68}
              height={s * 0.34}
              rx={s * 0.17}
              fill={f.shade}
              stroke={f.edge}
              strokeWidth={0.6}
            />
          ) : null}
          <Circle cx={cx - s * 0.17} cy={cy} r={s * 0.08} fill={HOLE} />
          <Circle cx={cx + s * 0.17} cy={cy} r={s * 0.08} fill={HOLE} />
        </>
      );
    case 'intl':
      return (
        <>
          <Rect
            x={cx - s * 0.36}
            y={cy - s * 0.4}
            width={s * 0.72}
            height={s * 0.8}
            rx={s * 0.12}
            fill={f.shade}
            stroke={f.edge}
            strokeWidth={0.6}
          />
          <Rect x={cx - s * 0.05} y={cy - s * 0.32} width={s * 0.1} height={s * 0.2} rx={1} fill={HOLE} />
          <Rect x={cx - s * 0.3} y={cy + s * 0.08} width={s * 0.17} height={s * 0.09} rx={1} fill={HOLE} />
          <Rect x={cx + s * 0.13} y={cy + s * 0.08} width={s * 0.17} height={s * 0.09} rx={1} fill={HOLE} />
          <Circle cx={cx - s * 0.11} cy={cy + s * 0.24} r={s * 0.055} fill={HOLE} />
          <Circle cx={cx + s * 0.11} cy={cy + s * 0.24} r={s * 0.055} fill={HOLE} />
          <Circle cx={cx} cy={cy - s * 0.02} r={s * 0.05} fill={HOLE} />
        </>
      );
    case 'tv':
      return (
        <>
          <Circle cx={cx} cy={cy} r={s * 0.3} fill={f.shade} stroke={f.edge} strokeWidth={0.6} />
          <Circle cx={cx} cy={cy} r={s * 0.2} fill="url(#paChrome)" />
          <Circle cx={cx} cy={cy} r={s * 0.13} fill={HOLE} />
          <Circle cx={cx} cy={cy} r={s * 0.035} fill={BRASS} />
        </>
      );
    case 'phone':
      return (
        <>
          <Rect x={cx - s * 0.26} y={cy - s * 0.2} width={s * 0.52} height={s * 0.36} rx={1.5} fill={HOLE} />
          <Rect x={cx - s * 0.1} y={cy + s * 0.14} width={s * 0.2} height={s * 0.1} rx={1} fill={HOLE} />
          {[-2, -1, 0, 1, 2].map((i) => (
            <Line
              key={i}
              x1={cx + i * s * 0.07}
              y1={cy - s * 0.17}
              x2={cx + i * s * 0.07}
              y2={cy - s * 0.08}
              stroke={BRASS}
              strokeWidth={0.8}
            />
          ))}
        </>
      );
    case 'usb':
      return (
        <>
          {[-1, 1].map((i) => (
            <G key={i}>
              <Rect
                x={cx - s * 0.27}
                y={cy + i * s * 0.2 - s * 0.1}
                width={s * 0.54}
                height={s * 0.2}
                rx={1.5}
                fill={HOLE}
              />
              <Rect
                x={cx - s * 0.2}
                y={cy + i * s * 0.2 - s * 0.02}
                width={s * 0.4}
                height={s * 0.06}
                fill="#D9D4CD"
              />
            </G>
          ))}
          <Circle cx={cx} cy={cy - s * 0.48} r={1.6} fill="#2F7FC1" />
        </>
      );
    default: {
      const three = (
        <>
          <Circle cx={cx} cy={cy - s * 0.2} r={s * 0.1 * k} fill={HOLE} />
          <Circle cx={cx - s * 0.2} cy={cy + s * 0.14} r={s * 0.07 * k} fill={HOLE} />
          <Circle cx={cx + s * 0.2} cy={cy + s * 0.14} r={s * 0.07 * k} fill={HOLE} />
        </>
      );
      return (
        <>
          {disc}
          {three}
          {pins === 'combo' ? (
            <>
              <Circle cx={cx - s * 0.08} cy={cy + s * 0.16} r={s * 0.045} fill={HOLE} />
              <Circle cx={cx + s * 0.08} cy={cy + s * 0.16} r={s * 0.045} fill={HOLE} />
            </>
          ) : null}
        </>
      );
    }
  }
}

function Knob({
  cx,
  cy,
  r,
  steps,
  dimmer,
  f,
}: {
  cx: number;
  cy: number;
  r: number;
  steps: number;
  dimmer: boolean;
  f: Finish;
}) {
  const dots = dimmer ? 6 : steps;
  const a0 = -140;
  const a1 = 140;
  return (
    <>
      {Array.from({ length: dots }, (_, i) => {
        const a = ((a0 + ((a1 - a0) * i) / Math.max(1, dots - 1) - 90) * Math.PI) / 180;
        const rr = dimmer ? 0.7 + i * 0.32 : 1.3;
        return (
          <Circle
            key={i}
            cx={cx + Math.cos(a) * (r + 5)}
            cy={cy + Math.sin(a) * (r + 5)}
            r={rr * (r / 14)}
            fill={i === 0 && !dimmer ? RED : f.mark}
          />
        );
      })}
      <Circle cx={cx} cy={cy + 1.4} r={r + 1.5} fill={f.edge} />
      <Circle cx={cx} cy={cy} r={r + 1.5} fill={f.shade} />
      <Circle cx={cx} cy={cy} r={r} fill="url(#paFace)" stroke={f.edge} strokeWidth={0.6} />
      <Circle cx={cx} cy={cy} r={r * 0.68} fill="none" stroke={f.edge} strokeWidth={0.6} opacity={0.4} />
      <Line
        x1={cx}
        y1={cy}
        x2={cx - r * 0.62}
        y2={cy - r * 0.62}
        stroke={RED}
        strokeWidth={Math.max(1.4, r * 0.14)}
        strokeLinecap="round"
      />
    </>
  );
}

function Led({ cx, cy, color = '#F2672E' }: { cx: number; cy: number; color?: string }) {
  return (
    <>
      <Circle cx={cx} cy={cy} r={4.4} fill={color} opacity={0.22} />
      <Circle cx={cx} cy={cy} r={2.4} fill={color} />
    </>
  );
}

/** Bell glyph centred on (cx, cy). */
function Bell({ cx, cy, k, color }: { cx: number; cy: number; k: number; color: string }) {
  return (
    <G transform={`translate(${cx} ${cy}) scale(${k})`}>
      <Path
        d="M-5 3 L5 3 L4 1.4 L4 -1.4 C4 -4 2.4 -5.6 0 -5.6 C-2.4 -5.6 -4 -4 -4 -1.4 L-4 1.4 Z"
        fill={color}
      />
      <Circle cx={0} cy={4.4} r={1.2} fill={color} />
    </G>
  );
}

// ------------------------------------------------------------------ plates

function Plate({ s, f }: { s: Extract<ArtSpec, { t: 'plate' }>; f: Finish }) {
  const mf = s.style === 'slim' ? 0.55 : 0.95;
  const gf = 0.5;
  const small = s.cols * s.rows <= 2;
  const needW = s.cols + 2 * mf;
  const needH = s.rows * 1.9 + (s.rows - 1) * gf + 2 * mf;
  const side = Math.max(needW, needH);
  const u = Math.min(88 / (small ? side : needW), 78 / (small ? side : needH), 16);
  const m = mf * u;
  const modH = 1.9 * u;
  const gap = gf * u;
  const winW = s.cols * u;
  const winH = s.rows * modH + (s.rows - 1) * gap;
  let pw = winW + 2 * m;
  let ph = winH + 2 * m;
  if (small) pw = ph = Math.max(pw, ph);
  const cy = 47;
  const x = 50 - pw / 2;
  const y = cy - ph / 2;
  const r = s.style === 'curvia' ? Math.min(pw, ph) * 0.18 : s.style === 'slim' ? 2.5 : Math.max(3, 0.3 * u);
  const wx = 50 - winW / 2;
  const wy0 = cy - winH / 2;
  const wr = s.style === 'curvia' ? 0.4 * u : Math.max(1, 0.12 * u);
  const bezel = s.style === 'chrome' || s.style === 'curvia';
  const grain = s.finish === 'wooden';

  return (
    <>
      <Shadow y={y + ph + 5} w={pw} />
      <Rect x={x} y={y + 2.6} width={pw} height={ph} rx={r} fill={f.edge} />
      <Rect
        x={x}
        y={y}
        width={pw}
        height={ph}
        rx={r}
        fill="url(#paFace)"
        stroke={s.style === 'curvia' ? 'url(#paChrome)' : f.edge}
        strokeWidth={s.style === 'curvia' ? 1.8 : 0.7}
      />
      {grain ? <Grain x={x} y={y} w={pw} h={ph} f={f} /> : null}
      <Rect
        x={x + r * 0.6}
        y={y + 0.9}
        width={pw - r * 1.2}
        height={1}
        rx={0.5}
        fill="#FFFFFF"
        opacity={0.45}
      />
      {Array.from({ length: s.rows }, (_, i) => {
        const wy = wy0 + i * (modH + gap);
        return (
          <G key={i}>
            <Rect
              x={wx}
              y={wy}
              width={winW}
              height={modH}
              rx={wr}
              fill={f.cavity}
              stroke={bezel ? 'url(#paChrome)' : f.edge}
              strokeWidth={bezel ? Math.max(1.1, 0.13 * u) : 0.6}
            />
            <Rect
              x={wx + 0.8}
              y={wy + 0.8}
              width={winW - 1.6}
              height={Math.max(1, modH * 0.1)}
              rx={wr}
              fill="#000"
              opacity={0.18}
            />
            {Array.from({ length: s.cols - 1 }, (_, c) => (
              <Line
                key={c}
                x1={wx + (c + 1) * u}
                y1={wy + modH * 0.18}
                x2={wx + (c + 1) * u}
                y2={wy + modH * 0.82}
                stroke="#FFFFFF"
                strokeWidth={0.6}
                opacity={0.22}
              />
            ))}
          </G>
        );
      })}
    </>
  );
}

// ------------------------------------------------------------------ modules

type ModuleSpec = Extract<ArtSpec, { t: 'switch' | 'socket' | 'reg' }>;

function Module({ s, f }: { s: ModuleSpec; f: Finish }) {
  const style = s.t === 'switch' ? s.style : 'regular';
  const bolt = s.bolt;
  const w = bolt ? 66 : s.mods === 2 ? 76 : 42;
  const h = bolt ? 66 : 78;
  const x = 50 - w / 2;
  const y = bolt ? 14 : 8;
  const r = bolt ? 12 : style === 'vivo' ? 9 : style === 'flat' ? 4 : 6;
  const cx = 50;
  const cy = y + h / 2;
  return (
    <>
      <Shadow y={y + h + 5} w={w} />
      <Body x={x} y={y} w={w} h={h} r={r} f={f} />
      {style === 'regular' && !bolt ? (
        <Rect
          x={x + 3.5}
          y={y + 3.5}
          width={w - 7}
          height={h - 7}
          rx={r - 2}
          fill="none"
          stroke={f.edge}
          strokeWidth={0.8}
          opacity={0.5}
        />
      ) : null}
      {bolt ? (
        <>
          <Circle cx={x + 7} cy={cy} r={2.2} fill={f.shade} stroke={f.edge} strokeWidth={0.5} />
          <Circle cx={x + w - 7} cy={cy} r={2.2} fill={f.shade} stroke={f.edge} strokeWidth={0.5} />
        </>
      ) : null}
      {s.t === 'socket' ? (
        <Holes
          cx={cx}
          cy={cy + (s.mods === 2 || bolt ? 2 : 0)}
          s={bolt ? 46 : s.mods === 2 ? 58 : 38}
          pins={s.pins}
          heavy={s.heavy}
          shutter={s.shutter}
          f={f}
        />
      ) : s.t === 'reg' ? (
        <>
          <Knob
            cx={cx}
            cy={s.mods === 2 || bolt ? cy : cy - 6}
            r={bolt ? 16 : s.mods === 2 ? 20 : 11.5}
            steps={s.steps}
            dimmer={s.dimmer}
            f={f}
          />
          {s.indicator ? (
            <Led cx={s.mods === 2 ? x + w - 10 : cx} cy={s.mods === 2 ? y + 10 : y + h - 11} />
          ) : null}
        </>
      ) : (
        <SwitchFace s={s} f={f} x={x} y={y} w={w} h={h} />
      )}
    </>
  );
}

function SwitchFace({
  s,
  f,
  x,
  y,
  w,
  h,
}: {
  s: Extract<ArtSpec, { t: 'switch' }>;
  f: Finish;
  x: number;
  y: number;
  w: number;
  h: number;
}) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (s.variant) {
    case 'bell': {
      const R = s.mods === 2 ? 17 : s.style === 'jumbo' ? 15 : 12;
      return (
        <>
          <Circle cx={cx} cy={cy + 2} r={R + 3} fill={f.shade} />
          <Circle cx={cx} cy={cy + 3.2} r={R} fill={f.edge} />
          <Circle cx={cx} cy={cy + 2} r={R} fill="url(#paFace)" stroke={f.edge} strokeWidth={0.6} />
          <Bell cx={cx} cy={cy + 2} k={R / 10} color={f.mark} />
          {s.indicator ? <Led cx={cx} cy={y + 11} /> : null}
        </>
      );
    }
    case 'blank':
      return <Rect x={cx - w * 0.16} y={cy - 1.2} width={w * 0.32} height={2.4} rx={1.2} fill={f.shade} />;
    case 'fuse': {
      const fw = s.bolt ? 26 : w * 0.6;
      const fh = s.bolt ? 34 : h * 0.5;
      return (
        <>
          <Rect x={cx - fw / 2} y={cy - fh / 2 + 1.6} width={fw} height={fh} rx={3} fill={f.edge} />
          <Rect
            x={cx - fw / 2}
            y={cy - fh / 2}
            width={fw}
            height={fh}
            rx={3}
            fill={f.shade}
            stroke={f.edge}
            strokeWidth={0.6}
          />
          {[0, 1, 2].map((i) => (
            <Line
              key={i}
              x1={cx - fw * 0.3}
              y1={cy - fh * 0.32 + i * 2.4}
              x2={cx + fw * 0.3}
              y2={cy - fh * 0.32 + i * 2.4}
              stroke={f.edge}
              strokeWidth={0.7}
            />
          ))}
          <Screw cx={cx} cy={cy + fh * 0.18} r={3} />
        </>
      );
    }
    case 'neon': {
      const R = s.bolt ? 11 : Math.min(w, h) * 0.2;
      return (
        <>
          <Circle cx={cx} cy={cy} r={R + 3} fill={f.shade} stroke={f.edge} strokeWidth={0.5} />
          <Circle cx={cx} cy={cy} r={R} fill="#E5484D" />
          <Circle cx={cx} cy={cy} r={R} fill="none" stroke="#B01E28" strokeWidth={0.8} />
          <Circle cx={cx - R * 0.32} cy={cy - R * 0.32} r={R * 0.3} fill="#FFB3B8" opacity={0.85} />
        </>
      );
    }
    case 'starter':
      return (
        <>
          <Led cx={cx} cy={y + 13} color="#F2A72E" />
          {[
            [-17, '#2E9E5B', '#1F7341'],
            [17, '#D7263D', '#9E1626'],
          ].map(([dx, c, d]) => (
            <G key={String(dx)}>
              <Circle cx={cx + Number(dx)} cy={cy + 6} r={14} fill={f.shade} />
              <Circle cx={cx + Number(dx)} cy={cy + 7.4} r={10.5} fill={String(d)} />
              <Circle cx={cx + Number(dx)} cy={cy + 6} r={10.5} fill={String(c)} />
              <Circle cx={cx + Number(dx) - 3} cy={cy + 3} r={2.6} fill="#FFFFFF" opacity={0.35} />
            </G>
          ))}
        </>
      );
    default:
      return s.bolt ? (
        <BoltLever s={s} f={f} cx={cx} cy={cy} />
      ) : (
        <Rocker s={s} f={f} x={x} y={y} w={w} h={h} />
      );
  }
}

function Rocker({
  s,
  f,
  x,
  y,
  w,
  h,
}: {
  s: Extract<ArtSpec, { t: 'switch' }>;
  f: Finish;
  x: number;
  y: number;
  w: number;
  h: number;
}) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const base = Math.min(w, 42);
  const rw = s.style === 'jumbo' ? base - 8 : s.style === 'flat' ? base - 12 : base * 0.56;
  const rh = s.style === 'jumbo' ? h - 10 : s.style === 'flat' ? h * 0.72 : h * 0.58;
  const rr = s.style === 'vivo' ? rw * 0.42 : s.style === 'flat' ? 2 : s.style === 'jumbo' ? 4 : 3;
  const rx = cx - rw / 2;
  const ry = cy - rh / 2;
  const mark = s.heavy ? { w: rw * 0.5, h: 3.2 } : { w: rw * 0.3, h: 2.2 };
  return (
    <>
      <Rect x={rx} y={ry + 1.4} width={rw} height={rh} rx={rr} fill={f.edge} opacity={0.6} />
      <Rect
        x={rx}
        y={ry}
        width={rw}
        height={rh}
        rx={rr}
        fill="url(#paFace)"
        stroke={f.edge}
        strokeWidth={0.7}
      />
      <Rect x={rx + 0.4} y={cy} width={rw - 0.8} height={rh / 2 - 0.4} rx={rr} fill={f.shade} />
      <Rect x={rx + 0.4} y={cy} width={rw - 0.8} height={Math.min(rr, rh / 4)} fill={f.shade} />
      <Line x1={rx + 1} y1={cy} x2={rx + rw - 1} y2={cy} stroke={f.edge} strokeWidth={0.7} />
      <Rect
        x={cx - mark.w / 2}
        y={ry + rh * 0.14}
        width={mark.w}
        height={mark.h}
        rx={mark.h / 2}
        fill={RED}
      />
      {s.variant === 'twoway' ? (
        <Rect
          x={cx - mark.w / 2}
          y={ry + rh * 0.86 - mark.h}
          width={mark.w}
          height={mark.h}
          rx={mark.h / 2}
          fill={f.mark}
        />
      ) : null}
    </>
  );
}

function BoltLever({
  s,
  f,
  cx,
  cy,
}: {
  s: Extract<ArtSpec, { t: 'switch' }>;
  f: Finish;
  cx: number;
  cy: number;
}) {
  return (
    <>
      <Rect x={cx - 14} y={cy - 17 + 2} width={28} height={34} rx={5} fill={f.edge} />
      <Rect
        x={cx - 14}
        y={cy - 17}
        width={28}
        height={34}
        rx={5}
        fill="url(#paFace)"
        stroke={f.edge}
        strokeWidth={0.7}
      />
      <Rect x={cx - 5} y={cy - 13} width={10} height={14} rx={2.5} fill={f.edge} />
      <Rect x={cx - 3.5} y={cy - 12} width={7} height={3} rx={1.5} fill={f.hi} opacity={0.6} />
      <Rect x={cx - 4} y={cy + 7} width={8} height={s.heavy ? 3 : 2.2} rx={1} fill={RED} />
      {s.variant === 'twoway' ? (
        <Rect x={cx - 4} y={cy + 11} width={8} height={2.2} rx={1} fill={f.mark} />
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ MCBs

function Mcb({ s, f }: { s: Extract<ArtSpec, { t: 'mcb' }>; f: Finish }) {
  const pw = 30;
  const h = 82;
  const y = 7;
  const xs = s.poles === 2 ? [20, 50] : [35];
  const face = s.finish === 'white' ? '#F7F5F2' : f.face;
  return (
    <>
      <Shadow y={y + h + 5} w={pw * xs.length} />
      {xs.map((x) => (
        <G key={x}>
          <Rect x={x} y={y + 2.2} width={pw} height={h} rx={3} fill={f.edge} />
          <Rect x={x} y={y} width={pw} height={h} rx={3} fill={face} stroke={f.edge} strokeWidth={0.7} />
          <Rect
            x={x + 1.5}
            y={y + 20}
            width={pw - 3}
            height={42}
            rx={2}
            fill="url(#paFace)"
            stroke={f.edge}
            strokeWidth={0.5}
          />
          <Rect x={x + 8} y={y + 3} width={14} height={5} rx={1} fill={HOLE} opacity={0.75} />
          <Screw cx={x + pw / 2} cy={y + 13} r={3.6} />
          <Rect x={x + 8} y={y + h - 8} width={14} height={5} rx={1} fill={HOLE} opacity={0.75} />
          <Screw cx={x + pw / 2} cy={y + h - 13} r={3.6} />
          <Rect x={x + 8} y={y + 24} width={14} height={20} rx={2} fill={CORD} />
          <Rect x={x + 9.5} y={y + 25.5} width={11} height={9} rx={1.5} fill={RED} />
          <Rect x={x + 10.5} y={y + 26.3} width={9} height={2} rx={1} fill="#FFFFFF" opacity={0.35} />
        </G>
      ))}
      {s.poles === 2 ? <Rect x={28} y={y + 28} width={44} height={3} rx={1.5} fill="#8E1022" /> : null}
      {s.rating !== undefined
        ? xs.map((x) => (
            <SvgText
              key={x}
              x={x + pw / 2}
              y={y + 55}
              fontSize={7.5}
              fontWeight="800"
              fill="#1C1B1A"
              textAnchor="middle"
            >
              {`C${s.rating}`}
            </SvgText>
          ))
        : null}
    </>
  );
}

// ------------------------------------------------------------------ boxes

function Box({ cols, rows, surface, f }: { cols: number; rows: number; surface: boolean; f: Finish }) {
  const d = 10;
  const aw = cols + 1.4;
  const ah = rows * 1.9 + 1.4;
  const k = Math.min(76 / aw, 68 / ah, 30);
  const w = aw * k;
  const h = ah * k;
  const x = 50 - (w + d) / 2;
  const y = 50 - (h + d) / 2 + d;
  const top = `${x},${y} ${x + d},${y - d} ${x + w + d},${y - d} ${x + w},${y}`;
  const right = `${x + w},${y} ${x + w + d},${y - d} ${x + w + d},${y + h - d} ${x + w},${y + h}`;
  const inset = Math.max(4, k * 0.45);
  return (
    <>
      <Shadow y={y + h + 4} w={w + d} />
      <Polygon points={top} fill="#F6F3EE" stroke={f.edge} strokeWidth={0.6} />
      <Polygon points={right} fill="#DCD5CC" stroke={f.edge} strokeWidth={0.6} />
      {surface
        ? [0.35, 0.7].map((t) => (
            <Ellipse
              key={t}
              cx={x + w + d / 2}
              cy={y - d / 2 + h * t}
              rx={2.4}
              ry={3.4}
              fill="none"
              stroke={f.edge}
              strokeWidth={0.8}
            />
          ))
        : null}
      <Rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={2.5}
        fill={f.face}
        stroke={surface ? f.edge : 'url(#paChrome)'}
        strokeWidth={surface ? 0.7 : 1.8}
      />
      <Rect
        x={x + inset}
        y={y + inset}
        width={w - inset * 2}
        height={h - inset * 2}
        rx={1.5}
        fill="#A69E93"
      />
      <Rect
        x={x + inset}
        y={y + inset}
        width={w - inset * 2}
        height={Math.max(2, h * 0.08)}
        fill="#000"
        opacity={0.18}
      />
      {[x + inset + 4.5, x + w - inset - 4.5].map((sx) => (
        <G key={sx}>
          <Rect x={sx - 3.5} y={y + h / 2 - 3.5} width={7} height={7} rx={1.2} fill="#EDEAE5" />
          <Circle cx={sx} cy={y + h / 2} r={1.6} fill={HOLE} />
        </G>
      ))}
      {surface ? (
        <Circle
          cx={50}
          cy={y + h / 2}
          r={Math.min(6, h * 0.12)}
          fill="none"
          stroke="#857C70"
          strokeWidth={0.9}
        />
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------ accessories

function Accessory({ s, f }: { s: Extract<ArtSpec, { t: 'acc' }>; f: Finish }) {
  const body = s.accent ?? f.face;
  switch (s.which) {
    case 'holder':
    case 'angleHolder':
    case 'pendant': {
      const pendant = s.which === 'pendant';
      const neck = (
        <>
          <Rect x={38} y={34} width={24} height={36} rx={4} fill={body} stroke={f.edge} strokeWidth={0.7} />
          {[42, 48, 54].map((ly) => (
            <Line key={ly} x1={40} y1={ly} x2={60} y2={ly} stroke="#000" strokeWidth={0.6} opacity={0.12} />
          ))}
          <Rect x={34} y={66} width={32} height={10} rx={3} fill={body} stroke={f.edge} strokeWidth={0.7} />
          <Ellipse cx={50} cy={76} rx={11} ry={2.6} fill={HOLE} opacity={0.8} />
          {pendant ? (
            <Path d="M34 74 L24 90 L76 90 L66 74 Z" fill={f.face} stroke={f.edge} strokeWidth={0.7} />
          ) : null}
        </>
      );
      return (
        <>
          <Shadow y={94} w={52} />
          {pendant ? (
            <>
              <Line x1={50} y1={2} x2={50} y2={22} stroke={CORD} strokeWidth={2} />
              <Rect
                x={42}
                y={20}
                width={16}
                height={16}
                rx={3}
                fill={body}
                stroke={f.edge}
                strokeWidth={0.7}
              />
            </>
          ) : (
            <>
              <Rect x={22} y={26} width={56} height={10} rx={5} fill={f.edge} />
              <Rect
                x={22}
                y={22}
                width={56}
                height={11}
                rx={5}
                fill={body}
                stroke={f.edge}
                strokeWidth={0.7}
              />
              <Circle cx={29} cy={27.5} r={1.6} fill={HOLE} opacity={0.6} />
              <Circle cx={71} cy={27.5} r={1.6} fill={HOLE} opacity={0.6} />
            </>
          )}
          {s.which === 'angleHolder' ? <G transform="rotate(-32 50 34)">{neck}</G> : neck}
        </>
      );
    }
    case 'rose':
      return (
        <>
          <Shadow y={84} w={74} />
          {s.count ? (
            <Rect
              x={14}
              y={58}
              width={72}
              height={20}
              rx={6}
              fill={f.shade}
              stroke={f.edge}
              strokeWidth={0.7}
            />
          ) : (
            <Ellipse cx={50} cy={70} rx={38} ry={9} fill={f.shade} stroke={f.edge} strokeWidth={0.7} />
          )}
          <Path d="M18 68 C18 34 82 34 82 68 Z" fill="url(#paFace)" stroke={f.edge} strokeWidth={0.7} />
          <Ellipse cx={50} cy={40} rx={9} ry={3} fill={f.shade} />
          <Circle cx={34} cy={58} r={2} fill={HOLE} opacity={0.7} />
          <Circle cx={66} cy={58} r={2} fill={HOLE} opacity={0.7} />
        </>
      );
    case 'plugTop': {
      const pin = s.count ? 4.2 : 3;
      return (
        <>
          <Rect x={50 - pin / 2} y={62} width={pin} height={30} rx={pin / 2} fill={BRASS} />
          <Rect x={33 - pin / 2} y={62} width={pin} height={22} rx={pin / 2} fill={BRASS} />
          <Rect x={67 - pin / 2} y={62} width={pin} height={22} rx={pin / 2} fill={BRASS} />
          <Path
            d="M28 14 L72 14 Q80 14 80 22 L76 60 Q75 66 68 66 L32 66 Q25 66 24 60 L20 22 Q20 14 28 14 Z"
            fill="url(#paFace)"
            stroke={f.edge}
            strokeWidth={0.8}
          />
          {[26, 32, 38].map((ly) => (
            <Line key={ly} x1={30} y1={ly} x2={70} y2={ly} stroke={f.edge} strokeWidth={0.7} opacity={0.6} />
          ))}
          <Circle cx={50} cy={52} r={3} fill={RED} />
        </>
      );
    }
    case 'multiplug':
      return (
        <>
          <Shadow y={88} w={60} />
          <Polygon points="20,32 34,18 82,18 68,32" fill={f.hi} stroke={f.edge} strokeWidth={0.6} />
          <Polygon points="68,32 82,18 82,70 68,84" fill={f.shade} stroke={f.edge} strokeWidth={0.6} />
          <Circle cx={75} cy={44} r={2.2} fill={HOLE} />
          <Circle cx={75} cy={58} r={2.2} fill={HOLE} />
          <Rect x={20} y={32} width={48} height={52} rx={3} fill={f.face} stroke={f.edge} strokeWidth={0.7} />
          <Holes cx={44} cy={58} s={36} pins="three" heavy={false} shutter={false} f={f} />
        </>
      );
    case 'roundPlate':
      return (
        <>
          <Shadow y={90} w={72} />
          <Circle cx={50} cy={50} r={38} fill={f.edge} />
          <Circle cx={50} cy={48} r={38} fill="url(#paFace)" stroke={f.edge} strokeWidth={0.7} />
          <Circle cx={50} cy={48} r={30} fill="none" stroke={f.edge} strokeWidth={0.7} opacity={0.5} />
          <Circle cx={30} cy={48} r={2.2} fill={HOLE} opacity={0.65} />
          <Circle cx={70} cy={48} r={2.2} fill={HOLE} opacity={0.65} />
        </>
      );
    case 'combined': {
      const five = s.count === 5;
      return (
        <>
          <Shadow y={84} w={86} />
          <Body x={6} y={22} w={88} h={56} r={7} f={f} />
          <Rect
            x={10}
            y={26}
            width={80}
            height={48}
            rx={4}
            fill="none"
            stroke="url(#paChrome)"
            strokeWidth={1.4}
          />
          {(five ? [20, 34] : [24]).map((rx) => (
            <G key={rx}>
              <Rect
                x={rx - 5}
                y={34}
                width={10}
                height={32}
                rx={2}
                fill="url(#paFace)"
                stroke={f.edge}
                strokeWidth={0.6}
              />
              <Rect x={rx - 4.6} y={50} width={9.2} height={15.6} rx={2} fill={f.shade} />
              <Rect x={rx - 2.5} y={38} width={5} height={1.8} rx={0.9} fill={RED} />
            </G>
          ))}
          <Holes cx={five ? 68 : 62} cy={51} s={36} pins="three" heavy={false} shutter={false} f={f} />
          {five ? <Led cx={47} cy={50} /> : null}
        </>
      );
    }
    case 'tester':
      return (
        <G transform="rotate(38 50 50)">
          <Rect
            x={46.5}
            y={58}
            width={7}
            height={30}
            rx={1}
            fill="url(#paChrome)"
            stroke="#8E959D"
            strokeWidth={0.5}
          />
          <Path d="M46.5 86 L53.5 86 L52 94 L48 94 Z" fill="#8E959D" />
          <Rect x={39} y={8} width={22} height={54} rx={7} fill={body} opacity={0.92} />
          <Rect
            x={39}
            y={8}
            width={22}
            height={54}
            rx={7}
            fill="none"
            stroke="#000"
            strokeWidth={0.6}
            opacity={0.25}
          />
          <Rect x={43} y={20} width={14} height={18} rx={4} fill="#FFFFFF" opacity={0.45} />
          <Circle cx={50} cy={29} r={3.4} fill="#FF8A3D" />
          <Rect x={58} y={12} width={3} height={30} rx={1.5} fill="url(#paChrome)" />
        </G>
      );
    case 'footLamp': {
      const down = s.count === 1;
      return (
        <>
          <Shadow y={76} w={88} />
          <Body x={6} y={28} w={88} h={42} r={5} f={f} />
          <Rect x={14} y={35} width={72} height={28} rx={3} fill="#3A3633" />
          <Defs>
            <LinearGradient id="paGlow" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#FFF4C7" />
              <Stop offset="1" stopColor="#F6B73C" />
            </LinearGradient>
          </Defs>
          <Rect x={16} y={down ? 44 : 37} width={68} height={down ? 17 : 24} rx={2} fill="url(#paGlow)" />
          {down ? (
            <Rect
              x={14}
              y={35}
              width={72}
              height={9}
              rx={2}
              fill={f.face}
              stroke={f.edge}
              strokeWidth={0.6}
            />
          ) : (
            [43, 49, 55].map((ly) => (
              <Line key={ly} x1={16} y1={ly} x2={84} y2={ly} stroke={f.face} strokeWidth={1.6} />
            ))
          )}
        </>
      );
    }
    case 'doorbell':
      return (
        <>
          <Shadow y={88} w={60} />
          <Body x={22} y={14} w={56} h={70} r={14} f={f} />
          {[-2, -1, 0, 1, 2].flatMap((i) =>
            [-2, -1, 0, 1, 2]
              .filter((j) => i * i + j * j <= 5)
              .map((j) => (
                <Circle key={`${i}${j}`} cx={50 + i * 5.5} cy={42 + j * 5.5} r={1.5} fill={f.mark} />
              )),
          )}
          <Rect x={34} y={68} width={32} height={6} rx={3} fill={body === f.face ? RED : body} />
        </>
      );
    case 'cameraBox':
      return <Box cols={s.count === 5 ? 3 : 2} rows={1.2} surface f={f} />;
    case 'cord':
      return (
        <>
          <Shadow y={92} w={70} />
          <Path
            d="M66 64 C66 92 22 94 22 74 C22 60 40 62 36 76"
            stroke={CORD}
            strokeWidth={3}
            fill="none"
            strokeLinecap="round"
          />
          <Rect
            x={28}
            y={74}
            width={14}
            height={12}
            rx={3}
            fill={f.face}
            stroke={f.edge}
            strokeWidth={0.7}
            transform="rotate(20 35 80)"
          />
          <Body x={40} y={10} w={52} h={52} r={9} f={f} />
          <Holes cx={66} cy={37} s={38} pins="three" heavy={false} shutter={false} f={f} />
        </>
      );
    case 'strip': {
      const n = Math.max(2, s.count);
      const sw = 66 / n;
      return (
        <>
          <Path
            d="M92 52 C99 62 96 80 80 86"
            stroke={CORD}
            strokeWidth={2.6}
            fill="none"
            strokeLinecap="round"
          />
          <Shadow y={66} w={92} />
          <Body x={4} y={36} w={90} h={26} r={9} f={f} />
          <Rect x={9} y={42} width={10} height={14} rx={2.5} fill={s.accent ?? RED} />
          <Rect x={9.6} y={42.6} width={8.8} height={5} rx={2} fill="#FFFFFF" opacity={0.3} />
          {Array.from({ length: n }, (_, i) => (
            <Holes
              key={i}
              cx={24 + sw * (i + 0.5)}
              cy={49.5}
              s={Math.min(sw * 0.95, 20)}
              pins="three"
              heavy={false}
              shutter={false}
              f={f}
            />
          ))}
        </>
      );
    }
    default:
      return (
        <>
          <Shadow y={91} w={42} />
          <Body x={29} y={8} w={42} h={78} r={6} f={f} />
          <Circle cx={50} cy={47} r={5} fill={RED} />
        </>
      );
  }
}
