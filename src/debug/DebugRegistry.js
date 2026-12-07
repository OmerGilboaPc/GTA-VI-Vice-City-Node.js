// Debug registry: every testable feature registers its controls here, grouped in sections.
// The DebugMenu renders whatever is registered, so a new feature only needs to call
//   game.debug.section('Vehicles').group('Spawn').button('Spawn tank', () => ...)
// Entry types: button, toggle, slider, select, text, info, list (dynamic buttons), custom.
// Every runnable entry is also reachable from code (game.debug.run(id)) for automated smoke tests.

const slug = (s) => String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

class Section {
  constructor(reg, name, opts) {
    this.reg = reg; this.name = name; this.icon = opts.icon || '•'; this.order = opts.order ?? 50;
    this.items = []; this._group = '';
  }
  group(name) { this._group = name; return this; }
  add(type, label, props = {}) {
    const id = [this.name, this._group, label].map(slug).filter(Boolean).join('/');
    const item = { id, type, label, section: this.name, group: this._group, ...props };
    const old = this.reg.byId.get(id);
    if (old) this.items.splice(this.items.indexOf(old), 1, item); else this.items.push(item);
    this.reg.byId.set(id, item);
    this.reg.version++;
    return this;
  }
  // run(game) is called on click. opts: {desc, danger (skipped by smoke tests), keep (menu stays open, default true)}
  button(label, run, opts) { return this.add('button', label, { run, ...opts }); }
  toggle(label, get, set, opts) { return this.add('toggle', label, { get, set, ...opts }); }
  // slider: {min, max, step, fmt}
  slider(label, get, set, opts) { return this.add('slider', label, { get, set, min: 0, max: 1, step: 0.01, ...opts }); }
  // options: array of [value, label] or values, or a function returning one
  select(label, options, get, set, opts) { return this.add('select', label, { options, get, set, ...opts }); }
  // text input + Go: run(value)
  text(label, run, opts) { return this.add('text', label, { run, ...opts }); }
  // live read-only value: get() returns a string
  info(label, get, opts) { return this.add('info', label, { get, ...opts }); }
  // dynamic set of buttons: items() returns [{label, run, right?, desc?}]
  list(label, items, opts) { return this.add('list', label, { items, ...opts }); }
  // custom renderer: render(el) builds DOM; optional update(el) every refresh
  custom(label, render, opts) { return this.add('custom', label, { render, ...opts }); }
}

export class DebugRegistry {
  constructor(game) {
    this.game = game;
    this.sections = new Map();
    this.byId = new Map();
    this.version = 0;
  }
  section(name, opts = {}) {
    let s = this.sections.get(name);
    if (!s) { s = new Section(this, name, opts); this.sections.set(name, s); }
    else if (opts.icon) { s.icon = opts.icon; s.order = opts.order ?? s.order; }
    s._group = '';
    return s;
  }
  ordered() { return [...this.sections.values()].sort((a, b) => a.order - b.order); }
  all() { return this.ordered().flatMap((s) => s.items); }

  // run an entry by id (buttons; list items as "id#label"; toggles flip)
  run(id) {
    const g = this.game;
    const [base, sub] = id.split('#');
    const it = this.byId.get(base);
    if (!it) throw new Error('No debug entry ' + id);
    if (it.type === 'button') return it.run(g);
    if (it.type === 'toggle') return it.set(!it.get(g), g);
    if (it.type === 'list') { const x = it.items(g).find((e) => e.label === sub); if (!x) throw new Error('No list item ' + id); return x.run(g); }
    throw new Error('Not runnable: ' + id);
  }

  // every action a smoke test can exercise without destroying the session
  actions() {
    const g = this.game, out = [];
    for (const it of this.all()) {
      if (it.danger) continue;
      if (it.type === 'button') out.push({ id: it.id, kind: 'button', run: () => it.run(g) });
      else if (it.type === 'toggle') out.push({ id: it.id, kind: 'toggle', run: () => { it.set(!it.get(g), g); it.set(!it.get(g), g); } });
      else if (it.type === 'slider') out.push({ id: it.id, kind: 'slider', run: () => { const v = it.get(g); it.set(it.max, g); it.set(it.min, g); it.set(v, g); } });
      else if (it.type === 'select') out.push({ id: it.id, kind: 'select', run: () => { const v = it.get(g); const opts = typeof it.options === 'function' ? it.options(g) : it.options; for (const o of opts) it.set(Array.isArray(o) ? o[0] : o, g); it.set(v, g); } });
      else if (it.type === 'info') out.push({ id: it.id, kind: 'info', run: () => it.get(g) });
      else if (it.type === 'list') for (const x of it.items(g)) if (!x.danger) out.push({ id: `${it.id}#${x.label}`, kind: 'list', run: () => x.run(g) });
    }
    return out;
  }
}
