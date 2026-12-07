// Automated smoke test for the debug menu, cheats and phone. Run against a served build:
//   npm run build && npx vite preview --port 4173 &
//   node tools/debug-smoke.mjs [url] [screenshotDir]
// It loads the game in headless Chromium, then:
//  1. phone: opens the phone with T, types a cheat code in the Cheats app, closes it and checks
//     that the keyboard drives the player again (the old "keyboard dead after a cheat" bug);
//  2. runs every cheat code;
//  3. runs every debug-menu action (buttons, toggles, sliders, selects, list items) and the
//     scenarios, stepping the game between them, and reports any action that throws or logs an error.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const url = process.argv[2] || 'http://localhost:4173/';
const shots = process.argv[3] || null;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto(url);
await page.waitForFunction(() => ['Ready'].includes(document.getElementById('ld-label')?.textContent) || document.getElementById('ld-label')?.textContent.startsWith('Error'), null, { timeout: 300000 });
await page.evaluate(() => { document.getElementById('loading').classList.add('done'); const g = window.__game; g.running = false; g.onStart(); });
const step = (n = 3) => page.evaluate((n) => { const g = window.__game; g.noRender = true; for (let i = 0; i < n; i++) g.frame(1 / 30); g.noRender = false; }, n);
let fails = 0;
const check = (ok, name, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); if (!ok) fails++; };

// ---------- 1. phone + cheat entry ----------
await step(2);
await page.keyboard.press('KeyT'); await step(2);
check(await page.evaluate(() => window.__game.phone.isOpen), 'T opens the phone');
check(await page.evaluate(() => window.__game.input.blocked), 'gameplay input blocked while the phone is open');
await page.evaluate(() => window.__game.phone.show('cheats')); await step(1);
await page.focus('.ph-cheat input');
await page.keyboard.type('bigmoney');
const before = await page.evaluate(() => window.__game.state.money);
await page.keyboard.press('Enter'); await step(1);
const after = await page.evaluate(() => window.__game.state.money);
check(after - before === 50000, 'typing BIGMONEY + Enter in the Cheats app works', `${before} -> ${after}`);
check(await page.evaluate(() => window.__game.phone.isOpen), 'phone stays open after a typed code (P/T/M typed in the field did not close it)');
await page.keyboard.press('Escape'); await step(2);
check(!(await page.evaluate(() => window.__game.phone.isOpen)), 'Esc in the code field closes the phone');
check(!(await page.evaluate(() => document.activeElement && document.activeElement.tagName === 'INPUT')), 'no text field keeps focus after closing');
const p0 = await page.evaluate(() => { const p = window.__game.player.pos; return [p.x, p.z]; });
await page.keyboard.down('KeyW'); await step(30); await page.keyboard.up('KeyW');
const p1 = await page.evaluate(() => { const p = window.__game.player.pos; return [p.x, p.z]; });
check(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 1, 'W moves the player after using the phone', `moved ${Math.hypot(p1[0] - p0[0], p1[1] - p0[1]).toFixed(1)} m`);
// every phone app opens without errors
const apps = await page.evaluate(() => { const g = window.__game, out = []; for (const a of ['home', 'contacts', 'jobs', 'races', 'props', 'radio', 'cheats']) { try { g.phone.open(a); out.push([a, g.phone.el.querySelectorAll('.ph-item').length]); } catch (e) { out.push([a, 'ERR ' + e.message]); } } g.phone.close(true); return out; });
check(apps.every(([, n]) => typeof n === 'number' && n > 0), 'every phone app renders', JSON.stringify(apps));
await step(2);
check(!(await page.evaluate(() => window.__game.menus.open)), 'the pause menu did not open by itself');

// ---------- 2. every cheat ----------
const cheatRes = await page.evaluate(() => {
  const g = window.__game, bad = []; g.noRender = true;
  for (const c of g.cheats.list) { try { g.cheats.activate(c); for (let i = 0; i < 3; i++) g.frame(1 / 30); if (g.cheats.stateOf(c) === true) g.cheats.activate(c); } catch (e) { bad.push(c.code + ': ' + e.message); } }
  g.timeScale = 1; g.weather.locked = false; g.noRender = false;
  return bad;
});
check(!cheatRes.length, `all cheat codes run`, cheatRes.join(' | '));

// ---------- 3. debug menu ----------
await page.keyboard.press('F1'); await step(2);
check(await page.evaluate(() => window.__game.debugMenu.open), 'F1 opens the debug menu');
if (shots) { await page.evaluate(() => window.__game.frame(1 / 30)); await page.screenshot({ path: `${shots}/debug-menu.png` }); }
const res = await page.evaluate(async () => {
  const g = window.__game; g.noRender = true;
  const acts = g.debug.actions(), bad = [];
  const e0 = g.debugLog.errorCount; let soft = 0;
  for (const a of acts) {
    const before = g.debugLog.errorCount;
    try { a.run(); for (let i = 0; i < 2; i++) g.frame(1 / 30); } catch (e) { if (!e.soft) bad.push(`${a.id}: ${e.message}`); else soft++; }
    if (g.debugLog.errorCount > before) bad.push(`${a.id}: logged ${g.debugLog.entries.filter((x) => x.kind === 'error').slice(-1)[0]?.info}`);
    // keep the session sane between actions
    if (g.player.dead) { g.player.dead = false; g.player.health = 100; }
    if (g.minigames.active) g.minigames.stop();
    if (g.menus.open) g.menus.close();
    if (g.menus.dialog.classList.contains('on')) g.menus.closeDialog();
    if (g.photo) g.photoMode(false);
    if (g.phone.isOpen) g.phone.close(true);
    if (g.debugMenu && !g.debugMenu.open) g.debugMenu.show();
  }
  return { n: acts.length, bad, soft, errs: g.debugLog.errorCount - e0 };
});
check(!res.bad.length, `${res.n} debug actions run (${res.soft} skipped by a precondition)`, res.bad.slice(0, 20).join('\n      '));
const scen = await page.evaluate(() => {
  const g = window.__game, bad = []; g.noRender = true;
  const sc = g.debug.sections.get('Scenarios').items.filter((i) => i.type === 'button');
  for (const s of sc) { try { s.run(g); for (let i = 0; i < 5; i++) g.frame(1 / 30); } catch (e) { if (!e.soft) bad.push(`${s.label}: ${e.message}`); } if (g.player.dead) { g.player.dead = false; g.player.health = 100; } }
  g.noRender = false;
  return { n: sc.length, bad };
});
check(!scen.bad.length, `${scen.n} scenarios run`, scen.bad.join(' | '));
await page.evaluate(() => window.__game.debugMenu.close()); await step(2);
check(!(await page.evaluate(() => window.__game.input.blocked)), 'closing the debug menu returns input to the game');
console.log(errors.length ? `console errors (${errors.length}):\n  ` + [...new Set(errors)].slice(0, 15).join('\n  ') : 'no console errors');
await browser.close();
process.exit(fails ? 1 : 0);
