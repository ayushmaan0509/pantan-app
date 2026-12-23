#!/usr/bin/env node
/**
 * Builds the app's feedback sounds (src/services/feedback.ts) from scratch: no downloads, no
 * recorded audio. Each sound is a few soft bell partials with a quick attack and an exponential
 * decay, mono 44.1 kHz, normalised to a peak of -12 dBFS, then encoded to AAC (.m4a) with ffmpeg.
 *
 *   node scripts/build-sounds.mjs
 *
 * Writes assets/sounds/{success,cash,attention,error,tick}.m4a. Needs `ffmpeg` on PATH; with
 * --wav it keeps the .wav files instead (and skips ffmpeg).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 44100;
const PEAK = 10 ** (-12 / 20); // -12 dBFS
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sounds');
const keepWav = process.argv.includes('--wav');

/**
 * One struck note: partials [ratio, gain] over a base frequency, a raised-cosine attack and an
 * exponential decay with time constant `tau` (seconds). `glide` bends the pitch by that ratio
 * over the note (a falling tone for the error sound).
 */
function note({ freq, start, length, tau, attack = 0.006, partials = [[1, 1]], gain = 1, glide = 1 }) {
  return { freq, start, length, tau, attack, partials, gain, glide };
}

function render(durationSec, notes) {
  const n = Math.round(durationSec * RATE);
  const buf = new Float64Array(n);
  for (const nt of notes) {
    const s0 = Math.round(nt.start * RATE);
    const len = Math.min(Math.round(nt.length * RATE), n - s0);
    const phase = nt.partials.map(() => 0);
    for (let i = 0; i < len; i++) {
      const t = i / RATE;
      const env =
        (t < nt.attack ? 0.5 - 0.5 * Math.cos((Math.PI * t) / nt.attack) : 1) *
        Math.exp(-t / nt.tau) *
        // A short fade at the very end so nothing clicks.
        Math.min(1, (len - i) / (0.01 * RATE));
      const f = nt.freq * (1 + (nt.glide - 1) * (i / len));
      let v = 0;
      nt.partials.forEach(([ratio, g], k) => {
        phase[k] += (2 * Math.PI * f * ratio) / RATE;
        // Higher partials die away faster, like a real bell.
        v += g * Math.sin(phase[k]) * Math.exp((-t * (ratio - 1)) / (nt.tau * 3));
      });
      buf[s0 + i] += nt.gain * env * v;
    }
  }
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  const scale = max > 0 ? PEAK / max : 0;
  return buf.map((v) => v * scale);
}

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const BELL = [
  [1, 1],
  [2, 0.18],
  [3, 0.05],
];
const COIN = [
  [1, 1],
  [2.76, 0.22],
  [5.4, 0.06],
];

const SOUNDS = {
  // Points earned / completed: two notes rising a fourth (E6 → A6), soft bell.
  success: render(0.42, [
    note({ freq: 1318.5, start: 0, length: 0.2, tau: 0.07, partials: BELL, gain: 0.8 }),
    note({ freq: 1760, start: 0.09, length: 0.33, tau: 0.1, partials: BELL }),
  ]),
  // Cash confirmed: a gentle coin "ching", two quick inharmonic strikes.
  cash: render(0.4, [
    note({ freq: 2093, start: 0, length: 0.18, tau: 0.05, partials: COIN, gain: 0.7 }),
    note({ freq: 2637, start: 0.06, length: 0.34, tau: 0.1, partials: COIN }),
  ]),
  // Incoming request / answer: a soft two-tone ping (A5 → D6).
  attention: render(0.4, [
    note({ freq: 880, start: 0, length: 0.2, tau: 0.08, partials: BELL }),
    note({ freq: 1174.7, start: 0.14, length: 0.26, tau: 0.09, partials: BELL }),
  ]),
  // Refused / error: one low, soft tone falling slightly (A3).
  error: render(0.3, [note({ freq: 220, start: 0, length: 0.3, tau: 0.1, attack: 0.01, partials: [[1, 1], [2, 0.3], [3, 0.08]], glide: 0.94 })]),
  // A very short, soft click.
  tick: render(0.08, [note({ freq: 1800, start: 0, length: 0.06, tau: 0.012, attack: 0.002, partials: [[1, 1], [1.5, 0.3]] })]),
};

mkdirSync(OUT, { recursive: true });
for (const [name, samples] of Object.entries(SOUNDS)) {
  const wavPath = join(OUT, `${name}.wav`);
  writeFileSync(wavPath, wav(samples));
  if (keepWav) {
    console.log(`wrote ${wavPath}`);
    continue;
  }
  const m4a = join(OUT, `${name}.m4a`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wavPath, '-c:a', 'aac', '-b:a', '96k', m4a]);
  rmSync(wavPath);
  console.log(`wrote ${m4a}`);
}
