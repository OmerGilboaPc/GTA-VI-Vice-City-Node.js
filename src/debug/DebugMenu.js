// Developer debug menu (F1 or `): renders everything in the DebugRegistry as a searchable,
// tabbed side panel. Right-click a control to star it (Favorites tab) or, for live values,
// pin it to the watch panel that stays on screen after the menu closes.
const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; parent?.appendChild(e); return e; };
const LS = { fav: 'pl.dbg.fav', pins: 'pl.dbg.pins', pause: 'pl.dbg.pause', watch: 'pl.dbg.watch', tab: 'pl.dbg.tab' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const fmtNum = (v, step) => (step >= 1 ? String(Math.round(v)) : Number(v).toFixed(step >= 0.1 ? 1 : 2));

export class DebugMenu {
  constructor(game, registry) {
    this.game = game; this.reg = registry;
    this.open = false;
    this.pauseWhileOpen = load(LS.pause, true);
    this.favs = new Set(load(LS.fav, []));
    this.pins = load(LS.pins, ['performance/frame/fps', 'player/state/position']);
    this.watchOn = load(LS.watch, false);
    this.tab = load(LS.tab, 'Player');
    this.query = '';
    this.rows = [];
    this._refreshT = 0; this._renderedVersion = -1;
    const root = document.getElementById('ui');
    this.root = el('div', 'dbg', root);
    this.root.innerHTML = `
      <div class="dbg-head">
        <div class="dbg-title">DEBUG <span>PARADISE LOST</span></div>
        <input class="dbg-search" placeholder="Search everything…  ( / )" spellcheck="false">
        <label class="dbg-chk"><input type="checkbox" class="dbg-pause"> Pause</label>
        <label class="dbg-chk"><input type="checkbox" class="dbg-watchchk"> Watch</label>
        <button class="dbg-x" title="Close (F1 / Esc)">✕</button>
      </div>
      <div class="dbg-main"><nav class="dbg-rail"></nav><div class="dbg-body"></div></div>
      <div class="dbg-foot"><span class="dbg-msg"></span><span class="dbg-hint">Right-click: ★ favourite / 📌 pin · F1 or \` toggles · Esc closes</span></div>`;
    this.rail = this.root.querySelector('.dbg-rail');
    this.body = this.root.querySelector('.dbg-body');
    this.msg = this.root.querySelector('.dbg-msg');
    this.search = this.root.querySelector('.dbg-search');
    const pause = this.root.querySelector('.dbg-pause'), watch = this.root.querySelector('.dbg-watchchk');
    pause.checked = this.pauseWhileOpen; watch.checked = this.watchOn;
    pause.onchange = () => { this.pauseWhileOpen = pause.checked; save(LS.pause, pause.checked); this.applyPause(); };
    watch.onchange = () => { this.watchOn = watch.checked; save(LS.watch, watch.checked); };
    this.root.querySelector('.dbg-x').onclick = () => this.close();
    this.search.addEventListener('input', () => { this.query = this.search.value.trim().toLowerCase(); this.render(); });
    // keys typed in the menu never reach the game; F1 / ` / Esc still work
    this.root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); if (this.search === document.activeElement && this.search.value) { this.search.value = ''; this.query = ''; this.render(); } else this.close(); }
      if (e.code === 'F1' || (e.code === 'Backquote' && e.target.tagName !== 'INPUT')) { e.preventDefault(); this.close(); }
    });
    this.root.inert = true;
    this.watch = el('div', 'dbg-watch', root);
  }

  // the game stays paused while this is true
  get pausing() { return this.open && this.pauseWhileOpen; }
  applyPause() { const g = this.game; g.paused = this.pausing || g.menus.open || (g.menus.dialog.classList.contains('on') && g.paused); }

  toggle() { if (this.open) this.close(); else this.show(); }
  show(tab) {
    const g = this.game;
    if (g.phone.isOpen) g.phone.close(true);
    if (tab) this.tab = tab;
    this.open = true; this.root.classList.add('on'); this.root.inert = false;
    g.input.unlock(); this.applyPause();
    this.render();
  }
  close() {
    const g = this.game;
    if (this.root.contains(document.activeElement)) document.activeElement.blur();
    this.open = false; this.root.classList.remove('on'); this.root.inert = true;
    this.applyPause();
    g.menus.relock();
  }

  say(text, bad = false) { this.msg.textContent = text; this.msg.className = 'dbg-msg' + (bad ? ' bad' : ' ok'); clearTimeout(this._msgT); this._msgT = setTimeout(() => { this.msg.textContent = ''; }, 3500); }
  exec(label, fn) {
    try { const r = fn(); this.say(`✓ ${label}${typeof r === 'string' ? ' — ' + r : ''}`); }
    catch (e) { if (!e.soft) console.error(e); this.say(`${e.soft ? '!' : '✗'} ${label}: ${e.message}`, true); }
    this.sync();
  }

  update(dt) {
    const g = this.game, I = g.input;
    if (g.started && (I.ui('F1') || I.ui('Backquote'))) this.toggle();
    if (this.open && I.ui('Escape')) { this.close(); I.pressed.delete('Escape'); }
    if (this.open && I.ui('Slash')) requestAnimationFrame(() => this.search.focus());
    this._refreshT -= dt;
    if (this._refreshT <= 0) {
      this._refreshT = 0.2;
      if (this.open) { if (this._renderedVersion !== this.reg.version && document.activeElement?.closest?.('.dbg') == null) this.render(); else this.sync(); }
      this.updateWatch();
    }
  }

  // ---------- rendering ----------
  render() {
    const g = this.game;
    this._renderedVersion = this.reg.version;
    const sections = this.reg.ordered();
    this.rail.innerHTML = '';
    const tabs = [{ name: 'Favorites', icon: '★' }, ...sections];
    for (const s of tabs) {
      const b = el('button', s.name === this.tab && !this.query ? 'on' : '', this.rail, `<i>${s.icon}</i><span>${s.name}</span>`);
      b.onclick = () => { this.tab = s.name; save(LS.tab, s.name); this.search.value = ''; this.query = ''; this.render(); };
    }
    this.body.innerHTML = ''; this.rows = [];
    let items;
    if (this.query) {
      const q = this.query;
      items = this.reg.all().filter((it) => `${it.section} ${it.group} ${it.label} ${it.desc || ''} ${it.tags || ''}`.toLowerCase().includes(q)
        || (it.type === 'list' && safe(() => it.items(g), []).some((x) => x.label.toLowerCase().includes(q))));
      el('h2', '', this.body, `Search: “${this.query}” <small>${items.length} results</small>`);
    } else if (this.tab === 'Favorites') {
      items = this.reg.all().filter((it) => this.favs.has(it.id));
      el('h2', '', this.body, 'Favorites');
      if (!items.length) el('p', 'dbg-empty', this.body, 'Right-click any control to add it here.');
    } else {
      const s = this.reg.sections.get(this.tab) || sections[0];
      if (!s) return;
      this.tab = s.name;
      items = s.items;
      el('h2', '', this.body, `${s.icon} ${s.name}`);
    }
    let group = null, grid = null, groupEl = this.body;
    const showSection = !!this.query || this.tab === 'Favorites';
    for (const it of items) {
      const gname = showSection ? `${it.section}${it.group ? ' › ' + it.group : ''}` : it.group;
      if (gname !== group) { group = gname; grid = null; groupEl = el('div', 'dbg-group', this.body); if (gname) el('h3', '', groupEl, gname); }
      if (it.type === 'button') {
        if (!grid) grid = el('div', 'dbg-grid', groupEl);
        this.renderItem(it, grid);
      } else { grid = null; this.renderItem(it, groupEl); }
    }
    this.sync();
  }

  renderItem(it, parent) {
    const g = this.game;
    const star = () => (this.favs.has(it.id) ? '<i class="dbg-star">★</i>' : '');
    const ctx = (node) => node.addEventListener('contextmenu', (e) => { e.preventDefault(); this.toggleFav(it); });
    let row;
    switch (it.type) {
      case 'button': {
        row = el('button', 'dbg-btn' + (it.danger ? ' danger' : ''), parent, `${star()}${it.label}`);
        if (it.desc) row.title = it.desc;
        row.onclick = () => { if (it.danger && !confirm(`${it.label}?`)) return; this.exec(it.label, () => it.run(g)); };
        break;
      }
      case 'toggle': {
        row = el('label', 'dbg-row dbg-toggle', parent, `<span>${star()}${it.label}</span><input type="checkbox"><i class="sw"></i>`);
        const cb = row.querySelector('input');
        cb.onchange = () => this.exec(`${it.label} ${cb.checked ? 'on' : 'off'}`, () => it.set(cb.checked, g));
        this.rows.push(() => { cb.checked = !!safe(() => it.get(g), false); });
        break;
      }
      case 'slider': {
        row = el('div', 'dbg-row dbg-slider', parent, `<span>${star()}${it.label}</span><input type="range" min="${it.min}" max="${it.max}" step="${it.step}"><b></b>`);
        const r = row.querySelector('input'), b = row.querySelector('b');
        const show = (v) => { b.textContent = it.fmt ? it.fmt(v) : fmtNum(v, it.step); };
        r.oninput = () => { const v = Number(r.value); try { it.set(v, g); } catch (e) { this.say(e.message, true); } show(v); };
        this.rows.push(() => { if (document.activeElement !== r) { const v = safe(() => it.get(g), 0); r.value = v; show(v); } });
        break;
      }
      case 'select': {
        row = el('div', 'dbg-row', parent, `<span>${star()}${it.label}</span><select></select>`);
        const s = row.querySelector('select');
        const opts = (typeof it.options === 'function' ? it.options(g) : it.options).map((o) => (Array.isArray(o) ? o : [o, o]));
        for (const [v, l] of opts) { const o = el('option', '', s, l); o.value = String(v); }
        s.onchange = () => { const raw = opts.find(([v]) => String(v) === s.value)?.[0]; this.exec(`${it.label}: ${s.options[s.selectedIndex].text}`, () => it.set(raw, g)); };
        this.rows.push(() => { if (document.activeElement !== s) s.value = String(safe(() => it.get(g), '')); });
        break;
      }
      case 'text': {
        row = el('div', 'dbg-row dbg-text', parent, `<span>${star()}${it.label}</span><input type="text" placeholder="${it.placeholder || ''}" spellcheck="false"><button>Go</button>`);
        const inp = row.querySelector('input');
        const go = () => this.exec(it.label, () => it.run(inp.value, g));
        row.querySelector('button').onclick = go;
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
        break;
      }
      case 'info': {
        const pinned = this.pins.includes(it.id);
        row = el('div', 'dbg-row dbg-info', parent, `<span>${star()}${pinned ? '📌 ' : ''}${it.label}</span><code></code>`);
        const c = row.querySelector('code');
        this.rows.push(() => { c.textContent = safe(() => it.get(g), '—'); });
        row.addEventListener('contextmenu', (e) => { e.preventDefault(); this.togglePin(it); });
        return;
      }
      case 'list': {
        row = el('div', 'dbg-list', parent, `<h4>${star()}${it.label}</h4>`);
        const grid = el('div', 'dbg-grid', row);
        const q = this.query;
        for (const x of safe(() => it.items(g), [])) {
          if (q && !`${it.label} ${x.label}`.toLowerCase().includes(q) && !`${it.section} ${it.group}`.toLowerCase().includes(q)) continue;
          const b = el('button', 'dbg-btn' + (x.on ? ' on' : '') + (x.danger ? ' danger' : ''), grid, `${x.label}${x.right ? `<small>${x.right}</small>` : ''}`);
          if (x.desc) b.title = x.desc;
          b.onclick = () => { this.exec(x.label, () => x.run(g)); if (it.rerender !== false) requestAnimationFrame(() => this.render()); };
        }
        break;
      }
      case 'custom': {
        row = el('div', 'dbg-custom', parent);
        if (it.label && !it.noTitle) el('h4', '', row, `${star()}${it.label}`);
        const inner = el('div', '', row);
        it.render(inner, g, this);
        if (it.update) this.rows.push(() => it.update(inner, g, this));
        break;
      }
    }
    if (row) ctx(row);
  }

  sync() { for (const f of this.rows) { try { f(); } catch { /* ignore */ } } }

  toggleFav(it) {
    if (this.favs.has(it.id)) this.favs.delete(it.id); else this.favs.add(it.id);
    save(LS.fav, [...this.favs]);
    this.say(this.favs.has(it.id) ? `★ ${it.label} added to favorites` : `${it.label} removed from favorites`);
    this.render();
  }
  togglePin(it) {
    if (this.pins.includes(it.id)) this.pins = this.pins.filter((x) => x !== it.id); else this.pins.push(it.id);
    save(LS.pins, this.pins);
    if (this.pins.includes(it.id) && !this.watchOn) { this.watchOn = true; save(LS.watch, true); this.root.querySelector('.dbg-watchchk').checked = true; }
    this.say(this.pins.includes(it.id) ? `📌 ${it.label} pinned to the watch panel` : `${it.label} unpinned`);
    this.render();
  }

  updateWatch() {
    const g = this.game;
    const errs = g.debugLog?.errorCount || 0;
    const on = this.watchOn && g.started && !g.photo;
    this.watch.classList.toggle('on', on);
    if (!on) return;
    const lines = this.pins.map((id) => this.reg.byId.get(id)).filter(Boolean).map((it) => `<div><span>${it.label}</span><b>${esc(safe(() => it.get(g), '—'))}</b></div>`);
    if (errs) lines.unshift(`<div class="err"><span>Errors</span><b>${errs} (Debug › Log)</b></div>`);
    this.watch.innerHTML = lines.join('') || '<div><span>Watch</span><b>pin values with right-click</b></div>';
  }
}

function safe(fn, d) { try { const v = fn(); return v ?? d; } catch { return d; } }
function esc(s) { return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }
