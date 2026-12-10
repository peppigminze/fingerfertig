// Klangdesign für fingerfertig. Jede Person hat eine eigene Tonhöhe,
// damit man auch ohne Hinsehen hört, wer gedrückt hat.

const PLAYER_NOTES = [523.25, 659.25, 783.99, 987.77]; // C5, E5, G5, H5

export function createSfx(audio) {
  return {
    join(p) {
      audio.tone({ freq: PLAYER_NOTES[p] / 2, type: 'triangle', dur: 0.12, vol: 0.14 });
      audio.tone({ freq: PLAYER_NOTES[p], type: 'triangle', dur: 0.16, vol: 0.12, delay: 0.07 });
    },
    leave() {
      audio.tone({ freq: 300, type: 'triangle', dur: 0.12, vol: 0.1, slide: 0.6 });
    },
    hit(p) {
      audio.tone({ freq: PLAYER_NOTES[p % 4], type: 'square', dur: 0.07, vol: 0.06, filter: 2400 });
    },
    tap(p) {
      audio.tone({ freq: PLAYER_NOTES[p % 4] * 0.75, type: 'triangle', dur: 0.05, vol: 0.06 });
    },
    countdown(n) {
      if (n > 0) audio.tone({ freq: 660, type: 'sine', dur: 0.12, vol: 0.16 });
      else audio.tone({ freq: 990, type: 'sine', dur: 0.32, vol: 0.18 });
    },
    go() {
      audio.tone({ freq: 1318.5, type: 'triangle', dur: 0.22, vol: 0.18 });
      audio.tone({ freq: 1975.5, type: 'sine', dur: 0.3, vol: 0.1, delay: 0.02 });
    },
    buzz() {
      audio.tone({ freq: 110, type: 'sawtooth', dur: 0.28, vol: 0.12, filter: 900 });
      audio.tone({ freq: 116, type: 'sawtooth', dur: 0.28, vol: 0.1, filter: 900 });
    },
    tick() {
      audio.noise({ dur: 0.03, vol: 0.12, type: 'highpass', freq: 3800 });
    },
    pump(p, k) {
      audio.noise({ dur: 0.06, vol: 0.09, type: 'bandpass', freq: 500 + k * 900, q: 2 });
    },
    launch() {
      audio.noise({ dur: 0.9, vol: 0.18, type: 'lowpass', freq: 300, sweep: 9 });
      audio.tone({ freq: 220, type: 'sawtooth', dur: 0.7, vol: 0.06, slide: 3, filter: 1500 });
    },
    squeak(n) {
      audio.tone({ freq: 300 + n * 28, type: 'sine', dur: 0.08, vol: 0.08, slide: 1.15 });
    },
    pop() {
      audio.noise({ dur: 0.22, vol: 0.32, type: 'lowpass', freq: 2600, sweep: 0.2 });
      audio.tone({ freq: 160, type: 'sine', dur: 0.12, vol: 0.18, slide: 0.4 });
    },
    thunk(p) {
      audio.tone({ freq: PLAYER_NOTES[p % 4] / 2, type: 'triangle', dur: 0.12, vol: 0.16, slide: 0.7 });
    },
    snap(p) {
      audio.tone({ freq: PLAYER_NOTES[p % 4], type: 'triangle', dur: 0.1, vol: 0.14 });
      audio.tone({ freq: PLAYER_NOTES[p % 4] * 1.5, type: 'triangle', dur: 0.16, vol: 0.12, delay: 0.06 });
    },
    whoosh() {
      audio.noise({ dur: 0.25, vol: 0.12, type: 'bandpass', freq: 600, q: 1.2, sweep: 4 });
    },
    boom() {
      audio.noise({ dur: 1.1, vol: 0.45, type: 'lowpass', freq: 1800, sweep: 0.08 });
      audio.tone({ freq: 70, type: 'sine', dur: 0.9, vol: 0.35, slide: 0.45 });
    },
    point() {
      audio.tone({ freq: 880, type: 'sine', dur: 0.08, vol: 0.08 });
    },
    record() {
      [0, 4, 7, 12].forEach((n, i) => audio.tone({ freq: 659.25 * Math.pow(2, n / 12), type: 'triangle', dur: 0.2, vol: 0.1, delay: i * 0.07 }));
    },
    fanfare() {
      const seq = [0, 4, 7, 12, 7, 12, 16];
      seq.forEach((n, i) => audio.tone({ freq: 392 * Math.pow(2, n / 12), type: 'triangle', dur: i === seq.length - 1 ? 0.7 : 0.16, vol: 0.13, delay: i * 0.12 }));
      audio.noise({ dur: 1.2, vol: 0.05, type: 'highpass', freq: 5000, delay: 0.7 });
    },
    click() {
      audio.tone({ freq: 880, type: 'sine', dur: 0.05, vol: 0.06 });
    },
  };
}
