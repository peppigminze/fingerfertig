// Browser-Test für fingerfertig: Lobby (Tasten + Felder), alle 8 Duelle, Finale, Rekorde, Mobile.
// Voraussetzung (einmalig): npm i --no-save playwright && npx playwright install chromium
// Aufruf: python3 -m http.server 8080 &  node tools/smoke.mjs http://localhost:8080/
// Optional: CHROME_PATH=/pfad/zu/chrome, falls ein installiertes Chrome statt des Playwright-Chromiums laufen soll.
import fs from 'node:fs';
import { chromium } from 'playwright';

const BASE = (process.argv[2] || 'http://localhost:8080/').replace(/\/?$/, '/') + 'index.html';
fs.mkdirSync('tools/shots', { recursive: true });
const OUT = 'tools/shots/ff';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const log = (...a) => console.log('[test]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newPage(vp, mobile) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${mobile ? 'm' : 'd'}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${mobile ? 'm' : 'd'}] PAGEERROR ${e.message}`));
  return { ctx, page };
}
const phase = (page) => page.evaluate(() => window.__ff.phase);
async function waitPhase(page, ph, timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if ((await phase(page)) === ph) return true; await sleep(50); }
  throw new Error(`Phase ${ph} nicht erreicht (ist ${await phase(page)})`);
}

// Spielt die laufende Runde mit allen Spielern (keys: Tasten je Spieler, null = Feld anklicken)
async function playRound(page, keys, shotName) {
  const id = await page.evaluate(() => window.__ff.game.id);
  const n = keys.length;
  const pressP = async (p) => {
    if (keys[p]) await page.keyboard.press(keys[p]);
    else await page.locator('.pad').nth(p).dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse', isPrimary: true });
  };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  await sleep(300);
  if (id === 'gruen') {
    await page.waitForFunction(() => window.__ff.state && window.__ff.state.greenAt > 0, null, { timeout: 9000 });
    if (shotName) await page.screenshot({ path: `${OUT}-${shotName}.png` });
    for (let p = 0; p < n; p++) { await sleep(60 + p * 40); await pressP(p); }
  } else if (id === 'zeit') {
    const target = await ev(() => window.__ff.state.target);
    await sleep(target - 600);
    if (shotName) await page.screenshot({ path: `${OUT}-${shotName}.png` });
    for (let p = 0; p < n; p++) { await sleep(120); await pressP(p); }
  } else if (id === 'rakete') {
    for (let i = 0; i < 32; i++) { for (let p = 0; p < n; p++) if (i < 30 - p * 4 || p === 0) await pressP(p); if (i === 15 && shotName) await page.screenshot({ path: `${OUT}-${shotName}.png` }); }
  } else if (id === 'ballon') {
    for (let i = 0; i < 14; i++) { for (let p = 0; p < n; p++) if (i < 8 + p * 3) await pressP(p); await sleep(40); }
    if (shotName) await page.screenshot({ path: `${OUT}-${shotName}.png` });
  } else if (id === 'ziel') {
    for (let p = 0; p < n; p++) { await sleep(500 + Math.random() * 600); await pressP(p); }
    if (shotName) await page.screenshot({ path: `${OUT}-${shotName}.png` });
  } else if (id === 'schnapp') {
    // richtige Schnapps per Hook auslösen, ein falscher Druck zum Testen
    let shot = false;
    for (let k = 0; k < 400; k++) {
      const info = await ev(() => { const s = window.__ff.state; if (!s) return null; const a = s.seq[s.idx], b = s.seq[s.idx - 1]; return { match: !!b && a.k === b.k && a.c === b.c, claimed: s.claimed, idx: s.idx, len: s.seq.length }; });
      if (!info || (await phase(page)) !== 'run') break;
      if (info.match && !info.claimed) { await pressP(k % n); if (!shot && shotName) { await page.screenshot({ path: `${OUT}-${shotName}.png` }); shot = true; } }
      if (k === 5) await pressP(n - 1); // absichtlich daneben
      await sleep(60);
    }
  } else if (id === 'zaehlen') {
    const cnt = await ev(() => window.__ff.state.count);
    await sleep(2500);
    if (shotName) await page.screenshot({ path: `${OUT}-${shotName}.png` });
    for (let i = 0; i < cnt; i++) await pressP(0);
    for (let i = 0; i < cnt + 2; i++) await pressP(1);
  } else if (id === 'bombe') {
    let shot = false;
    for (let k = 0; k < 300; k++) {
      if ((await phase(page)) !== 'run') break;
      const h = await ev(() => { const s = window.__ff.state; return s.boom ? -1 : s.holder; });
      if (h >= 0) await pressP(h);
      if (!shot && k > 3 && shotName) { await page.screenshot({ path: `${OUT}-${shotName}.png` }); shot = true; }
      await sleep(350);
    }
  }
  return id;
}

// ---------------- Desktop ----------------
{
  const { ctx, page } = await newPage({ width: 1280, height: 800 }, false);
  await page.goto(BASE + '?debug', { waitUntil: 'load' });
  await sleep(600);
  await page.screenshot({ path: `${OUT}-d-start.png` });
  await page.click('.js-new');
  await sleep(300);
  await page.keyboard.press('a');
  await page.keyboard.press('l');
  await page.keyboard.press('a'); // gleiche Taste nochmal → kein neuer Spieler
  await page.locator('.pad').nth(2).dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse', isPrimary: true });
  await sleep(300);
  const joined = await page.locator('.pcard.on').count();
  log('Lobby: beigetreten =', joined);
  // Namen ändern
  await page.click('.pcard.on .name >> nth=0');
  await page.fill('#name-input', 'Lena');
  await page.click('#name-form button[type="submit"]');
  await sleep(200);
  await page.screenshot({ path: `${OUT}-d-lobby.png` });
  // 8 Runden → jedes Duell genau einmal
  await page.click('#rounds-seg [data-rounds="8"]');
  await page.keyboard.press('Enter');
  await waitPhase(page, 'intro');
  await sleep(400);
  await page.screenshot({ path: `${OUT}-d-intro.png` });
  const keys = ['a', 'l', null];
  const played = [];
  for (let r = 0; r < 8; r++) {
    await waitPhase(page, 'intro');
    for (let p = 0; p < 3; p++) { if (keys[p]) await page.keyboard.press(keys[p]); else await page.locator('.pad').nth(p).dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse', isPrimary: true }); }
    await waitPhase(page, 'run', 6000);
    const id = await playRound(page, keys, `d-run-${r}`);
    played.push(id);
    await waitPhase(page, 'result', 20000);
    await sleep(500);
    await page.screenshot({ path: `${OUT}-d-result-${r}-${id}.png` });
    const head = await page.textContent('.js-r-head');
    log(`Runde ${r + 1}: ${id} → ${head} | Punkte`, await page.evaluate(() => window.__ff.match.scores.join(',')));
    if (r === 2) {
      // Pause testen
      await page.keyboard.press('Escape');
      await sleep(200);
      log('Pause offen:', await page.isVisible('#ov-pause'));
      await page.click('#ov-pause [data-act="resume"]');
      await sleep(200);
    }
    await sleep(1200);
    for (let p = 0; p < 3; p++) { if (keys[p]) await page.keyboard.press(keys[p]); else await page.locator('.pad').nth(p).dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse', isPrimary: true }); }
    await sleep(300);
  }
  log('Gespielt:', played.join(', '), '| alle verschieden:', new Set(played).size === 8);
  await page.waitForSelector('#scr-final:not([hidden])', { timeout: 10000 });
  await sleep(1200);
  await page.screenshot({ path: `${OUT}-d-final.png` });
  log('Finale:', await page.textContent('.js-f-title'));
  await page.click('.js-to-start');
  await sleep(300);
  await page.click('.js-records');
  await sleep(300);
  await page.screenshot({ path: `${OUT}-d-records.png` });
  await page.click('[data-back]:visible');
  await sleep(300);
  await page.click('[data-open="help"] >> nth=0');
  await sleep(300);
  await page.screenshot({ path: `${OUT}-d-help.png` });
  await ctx.close();
}

// ---------------- Mobile (2 Personen per Touch) ----------------
{
  const { ctx, page } = await newPage({ width: 390, height: 844 }, true);
  await page.goto(BASE + '?debug', { waitUntil: 'load' });
  await sleep(500);
  await page.screenshot({ path: `${OUT}-m-start.png` });
  await page.tap('.js-new');
  await sleep(300);
  const pads = page.locator('.pad');
  await pads.nth(0).tap();
  await pads.nth(1).tap();
  await sleep(200);
  await page.screenshot({ path: `${OUT}-m-lobby.png` });
  await page.tap('#rounds-seg [data-rounds="5"]');
  await page.tap('.js-start');
  await waitPhase(page, 'intro');
  await sleep(300);
  await page.screenshot({ path: `${OUT}-m-intro.png` });
  await pads.nth(0).tap();
  await pads.nth(1).tap();
  await waitPhase(page, 'run', 6000);
  const id = await page.evaluate(() => window.__ff.game.id);
  // Touch: je nach Spiel ein paar Mal tippen
  for (let i = 0; i < 10; i++) { await pads.nth(i % 2).tap(); await sleep(120); }
  await page.screenshot({ path: `${OUT}-m-run.png` });
  await waitPhase(page, 'result', 20000).catch(async () => { await page.evaluate(() => { const s = window.__ff.state; if (s && 'holder' in s) {} }); });
  await sleep(500);
  await page.screenshot({ path: `${OUT}-m-result.png` });
  log('Mobile Runde:', id, await phase(page));
  await ctx.close();
}

await browser.close();
console.log('Fehler in der Konsole:', errors.length ? errors : 'keine');
process.exit(errors.length ? 1 : 0);
