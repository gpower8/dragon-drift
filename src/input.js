// Keyboard, touch buttons and gamepad merged into one simple control state.
export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, drift: false, item: false, super: false };
    this.edges = { item: false, super: false, pause: false, drift: false };
    this.prevPad = {};
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.autoGas = this.isTouch;
    this.state = { throttle: 0, brake: 0, steer: 0, drift: false, item: false, super: false, pause: false, driftPressed: false };

    window.addEventListener('keydown', e => {
      if (e.target && (e.target.tagName === 'INPUT')) return;
      const k = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
      if (!this.keys.has(k)) {
        if (k === 'KeyE' || k === 'KeyX' || k === 'Enter' || k === 'KeyF') this.edges.item = true;
        if (k === 'KeyQ' || k === 'KeyC' || k === 'KeyR') this.edges.super = true;
        if (k === 'Escape' || k === 'KeyP') this.edges.pause = true;
        if (k === 'Space' || k === 'ShiftLeft' || k === 'ShiftRight') this.edges.drift = true;
      }
      this.keys.add(k);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); for (const k in this.touch) this.touch[k] = false; });
  }

  // Wire on-screen buttons: elements with data-ctl="left|right|gas|brake|drift|item|super"
  bindTouch(root) {
    const active = new Map(); // pointerId -> ctl
    const set = (ctl, v) => {
      if (!ctl) return;
      if (v && !this.touch[ctl]) {
        if (ctl === 'item') this.edges.item = true;
        if (ctl === 'super') this.edges.super = true;
        if (ctl === 'drift') this.edges.drift = true;
      }
      this.touch[ctl] = v;
      root.querySelectorAll(`[data-ctl="${ctl}"]`).forEach(el => el.classList.toggle('down', v));
    };
    const ctlAt = (x, y) => {
      const el = document.elementFromPoint(x, y);
      return el?.closest?.('[data-ctl]')?.dataset.ctl || null;
    };
    const refresh = () => {
      const on = new Set(active.values());
      for (const k of Object.keys(this.touch)) set(k, on.has(k));
    };
    root.addEventListener('pointerdown', e => {
      const c = ctlAt(e.clientX, e.clientY);
      if (!c) return;
      e.preventDefault();
      this.isTouch = true;
      active.set(e.pointerId, c);
      try { root.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      refresh();
    });
    root.addEventListener('pointermove', e => {
      if (!active.has(e.pointerId)) return;
      const c = ctlAt(e.clientX, e.clientY);
      // allow sliding between steer buttons, and from steer to steer only
      const prev = active.get(e.pointerId);
      if (c && c !== prev && (['left', 'right'].includes(c) === ['left', 'right'].includes(prev))) { active.set(e.pointerId, c); refresh(); }
    });
    const up = e => { if (active.delete(e.pointerId)) refresh(); };
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('contextmenu', e => e.preventDefault());
  }

  poll() {
    const k = this.keys, t = this.touch, s = this.state;
    let left = k.has('ArrowLeft') || k.has('KeyA') || t.left;
    let right = k.has('ArrowRight') || k.has('KeyD') || t.right;
    let gas = k.has('ArrowUp') || k.has('KeyW') || t.gas;
    let brake = k.has('ArrowDown') || k.has('KeyS') || t.brake;
    let drift = k.has('Space') || k.has('ShiftLeft') || k.has('ShiftRight') || t.drift;
    let steer = (right ? 1 : 0) - (left ? 1 : 0);

    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const ax = p.axes[0] || 0;
      if (Math.abs(ax) > 0.2) steer = Math.max(-1, Math.min(1, ax * 1.2));
      if (p.buttons[7]?.value > 0.1 || p.buttons[0]?.pressed) gas = true;
      if (p.buttons[6]?.value > 0.1) brake = true;
      if (p.buttons[5]?.pressed || p.buttons[4]?.pressed || p.buttons[1]?.pressed) drift = true;
      const itemB = p.buttons[2]?.pressed, supB = p.buttons[3]?.pressed, pauseB = p.buttons[9]?.pressed;
      const dl = p.buttons[14]?.pressed, dr = p.buttons[15]?.pressed;
      if (dl) steer = -1; if (dr) steer = 1;
      if (itemB && !this.prevPad.item) this.edges.item = true;
      if (supB && !this.prevPad.sup) this.edges.super = true;
      if (pauseB && !this.prevPad.pause) this.edges.pause = true;
      const anyDrift = p.buttons[5]?.pressed || p.buttons[4]?.pressed || p.buttons[1]?.pressed;
      if (anyDrift && !this.prevPad.drift) this.edges.drift = true;
      this.prevPad = { item: itemB, sup: supB, pause: pauseB, drift: anyDrift };
      break;
    }

    if (this.autoGas && !brake) gas = true;
    s.throttle = gas ? 1 : 0;
    s.brake = brake ? 1 : 0;
    s.steer = steer;
    s.drift = drift;
    s.driftPressed = this.edges.drift;
    s.item = this.edges.item;
    s.super = this.edges.super;
    s.pause = this.edges.pause;
    this.edges.item = this.edges.super = this.edges.pause = this.edges.drift = false;
    return s;
  }

  clearEdges() { this.edges.item = this.edges.super = this.edges.pause = this.edges.drift = false; }
}
