import { describe, it, expect, beforeAll } from 'vitest';
import { Cheats, CHEAT_LIST, CHEATS } from '../src/gameplay/Cheats.js';
import { defaultState } from '../src/gameplay/State.js';
import { DebugRegistry } from '../src/debug/DebugRegistry.js';

function mockGame() {
  const g = {
    started: true, timeScale: 1,
    state: { data: defaultState(), get money() { return this.data.money; }, addMoney(n) { this.data.money += n; } },
    events: { emit() {} },
    hud: { notify() {} }, audio: { sfx() {} },
    player: { health: 10, maxHealth: 100, armor: 0, stamina: 0.2, pos: { x: 0, y: 0, z: 0 } },
    sky: { hour: 12, timeScale: 1 },
    weather: { type: 'clear', set(t) { this.type = t; } },
    wanted: { level: 0, setLevel(l) { if (g.cheats.noWanted && l > this.level) return; this.level = Math.max(0, Math.min(5, l)); }, spot() {} },
    traffic: { cars: [{ color: 1 }] },
    peds: { panic() {} },
    combat: { given: {}, give(id, n) { this.given[id] = (this.given[id] || 0) + n; }, select() {} },
  };
  g.cheats = new Cheats(g);
  g.cheats.spawnVehicle = () => ({});
  return g;
}

describe('cheat codes', () => {
  it('has unique, original upper-case codes', () => {
    const codes = CHEAT_LIST.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(/^[A-Z]{5,12}$/);
    expect(codes.length).toBeGreaterThanOrEqual(28);
  });

  it('accepts typed codes in any case and with spaces', () => {
    const g = mockGame();
    expect(g.cheats.enter(' big money ')?.code).toBe('BIGMONEY');
    expect(g.state.data.money).toBe(2500 + 50000);
    expect(g.cheats.enter('nope')).toBeNull();
  });

  it('toggles flags on and off', () => {
    const g = mockGame();
    g.cheats.enter('PARADISE'); expect(g.cheats.god).toBe(true);
    g.cheats.enter('PARADISE'); expect(g.cheats.god).toBe(false);
    g.cheats.enter('BULLETTIME'); expect(g.timeScale).toBeLessThan(1);
    g.cheats.enter('BULLETTIME'); expect(g.timeScale).toBe(1);
  });

  it('never wanted blocks wanted levels, including scripted ones', () => {
    const g = mockGame();
    g.cheats.enter('COOLDOWN');
    g.wanted.setLevel(3);
    expect(g.wanted.level).toBe(0);
    g.cheats.enter('HEATWAVE'); // the explicit cheat still works
    expect(g.wanted.level).toBe(2);
  });

  it('every cheat runs against a game', () => {
    const g = mockGame();
    for (const c of CHEAT_LIST) expect(() => g.cheats.activate(c)).not.toThrow();
  });

  it('reveals codes with progress and remembers typed ones', () => {
    const g = mockGame(), d = g.state.data;
    expect(g.cheats.known().length).toBe(0);
    d.found.shells = [1, 2, 3, 4, 5, 6]; // 2 codes
    d.missions.done = ['welcome'];       // +2 codes
    expect(g.cheats.revealedCount()).toBe(4);
    expect(g.cheats.known().length).toBe(4);
    expect(g.cheats.isKnown('ARSENAL')).toBe(false);
    g.cheats.enter('arsenal');
    expect(g.cheats.isKnown('ARSENAL')).toBe(true);
    expect(d.stats.cheats).toBe(1);
    g.cheats.revealAll();
    expect(g.cheats.known().length).toBe(CHEAT_LIST.length);
  });

  it('exposes every code by name', () => { for (const c of CHEAT_LIST) expect(CHEATS[c.code]).toBe(c); });
});

describe('debug registry', () => {
  it('registers entries with stable ids and lists runnable actions', () => {
    const r = new DebugRegistry({});
    let n = 0, on = false;
    r.section('Test').group('Group A').button('Do thing', () => { n++; }).toggle('Flag', () => on, (v) => { on = v; })
      .list('Items', () => [{ label: 'one', run: () => { n += 10; } }, { label: 'bad', danger: true, run: () => { throw new Error('x'); } }])
      .button('Wipe', () => { throw new Error('should be skipped'); }, { danger: true });
    expect(r.byId.has('test/group-a/do-thing')).toBe(true);
    r.run('test/group-a/do-thing'); expect(n).toBe(1);
    r.run('test/group-a/items#one'); expect(n).toBe(11);
    const acts = r.actions();
    expect(acts.map((a) => a.id)).toEqual(['test/group-a/do-thing', 'test/group-a/flag', 'test/group-a/items#one']);
    for (const a of acts) a.run();
    expect(on).toBe(false); // toggles are flipped twice by the smoke runner
  });
});

describe('input blocking', () => {
  let Input;
  beforeAll(async () => {
    globalThis.addEventListener ??= () => {};
    globalThis.document ??= { addEventListener() {} };
    ({ Input } = await import('../src/core/Input.js'));
  });
  it('blocks gameplay reads but not UI hotkeys while a panel is open', () => {
    const I = new Input({});
    I.down.add('KeyW'); I.pressed.add('KeyW'); I.pressed.add('Escape'); I.mouse.wheel = 2;
    expect(I.key('KeyW')).toBe(true);
    I.blocked = true;
    expect(I.key('KeyW')).toBe(false);
    expect(I.hit('KeyW')).toBe(false);
    expect(I.wheel).toBe(0);
    expect(I.ui('Escape')).toBe(true);
  });
});
