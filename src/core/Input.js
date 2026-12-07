// Keyboard / mouse / gamepad input with edge detection.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set(); this.pressed = new Set(); this.released = new Set();
    this.mouse = { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, locked: false };
    this.gamepad = null;
    this.enabled = true;
    // true while a UI panel (pause menu, dialog, phone, debug menu) is open: gameplay reads of
    // keys, buttons, wheel and gamepad then return nothing; UI hotkeys use ui() instead
    this.blocked = false;
    addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab', 'F1', 'F3', 'Backquote'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); this.released.add(e.code); });
    addEventListener('blur', () => { this.down.clear(); this.mouse.buttons = 0; });
    addEventListener('mousemove', (e) => {
      if (this.mouse.locked) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; }
    });
    addEventListener('mousedown', (e) => { this.mouse.buttons |= 1 << e.button; this.mouse.pressed |= 1 << e.button; });
    addEventListener('mouseup', (e) => { this.mouse.buttons &= ~(1 << e.button); });
    addEventListener('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.mouse.locked = document.pointerLockElement === canvas; });
  }
  lock() { if (!this.mouse.locked) this.canvas.requestPointerLock?.()?.catch?.(() => {}); }
  // programmatic unlocks are remembered so the resulting pointerlockchange does not open the pause menu
  unlock() { if (this.mouse.locked) { this.unlockT = performance.now(); document.exitPointerLock?.(); } }
  get live() { return this.enabled && !this.blocked; }
  key(code) { return this.live && this.down.has(code); }
  hit(code) { return this.live && this.pressed.has(code); }
  // edge press for UI hotkeys (menus, phone, debug): works even while a panel blocks gameplay input
  ui(code) { return this.enabled && this.pressed.has(code); }
  btn(i) { return this.live && (this.mouse.buttons & (1 << i)) !== 0; }
  click(i) { return this.live && (this.mouse.pressed & (1 << i)) !== 0; }
  get wheel() { return this.live ? this.mouse.wheel : 0; }
  axis(neg, pos) { return (this.key(pos) ? 1 : 0) - (this.key(neg) ? 1 : 0); }

  // gamepad helpers (standard mapping)
  pollGamepad() {
    const pads = navigator.getGamepads?.() || [];
    this.gamepad = null;
    for (const p of pads) if (p && p.connected) { this.gamepad = p; break; }
  }
  padAxis(i) { const g = this.live && this.gamepad; if (!g) return 0; const v = g.axes[i] || 0; return Math.abs(v) < 0.15 ? 0 : v; }
  padBtn(i) { const g = this.live && this.gamepad; return !!(g && g.buttons[i] && g.buttons[i].pressed); }
  padVal(i) { const g = this.live && this.gamepad; return g && g.buttons[i] ? g.buttons[i].value : 0; }

  endFrame() {
    this.pressed.clear(); this.released.clear();
    this.mouse.dx = 0; this.mouse.dy = 0; this.mouse.wheel = 0; this.mouse.pressed = 0;
  }
}
