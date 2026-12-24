// input.js — keyboard and mouse for the road: WASD to walk, drag to look
// around the island, wheel to zoom, and single-press keys for talking,
// riding, mapping and pausing. Held keys and pressed keys are kept apart so
// holding E never skips a whole conversation.

export class Input {
  constructor(canvas) {
    this.held = new Set();
    this.pressed = new Set();
    this.dragging = false;
    this.dragMoved = 0;
    this.lastX = 0; this.lastY = 0;
    this.yawDelta = 0; this.pitchDelta = 0; this.zoomDelta = 0;
    this.clicked = false;
    this.anyInput = false;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      this.held.add(k);
      this.pressed.add(k);
      this.anyInput = true;
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.held.clear());

    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true; this.dragMoved = 0;
      this.lastX = e.clientX; this.lastY = e.clientY;
      this.anyInput = true;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX, dy = e.clientY - this.lastY;
      this.lastX = e.clientX; this.lastY = e.clientY;
      this.dragMoved += Math.abs(dx) + Math.abs(dy);
      this.yawDelta -= dx * 0.0052;
      this.pitchDelta += dy * 0.0038;
    });
    canvas.addEventListener('pointerup', () => {
      // A click that did not become a drag is a sword swing.
      if (this.dragging && this.dragMoved < 6) this.clicked = true;
      this.dragging = false;
    });
    canvas.addEventListener('wheel', (e) => {
      this.zoomDelta += Math.sign(e.deltaY) * 1.6;
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  down(...keys) { return keys.some((k) => this.held.has(k)); }
  hit(...keys) { return keys.some((k) => this.pressed.has(k)); }
  // Movement wish in camera space: x = strafe, z = forward.
  wish() {
    let x = 0, z = 0;
    if (this.down('w', 'arrowup')) z += 1;
    if (this.down('s', 'arrowdown')) z -= 1;
    if (this.down('a', 'arrowleft')) x -= 1;
    if (this.down('d', 'arrowright')) x += 1;
    const len = Math.hypot(x, z);
    return len > 0 ? { x: x / len, z: z / len } : { x: 0, z: 0 };
  }
  endFrame() {
    this.pressed.clear();
    this.yawDelta = 0; this.pitchDelta = 0; this.zoomDelta = 0;
    this.clicked = false;
  }
}
