// Logik-Tests ohne Browser: npm test
// Jedes Mini-Duell wird mit simulierter Zeit und Bot-Eingaben komplett durchgespielt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, rankBy, pointsFromRanking } from '../js/games.js';

// Stummer Klang-Ersatz: jede Methode existiert, tut aber nichts
const sfx = new Proxy({}, { get: () => () => {} });

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('Rangliste: gleiche Werte teilen sich den Platz', () => {
  const r = rankBy([{ p: 0, v: 3 }, { p: 1, v: 1 }, { p: 2, v: 3 }], (a, b) => b - a);
  assert.deepEqual(r, [[0, 2], [1]]);
});

test('Punkte: Platz 1 bekommt (Spieler − 1), Unplatzierte 0', () => {
  assert.deepEqual(pointsFromRanking([[2], [0], [1]], 3), [1, 0, 2]);
  assert.deepEqual(pointsFromRanking([[0, 1], [2]], 4), [3, 3, 1, 0]);
  assert.deepEqual(pointsFromRanking([], 2), [0, 0]);
});

test('alle Duelle haben die nötigen Felder', () => {
  const ids = new Set();
  for (const g of GAMES) {
    assert.ok(g.id && g.name && g.rule && g.record?.key, g.id);
    for (const fn of ['setup', 'press', 'update', 'draw', 'result']) assert.equal(typeof g[fn], 'function', `${g.id}.${fn}`);
    assert.ok(!ids.has(g.id));
    ids.add(g.id);
  }
  assert.equal(GAMES.length, 8);
});

/** Spielt ein Duell mit n Bots durch; die Bots drücken zufällig (mit Seed) */
function simulate(g, n, seed, pressRate = 0.08) {
  const r = rng(seed);
  const players = Array.from({ length: n }, (_, i) => ({ name: `P${i}`, color: '#fff' }));
  const ctx = { n, players, sfx };
  let now = 1000;
  const s = g.setup({ ...ctx, rng: rng(seed), now });
  let steps = 0;
  for (;;) {
    now += 16;
    // Bombe: nur wer sie hat, drückt (sonst passiert nichts)
    for (let p = 0; p < n; p++) if (r() < pressRate) g.press(s, p, now + r() * 16, ctx);
    if (g.update(s, now, ctx)) break;
    if (++steps > 4000) throw new Error(`${g.id} endet nicht`);
  }
  return { s, res: g.result(s, ctx) };
}

for (const g of GAMES) {
  test(`${g.name}: endet und liefert ein gültiges Ergebnis (2–4 Spieler)`, () => {
    for (const n of [2, 3, 4]) {
      for (let seed = 1; seed <= 12; seed++) {
        const { s, res } = simulate(g, n, seed * 7919 + n);
        assert.ok(Array.isArray(res.ranking), 'ranking');
        const flat = res.ranking.flat();
        assert.equal(new Set(flat).size, flat.length, 'niemand doppelt platziert');
        assert.ok(flat.every((p) => Number.isInteger(p) && p >= 0 && p < n), 'gültige Spieler');
        const pts = res.points || pointsFromRanking(res.ranking, n);
        assert.equal(pts.length, n);
        assert.ok(pts.every((v) => Number.isFinite(v) && v >= 0));
        assert.ok(Array.isArray(res.records));
        for (const rec of res.records) assert.ok(Number.isFinite(rec.value), 'Rekordwert');
        assert.equal(s.pad.length, n, 'Rückmeldung für jedes Feld');
        for (let p = 0; p < n; p++) assert.equal(typeof res.lines[p], 'string', 'Ergebniszeile');
      }
    }
  });
}

test('Grün!: Fehlstart scheidet aus, schnellster gewinnt', () => {
  const g = GAMES.find((x) => x.id === 'gruen');
  const ctx = { n: 3, players: [], sfx };
  const s = g.setup({ ...ctx, rng: rng(5), now: 0 });
  g.press(s, 0, 100, ctx); // viel zu früh
  g.update(s, s.planned + 1, ctx); // Grün erscheint
  g.press(s, 1, s.greenAt + 300, ctx);
  g.press(s, 2, s.greenAt + 200, ctx);
  const res = g.result(s, ctx);
  assert.equal(s.out[0], true);
  assert.deepEqual(res.ranking, [[2], [1]]);
});

test('Bombe: wer sie beim Knall hält, verliert – alle anderen bekommen 1 Punkt', () => {
  const g = GAMES.find((x) => x.id === 'bombe');
  const ctx = { n: 3, players: [], sfx };
  const s = g.setup({ ...ctx, rng: rng(9), now: 0 });
  const first = s.holder;
  g.press(s, first, 50, ctx);
  assert.equal(s.holder, (first + 1) % 3);
  g.press(s, s.holder, 100, ctx); // zu schnell nach dem Wurf → ignoriert
  assert.equal(s.holder, (first + 1) % 3);
  let t = 100;
  while (!g.update(s, t, ctx)) t += 50;
  const res = g.result(s, ctx);
  assert.equal(res.points.filter((v) => v === 0).length, 1);
  assert.equal(res.points[s.loser], 0);
});
