/**
 * The alarm's sound, made with the Web Audio API: no audio files to ship or load.
 *
 * Browsers only let a page play sound after the person has clicked or typed on it. `unlockAudio`
 * runs on the first click or key press (AlertsProvider listens for it) and creates or resumes the
 * one AudioContext; before that, `playChime` is silent and the pop-up, the flashing tab title and
 * the browser notification still show.
 */

type AudioContextClass = typeof AudioContext;

let ctx: AudioContext | null = null;

function audioClass(): AudioContextClass | undefined {
  const w = window as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
  return w.AudioContext ?? w.webkitAudioContext;
}

/** Creates or resumes the AudioContext. Call it from a click or key press. */
export function unlockAudio(): void {
  const AC = audioClass();
  if (!AC) return;
  try {
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    // No sound on this browser; the other alarm signals still work.
  }
}

/** One soft bell note: a sine with a quick attack and a long fade, plus a quieter octave above. */
function bell(c: AudioContext, at: number, freq: number, volume: number) {
  for (const [mult, level] of [
    [1, 1],
    [2, 0.25],
  ] as const) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * mult, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume * level, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
    osc.connect(gain).connect(c.destination);
    osc.start(at);
    osc.stop(at + 0.6);
  }
}

/**
 * A short alert: a rising three-note chime, played twice. `urgent` (a new claim) plays it three
 * times, a little louder. About 1.5 to 2.3 seconds in all.
 */
export function playChime(urgent = false): void {
  if (!ctx) unlockAudio();
  const c = ctx;
  if (!c || c.state !== 'running') return;
  const notes = [784, 988, 1319]; // G5, B5, E6
  const volume = urgent ? 0.32 : 0.24;
  const rounds = urgent ? 3 : 2;
  const start = c.currentTime + 0.03;
  for (let r = 0; r < rounds; r++) {
    notes.forEach((f, i) => bell(c, start + r * 0.75 + i * 0.14, f, volume));
  }
}
