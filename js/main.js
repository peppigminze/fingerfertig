// fingerfertig – lokales Party-Game · App-Steuerung
// Lobby (Tasten/Felder zuweisen), Rundenablauf (Intro → Countdown → Duell → Ergebnis), Finale, Rekorde.
import { createStore } from './store.js';
import { createAudio } from './audio.js';
import { createSfx } from './sfx.js';
import { GAMES, gameById, pointsFromRanking, drawGlyph, COLORS, PLAYER_COLORS } from './games.js';
import { $, $$, el, openOverlay, closeOverlay, topOverlay, toast } from './ui.js';

// ------------------------------------------------------------------
// Speicher & Grundzustand
// ------------------------------------------------------------------
const store = createStore('fingerfertig');
const settings = Object.assign({ muted: false, rounds: 8, games: GAMES.map((g) => g.id) }, store.get('settings', {}));
settings.games = (settings.games || []).filter((id) => gameById(id));
if (!settings.games.length) settings.games = GAMES.map((g) => g.id);
if (![5, 8, 12].includes(settings.rounds)) settings.rounds = 8;
const records = store.get('records', {});
const stats = Object.assign({ matches: 0, rounds: 0 }, store.get('stats', {}));
const DEFAULT_NAMES = ['Spieler 1', 'Spieler 2', 'Spieler 3', 'Spieler 4'];
const names = DEFAULT_NAMES.map((d, i) => store.get('names', [])[i] || d);
const saveSettings = () => store.set('settings', settings);

const audio = createAudio({ muted: settings.muted });
const sfx = createSfx(audio);
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const PCOL = PLAYER_COLORS;

/** Vier Plätze; wer beitritt, bekommt eine Taste (code) oder spielt per Touch/Klick */
const slots = [0, 1, 2, 3].map((i) => ({ i, joined: false, code: null, keyLabel: '', name: names[i], color: PCOL[i] }));

let mode = 'start';
let match = null;

// Zufall mit Seed (gleiche Werte für Intro-Vorschau und echtes Spiel)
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
const randomSeed = () => (Math.random() * 4294967296) >>> 0;

// ------------------------------------------------------------------
// Bildschirme
// ------------------------------------------------------------------
const screens = { start: $('#scr-start'), lobby: $('#scr-lobby'), play: $('#scr-play'), final: $('#scr-final'), records: $('#scr-records') };

function show(name, { history: hist = 'push' } = {}) {
  for (const [k, node] of Object.entries(screens)) node.hidden = k !== name;
  mode = name;
  document.body.dataset.mode = name;
  if (hist === 'push') history.pushState({ s: name }, '');
  else if (hist === 'replace') history.replaceState({ s: name }, '');
  if (name === 'start') renderStart();
  if (name === 'lobby') renderLobby();
  if (name === 'records') renderRecords();
  if (name !== 'play') stopLoop();
  if (name !== 'final') confetti.stop();
  renderPads();
  window.scrollTo(0, 0);
}

window.addEventListener('popstate', (e) => {
  // Zurück-Geste während eines Spiels → Pause statt Abbruch
  if (mode === 'play' && match) {
    history.pushState({ s: 'play' }, '');
    pause();
    return;
  }
  let top;
  while ((top = topOverlay())) closeOverlay(top);
  const s = e.state?.s;
  show(s && s !== 'play' && s !== 'final' ? s : 'start', { history: 'none' });
});

$$('[data-back]').forEach((b) => b.addEventListener('click', () => history.back()));

// ------------------------------------------------------------------
// Start
// ------------------------------------------------------------------
function glyphCanvas(id, size, color) {
  const cv = el('canvas', { width: size * 2, height: size * 2, 'aria-hidden': 'true' });
  const c = cv.getContext('2d');
  c.scale(2, 2);
  drawGlyph(c, id, size / 2, size / 2, size * 0.42, color);
  return cv;
}

function renderStart() {
  const strip = $('#game-strip');
  if (!strip.children.length) {
    GAMES.forEach((g, i) => {
      strip.append(el('li', {}, glyphCanvas(g.id, 34, PCOL[i % 4]), el('div', {}, el('strong', {}, g.name), el('small', {}, g.rule.split('. ')[0].replace(/\.$/, '') + '.'))));
    });
  }
}
$('.js-new').addEventListener('click', () => show('lobby'));
$('.js-records').addEventListener('click', () => show('records'));

// Anleitung: Spieleliste einmal aufbauen
GAMES.forEach((g, i) => $('#help-games').append(el('li', {}, glyphCanvas(g.id, 30, PCOL[i % 4]), el('div', {}, el('strong', {}, g.name), el('span', {}, g.rule)))));

// ------------------------------------------------------------------
// Tasten
// ------------------------------------------------------------------
const IGNORE = new Set(['Escape', 'Tab', 'Enter', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'ContextMenu', 'NumLock', 'ScrollLock', 'Pause', 'Insert', 'Home', 'End', 'PageUp', 'PageDown', 'Fn', 'Dead', 'Unidentified', 'Process']);
const bindable = (e) => !IGNORE.has(e.key) && !/^F\d{1,2}$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey;
function keyLabel(e) {
  const map = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backspace: '⌫', Delete: 'Entf' };
  if (e.code === 'Space' || e.key === ' ') return 'Leer';
  if (map[e.key]) return map[e.key];
  if (e.key.length === 1) return e.key.toUpperCase();
  return e.key.slice(0, 5);
}

document.addEventListener('keydown', (e) => {
  if (topOverlay() || e.target.closest?.('input, textarea')) return;
  if (e.key === 'Escape') {
    if (mode === 'play') pause();
    else if (mode === 'lobby' || mode === 'records') history.back();
    return;
  }
  if (mode === 'lobby' && e.key === 'Enter') {
    if (e.target.closest?.('button')) return; // fokussierter Button reagiert selbst
    e.preventDefault();
    startMatch();
    return;
  }
  if (e.repeat || !bindable(e)) return; // gedrückt halten zählt nur einmal
  const code = e.code || e.key;
  if (mode === 'lobby') {
    e.preventDefault();
    lobbyKey(code, keyLabel(e));
  } else if (mode === 'play' && match) {
    const p = match.codeMap.get(code);
    if (p != null) {
      e.preventDefault();
      press(p, e.timeStamp);
    }
  }
});

// ------------------------------------------------------------------
// Spielerfelder (unten)
// ------------------------------------------------------------------
let padEls = [];

function renderPads() {
  const wrap = $('#pads');
  padEls = [];
  if (mode === 'lobby') {
    wrap.replaceChildren(...slots.map((s) => {
      const b = padButton(s.color, () => lobbyPad(s.i));
      b.classList.toggle('free', !s.joined);
      b.append(
        el('span', { class: 'pad-name' }, s.joined ? s.name : `Platz ${s.i + 1}`),
        el('span', { class: 'pad-sub' }, s.joined ? (s.code ? `Taste ${s.keyLabel}` : 'tippen') : 'Tippen zum Mitspielen'),
      );
      b.setAttribute('aria-label', s.joined ? `${s.name} ist dabei` : `Platz ${s.i + 1}: tippen zum Mitspielen`);
      padEls[s.i] = b;
      return b;
    }));
  } else if (mode === 'play' && match) {
    wrap.replaceChildren(...match.players.map((pl, p) => {
      const b = padButton(pl.color, (e) => press(p, e.timeStamp));
      b.append(
        el('span', { class: 'pad-score' }, String(match.scores[p])),
        el('span', { class: 'pad-name' }, pl.name),
        el('span', { class: 'pad-state' }, ''),
        el('span', { class: 'pad-sub' }, pl.code ? `Taste ${pl.keyLabel}` : 'hier tippen'),
      );
      b.setAttribute('aria-label', `Knopf von ${pl.name}`);
      padEls[p] = b;
      return b;
    }));
  } else wrap.replaceChildren();
}

function padButton(color, onPress) {
  const b = el('button', { type: 'button', class: 'pad', tabindex: '-1' });
  b.style.setProperty('--pc', color);
  b.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault(); // kein Fokus, keine Textauswahl, kein Doppeltipp-Zoom
    onPress(e);
  });
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  return b;
}

function padFlash(p) {
  const b = padEls[p];
  if (!b) return;
  b.classList.remove('flash');
  void b.offsetWidth; // Animation neu starten
  b.classList.add('flash');
  clearTimeout(b._ft);
  b._ft = setTimeout(() => b.classList.remove('flash'), 110);
}

const padCache = [];
function setPad(p, st) {
  const b = padEls[p];
  if (!b) return;
  const key = st ? `${st.text}|${st.tone}|${st.progress ?? ''}` : '';
  if (padCache[p] === key) return;
  padCache[p] = key;
  b.querySelector('.pad-state').textContent = st?.text || '';
  b.classList.toggle('tone-ok', st?.tone === 'ok');
  b.classList.toggle('tone-bad', st?.tone === 'bad');
  b.style.setProperty('--prog', st?.progress != null ? String(st.progress) : '0');
}
function setPadReady(p, on) {
  padEls[p]?.classList.toggle('is-ready', on);
}
function setPadScore(p) {
  const s = padEls[p]?.querySelector('.pad-score');
  if (s) s.textContent = String(match.scores[p]);
}

// ------------------------------------------------------------------
// Lobby
// ------------------------------------------------------------------
function renderLobby() {
  const wrap = $('#players');
  wrap.replaceChildren(...slots.map((s) => {
    const card = el('div', { class: `pcard${s.joined ? ' on' : ''}` });
    card.style.setProperty('--pc', s.color);
    card.append(el('span', { class: 'dot', 'aria-hidden': 'true' }));
    if (s.joined) {
      card.append(
        el('div', { class: 'who' },
          el('button', { type: 'button', class: 'name', title: 'Namen ändern', onclick: () => editName(s.i) }, s.name),
          el('small', {}, s.code ? 'spielt mit der Taste' : 'spielt per Tippen/Klick')),
        s.code ? el('span', { class: 'keycap' }, s.keyLabel) : el('span', { class: 'keycap' }, '☝'),
        el('button', { type: 'button', class: 'icon-btn x', 'aria-label': `${s.name} entfernen`, onclick: () => leave(s.i) }, svgUse('i-cross')),
      );
    } else {
      card.append(el('div', { class: 'who' }, el('span', {}, `Platz ${s.i + 1} frei`), el('small', {}, 'Taste drücken oder unten tippen')));
    }
    return card;
  }));
  $$('#rounds-seg .seg-btn').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.rounds) === settings.rounds)));
  const chips = $('#game-chips');
  if (!chips.children.length) {
    GAMES.forEach((g, i) => {
      const chip = el('button', { type: 'button', class: 'chip', dataset: { id: g.id } }, glyphCanvas(g.id, 24, PCOL[i % 4]), g.name);
      chip.addEventListener('click', () => toggleGame(g.id));
      chips.append(chip);
    });
  }
  $$('.chip', chips).forEach((c) => c.setAttribute('aria-pressed', String(settings.games.includes(c.dataset.id))));
  const n = slots.filter((s) => s.joined).length;
  $('.js-start').disabled = n < 2;
  $('.js-start-hint').textContent = n < 2 ? `Noch ${2 - n} ${2 - n === 1 ? 'Person' : 'Personen'} nötig` : `${n} Personen · ${settings.rounds} Runden · Enter startet`;
  renderPads();
}

function svgUse(id) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(ns, 'use');
  u.setAttribute('href', `#${id}`);
  svg.append(u);
  return svg;
}

function lobbyKey(code, label) {
  const existing = slots.find((s) => s.joined && s.code === code);
  if (existing) {
    padFlash(existing.i);
    sfx.tap(existing.i);
    return;
  }
  const free = slots.find((s) => !s.joined);
  if (!free) {
    toast('Mehr als vier Personen gehen nicht.');
    return;
  }
  Object.assign(free, { joined: true, code, keyLabel: label });
  sfx.join(free.i);
  renderLobby();
  padFlash(free.i);
}

function lobbyPad(i) {
  const s = slots[i];
  if (!s.joined) {
    Object.assign(s, { joined: true, code: null, keyLabel: '' });
    sfx.join(i);
    renderLobby();
  } else sfx.tap(i);
  padFlash(i);
}

function leave(i) {
  Object.assign(slots[i], { joined: false, code: null, keyLabel: '' });
  sfx.leave();
  renderLobby();
}

let editing = -1;
function editName(i) {
  editing = i;
  const inp = $('#name-input');
  inp.value = slots[i].name;
  openOverlay($('#ov-name'));
  setTimeout(() => inp.select(), 30);
}
$('#name-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (editing < 0) return;
  const v = $('#name-input').value.trim().slice(0, 14) || DEFAULT_NAMES[editing];
  slots[editing].name = v;
  names[editing] = v;
  store.set('names', names);
  closeOverlay($('#ov-name'));
  renderLobby();
});

$$('#rounds-seg .seg-btn').forEach((b) => b.addEventListener('click', () => {
  settings.rounds = Number(b.dataset.rounds);
  saveSettings();
  sfx.click();
  renderLobby();
}));

function toggleGame(id) {
  const on = settings.games.includes(id);
  if (on && settings.games.length === 1) {
    toast('Mindestens ein Mini-Duell muss dabei sein.');
    return;
  }
  settings.games = on ? settings.games.filter((g) => g !== id) : GAMES.map((g) => g.id).filter((g) => g === id || settings.games.includes(g));
  saveSettings();
  sfx.click();
  renderLobby();
}

$('.js-start').addEventListener('click', startMatch);
// Nach Maus-/Touch-Klicks den Fokus lösen, damit Enter danach das Spiel startet
// (mit der Tastatur fokussierte Buttons reagieren weiterhin auf Enter).
screens.lobby.addEventListener('click', (e) => {
  if (e.detail > 0) e.target.closest('button')?.blur();
});

// ------------------------------------------------------------------
// Match & Runden
// ------------------------------------------------------------------
function buildOrder(ids, rounds) {
  const order = [];
  let bag = [];
  while (order.length < rounds) {
    if (!bag.length) {
      bag = ids.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
    }
    let next = bag.pop();
    // nie zweimal dasselbe Duell direkt hintereinander (wenn es sich vermeiden lässt)
    if (next === order[order.length - 1] && bag.length) {
      bag.unshift(next);
      next = bag.pop();
    }
    order.push(next);
  }
  return order;
}

function startMatch() {
  const joined = slots.filter((s) => s.joined);
  if (joined.length < 2) return;
  const players = joined.map((s) => ({ slot: s.i, name: s.name, color: s.color, code: s.code, keyLabel: s.keyLabel }));
  match = {
    players,
    n: players.length,
    codeMap: new Map(players.filter((p) => p.code).map((p, _, arr) => [p.code, players.indexOf(p)])),
    scores: Array(players.length).fill(0),
    order: buildOrder(settings.games, settings.rounds),
    round: 0,
    highlights: {},
    newRecords: [],
  };
  GC = buildCtx();
  stats.matches++;
  store.set('stats', stats);
  document.activeElement?.blur?.();
  show('play');
  startRound();
}

// Rundenzustand
let phase = 'idle';
let phaseAt = 0;
let game = null;
let gstate = null;
let roundSeed = 0;
let ready = [];
let paused = false;
let lastCount = -1;
let raf = 0;

// Kontext für die Mini-Duelle (einmal pro Match erzeugt)
let GC = null;
const gctx = () => GC;
const buildCtx = () => ({
  n: match.n,
  players: match.players,
  sfx: {
    ...sfx,
    boom() {
      sfx.boom();
      shake();
      navigator.vibrate?.(200);
    },
    pop() {
      sfx.pop();
      shake();
    },
  },
});

function shake() {
  if (reduced) return;
  const w = $('#stage-wrap');
  w.classList.remove('shake');
  void w.offsetWidth;
  w.classList.add('shake');
}

function startRound() {
  game = gameById(match.order[match.round]);
  roundSeed = randomSeed();
  const preview = game.setup({ n: match.n, players: match.players, rng: rng(roundSeed), now: 0, sfx: GC.sfx });
  const rule = game.ruleFor ? game.ruleFor(preview) : game.rule;
  const label = `Runde ${match.round + 1} / ${match.order.length}`;
  $('.js-round').textContent = label;
  $('.js-game-name').textContent = game.name;
  $('.js-i-round').textContent = label;
  $('.js-i-name').textContent = game.name;
  $('.js-i-rule').textContent = rule;
  const gc = $('.intro-glyph').getContext('2d');
  gc.setTransform(1, 0, 0, 1, 0, 0);
  gc.clearRect(0, 0, 96, 96);
  drawGlyph(gc, game.id, 48, 48, 40, PCOL[GAMES.indexOf(game) % 4]);
  ready = Array(match.n).fill(false);
  $('.js-i-ready').replaceChildren(...match.players.map((pl) => {
    const d = el('span', { title: pl.name });
    d.style.setProperty('--pc', pl.color);
    return d;
  }));
  $('#intro').hidden = false;
  $('#result').hidden = true;
  gstate = null;
  match.players.forEach((_, p) => {
    padCache[p] = null;
    setPad(p, null);
    setPadReady(p, false);
    setPadScore(p);
  });
  phase = 'intro';
  phaseAt = performance.now();
  startLoop();
}

function updateReadyDots() {
  $$('.js-i-ready span').forEach((d, p) => d.classList.toggle('on', ready[p]));
}

function startCountdown(now) {
  phase = 'countdown';
  phaseAt = now;
  lastCount = -1;
  $('#intro').hidden = true;
  match.players.forEach((_, p) => setPadReady(p, false));
}

function beginGame(now) {
  gstate = game.setup({ n: match.n, players: match.players, rng: rng(roundSeed), now, sfx: GC.sfx });
  phase = 'run';
  phaseAt = now;
}

function press(p, t) {
  if (paused || !match || mode !== 'play') return;
  const silent = phase === 'run' && game?.silentPress;
  if (!silent) padFlash(p);
  if (phase === 'intro') {
    if (!ready[p]) {
      ready[p] = true;
      sfx.tap(p);
      setPadReady(p, true);
      updateReadyDots();
      if (ready.every(Boolean)) startCountdown(performance.now());
    }
  } else if (phase === 'run') {
    game.press(gstate, p, t, gctx());
  } else if (phase === 'result') {
    if (performance.now() - phaseAt < 1100 || ready[p]) return; // kurze Sperre: niemand überspringt aus Versehen
    ready[p] = true;
    sfx.tap(p);
    setPadReady(p, true);
    if (ready.every(Boolean)) nextRound();
  }
}

function finishRound(now) {
  const ctx = gctx();
  const res = game.result(gstate, ctx);
  const pts = res.points || pointsFromRanking(res.ranking, match.n);
  pts.forEach((v, p) => (match.scores[p] += v));
  const newRecs = checkRecords(game, res.records || []);
  noteHighlights(game, res.records || []);
  stats.rounds++;
  store.set('stats', stats);

  // Ergebnis-Karte
  const placed = new Set(res.ranking.flat());
  const rows = [];
  let place = 1;
  res.ranking.forEach((group) => {
    group.forEach((p) => rows.push({ p, place }));
    place += group.length;
  });
  match.players.forEach((_, p) => {
    if (!placed.has(p)) rows.push({ p, place: null });
  });
  $('.js-r-game').textContent = `${game.name} · Runde ${match.round + 1} / ${match.order.length}`;
  $('.js-r-head').textContent = res.headline || 'Ergebnis';
  $('.js-r-rank').replaceChildren(...rows.map(({ p, place: pl }) => {
    const li = el('li', { class: pl === 1 ? 'first' : '' },
      el('span', { class: 'pl' }, pl ? `${pl}.` : '–'),
      el('span', { class: 'dot' }),
      el('span', { class: 'nm' }, match.players[p].name, el('small', {}, res.lines?.[p] || '')),
      el('span', { class: `gain${pts[p] ? '' : ' zero'}` }, `+${pts[p]}`),
      el('span', { class: 'tot' }, `${match.scores[p]} P.`));
    li.style.setProperty('--pc', match.players[p].color);
    return li;
  }));
  const rec = $('.js-r-rec');
  rec.hidden = !newRecs.length;
  rec.textContent = newRecs.map((r) => `Neuer Rekord: ${r.label} · ${r.text} (${r.who})`).join(' · ');
  const last = match.round >= match.order.length - 1;
  $('.js-r-hint').textContent = last ? 'Alle drücken für das Finale' : 'Alle drücken für die nächste Runde';
  $('.js-r-next').textContent = last ? 'Zum Finale' : 'Weiter';
  $('#result').hidden = false;
  ready = Array(match.n).fill(false);
  match.players.forEach((_, p) => setPadScore(p));
  if (newRecs.length) sfx.record();
  else sfx.point();
  phase = 'result';
  phaseAt = now;
}

function nextRound() {
  if (!match) return;
  match.round++;
  if (match.round >= match.order.length) finishMatch();
  else startRound();
}
$('.js-r-next').addEventListener('click', () => {
  if (phase === 'result') nextRound();
});

// ---------- Rekorde ----------
function recordWho(r) {
  return r.p == null ? match.players.map((p) => p.name).join(', ') : match.players[r.p].name;
}

function checkRecords(g, recs) {
  const def = g.record;
  const out = [];
  for (const r of recs) {
    const who = recordWho(r);
    const cur = records[r.key];
    if (def.better === 'sum') {
      records[r.key] = { value: (cur?.value || 0) + r.value, who, at: Date.now() };
      continue;
    }
    const better = !cur || (def.better === 'low' ? r.value < cur.value : r.value > cur.value);
    if (better) {
      records[r.key] = { value: r.value, who, at: Date.now() };
      out.push({ label: def.label, text: def.fmt(r.value), who });
      match.newRecords.push(r.key);
    }
  }
  store.set('records', records);
  return out;
}

function noteHighlights(g, recs) {
  const def = g.record;
  for (const r of recs) {
    if (def.better === 'sum') continue;
    const cur = match.highlights[r.key];
    const better = !cur || (def.better === 'low' ? r.value < cur.value : r.value > cur.value);
    if (better) match.highlights[r.key] = { value: r.value, who: recordWho(r), label: def.label, fmt: def.fmt };
  }
}

// ---------- Finale ----------
function finishMatch() {
  stopLoop();
  phase = 'idle';
  const order = match.players.map((pl, p) => ({ ...pl, p, score: match.scores[p] })).sort((a, b) => b.score - a.score);
  const top = order[0].score;
  const winners = order.filter((o) => o.score === top);
  const title = $('.js-f-title');
  title.replaceChildren();
  if (winners.length === 1) {
    const sp = el('span', {}, winners[0].name);
    sp.style.setProperty('--pc', winners[0].color);
    title.append(sp, ' gewinnt!');
  } else {
    title.append('Gleichstand! ');
    winners.forEach((w, i) => {
      const sp = el('span', {}, w.name);
      sp.style.setProperty('--pc', w.color);
      title.append(i ? ' & ' : '', sp);
    });
  }
  // Podest: Platz 2 – 1 – 3
  const places = [];
  let pl = 1;
  order.forEach((o, i) => {
    if (i > 0 && o.score < order[i - 1].score) pl = i + 1;
    places.push({ ...o, place: pl });
  });
  const pod = [places[1], places[0], places[2]].filter(Boolean);
  $('.js-f-podium').replaceChildren(...pod.map((o) => {
    const h = o.place === 1 ? 170 : o.place === 2 ? 120 : 84;
    const step = el('div', { class: 'step' }, el('span', { class: 'who' }, o.name), el('span', { class: 'pts' }, `${o.score} Punkte`), el('div', { class: 'block', style: `height:${h}px` }, String(o.place)));
    step.style.setProperty('--pc', o.color);
    return step;
  }));
  $('.js-f-list').replaceChildren(...places.slice(3).map((o) => el('li', {}, el('span', {}, `${o.place}. ${o.name}`), el('span', { class: 'mono' }, `${o.score} P.`))));
  const hl = Object.entries(match.highlights).slice(0, 5);
  $('.js-f-high').replaceChildren(
    ...(hl.length ? [el('span', { class: 'label' }, 'Highlights dieses Spiels')] : []),
    ...hl.map(([key, h]) => el('div', { class: `hl${match.newRecords.includes(key) ? ' rec' : ''}` }, el('span', {}, `${h.label} · ${h.who}`), el('strong', {}, h.fmt(h.value) + (match.newRecords.includes(key) ? ' · Rekord' : '')))),
  );
  show('final', { history: 'replace' });
  sfx.fanfare();
  confetti.start(winners.map((w) => w.color));
}

$('.js-rematch').addEventListener('click', startMatch);
$('.js-to-lobby').addEventListener('click', () => show('lobby', { history: 'replace' }));
$('.js-to-start').addEventListener('click', () => {
  match = null;
  show('start', { history: 'replace' });
});

// ------------------------------------------------------------------
// Bühne & Spielschleife
// ------------------------------------------------------------------
const stage = $('#stage');
const sc = stage.getContext('2d');
let SW = 0;
let SH = 0;
let DPR = 1;

function sizeStage() {
  const r = stage.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (r.width !== SW || r.height !== SH || dpr !== DPR) {
    SW = r.width;
    SH = r.height;
    DPR = dpr;
    stage.width = Math.max(1, Math.round(SW * DPR));
    stage.height = Math.max(1, Math.round(SH * DPR));
  }
  sc.setTransform(DPR, 0, 0, DPR, 0, 0);
}

function lanes() {
  const sr = stage.getBoundingClientRect();
  return padEls.map((b, p) => {
    const r = b.getBoundingClientRect();
    return { x: r.left - sr.left, w: r.width, color: match.players[p].color, name: match.players[p].name };
  });
}

function startLoop() {
  if (!raf) raf = requestAnimationFrame(frame);
}
function stopLoop() {
  cancelAnimationFrame(raf);
  raf = 0;
}

const INTRO_MS = 6000;
const RESULT_MS = 7000;

function frame(now) {
  raf = 0;
  if (paused || mode !== 'play' || !match) return;
  sizeStage();
  sc.clearRect(0, 0, SW, SH);
  const G = { c: sc, w: SW, h: SH, t: now, lanes: lanes(), players: match.players };

  if (phase === 'intro') {
    const k = Math.min(1, (now - phaseAt) / INTRO_MS);
    $('.js-i-bar').style.width = `${k * 100}%`;
    if (k >= 1) startCountdown(now);
  } else if (phase === 'countdown') {
    const elp = now - phaseAt;
    const k = Math.floor(elp / 600);
    if (k !== lastCount && k < 3) {
      lastCount = k;
      sfx.countdown(3 - k);
    }
    if (elp >= 1800) {
      if (!game.quietStart) sfx.countdown(0);
      beginGame(now);
    } else {
      const f = (elp % 600) / 600;
      const size = Math.min(SW, SH) * (0.42 - f * 0.12);
      sc.globalAlpha = 1 - f * 0.6;
      sc.font = `700 ${size}px 'Fredoka Variable', Fredoka, 'Sora Variable', system-ui, sans-serif`;
      sc.textAlign = 'center';
      sc.textBaseline = 'middle';
      sc.fillStyle = COLORS.ink;
      sc.fillText(String(3 - k), SW / 2, SH / 2);
      sc.globalAlpha = 1;
    }
  }

  if (phase === 'run' || phase === 'result') {
    if (game.usesLanes) drawLanes(G);
    if (phase === 'run') {
      const done = game.update(gstate, now, gctx());
      game.draw(gstate, G);
      gstate.pad.forEach((st, p) => setPad(p, st));
      if (done) finishRound(now);
    } else {
      game.draw(gstate, G);
      if (now - phaseAt > RESULT_MS) nextRound();
    }
  }
  if (mode === 'play' && !paused && match) raf = requestAnimationFrame(frame);
}

function drawLanes(G) {
  const { c, h, lanes: ls } = G;
  ls.forEach((ln, p) => {
    c.fillStyle = 'rgba(255,255,255,0.018)';
    if (p % 2 === 0) c.fillRect(ln.x, 0, ln.w, h);
    c.font = "600 11px 'JetBrains Mono Variable', ui-monospace, monospace";
    c.fillStyle = ln.color;
    c.globalAlpha = 0.55;
    c.textAlign = 'center';
    c.fillText(ln.name.toUpperCase(), ln.x + ln.w / 2, h - 8);
    c.globalAlpha = 1;
  });
}

// ------------------------------------------------------------------
// Pause
// ------------------------------------------------------------------
let pauseAction = 'resume';
function pause() {
  if (mode !== 'play' || paused || !match) return;
  paused = true;
  stopLoop();
  pauseAction = 'resume';
  openOverlay($('#ov-pause'), {
    onClose: () => {
      paused = false;
      if (!match) return;
      if (pauseAction === 'skip') nextRound();
      else if (pauseAction === 'end') finishMatch();
      else if (phase === 'countdown' || phase === 'run') startRound(); // Runde fair neu starten
      else {
        phaseAt = performance.now();
        startLoop();
      }
    },
  });
}
$('.js-pause').addEventListener('click', pause);
$('#ov-pause').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'help') {
    openOverlay($('#ov-help'));
    return;
  }
  pauseAction = act;
  closeOverlay($('#ov-pause'));
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

// ------------------------------------------------------------------
// Rekorde-Bildschirm
// ------------------------------------------------------------------
function renderRecords() {
  const list = $('#records-list');
  list.replaceChildren(...GAMES.map((g, i) => {
    const r = records[g.record.key];
    const date = r?.at ? new Date(r.at).toLocaleDateString('de-CH') : '';
    return el('div', { class: 'rec' }, glyphCanvas(g.id, 40, PCOL[i % 4]), el('div', {},
      el('div', { class: 'lbl' }, `${g.name} · ${g.record.label}`),
      el('div', { class: 'val' }, r ? g.record.fmt(r.value) : '–'),
      el('div', { class: 'who' }, r ? (g.record.better === 'sum' ? `zuletzt: ${r.who}` : `${r.who} · ${date}`) : 'noch kein Rekord')));
  }));
  $('.js-stats').textContent = stats.matches ? `${stats.matches} ${stats.matches === 1 ? 'Spiel' : 'Spiele'} · ${stats.rounds} Runden auf diesem Gerät` : 'Noch keine Spiele auf diesem Gerät.';
}
let resetArmed = 0;
$('.js-reset-records').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!resetArmed) {
    b.textContent = 'Wirklich alle Rekorde löschen?';
    resetArmed = setTimeout(() => {
      resetArmed = 0;
      b.textContent = 'Rekorde löschen';
    }, 4000);
    return;
  }
  clearTimeout(resetArmed);
  resetArmed = 0;
  for (const k of Object.keys(records)) delete records[k];
  Object.assign(stats, { matches: 0, rounds: 0 });
  store.remove('records');
  store.remove('stats');
  b.textContent = 'Rekorde löschen';
  toast('Rekorde gelöscht.');
  renderRecords();
});

// ------------------------------------------------------------------
// Konfetti fürs Finale
// ------------------------------------------------------------------
const confetti = (() => {
  const cv = $('#confetti');
  const c = cv.getContext('2d');
  let parts = [];
  let id = 0;
  let t0 = 0;
  function frameC(t) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (cv.width !== w) {
      cv.width = w;
      cv.height = h;
    }
    c.clearRect(0, 0, w, h);
    const dt = 1 / 60;
    for (const q of parts) {
      q.vy += 260 * dt;
      q.vx *= 0.995;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.a += q.va * dt;
      c.save();
      c.translate(q.x, q.y);
      c.rotate(q.a);
      c.fillStyle = q.color;
      c.fillRect(-q.s / 2, -q.s / 4, q.s, q.s / 2);
      c.restore();
    }
    parts = parts.filter((q) => q.y < h + 20);
    if (parts.length && t - t0 < 7000) id = requestAnimationFrame(frameC);
    else c.clearRect(0, 0, w, h);
  }
  return {
    start(colors) {
      if (reduced) return;
      const w = window.innerWidth;
      const pal = [...colors, ...colors, COLORS.ink, COLORS.yellow, COLORS.pink];
      parts = Array.from({ length: 160 }, () => ({
        x: w / 2 + (Math.random() - 0.5) * w * 0.3,
        y: window.innerHeight * 0.35,
        vx: (Math.random() - 0.5) * 900,
        vy: -300 - Math.random() * 520,
        a: Math.random() * 6,
        va: (Math.random() - 0.5) * 12,
        s: 6 + Math.random() * 8,
        color: pal[Math.floor(Math.random() * pal.length)],
      }));
      t0 = performance.now();
      cancelAnimationFrame(id);
      id = requestAnimationFrame(frameC);
    },
    stop() {
      cancelAnimationFrame(id);
      parts = [];
      c.clearRect(0, 0, cv.width, cv.height);
    },
  };
})();

// ------------------------------------------------------------------
// Ton & Overlays
// ------------------------------------------------------------------
function syncMute() {
  $$('.js-mute').forEach((b) => {
    b.setAttribute('aria-label', settings.muted ? 'Ton an' : 'Ton aus');
    b.setAttribute('aria-pressed', String(settings.muted));
    b.querySelector('use').setAttribute('href', settings.muted ? '#i-mute' : '#i-sound');
  });
}
$$('.js-mute').forEach((b) => b.addEventListener('click', () => {
  settings.muted = !settings.muted;
  audio.setMuted(settings.muted);
  saveSettings();
  syncMute();
  if (!settings.muted) sfx.click();
}));
$$('[data-open]').forEach((b) => b.addEventListener('click', () => openOverlay($(`#ov-${b.dataset.open}`))));
$$('.overlay [data-close]').forEach((b) => b.addEventListener('click', () => closeOverlay(b.closest('.overlay'))));
$$('.overlay').forEach((ov) => ov.addEventListener('click', (e) => {
  if (e.target === ov) closeOverlay(ov);
}));

// ------------------------------------------------------------------
// Los geht's
// ------------------------------------------------------------------
syncMute();
history.replaceState({ s: 'start' }, '');
show('start', { history: 'none' });

// Test-Hook für automatisierte Browser-Tests (nur mit ?debug)
if (new URLSearchParams(location.search).has('debug')) {
  window.__ff = {
    get match() {
      return match;
    },
    get phase() {
      return phase;
    },
    get state() {
      return gstate;
    },
    get game() {
      return game;
    },
    press,
    settings,
  };
}
