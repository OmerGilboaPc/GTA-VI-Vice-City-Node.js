// 2D overlay mini-games: basketball shootout, darts, pier fishing and the "Neon Drift" arcade cabinet.
import { clamp, formatMoney } from '../core/math.js';

const FISH = [
  ['Snapper', 40, 0.35], ['Grouper', 80, 0.25], ['Mahi-Mahi', 140, 0.15], ['Tarpon', 260, 0.1], ['Sailfish', 500, 0.05], ['Old Boot', 0, 0.1],
];

export class MiniGames {
  constructor(game) {
    this.game = game; this.active = null;
    const root = document.getElementById('ui');
    this.box = document.createElement('div'); this.box.className = 'minigame';
    this.box.innerHTML = '<div class="mg-title"></div><canvas width="720" height="440"></canvas><div class="mg-help"></div>';
    root.appendChild(this.box);
    this.cv = this.box.querySelector('canvas'); this.ctx = this.cv.getContext('2d');
    this.title = this.box.querySelector('.mg-title'); this.help = this.box.querySelector('.mg-help');
    this.mouse = { x: 360, y: 220, click: false };
    this.cv.addEventListener('mousemove', (e) => { const r = this.cv.getBoundingClientRect(); this.mouse.x = (e.clientX - r.left) * 720 / r.width; this.mouse.y = (e.clientY - r.top) * 440 / r.height; });
    this.cv.addEventListener('mousedown', () => { this.mouse.click = true; });
  }

  start(kind, poi) {
    const g = this.game;
    this.active = { kind, poi, t: 0, score: 0, state: 'play' };
    const titles = { basketball: 'Hoops Shootout', darts: 'Darts — 10 throws', fishing: 'Pier Fishing', arcade: 'NEON DRIFT' };
    const helps = {
      basketball: '<kbd>Space</kbd> shoot when the meter is in the green · 45 seconds · $15 per basket',
      darts: 'Move the mouse to aim · <kbd>Click</kbd> to throw · hold steady!',
      fishing: 'Hold <kbd>Space</kbd> to cast · strike with <kbd>Space</kbd> on a bite · hold to reel, release when the line is tight',
      arcade: '<kbd>A</kbd>/<kbd>D</kbd> or ←/→ to dodge · grab coins · 1 credit = $5',
    };
    this.title.textContent = titles[kind]; this.help.innerHTML = helps[kind] + ' · <kbd>Esc</kbd> quit';
    this.box.classList.add('on');
    g.input.unlock();
    g.audio.duck(true);
    const a = this.active;
    if (kind === 'basketball') Object.assign(a, { time: 45, meter: 0, dir: 1, ball: null, made: 0, shots: 0 });
    if (kind === 'darts') Object.assign(a, { throws: 10, darts: [], wob: 0 });
    if (kind === 'fishing') Object.assign(a, { phase: 'ready', power: 0, wait: 0, bite: 0, tension: 0, reel: 0, fish: null, caught: [] });
    if (kind === 'arcade') { if (!g.state.spend(5)) { this.stop(); g.hud.notify('Need $5 for a credit.'); return; } Object.assign(a, { x: 360, obs: [], coins: [], speed: 220, spawn: 0, dead: false, dist: 0 }); }
  }

  stop() {
    const g = this.game, a = this.active; if (!a) return;
    this.box.classList.remove('on'); this.active = null;
    g.audio.duck(false); g.menus.relock();
    let pay = 0;
    if (a.kind === 'basketball') { pay = a.made * 15; g.state.data.stats.hoops += a.made; g.state.data.best.hoops = Math.max(g.state.data.best.hoops || 0, a.made); }
    if (a.kind === 'darts') pay = a.score >= 400 ? 500 : a.score >= 250 ? 150 : a.score >= 150 ? 40 : 0;
    if (a.kind === 'fishing') pay = a.caught.reduce((s, f) => s + f[1], 0);
    if (a.kind === 'arcade') { pay = Math.floor(a.score / 50) * 5; g.state.data.best.arcade = Math.max(g.state.data.best.arcade || 0, a.score); }
    if (pay > 0) { g.state.addMoney(pay); g.audio.sfx('cash'); }
    g.hud.notify(`${this.title.textContent}: score <b>${Math.round(a.score)}</b>${pay ? ` · won <b>${formatMoney(pay)}</b>` : ''}`);
  }

  update(dt) {
    const a = this.active; if (!a) return;
    const I = this.game.input;
    if (I.hit('Escape')) return this.stop();
    a.t += dt;
    this[a.kind](a, dt, I);
    this.mouse.click = false;
  }

  // ---------------- basketball ----------------
  basketball(a, dt, I) {
    const c = this.ctx, au = this.game.audio;
    a.time -= dt;
    if (a.time <= 0 && !a.ball) return this.stop();
    a.meter += a.dir * dt * (1.3 + a.made * 0.04); if (a.meter > 1) { a.meter = 1; a.dir = -1; } if (a.meter < 0) { a.meter = 0; a.dir = 1; }
    const green = [0.72 - Math.min(0.12, a.made * 0.006), 0.86];
    if (I.hit('Space') && !a.ball) { const good = a.meter > green[0] && a.meter < green[1]; const close = Math.abs(a.meter - (green[0] + green[1]) / 2) < 0.2; a.ball = { t: 0, good, close, power: a.meter }; a.shots++; au.sfx('swish'); }
    // draw court
    const sky = c.createLinearGradient(0, 0, 0, 440); sky.addColorStop(0, '#2a1250'); sky.addColorStop(1, '#ff6aa0'); c.fillStyle = sky; c.fillRect(0, 0, 720, 440);
    c.fillStyle = '#c86a3a'; c.fillRect(0, 330, 720, 110);
    c.strokeStyle = '#fff'; c.lineWidth = 3; c.beginPath(); c.arc(560, 440, 140, Math.PI, Math.PI * 1.5); c.stroke();
    // backboard & hoop
    c.fillStyle = '#eee'; c.fillRect(600, 110, 10, 90); c.fillStyle = '#333'; c.fillRect(606, 200, 6, 140);
    c.strokeStyle = '#ff4020'; c.lineWidth = 4; c.beginPath(); c.moveTo(540, 170); c.lineTo(600, 170); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1; for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(542 + i * 11, 170); c.lineTo(552 + i * 7, 205); c.stroke(); }
    // shooter
    c.fillStyle = '#1a1a1a'; c.fillRect(140, 250, 26, 80); c.beginPath(); c.arc(153, 238, 13, 0, 7); c.fillStyle = '#8d5a3b'; c.fill();
    // ball
    if (a.ball) {
      const b = a.ball; b.t += dt * 1.25;
      const ex = b.good ? 570 : b.close ? 560 + (b.power > 0.8 ? 40 : -30) : 360 + b.power * 300, ey = b.good ? 175 : b.close ? 168 : 330;
      const x = 165 + (ex - 165) * b.t, y = 230 + (ey - 230) * b.t - Math.sin(b.t * Math.PI) * 220;
      c.beginPath(); c.arc(x, y, 12, 0, 7); c.fillStyle = '#ff7a20'; c.fill(); c.strokeStyle = '#3a1a00'; c.lineWidth = 2; c.stroke();
      if (b.t >= 1) { if (b.good) { a.made++; a.score = a.made; au.sfx('swish'); this.flash = 0.5; } else au.sfx('bounce'); a.ball = null; }
    }
    // meter
    c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(40, 60, 28, 260);
    c.fillStyle = '#3aff8a'; c.fillRect(40, 60 + (1 - green[1]) * 260, 28, (green[1] - green[0]) * 260);
    c.fillStyle = '#fff'; c.fillRect(34, 60 + (1 - a.meter) * 260 - 3, 40, 6);
    c.fillStyle = '#fff'; c.font = 'bold 28px Inter, sans-serif'; c.fillText(`${a.made} / ${a.shots}`, 300, 50); c.font = '20px Inter, sans-serif'; c.fillText(`${Math.max(0, a.time).toFixed(1)}s`, 620, 50);
    if (this.flash > 0) { this.flash -= dt; c.fillStyle = '#3aff8a'; c.font = 'bold 44px Inter, sans-serif'; c.fillText('SWISH!', 300, 120); }
  }

  // ---------------- darts ----------------
  darts(a, dt) {
    const c = this.ctx, au = this.game.audio, cx = 360, cy = 220, R = 180;
    c.fillStyle = '#1a1020'; c.fillRect(0, 0, 720, 440);
    // board: 20 segments, double & treble rings
    const order = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
    for (let i = 0; i < 20; i++) {
      const a0 = (i - 0.5) / 20 * Math.PI * 2 - Math.PI / 2, a1 = (i + 0.5) / 20 * Math.PI * 2 - Math.PI / 2;
      for (const [r0, r1, col] of [[0, R * 0.95, i % 2 ? '#f0e6c8' : '#1a1a1a'], [R * 0.58, R * 0.63, i % 2 ? '#20a050' : '#d02030'], [R * 0.9, R * 0.95, i % 2 ? '#20a050' : '#d02030']]) {
        c.beginPath(); c.arc(cx, cy, r1, a0, a1); c.arc(cx, cy, r0, a1, a0, true); c.closePath(); c.fillStyle = col; c.fill();
      }
      c.fillStyle = '#fff'; c.font = '16px Inter, sans-serif'; const am = i / 20 * Math.PI * 2 - Math.PI / 2; c.fillText(order[i], cx + Math.cos(am) * R * 1.08 - 8, cy + Math.sin(am) * R * 1.08 + 6);
    }
    c.beginPath(); c.arc(cx, cy, R * 0.09, 0, 7); c.fillStyle = '#20a050'; c.fill(); c.beginPath(); c.arc(cx, cy, R * 0.04, 0, 7); c.fillStyle = '#d02030'; c.fill();
    for (const d of a.darts) { c.fillStyle = '#40e0ff'; c.beginPath(); c.arc(d[0], d[1], 4, 0, 7); c.fill(); }
    // wobbling aim
    a.wob += dt;
    const wx = this.mouse.x + Math.sin(a.wob * 2.3) * 22 + Math.sin(a.wob * 5.1) * 8, wy = this.mouse.y + Math.cos(a.wob * 1.9) * 22 + Math.sin(a.wob * 4.3) * 8;
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.arc(wx, wy, 10, 0, 7); c.moveTo(wx - 16, wy); c.lineTo(wx + 16, wy); c.moveTo(wx, wy - 16); c.lineTo(wx, wy + 16); c.stroke();
    if (this.mouse.click && a.throws > 0) {
      a.throws--; a.darts.push([wx, wy]); au.sfx('hit');
      const dx = wx - cx, dy = wy - cy, r = Math.hypot(dx, dy) / R;
      let pts = 0;
      if (r < 0.04) pts = 50; else if (r < 0.09) pts = 25; else if (r < 0.95) {
        let ang = Math.atan2(dy, dx) + Math.PI / 2; if (ang < 0) ang += Math.PI * 2;
        const seg = order[Math.round(ang / (Math.PI * 2) * 20) % 20];
        pts = seg * (r > 0.58 && r < 0.63 ? 3 : r > 0.9 ? 2 : 1);
      }
      a.score += pts; a.last = pts;
    }
    c.fillStyle = '#fff'; c.font = 'bold 26px Inter, sans-serif'; c.fillText(`Score ${a.score}`, 20, 40); c.font = '18px Inter, sans-serif'; c.fillText(`Darts left ${a.throws}${a.last != null ? ` · last ${a.last}` : ''}`, 20, 68);
    c.fillText('400+ = $500 · 250+ = $150 · 150+ = $40', 20, 425);
    if (a.throws <= 0) { a.endT = (a.endT || 0) + dt; if (a.endT > 1.2) this.stop(); }
  }

  // ---------------- fishing ----------------
  fishing(a, dt, I) {
    const c = this.ctx, au = this.game.audio;
    const night = this.game.sky.isNight;
    const sky = c.createLinearGradient(0, 0, 0, 200); sky.addColorStop(0, night ? '#0a0a30' : '#4aa0ff'); sky.addColorStop(1, night ? '#402060' : '#ffb0a0');
    c.fillStyle = sky; c.fillRect(0, 0, 720, 200);
    const sea = c.createLinearGradient(0, 200, 0, 440); sea.addColorStop(0, '#1aa0b0'); sea.addColorStop(1, '#063a5a'); c.fillStyle = sea; c.fillRect(0, 200, 720, 240);
    for (let i = 0; i < 12; i++) { c.strokeStyle = 'rgba(255,255,255,0.2)'; c.beginPath(); const y = 215 + i * 18; c.moveTo(0, y); for (let x = 0; x <= 720; x += 20) c.lineTo(x, y + Math.sin(x * 0.03 + a.t * 2 + i) * 3); c.stroke(); }
    c.fillStyle = '#6a4a30'; c.fillRect(0, 180, 160, 30); // pier
    c.strokeStyle = '#222'; c.lineWidth = 3; c.beginPath(); c.moveTo(120, 180); c.lineTo(190, 90); c.stroke(); // rod
    const bx = 200 + a.power * 460, by = 212 + Math.sin(a.t * 3) * 3 + (a.phase === 'bite' ? 8 + Math.sin(a.t * 30) * 4 : 0);
    if (a.phase !== 'ready' && a.phase !== 'cast') { c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 1; c.beginPath(); c.moveTo(190, 90); c.quadraticCurveTo((190 + bx) / 2, 140 + a.tension * -40, bx, by); c.stroke(); c.fillStyle = '#ff3030'; c.beginPath(); c.arc(bx, by, 6, 0, 7); c.fill(); }
    c.fillStyle = '#fff'; c.font = 'bold 22px Inter, sans-serif';
    if (a.phase === 'ready') {
      c.fillText('Hold SPACE to cast', 260, 120);
      if (I.key('Space')) { a.phase = 'cast'; a.power = 0; }
    } else if (a.phase === 'cast') {
      a.power = Math.min(1, a.power + dt * 0.8);
      c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(260, 100, 200, 16); c.fillStyle = '#3aff8a'; c.fillRect(260, 100, 200 * a.power, 16);
      if (!I.key('Space')) { a.phase = 'wait'; a.wait = 2 + Math.random() * 5 * (1.3 - a.power * 0.6); au.sfx('splash'); }
    } else if (a.phase === 'wait') {
      a.wait -= dt; c.fillText('Waiting for a bite…', 260, 120);
      if (a.wait <= 0) { a.phase = 'bite'; a.bite = 0.9; au.sfx('reel'); }
    } else if (a.phase === 'bite') {
      a.bite -= dt; c.fillStyle = '#ffd23a'; c.font = 'bold 54px Inter, sans-serif'; c.fillText('!', bx - 8, by - 30);
      if (I.hit('Space')) {
        let r = Math.random(), f = FISH[0]; for (const x of FISH) { if (r < x[2]) { f = x; break; } r -= x[2]; }
        a.fish = f; a.phase = 'reel'; a.reel = 0; a.tension = 0.3; a.pull = 0.6 + f[1] / 400;
      } else if (a.bite <= 0) { a.phase = 'ready'; a.msg = 'It got away…'; a.msgT = 1.5; a.power = 0; }
    } else if (a.phase === 'reel') {
      const reeling = I.key('Space');
      a.tension += (reeling ? 0.55 : -0.7) * dt + (Math.random() - 0.4) * a.pull * dt * 1.4;
      a.tension = clamp(a.tension, 0, 1.05);
      if (reeling && a.tension < 0.92) a.reel += dt * 0.22 / a.pull;
      a.power = Math.max(0, a.power - (reeling ? dt * 0.08 : 0));
      c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(220, 60, 280, 18); c.fillStyle = a.tension > 0.85 ? '#ff4040' : '#3aff8a'; c.fillRect(220, 60, 280 * Math.min(1, a.tension), 18);
      c.fillStyle = '#fff'; c.font = '16px Inter, sans-serif'; c.fillText('line tension', 220, 54);
      c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(220, 90, 280, 10); c.fillStyle = '#40c0ff'; c.fillRect(220, 90, 280 * Math.min(1, a.reel), 10);
      if (a.tension >= 1.04) { a.phase = 'ready'; a.msg = 'SNAP! The line broke.'; a.msgT = 2; a.power = 0; au.sfx('hit'); }
      else if (a.tension <= 0.01 && a.reel > 0.05) { a.phase = 'ready'; a.msg = 'Slack line — it escaped.'; a.msgT = 2; a.power = 0; }
      else if (a.reel >= 1) { a.caught.push(a.fish); a.score += a.fish[1]; this.game.state.data.stats.fish++; a.phase = 'ready'; a.msg = `Caught a ${a.fish[0]}! ${a.fish[1] ? formatMoney(a.fish[1]) : ''}`; a.msgT = 2.5; a.power = 0; au.sfx('pickup'); }
    }
    if (a.msgT > 0) { a.msgT -= dt; c.fillStyle = '#fff'; c.font = 'bold 26px Inter, sans-serif'; c.fillText(a.msg, 220, 170); }
    c.font = '18px Inter, sans-serif'; c.fillStyle = '#fff'; c.fillText(`Catch: ${a.caught.length} · value ${formatMoney(a.score)}`, 20, 30);
  }

  // ---------------- arcade: Neon Drift ----------------
  arcade(a, dt, I) {
    const c = this.ctx, au = this.game.audio;
    c.fillStyle = '#080014'; c.fillRect(0, 0, 720, 440);
    // perspective grid road
    const roadL = 180, roadR = 540;
    c.strokeStyle = '#ff2fa0'; c.lineWidth = 2;
    for (let i = 0; i < 14; i++) { const y = ((i * 40 + a.dist * 0.8) % 560) - 60; c.globalAlpha = clamp(y / 440, 0.1, 1); c.beginPath(); c.moveTo(roadL, y); c.lineTo(roadR, y); c.stroke(); }
    c.globalAlpha = 1; c.strokeStyle = '#30f0ff'; c.lineWidth = 4; c.beginPath(); c.moveTo(roadL, 0); c.lineTo(roadL, 440); c.moveTo(roadR, 0); c.lineTo(roadR, 440); c.stroke();
    if (!a.dead) {
      a.dist += a.speed * dt; a.speed += dt * 9; a.score += dt * a.speed * 0.1;
      const mv = (I.key('KeyD') || I.key('ArrowRight') ? 1 : 0) - (I.key('KeyA') || I.key('ArrowLeft') ? 1 : 0);
      a.x = clamp(a.x + mv * 380 * dt, roadL + 22, roadR - 22);
      a.spawn -= dt;
      if (a.spawn <= 0) { a.spawn = Math.max(0.28, 0.9 - a.speed / 1200); a.obs.push({ x: roadL + 30 + Math.random() * (roadR - roadL - 60), y: -40, w: 40 + Math.random() * 50 }); if (Math.random() < 0.5) a.coins.push({ x: roadL + 30 + Math.random() * (roadR - roadL - 60), y: -80 }); }
      for (const o of a.obs) { o.y += a.speed * dt; if (Math.abs(o.y - 380) < 26 && Math.abs(o.x - a.x) < o.w / 2 + 16) { a.dead = true; au.sfx('crash'); } }
      for (const k of a.coins) { k.y += a.speed * dt; if (!k.got && Math.abs(k.y - 380) < 24 && Math.abs(k.x - a.x) < 26) { k.got = true; a.score += 100; au.blip(1800, 0.06, 0.15, 'square'); } }
      a.obs = a.obs.filter((o) => o.y < 480); a.coins = a.coins.filter((k) => k.y < 480 && !k.got);
    } else { a.deadT = (a.deadT || 0) + dt; if (a.deadT > 2.2) return this.stop(); }
    for (const o of a.obs) { c.fillStyle = '#ff3060'; c.shadowColor = '#ff3060'; c.shadowBlur = 12; c.fillRect(o.x - o.w / 2, o.y - 14, o.w, 28); }
    for (const k of a.coins) { c.fillStyle = '#ffd23a'; c.shadowColor = '#ffd23a'; c.beginPath(); c.arc(k.x, k.y, 9, 0, 7); c.fill(); }
    c.shadowColor = '#30f0ff'; c.fillStyle = a.dead ? '#888' : '#30f0ff'; c.beginPath(); c.moveTo(a.x, 360); c.lineTo(a.x + 16, 400); c.lineTo(a.x - 16, 400); c.closePath(); c.fill();
    c.shadowBlur = 0; c.fillStyle = '#fff'; c.font = 'bold 24px "Courier New", monospace'; c.fillText(`SCORE ${Math.floor(a.score)}`, 20, 34); c.fillText(`HI ${this.game.state.data.best.arcade || 0}`, 560, 34);
    if (a.dead) { c.fillStyle = '#ff3060'; c.font = 'bold 48px "Courier New", monospace'; c.fillText('GAME OVER', 230, 220); }
  }
}
