// Die acht Mini-Duelle. Jedes Spiel ist ein Objekt mit:
//   setup(ctx)              → Zustand (ctx: { n, players, rng, now, sfx })
//   press(s, p, t, ctx)     Spieler p drückt zum Zeitpunkt t (performance.now-Zeitbasis)
//   update(s, now, ctx)     → true, sobald das Spiel vorbei ist
//   draw(s, G)              zeichnet auf die Bühne (G: Canvas-Kontext, Masse, Bahnen, Zeit)
//   result(s, ctx)          → { ranking: [[p,…],…], lines: {p: Text}, headline, records: [{key, value, p}] }
// s.pad[p] = { text, tone, progress } steuert die Rückmeldung auf den Spielerfeldern.

// Farbpalette „Arcade-Party“ (entspricht css/base.css und den Spielerfarben --p0…--p3 in css/style.css)
export const COLORS = {
  green: '#3ee07a', // Signalgrün – nur für „Grün!“ und die Zielmitte
  yellow: '#ffd23f',
  pink: '#ff4d8d',
  sky: '#38b6ff',
  orange: '#ff8c42',
  lime: '#7ddb4e',
  danger: '#ff4040',
  ink: '#fff6ec',
  muted: '#c3b3e2',
  faint: '#8574a8',
  void: '#140a2a',
};
/** Spielerfarben 1–4 (Wassermelone, Himmel, Mango, Limette) */
export const PLAYER_COLORS = ['#ff5e9c', '#38b6ff', '#ffb020', '#7ddb4e'];
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

// ------------------------------------------------------------------
// Zeichenhelfer
// ------------------------------------------------------------------
function txt(c, s, x, y, size, color = COLORS.ink, weight = 700, align = 'center', font = 'display') {
  c.font = `${weight} ${size}px ${font === 'mono' ? "'JetBrains Mono Variable', ui-monospace, monospace" : "'Fredoka Variable', Fredoka, 'Sora Variable', system-ui, sans-serif"}`;
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(s, x, y);
}
function disc(c, x, y, r, color) {
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, TAU);
  c.fillStyle = color;
  c.fill();
}
function ring(c, x, y, r, color, lw = 2) {
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, TAU);
  c.strokeStyle = color;
  c.lineWidth = lw;
  c.stroke();
}
function rgba(hex, a) {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
}
/** Symbole für Schnapp! und Zählen */
function shape(c, kind, x, y, r, color) {
  c.fillStyle = color;
  c.beginPath();
  if (kind === 0) c.arc(x, y, r, 0, TAU);
  else if (kind === 1) {
    c.moveTo(x, y - r);
    c.lineTo(x + r * 0.95, y + r * 0.8);
    c.lineTo(x - r * 0.95, y + r * 0.8);
  } else if (kind === 2) c.rect(x - r * 0.82, y - r * 0.82, r * 1.64, r * 1.64);
  else if (kind === 3) {
    c.moveTo(x, y - r);
    c.lineTo(x + r * 0.8, y);
    c.lineTo(x, y + r);
    c.lineTo(x - r * 0.8, y);
  } else if (kind === 4) {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
  } else if (kind === 5) {
    // Minzblatt: zwei Bögen + Mittelrippe
    c.moveTo(x - r, y + r * 0.2);
    c.quadraticCurveTo(x - r * 0.2, y - r * 1.2, x + r, y - r * 0.2);
    c.quadraticCurveTo(x + r * 0.2, y + r * 1.2, x - r, y + r * 0.2);
  }
  c.closePath();
  c.fill();
  if (kind === 5) {
    c.strokeStyle = 'rgba(5,7,10,0.55)';
    c.lineWidth = Math.max(1, r * 0.12);
    c.beginPath();
    c.moveTo(x - r * 0.75, y + r * 0.15);
    c.lineTo(x + r * 0.75, y - r * 0.15);
    c.stroke();
  }
}

/** Rangliste aus Werten bilden (gleiche Werte = gleicher Platz). better(a,b) < 0 → a ist besser */
export function rankBy(entries, better) {
  const sorted = entries.slice().sort((a, b) => better(a.v, b.v));
  const groups = [];
  for (const e of sorted) {
    const last = groups[groups.length - 1];
    if (last && better(last.v, e.v) === 0) last.ps.push(e.p);
    else groups.push({ v: e.v, ps: [e.p] });
  }
  return groups.map((g) => g.ps);
}

/** Punkte aus der Rangliste: Platz 1 bekommt (Spieler − 1), danach absteigend; Unplatzierte 0 */
export function pointsFromRanking(ranking, n) {
  const pts = Array(n).fill(0);
  let place = 1;
  for (const group of ranking) {
    for (const p of group) pts[p] = Math.max(0, n - place);
    place += group.length;
  }
  return pts;
}

const fmtMs = (ms) => `${Math.round(ms)} ms`;
const fmtS = (ms) => `${(ms / 1000).toFixed(2).replace('.', ',')} s`;

// ------------------------------------------------------------------
// 1 · Grün! – Reaktion
// ------------------------------------------------------------------
const gruen = {
  id: 'gruen',
  name: 'Grün!',
  glyph: 0,
  quietStart: true, // kein „Los“-Ton: der Startton würde mit dem Grün-Signal verwechselt
  rule: 'Drück, sobald der Kreis grün wird. Wer zu früh drückt, fliegt raus.',
  record: { key: 'reaction', label: 'Schnellste Reaktion', better: 'low', fmt: fmtMs },
  setup({ n, rng, now }) {
    const planned = now + 1800 + rng() * 3400;
    let decoy = null;
    if (rng() < 0.5) {
      const at = now + 800 + rng() * Math.max(300, planned - now - 1500);
      decoy = { at, until: at + 450, color: rng() < 0.5 ? COLORS.yellow : COLORS.pink };
    }
    return { planned, greenAt: 0, decoy, out: Array(n).fill(false), time: Array(n).fill(null), pad: Array(n).fill(null) };
  },
  press(s, p, t, { sfx }) {
    if (s.out[p] || s.time[p] != null) return;
    if (!s.greenAt || t < s.greenAt) {
      s.out[p] = true;
      s.pad[p] = { text: 'Fehlstart', tone: 'bad' };
      sfx.buzz();
      return;
    }
    s.time[p] = t - s.greenAt;
    s.pad[p] = { text: fmtMs(s.time[p]), tone: 'ok' };
    sfx.hit(p);
  },
  update(s, now, { sfx }) {
    if (s.out.every(Boolean)) return true;
    if (!s.greenAt && now >= s.planned) {
      s.greenAt = now; // erster Frame, in dem Grün wirklich sichtbar wird
      sfx.go();
    }
    if (s.greenAt) {
      const waiting = s.out.some((o, i) => !o && s.time[i] == null);
      if (!waiting || now - s.greenAt > 2600) return true;
    }
    return false;
  },
  draw(s, G) {
    const { c, w, h, t } = G;
    const r = Math.min(w, h) * 0.3;
    const x = w / 2;
    const y = h / 2;
    const decoyOn = s.decoy && !s.greenAt && t >= s.decoy.at && t < s.decoy.until;
    if (s.greenAt) {
      const k = easeOut((t - s.greenAt) / 180);
      c.save();
      c.shadowColor = COLORS.green;
      c.shadowBlur = 60 * k;
      disc(c, x, y, r * (0.9 + 0.1 * k), COLORS.green);
      c.restore();
      txt(c, 'JETZT!', x, y, r * 0.38, '#04210f', 700);
    } else if (decoyOn) {
      disc(c, x, y, r, s.decoy.color);
    } else {
      const breathe = 0.5 + 0.5 * Math.sin(t / 380);
      disc(c, x, y, r, 'rgba(255,255,255,0.03)');
      ring(c, x, y, r, rgba(COLORS.muted, 0.22 + breathe * 0.22), 3);
      txt(c, 'Warte …', x, y, r * 0.22, rgba(COLORS.ink, 0.5 + breathe * 0.3), 600);
    }
  },
  result(s) {
    const entries = s.time.map((v, p) => ({ p, v })).filter((e) => e.v != null);
    const ranking = rankBy(entries, (a, b) => a - b);
    const lines = {};
    s.time.forEach((v, p) => (lines[p] = s.out[p] ? 'Fehlstart' : v == null ? 'zu spät' : fmtMs(v)));
    const best = entries.length ? Math.min(...entries.map((e) => e.v)) : null;
    const records = best != null && best >= 80 ? [{ key: 'reaction', value: best, p: ranking[0][0] }] : [];
    const headline = entries.length ? 'Wer hat die schnellsten Finger?' : 'Alle zu früh – keine Punkte!';
    return { ranking, lines, headline, records };
  },
};

// ------------------------------------------------------------------
// 2 · Zeitgefühl – genau nach X Sekunden drücken
// ------------------------------------------------------------------
const zeit = {
  id: 'zeit',
  name: 'Zeitgefühl',
  glyph: 1,
  rule: 'Die Uhr verschwindet nach 1,5 Sekunden. Drück genau, wenn die Zielzeit erreicht ist.',
  record: { key: 'timing', label: 'Genauestes Zeitgefühl', better: 'low', fmt: (v) => `± ${Math.round(v)} ms` },
  setup({ n, rng, now }) {
    const target = [3, 4, 5, 6, 7][Math.floor(rng() * 5)] * 1000;
    return { t0: now, target, at: Array(n).fill(null), pad: Array(n).fill(null), lastSec: -1 };
  },
  ruleFor(s) {
    return `Drück genau nach ${s.target / 1000} Sekunden. Die Uhr verschwindet nach 1,5 Sekunden.`;
  },
  press(s, p, t, { sfx }) {
    if (s.at[p] != null) return;
    s.at[p] = t - s.t0;
    s.pad[p] = { text: 'gedrückt', tone: 'neutral' };
    sfx.hit(p);
  },
  update(s, now, { sfx }) {
    const el = now - s.t0;
    const sec = Math.floor(el / 1000);
    if (el < 1500 && sec !== s.lastSec) {
      s.lastSec = sec;
      sfx.tick();
    }
    return s.at.every((v) => v != null) || el > s.target + 4000;
  },
  draw(s, G) {
    const { c, w, h, t } = G;
    const el = t - s.t0;
    const x = w / 2;
    const y = h / 2;
    const size = Math.min(w * 0.22, h * 0.36);
    txt(c, `Ziel: ${s.target / 1000} s`, x, y - size * 0.95, size * 0.28, COLORS.muted, 600, 'center', 'mono');
    const vis = clamp(1 - (el - 1500) / 350, 0, 1);
    if (vis > 0) txt(c, (el / 1000).toFixed(2).replace('.', ','), x, y, size, rgba(COLORS.ink, vis), 700, 'center', 'mono');
    if (vis < 1) {
      // Uhr ist weg: ruhiger Puls statt Zahlen
      const pulse = 0.5 + 0.5 * Math.sin(el / 260);
      ring(c, x, y, size * 0.55 + pulse * 6, rgba(COLORS.sky, (1 - vis) * (0.25 + pulse * 0.3)), 3);
      txt(c, '?', x, y, size * 0.6, rgba(COLORS.sky, (1 - vis) * 0.8), 700);
    }
  },
  result(s) {
    const entries = s.at.map((v, p) => ({ p, v: v == null ? null : Math.abs(v - s.target) })).filter((e) => e.v != null);
    const ranking = rankBy(entries, (a, b) => a - b);
    const lines = {};
    s.at.forEach((v, p) => {
      if (v == null) lines[p] = 'nicht gedrückt';
      else {
        const d = v - s.target;
        lines[p] = `${fmtS(v)} (${d >= 0 ? '+' : '−'}${fmtS(Math.abs(d)).replace(' s', '')})`;
      }
    });
    const best = entries.length ? Math.min(...entries.map((e) => e.v)) : null;
    return { ranking, lines, headline: `Ziel waren ${s.target / 1000},00 Sekunden`, records: best != null ? [{ key: 'timing', value: best, p: ranking[0][0] }] : [] };
  },
};

// ------------------------------------------------------------------
// 3 · Raketenstart – so schnell wie möglich hämmern
// ------------------------------------------------------------------
const GOAL = 30;
const rakete = {
  id: 'rakete',
  name: 'Raketenstart',
  glyph: 2,
  usesLanes: true,
  rule: `Hämmere auf deinen Knopf! ${GOAL} Stösse Treibstoff, dann hebt deine Rakete ab.`,
  record: { key: 'mash', label: `Schnellster Start (${GOAL} Stösse)`, better: 'low', fmt: fmtS },
  setup({ n, now }) {
    return { t0: now, fuel: Array(n).fill(0), done: Array(n).fill(null), pad: Array(n).fill(null), parts: [] };
  },
  press(s, p, t, { sfx }) {
    if (s.done[p] != null) return;
    s.fuel[p]++;
    s.pad[p] = { text: `${s.fuel[p]} / ${GOAL}`, tone: 'neutral', progress: s.fuel[p] / GOAL };
    s.parts.push({ p, born: t, x: Math.random() - 0.5, vy: 0.4 + Math.random() * 0.4 });
    if (s.fuel[p] >= GOAL) {
      s.done[p] = t - s.t0;
      s.pad[p] = { text: `Start! ${fmtS(s.done[p])}`, tone: 'ok', progress: 1 };
      sfx.launch();
    } else sfx.pump(p, s.fuel[p] / GOAL);
  },
  update(s, now) {
    s.parts = s.parts.filter((q) => now - q.born < 600);
    return s.done.every((d) => d != null) || now - s.t0 > 12000;
  },
  draw(s, G) {
    const { c, h, t, lanes } = G;
    const top = h * 0.12;
    const bottom = h * 0.88;
    // Ziellinie
    c.setLineDash([6, 8]);
    c.strokeStyle = rgba(COLORS.yellow, 0.4);
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(lanes[0].x, top);
    c.lineTo(lanes[lanes.length - 1].x + lanes[lanes.length - 1].w, top);
    c.stroke();
    c.setLineDash([]);
    txt(c, 'ORBIT', lanes[0].x + 8, top - 12, 11, rgba(COLORS.yellow, 0.7), 600, 'left', 'mono');
    lanes.forEach((ln, p) => {
      const cx = ln.x + ln.w / 2;
      let k = s.fuel[p] / GOAL;
      if (s.done[p] != null) k = 1 + easeOut((t - s.t0 - s.done[p]) / 900) * 0.6; // fliegt davon
      const y = bottom - (bottom - top) * k;
      const size = clamp(ln.w * 0.16, 12, 28);
      // Abgasstrahl
      for (const q of s.parts) {
        if (q.p !== p) continue;
        const a = (t - q.born) / 600;
        disc(c, cx + q.x * size, y + size * 1.3 + a * 60 * q.vy, size * 0.35 * (1 - a), rgba(q.x > 0 ? COLORS.yellow : COLORS.orange, 0.75 * (1 - a)));
      }
      // Rakete
      c.save();
      c.translate(cx, y);
      c.fillStyle = ln.color;
      c.beginPath();
      c.moveTo(0, -size * 1.4);
      c.quadraticCurveTo(size * 0.75, -size * 0.6, size * 0.55, size * 0.9);
      c.lineTo(-size * 0.55, size * 0.9);
      c.quadraticCurveTo(-size * 0.75, -size * 0.6, 0, -size * 1.4);
      c.fill();
      c.fillRect(-size * 0.9, size * 0.3, size * 0.4, size * 0.7);
      c.fillRect(size * 0.5, size * 0.3, size * 0.4, size * 0.7);
      disc(c, 0, -size * 0.35, size * 0.26, COLORS.void);
      c.restore();
      // Füllstand
      c.fillStyle = 'rgba(255,255,255,0.05)';
      c.fillRect(ln.x + 6, top, 4, bottom - top);
      c.fillStyle = ln.color;
      const fh = (bottom - top) * Math.min(1, s.fuel[p] / GOAL);
      c.fillRect(ln.x + 6, bottom - fh, 4, fh);
    });
  },
  result(s) {
    const fin = s.done.map((v, p) => ({ p, v })).filter((e) => e.v != null);
    const rest = s.fuel.map((v, p) => ({ p, v })).filter((e) => s.done[e.p] == null && e.v > 0);
    const ranking = [...rankBy(fin, (a, b) => a - b), ...rankBy(rest, (a, b) => b - a)];
    const lines = {};
    s.fuel.forEach((f, p) => (lines[p] = s.done[p] != null ? `im Orbit nach ${fmtS(s.done[p])}` : `${f} / ${GOAL} Stösse`));
    const best = fin.length ? Math.min(...fin.map((e) => e.v)) : null;
    return { ranking, lines, headline: fin.length ? 'Countdown erfolgreich!' : 'Keine Rakete hat es geschafft', records: best != null ? [{ key: 'mash', value: best, p: ranking[0][0] }] : [] };
  },
};

// ------------------------------------------------------------------
// 4 · Ballon – aufpumpen, aber nicht platzen lassen
// ------------------------------------------------------------------
const ballon = {
  id: 'ballon',
  name: 'Ballon',
  glyph: 3,
  usesLanes: true,
  rule: 'Pump deinen Ballon auf: Der grösste gewinnt. Aber jeder Ballon platzt irgendwann – nur weiss niemand, wann.',
  record: { key: 'balloon', label: 'Grösster Ballon', better: 'high', fmt: (v) => `${v} Pumpstösse` },
  setup({ n, rng, now }) {
    return { t0: now, dur: 10000, pumps: Array(n).fill(0), limit: Array.from({ length: n }, () => 11 + Math.floor(rng() * 20)), popped: Array(n).fill(null), pad: Array(n).fill(null) };
  },
  press(s, p, t, { sfx }) {
    if (s.popped[p] != null) return;
    s.pumps[p]++;
    if (s.pumps[p] > s.limit[p]) {
      s.popped[p] = t;
      s.pad[p] = { text: 'Geplatzt!', tone: 'bad' };
      sfx.pop();
    } else {
      s.pad[p] = { text: `${s.pumps[p]}`, tone: 'neutral' };
      sfx.squeak(s.pumps[p]);
    }
  },
  update(s, now) {
    return now - s.t0 > s.dur || s.popped.every((v) => v != null);
  },
  draw(s, G) {
    const { c, w, h, t, lanes } = G;
    // Zeitbalken
    const k = clamp((t - s.t0) / s.dur, 0, 1);
    c.fillStyle = 'rgba(255,255,255,0.06)';
    c.fillRect(w * 0.1, 14, w * 0.8, 6);
    c.fillStyle = k > 0.75 ? COLORS.danger : COLORS.yellow;
    c.fillRect(w * 0.1, 14, w * 0.8 * (1 - k), 6);
    lanes.forEach((ln, p) => {
      const cx = ln.x + ln.w / 2;
      const base = h * 0.86;
      const maxR = Math.min(ln.w * 0.45, h * 0.34);
      const r = maxR * (0.18 + 0.82 * Math.sqrt(Math.min(1, s.pumps[p] / 30)));
      const cy = base - r - 26;
      if (s.popped[p] != null) {
        // Fetzen
        const a = clamp((t - s.popped[p]) / 700, 0, 1);
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * TAU;
          disc(c, cx + Math.cos(ang) * r * (0.6 + a), cy + Math.sin(ang) * r * (0.6 + a) + a * 30, 4 * (1 - a) + 1, rgba(ln.color, 1 - a * 0.7));
        }
        txt(c, 'PENG', cx, cy, clamp(ln.w * 0.12, 14, 26), rgba(COLORS.danger, 1 - a * 0.5), 800);
      } else {
        const wob = Math.sin(t / 90 + p) * Math.min(4, s.pumps[p] / 7);
        c.save();
        c.translate(cx, cy);
        c.scale(1 + wob * 0.01, 1 - wob * 0.01);
        const g = c.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.25, ln.color);
        g.addColorStop(1, rgba(ln.color, 0.65));
        c.fillStyle = g;
        c.beginPath();
        c.ellipse(0, 0, r * 0.9, r, 0, 0, TAU);
        c.fill();
        c.restore();
        c.strokeStyle = rgba(COLORS.ink, 0.3);
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(cx, cy + r);
        c.quadraticCurveTo(cx + 8, base - 12, cx, base);
        c.stroke();
      }
    });
  },
  result(s) {
    const alive = s.pumps.map((v, p) => ({ p, v })).filter((e) => s.popped[e.p] == null && e.v > 0);
    const ranking = rankBy(alive, (a, b) => b - a);
    const lines = {};
    s.pumps.forEach((v, p) => (lines[p] = s.popped[p] != null ? `geplatzt nach ${v - 1}` : `${v} Pumpstösse`));
    const best = alive.length ? Math.max(...alive.map((e) => e.v)) : null;
    return { ranking, lines, headline: alive.length ? 'Wer hat sich am meisten getraut?' : 'Alle Ballone geplatzt!', records: best != null ? [{ key: 'balloon', value: best, p: ranking[0][0] }] : [] };
  },
};

// ------------------------------------------------------------------
// 5 · Zielscheibe – den Zeiger in der Mitte stoppen
// ------------------------------------------------------------------
const ziel = {
  id: 'ziel',
  name: 'Zielscheibe',
  glyph: 4,
  rule: 'Der Zeiger pendelt immer schneller. Jede Person hat einen Versuch: Stopp ihn so nah an der Mitte wie möglich.',
  record: { key: 'aim', label: 'Genauester Treffer', better: 'high', fmt: (v) => `${v.toFixed(1).replace('.', ',')} %` },
  setup({ n, rng, now }) {
    return { t0: now, phase0: rng() * TAU, shot: Array(n).fill(null), pad: Array(n).fill(null) };
  },
  pos(s, t) {
    const el = (t - s.t0) / 1000;
    // Winkelgeschwindigkeit steigt: Phase = ∫(2 + 1.1·t) dt
    const ph = s.phase0 + 2 * el + 0.55 * el * el;
    return 0.5 + 0.5 * Math.sin(ph);
  },
  press(s, p, t, { sfx }) {
    if (s.shot[p] != null) return;
    const x = this.pos(s, t);
    s.shot[p] = x;
    const acc = Math.max(0, 100 - Math.abs(x - 0.5) * 200);
    s.pad[p] = { text: `${acc.toFixed(1).replace('.', ',')} %`, tone: acc > 90 ? 'ok' : 'neutral' };
    sfx.thunk(p);
  },
  update(s, now) {
    return s.shot.every((v) => v != null) || now - s.t0 > 7500;
  },
  draw(s, G) {
    const { c, w, h, t, players } = G;
    const bx = w * 0.08;
    const bw = w * 0.84;
    const by = h * 0.5;
    // Skala
    const g = c.createLinearGradient(bx, 0, bx + bw, 0);
    g.addColorStop(0, rgba(COLORS.danger, 0.3));
    g.addColorStop(0.42, rgba(COLORS.yellow, 0.3));
    g.addColorStop(0.5, rgba(COLORS.green, 0.65));
    g.addColorStop(0.58, rgba(COLORS.yellow, 0.3));
    g.addColorStop(1, rgba(COLORS.danger, 0.3));
    c.fillStyle = g;
    c.fillRect(bx, by - 14, bw, 28);
    c.fillStyle = COLORS.green;
    c.fillRect(bx + bw * 0.485, by - 22, bw * 0.03, 44);
    for (let i = 0; i <= 20; i++) {
      c.fillStyle = 'rgba(255,255,255,0.18)';
      c.fillRect(bx + (bw * i) / 20 - 0.5, by + 18, 1, i % 5 ? 6 : 12);
    }
    // Treffer der Spieler
    s.shot.forEach((x, p) => {
      if (x == null) return;
      const px = bx + bw * x;
      c.fillStyle = players[p].color;
      c.beginPath();
      c.moveTo(px, by - 16);
      c.lineTo(px - 9, by - 34 - p * 14);
      c.lineTo(px + 9, by - 34 - p * 14);
      c.closePath();
      c.fill();
      c.fillRect(px - 1.5, by - 16, 3, 32);
      txt(c, String(p + 1), px, by - 42 - p * 14, 12, players[p].color, 700, 'center', 'mono');
    });
    // Zeiger
    if (!s.shot.every((v) => v != null)) {
      const px = bx + bw * this.pos(s, t);
      c.save();
      c.shadowColor = COLORS.ink;
      c.shadowBlur = 12;
      c.fillStyle = COLORS.ink;
      c.fillRect(px - 2, by - 30, 4, 60);
      c.restore();
    }
  },
  result(s) {
    const entries = s.shot.map((x, p) => ({ p, v: x == null ? null : Math.abs(x - 0.5) })).filter((e) => e.v != null);
    const ranking = rankBy(entries, (a, b) => a - b);
    const lines = {};
    s.shot.forEach((x, p) => (lines[p] = x == null ? 'kein Schuss' : `${Math.max(0, 100 - Math.abs(x - 0.5) * 200).toFixed(1).replace('.', ',')} % Treffer`));
    const best = entries.length ? Math.max(0, 100 - Math.min(...entries.map((e) => e.v)) * 200) : null;
    return { ranking, lines, headline: 'Volltreffer gesucht', records: best != null ? [{ key: 'aim', value: best, p: ranking[0][0] }] : [] };
  },
};

// ------------------------------------------------------------------
// 6 · Schnapp! – drücken, wenn zwei gleiche Symbole hintereinander kommen
// ------------------------------------------------------------------
const SYM_COLORS = [COLORS.pink, COLORS.sky, COLORS.yellow, COLORS.lime];
const schnapp = {
  id: 'schnapp',
  name: 'Schnapp!',
  glyph: 5,
  rule: 'Drück, wenn das Symbol genau gleich ist wie das vorherige (Form UND Farbe). Falsch gedrückt kostet einen Punkt.',
  record: { key: 'snap', label: 'Schnellster Schnapp', better: 'low', fmt: fmtMs },
  setup({ n, rng, now }) {
    const seq = [];
    let matches = 0;
    let prev = { k: Math.floor(rng() * 5), c: Math.floor(rng() * 4) };
    seq.push(prev);
    while (seq.length < 26 && matches < 5) {
      let next;
      const r = rng();
      if (r < 0.27 && seq.length > 1) {
        next = { ...prev };
        matches++;
      } else if (r < 0.55) {
        // Beinahe gleich: gleiche Form oder gleiche Farbe
        next = rng() < 0.5 ? { k: prev.k, c: (prev.c + 1 + Math.floor(rng() * 3)) % 4 } : { k: (prev.k + 1 + Math.floor(rng() * 4)) % 5, c: prev.c };
      } else {
        do next = { k: Math.floor(rng() * 5), c: Math.floor(rng() * 4) };
        while (next.k === prev.k && next.c === prev.c);
      }
      seq.push(next);
      prev = next;
    }
    return { t0: now, seq, idx: 0, shownAt: 0, step: 950, claimed: false, score: Array(n).fill(0), lock: Array(n).fill(0), fastest: null, fastestP: null, pad: Array(n).fill(null) };
  },
  isMatch(s) {
    const a = s.seq[s.idx];
    const b = s.seq[s.idx - 1];
    return !!b && a.k === b.k && a.c === b.c;
  },
  press(s, p, t, { sfx }) {
    if (!s.shownAt || t < s.lock[p]) return;
    if (this.isMatch(s)) {
      if (s.claimed) return; // schon vergeben → kein Abzug
      s.claimed = true;
      s.score[p]++;
      const rt = t - s.shownAt;
      if (s.fastest == null || rt < s.fastest) {
        s.fastest = rt;
        s.fastestP = p;
      }
      s.pad[p] = { text: `Schnapp! ${s.score[p]}`, tone: 'ok' };
      sfx.snap(p);
    } else {
      s.score[p]--;
      s.lock[p] = t + 1200;
      s.pad[p] = { text: `daneben · ${s.score[p]}`, tone: 'bad' };
      sfx.buzz();
    }
  },
  update(s, now, { sfx }) {
    if (!s.shownAt) {
      s.shownAt = now;
      sfx.tick();
    }
    if (now - s.shownAt >= s.step) {
      if (s.idx >= s.seq.length - 1) return true;
      s.idx++;
      s.shownAt = now;
      s.claimed = false;
      s.step = Math.max(620, s.step - 22);
      sfx.tick();
    }
    return false;
  },
  draw(s, G) {
    const { c, w, h, t } = G;
    const r = Math.min(w, h) * 0.2;
    const cur = s.seq[s.idx];
    const prev = s.seq[s.idx - 1];
    const k = easeOut((t - s.shownAt) / 160);
    if (prev) {
      txt(c, 'vorher', w * 0.2, h * 0.5 + r * 0.75, 12, COLORS.faint, 600, 'center', 'mono');
      shape(c, prev.k, w * 0.2, h * 0.5, r * 0.42, rgba(SYM_COLORS[prev.c], 0.35));
    }
    c.save();
    c.shadowColor = SYM_COLORS[cur.c];
    c.shadowBlur = 30;
    shape(c, cur.k, w * 0.55, h * 0.5, r * (0.7 + 0.3 * k), SYM_COLORS[cur.c]);
    c.restore();
    if (s.claimed) txt(c, 'SCHNAPP!', w * 0.55, h * 0.5 + r * 1.35, Math.max(16, r * 0.28), COLORS.yellow, 700);
    // Fortschritt
    const total = s.seq.length;
    c.fillStyle = 'rgba(255,255,255,0.08)';
    c.fillRect(w * 0.2, h * 0.9, w * 0.6, 3);
    c.fillStyle = COLORS.sky;
    c.fillRect(w * 0.2, h * 0.9, w * 0.6 * ((s.idx + 1) / total), 3);
  },
  result(s) {
    const entries = s.score.map((v, p) => ({ p, v })).filter((e) => e.v > 0);
    const ranking = rankBy(entries, (a, b) => b - a);
    const lines = {};
    s.score.forEach((v, p) => (lines[p] = `${v} ${Math.abs(v) === 1 ? 'Punkt' : 'Punkte'}`));
    return { ranking, lines, headline: 'Augen auf, Finger bereit', records: s.fastest != null ? [{ key: 'snap', value: s.fastest, p: s.fastestP }] : [] };
  },
};

// ------------------------------------------------------------------
// 7 · Zählen – nur die gesuchten Dinge zählen
// ------------------------------------------------------------------
const TARGETS = [
  { k: 5, name: 'Minzblätter', color: COLORS.lime },
  { k: 4, name: 'Sterne', color: COLORS.yellow },
  { k: 0, name: 'Kreise', color: COLORS.sky },
  { k: 3, name: 'Rauten', color: COLORS.pink },
];
const zaehlen = {
  id: 'zaehlen',
  name: 'Zählen',
  glyph: 6,
  silentPress: true, // kein Aufblitzen und kein Ton: sonst zählen die anderen mit
  rule: 'Gleich fliegen Dinge vorbei. Drück für jedes gesuchte Ding einmal. Wer am genauesten zählt, gewinnt.',
  record: { key: 'count', label: 'Volltreffer beim Zählen (gesamt)', better: 'sum', fmt: (v) => `${v}×` },
  setup({ n, rng, now }) {
    const ti = Math.floor(rng() * TARGETS.length);
    const target = TARGETS[ti];
    const count = 6 + Math.floor(rng() * 8);
    const others = 7 + Math.floor(rng() * 9);
    const objs = [];
    const dur = 7000;
    for (let i = 0; i < count + others; i++) {
      const isT = i < count;
      // Ablenkung: andere Form oder gleiche Form in anderer Farbe
      let kind = target.k;
      let color = target.color;
      if (!isT) {
        const o = TARGETS[(ti + 1 + Math.floor(rng() * 3)) % 4];
        kind = o.k;
        color = rng() < 0.3 ? target.color : o.color;
        if (kind === target.k && color === target.color) color = o.color;
      }
      objs.push({ isT, kind, color, start: 400 + rng() * dur, speed: 0.3 + rng() * 0.25, y: 0.15 + rng() * 0.7, dir: rng() < 0.5 ? 1 : -1, size: 0.8 + rng() * 0.5, spin: rng() * TAU });
    }
    // Ende: wenn das letzte Objekt den Bildschirm verlassen hat
    const last = Math.max(...objs.map((o) => o.start + (1000 / o.speed) * 1.05));
    return { t0: now, target, count, objs, end: last, presses: Array(n).fill(0), pad: Array(n).fill(null) };
  },
  ruleFor(s) {
    return `Zähle die ${s.target.name}! Drück für jedes einmal. Alles andere ignorieren.`;
  },
  press(s, p, t) {
    if (t - s.t0 > s.end) return;
    s.presses[p]++;
    s.pad[p] = { text: '•', tone: 'neutral' }; // keine Zahl zeigen – das würde die anderen verwirren
  },
  update(s, now) {
    return now - s.t0 > s.end;
  },
  draw(s, G) {
    const { c, w, h, t } = G;
    const el = t - s.t0;
    txt(c, `Zähle: ${s.target.name}`, w / 2, 22, 15, COLORS.muted, 600, 'center', 'mono');
    const base = Math.min(w, h) * 0.05;
    for (const o of s.objs) {
      const a = (el - o.start) / 1000;
      if (a < 0) continue;
      const travel = a * o.speed * (w + base * 4);
      const x = o.dir > 0 ? -base * 2 + travel : w + base * 2 - travel;
      if (x < -base * 3 || x > w + base * 3) continue;
      const y = h * o.y + Math.sin(a * 3 + o.spin) * base * 0.6;
      shape(c, o.kind, x, y, base * o.size, o.color);
    }
  },
  result(s) {
    const entries = s.presses.map((v, p) => ({ p, v: Math.abs(v - s.count) }));
    const ranking = rankBy(entries.filter((e) => s.presses[e.p] > 0), (a, b) => a - b);
    const lines = {};
    s.presses.forEach((v, p) => (lines[p] = v === s.count ? `${v} – genau richtig!` : `${v} gezählt`));
    const exact = s.presses.map((v, p) => (v === s.count ? p : -1)).filter((p) => p >= 0);
    return { ranking, lines, headline: `Es waren ${s.count} ${s.target.name}`, records: exact.map((p) => ({ key: 'count', value: 1, p })) };
  },
};
// ------------------------------------------------------------------
// 8 · Bombe – weitergeben, bevor sie explodiert
// ------------------------------------------------------------------
const bombe = {
  id: 'bombe',
  name: 'Bombe',
  glyph: 7,
  usesLanes: true,
  rule: 'Wer die Bombe hat, gibt sie mit dem eigenen Knopf weiter. Wann sie hochgeht, weiss niemand.',
  record: { key: 'bomb', label: 'Längste Zündschnur', better: 'high', fmt: (v) => `${v} Übergaben` },
  setup({ n, rng, now }) {
    const holder = Math.floor(rng() * n);
    return { t0: now, fuse: 7000 + rng() * 7000, holder, from: holder, flyStart: 0, passes: 0, boom: 0, loser: null, nextTick: now, pad: Array.from({ length: n }, (_, p) => (p === holder ? { text: 'Weg damit!', tone: 'bad' } : null)) };
  },
  press(s, p, t, { sfx }) {
    if (s.boom || p !== s.holder || (s.flyStart && t - s.flyStart < 300)) return;
    const n = s.pad.length;
    s.from = p;
    s.holder = (p + 1) % n;
    s.flyStart = t;
    s.passes++;
    s.pad = s.pad.map((_, q) => (q === s.holder ? { text: 'Weg damit!', tone: 'bad' } : null));
    sfx.whoosh();
  },
  update(s, now, { sfx }) {
    const el = now - s.t0;
    if (!s.boom) {
      if (now >= s.nextTick) {
        sfx.tick();
        const k = el / s.fuse;
        s.nextTick = now + Math.max(110, 520 - k * 420);
      }
      if (el >= s.fuse) {
        s.boom = now;
        s.loser = s.holder;
        s.pad = s.pad.map((_, q) => (q === s.loser ? { text: 'BUMM!', tone: 'bad' } : { text: 'überlebt', tone: 'ok' }));
        sfx.boom();
        return false;
      }
      return false;
    }
    return now - s.boom > 1300;
  },
  draw(s, G) {
    const { c, h, t, lanes } = G;
    const fly = s.flyStart ? clamp((t - s.flyStart) / 300, 0, 1) : 1;
    const lx = (i) => lanes[i].x + lanes[i].w / 2;
    const x = lx(s.from) + (lx(s.holder) - lx(s.from)) * easeOut(fly);
    const y = h * 0.62 - Math.sin(fly * Math.PI) * h * 0.18;
    const r = Math.min(h * 0.12, 46);
    if (s.boom) {
      const a = clamp((t - s.boom) / 900, 0, 1);
      for (let i = 0; i < 3; i++) disc(c, x, y, r * (1 + a * (3 + i)), rgba(i ? COLORS.yellow : COLORS.danger, (1 - a) * (0.6 - i * 0.15)));
      txt(c, 'BUMM!', x, y, r * 0.9, rgba(COLORS.ink, 1 - a * 0.6), 800);
      return;
    }
    // Bombe mit Lunte und Funken
    disc(c, x, y, r, '#221640');
    ring(c, x, y, r, rgba(COLORS.danger, 0.6 + 0.4 * Math.sin(t / 70)), 2.5);
    disc(c, x - r * 0.35, y - r * 0.35, r * 0.2, 'rgba(255,255,255,0.18)');
    c.strokeStyle = COLORS.muted;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x + r * 0.5, y - r * 0.8);
    c.quadraticCurveTo(x + r * 0.9, y - r * 1.5, x + r * 1.2, y - r * 1.3);
    c.stroke();
    for (let i = 0; i < 6; i++) {
      const a = t / 60 + i;
      disc(c, x + r * 1.2 + Math.cos(a * 2.3) * 7, y - r * 1.3 + Math.sin(a * 3.1) * 7, 2.2, i % 2 ? COLORS.yellow : '#fff');
    }
    // Pfeil zur nächsten Person
    if (fly >= 1) txt(c, '▼', lx(s.holder), h * 0.86, 18, COLORS.danger, 800);
  },
  result(s) {
    const n = s.pad.length;
    const others = Array.from({ length: n }, (_, p) => p).filter((p) => p !== s.loser);
    const lines = {};
    for (let p = 0; p < n; p++) lines[p] = p === s.loser ? 'explodiert' : 'überlebt';
    return { ranking: [others, [s.loser]], points: Array.from({ length: n }, (_, p) => (p === s.loser ? 0 : 1)), lines, headline: `Nach ${s.passes} Übergaben ging sie hoch`, records: [{ key: 'bomb', value: s.passes, p: null }] };
  },
};

export const GAMES = [gruen, zeit, rakete, ballon, ziel, schnapp, zaehlen, bombe];
export const gameById = (id) => GAMES.find((g) => g.id === id);

/** Kleines Icon für Menü und Intro (gleiche Formen wie in den Spielen) */
export function drawGlyph(c, id, x, y, r, color = COLORS.yellow) {
  c.save();
  if (id === 'gruen') {
    disc(c, x, y, r * 0.8, color);
  } else if (id === 'zeit') {
    ring(c, x, y, r * 0.8, color, Math.max(2, r * 0.14));
    c.strokeStyle = color;
    c.lineWidth = Math.max(2, r * 0.14);
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x, y - r * 0.5);
    c.moveTo(x, y);
    c.lineTo(x + r * 0.35, y + r * 0.2);
    c.stroke();
  } else if (id === 'rakete') {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(x, y - r);
    c.quadraticCurveTo(x + r * 0.55, y - r * 0.3, x + r * 0.4, y + r * 0.6);
    c.lineTo(x - r * 0.4, y + r * 0.6);
    c.quadraticCurveTo(x - r * 0.55, y - r * 0.3, x, y - r);
    c.fill();
    disc(c, x, y + r * 0.85, r * 0.18, COLORS.orange);
  } else if (id === 'ballon') {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y - r * 0.15, r * 0.6, r * 0.72, 0, 0, TAU);
    c.fill();
    c.strokeStyle = color;
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(x, y + r * 0.57);
    c.quadraticCurveTo(x + r * 0.2, y + r * 0.8, x, y + r);
    c.stroke();
  } else if (id === 'ziel') {
    ring(c, x, y, r * 0.85, color, Math.max(2, r * 0.12));
    ring(c, x, y, r * 0.5, color, Math.max(2, r * 0.12));
    disc(c, x, y, r * 0.18, color);
  } else if (id === 'schnapp') {
    shape(c, 2, x - r * 0.38, y, r * 0.42, rgba(color, 0.45));
    shape(c, 2, x + r * 0.32, y, r * 0.42, color);
  } else if (id === 'zaehlen') {
    shape(c, 5, x, y, r * 0.8, color);
  } else if (id === 'bombe') {
    disc(c, x - r * 0.1, y + r * 0.12, r * 0.62, color);
    c.strokeStyle = color;
    c.lineWidth = Math.max(2, r * 0.12);
    c.beginPath();
    c.moveTo(x + r * 0.25, y - r * 0.4);
    c.quadraticCurveTo(x + r * 0.5, y - r * 0.9, x + r * 0.8, y - r * 0.75);
    c.stroke();
    disc(c, x + r * 0.82, y - r * 0.78, r * 0.13, COLORS.orange);
  }
  c.restore();
}
