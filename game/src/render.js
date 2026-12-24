// render.js — draws Embervale in software 3D on a 2D canvas: a gradient sky
// with sun, moon and drifting clouds; a heightfield terrain mesh with fog;
// the sea; and every tree, house, landmark, person, wolf and cart as a
// depth-sorted billboard. No images, no library — every pixel is code.

import { heightAt, groundColor, SEA_Y, landmark } from './world.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const css = (c, a = 1) =>
  `rgba(${Math.round(clamp(c[0], 0, 1) * 255)},${Math.round(clamp(c[1], 0, 1) * 255)},${Math.round(clamp(c[2], 0, 1) * 255)},${a})`;

// Sky palettes through the day: [hour, top, horizon, fog, light]
const SKY = [
  [0.0, [0.03, 0.05, 0.14], [0.1, 0.14, 0.28], [0.08, 0.11, 0.2], 0.34],
  [5.2, [0.05, 0.07, 0.18], [0.16, 0.16, 0.3], [0.12, 0.14, 0.24], 0.4],
  [6.6, [0.24, 0.34, 0.62], [0.98, 0.62, 0.36], [0.72, 0.58, 0.5], 0.78],
  [8.5, [0.2, 0.47, 0.85], [0.78, 0.88, 0.96], [0.72, 0.82, 0.9], 1.0],
  [15.5, [0.18, 0.45, 0.84], [0.8, 0.88, 0.94], [0.72, 0.82, 0.9], 1.0],
  [18.4, [0.22, 0.3, 0.62], [1.0, 0.55, 0.3], [0.78, 0.56, 0.46], 0.82],
  [19.8, [0.07, 0.09, 0.26], [0.42, 0.26, 0.42], [0.24, 0.2, 0.34], 0.48],
  [24.0, [0.03, 0.05, 0.14], [0.1, 0.14, 0.28], [0.08, 0.11, 0.2], 0.34],
];
export function skyAt(hour) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const [h0, ...a] = SKY[i], [h1, ...b] = SKY[i + 1];
    if (hour >= h0 && hour <= h1) {
      const t = (hour - h0) / (h1 - h0);
      return { top: mix3(a[0], b[0], t), horizon: mix3(a[1], b[1], t), fog: mix3(a[2], b[2], t), light: lerp(a[3], b[3], t) };
    }
  }
  const [, top, horizon, fog, light] = SKY[0];
  return { top, horizon, fog, light };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.colorCache = new Map();
    this.resize();
  }
  resize() {
    const dpr = Math.min(1.6, window.devicePixelRatio || 1);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.focal = this.h * 1.02;
  }

  // Build the camera basis from the game state and return a projector.
  camera(G) {
    const p = G.player;
    const back = G.camDist;
    const camY = p.y + 2.1 + Math.sin(G.camPitch) * back;
    const cam = {
      x: p.x - Math.sin(G.camYaw) * Math.cos(G.camPitch) * back,
      y: Math.max(camY, heightAt(p.x - Math.sin(G.camYaw) * back, p.z - Math.cos(G.camYaw) * back) + 1.6),
      z: p.z - Math.cos(G.camYaw) * Math.cos(G.camPitch) * back,
    };
    const target = { x: p.x + Math.sin(G.camYaw) * 9, y: p.y + 1.7, z: p.z + Math.cos(G.camYaw) * 9 };
    let fx = target.x - cam.x, fy = target.y - cam.y, fz = target.z - cam.z;
    const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
    let rx = -fz, rz = fx;                       // right = fwd × up, flattened
    const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy; // up = right × fwd
    this.cam = cam;
    const { w, h, focal } = this;
    this.project = (x, y, z) => {
      const vx = x - cam.x, vy = y - cam.y, vz = z - cam.z;
      const depth = vx * fx + vy * fy + vz * fz;
      if (depth < 0.6) return null;
      return {
        x: w / 2 + ((vx * rx + vz * rz) / depth) * focal,
        y: h / 2 - ((vx * ux + vy * uy + vz * uz) / depth) * focal,
        depth, scale: focal / depth,
      };
    };
    this.fwd = { x: fx, y: fy, z: fz };
    return cam;
  }

  draw(G) {
    const { ctx, w, h } = this;
    const sky = skyAt(G.hour);
    this.sky = sky;
    this.camera(G);
    this.drawSky(G, sky);
    this.drawSea(G, sky);
    this.drawTerrain(G, sky);
    this.drawActors(G, sky);
    this.drawParticles(G);
    if (G.rain > 0.02) this.drawRain(G);
    if (sky.light < 0.62) {  // gentle night grade; lamps and beacons do the rest
      ctx.fillStyle = `rgba(8,12,34,${(0.62 - sky.light) * 0.5})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  drawSky(G, sky) {
    const { ctx, w, h } = this;
    const grad = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    grad.addColorStop(0, css(sky.top));
    grad.addColorStop(1, css(sky.horizon));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    // Sun and moon ride one arc; both are placed by world direction so they
    // swing correctly as the player turns.
    const sunA = ((G.hour - 6) / 12) * Math.PI;           // 6h east → 18h west
    const sunDir = { x: Math.cos(sunA), y: Math.sin(sunA) * 0.85, z: -0.35 };
    const place = (dir, r, fill, glow) => {
      const p = this.project(this.cam.x + dir.x * 900, this.cam.y + dir.y * 900, this.cam.z + dir.z * 900);
      if (!p) return;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4.2);
      g.addColorStop(0, glow); g.addColorStop(1, 'rgba(255,190,90,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 4.2, 0, 7); ctx.fill();
      ctx.fillStyle = fill;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
    };
    if (sky.light > 0.42) place(sunDir, 34, '#fff6d8', 'rgba(255,200,100,0.55)');
    else place({ x: -sunDir.x, y: Math.max(0.25, -sunDir.y), z: 0.3 }, 24, '#eef2ff', 'rgba(180,200,255,0.35)');
    // Stars fade in at night.
    if (sky.light < 0.55) {
      ctx.fillStyle = `rgba(255,255,255,${(0.55 - sky.light) * 1.6})`;
      for (let i = 0; i < 130; i++) {
        const sx = ((i * 733.7 - G.camYaw * 260) % (w + 80) + w + 80) % (w + 80) - 40;
        const sy = (i * 389.3) % (h * 0.5);
        ctx.fillRect(sx, sy, i % 5 === 0 ? 2.4 : 1.4, i % 5 === 0 ? 2.4 : 1.4);
      }
    }
    // Clouds: soft stacked ellipses drifting on a slow wind, parallaxed by yaw.
    const cloudA = 0.1 + sky.light * 0.34;
    for (let i = 0; i < 13; i++) {
      const drift = G.time * (1.6 + (i % 4) * 0.5);
      let cx = ((i * 517.3 + drift - G.camYaw * 420) % (w + 560) + w + 560) % (w + 560) - 280;
      const cy = 26 + ((i * 197.7) % (h * 0.27));
      const s = 30 + (i % 5) * 17;
      ctx.fillStyle = `rgba(255,252,246,${cloudA})`;
      for (const [ox, oy, r] of [[0, 0, 1], [-0.9, 0.16, 0.66], [0.95, 0.14, 0.72], [0.25, -0.3, 0.6]]) {
        ctx.beginPath();
        ctx.ellipse(cx + ox * s, cy + oy * s * 0.4, s * r, s * r * 0.34, 0, 0, 7);
        ctx.fill();
      }
    }
    // Far island silhouettes on the horizon — the world continues past the sea.
    for (const [par, amp, alpha] of [[150, 46, 0.35], [260, 78, 0.5]]) {
      ctx.fillStyle = css(mix3(sky.fog, [0.16, 0.24, 0.38], alpha));
      ctx.beginPath();
      const base = h * 0.585;
      ctx.moveTo(-4, base + 4);
      for (let x = -4; x <= w + 8; x += 26) {
        const t = (x + G.camYaw * par) * 0.004;
        const y = base - Math.max(0, Math.sin(t * 2.3) * amp * 0.6 + Math.sin(t * 5.7 + 2) * amp * 0.34);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w + 4, base + 4);
      ctx.closePath(); ctx.fill();
    }
  }

  drawSea(G, sky) {
    const { ctx, w, h } = this;
    const horizon = this.project(this.cam.x + this.fwd.x * 800, SEA_Y, this.cam.z + this.fwd.z * 800);
    const hy = horizon ? clamp(horizon.y, h * 0.2, h) : h * 0.58;
    const deep = mix3([0.05, 0.32, 0.52], sky.horizon, 0.25);
    const near = mix3([0.12, 0.55, 0.66], sky.horizon, 0.12);
    const grad = ctx.createLinearGradient(0, hy, 0, h);
    grad.addColorStop(0, css(mix3(deep, sky.fog, 0.55)));
    grad.addColorStop(0.35, css(deep));
    grad.addColorStop(1, css(near));
    ctx.fillStyle = grad;
    ctx.fillRect(0, hy, w, h - hy);
    // Sun glitter: short bright dashes that shimmer with time.
    ctx.strokeStyle = `rgba(255,240,200,${0.1 + sky.light * 0.22})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 42; i++) {
      const yy = hy + 6 + ((i * 61.7) % Math.max(10, h - hy - 12));
      const xx = ((i * 431.3 + Math.sin(G.time * 1.3 + i) * 26 - G.camYaw * 300) % (w + 120) + w + 120) % (w + 120) - 60;
      const len = 14 + (i % 5) * 9;
      ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx + len, yy); ctx.stroke();
    }
  }

  groundShade(x, z, sky) {
    const key = `${Math.round(x)},${Math.round(z)}`;
    let c = this.colorCache.get(key);
    if (!c) {
      c = groundColor(x, z, heightAt(x, z));
      if (this.colorCache.size > 60000) this.colorCache.clear();
      this.colorCache.set(key, c);
    }
    return c;
  }

  drawTerrain(G, sky) {
    const { ctx } = this;
    const step = 4, R = 158;
    const cx = Math.round(this.cam.x / step) * step;
    const cz = Math.round(this.cam.z / step) * step;
    const quads = [];
    for (let gx = cx - R; gx < cx + R; gx += step) {
      for (let gz = cz - R; gz < cz + R; gz += step) {
        const mx = gx + step / 2, mz = gz + step / 2;
        const dx = mx - this.cam.x, dz = mz - this.cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > R * R) continue;
        const h00 = heightAt(gx, gz), h10 = heightAt(gx + step, gz);
        const h01 = heightAt(gx, gz + step), h11 = heightAt(gx + step, gz + step);
        if (Math.max(h00, h10, h01, h11) < SEA_Y - 0.4) continue; // under the sea
        const depth = dx * this.fwd.x + dz * this.fwd.z;
        if (depth < -8) continue;
        quads.push({ gx, gz, h00, h10, h01, h11, depth, dist: Math.sqrt(d2) });
      }
    }
    quads.sort((a, b) => b.depth - a.depth);
    for (const q of quads) {
      const p00 = this.project(q.gx, q.h00, q.gz);
      const p10 = this.project(q.gx + step, q.h10, q.gz);
      const p11 = this.project(q.gx + step, q.h11, q.gz + step);
      const p01 = this.project(q.gx, q.h01, q.gz + step);
      if (!p00 || !p10 || !p11 || !p01) continue;
      // Slope shading: faces tilted toward the sun catch the light.
      const slope = clamp(0.965 + ((q.h00 + q.h01 - q.h10 - q.h11) * 0.016), 0.86, 1.05);
      let c = this.groundShade(q.gx + 2, q.gz + 2, sky);
      const fogT = clamp((q.dist - 62) / 105, 0, 0.88);
      c = mix3([c[0] * slope * sky.light + 0.03, c[1] * slope * sky.light + 0.03, c[2] * slope * sky.light + 0.05], sky.fog, fogT);
      ctx.fillStyle = css(c);
      ctx.beginPath();
      ctx.moveTo(p00.x, p00.y); ctx.lineTo(p10.x, p10.y);
      ctx.lineTo(p11.x, p11.y); ctx.lineTo(p01.x, p01.y);
      ctx.closePath(); ctx.fill();
    }
    // Lake surface: a calm mirror disc inside its basin.
    const lake = landmark('lake');
    const lp = this.project(lake.x, SEA_Y + 0.06, lake.z);
    if (lp && lp.depth < 220) {
      const rx = 44 * lp.scale, ry = 13 * lp.scale;
      const grad = ctx.createRadialGradient(lp.x, lp.y, 2, lp.x, lp.y, rx);
      grad.addColorStop(0, css(mix3([0.45, 0.78, 0.88], sky.horizon, 0.35), 0.92));
      grad.addColorStop(1, css(mix3([0.16, 0.5, 0.66], sky.fog, 0.3), 0.92));
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.ellipse(lp.x, lp.y, rx, Math.max(3, ry), 0, 0, 7); ctx.fill();
    }
    // Volcano crater glow + smoke column, visible across the island.
    const v = landmark('volcano');
    const vp = this.project(v.x, heightAt(v.x, v.z) + 1, v.z);
    if (vp) {
      const pulse = 0.75 + Math.sin(G.time * 2.2) * 0.25;
      const g = ctx.createRadialGradient(vp.x, vp.y, 0, vp.x, vp.y, 9 * vp.scale);
      g.addColorStop(0, `rgba(255,140,40,${0.75 * pulse})`);
      g.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(vp.x, vp.y, 9 * vp.scale, 0, 7); ctx.fill();
      for (let i = 0; i < 7; i++) {
        const t = ((G.time * 0.07 + i / 7) % 1);
        const sp = this.project(v.x + t * 26, heightAt(v.x, v.z) + 4 + t * 42, v.z - t * 8);
        if (!sp) continue;
        ctx.fillStyle = `rgba(90,88,96,${0.34 * (1 - t)})`;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, (4 + t * 15) * sp.scale, (2.6 + t * 8) * sp.scale, 0, 0, 7);
        ctx.fill();
      }
    }
  }

  // ---- billboards ---------------------------------------------------------
  shadow(p, r) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(10,20,10,0.28)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * p.scale, r * p.scale * 0.3, 0, 0, 7);
    ctx.fill();
  }

  drawActors(G, sky) {
    const items = [];
    const add = (kind, x, y, z, data) => {
      const p = this.project(x, y, z);
      const far = ['windmill', 'lighthouse', 'tower', 'arch', 'shrine', 'beacon'].includes(kind) ? 205 : 152;
      if (p && p.depth < far && p.x > -260 && p.x < this.w + 260 && p.y > -320 && p.y < this.h + 160) {
        items.push({ kind, p, data, x, z });
      }
    };
    for (const prop of G.props) {
      const d = Math.hypot(prop.x - this.cam.x, prop.z - this.cam.z);
      if (d < 175) add(prop.kind, prop.x, prop.h, prop.z, prop);
    }
    for (const s of G.structures) add(s.kind, s.x, s.h, s.z, s);
    for (const b of G.beacons) add('beacon', b.x, b.h, b.z, b);
    for (const s of G.shards) if (!s.taken) add('shard', s.x, s.h + 1.3 + Math.sin(G.time * 2.4 + s.id) * 0.22, s.z, s);
    for (const n of G.villagers) add('npc', n.x, n.h, n.z, n);
    for (const wolf of G.wolves) if (!wolf.dead) add('wolf', wolf.x, wolf.h, wolf.z, wolf);
    for (const cart of G.carts) if (!cart.riding) add('cart', cart.x, cart.h, cart.z, cart);
    if (!G.crownTaken && G.quest >= 4) add('crown', G.crown.x, G.crown.h + 1.6 + Math.sin(G.time * 1.8) * 0.18, G.crown.z, G.crown);
    add('player', G.player.x, G.player.y, G.player.z, G.player);
    items.sort((a, b) => b.p.depth - a.p.depth);
    for (const it of items) {
      const fn = this['draw_' + it.kind];
      if (fn) fn.call(this, G, it.p, it.data, sky);
    }
    // Quest beacon pillar: a column of gold light on the current objective,
    // readable from anywhere — the route is always visible, never a guess.
    if (G.objective && G.mode === 'play') {
      const o = G.objective;
      const p = this.project(o.x, heightAt(o.x, o.z), o.z);
      const top = p && this.project(o.x, heightAt(o.x, o.z) + 46, o.z);
      if (p && top && p.depth > 6) {
        const wdt = clamp(1.15 * p.scale, 2, 26);
        const grad = this.ctx.createLinearGradient(0, top.y, 0, p.y);
        grad.addColorStop(0, 'rgba(255,210,90,0)');
        grad.addColorStop(1, 'rgba(255,205,80,0.5)');
        this.ctx.fillStyle = grad;
        this.ctx.fillRect(p.x - wdt / 2, top.y, wdt, p.y - top.y);
        const bob = Math.sin(G.time * 3) * 6;
        this.ctx.fillStyle = '#ffd166';
        this.ctx.save();
        this.ctx.translate(clamp(p.x, 30, this.w - 30), clamp(top.y + 66 + bob, 70, this.h - 90));
        this.ctx.rotate(Math.PI / 4);
        const s = clamp(0.55 * p.scale, 5, 13);
        this.ctx.fillRect(-s / 2, -s / 2, s, s);
        this.ctx.restore();
      }
    }
  }

  draw_pine(G, p, d) {
    const s = d.s * p.scale; if (s < 2) return;
    this.shadow(p, 1.5 * d.s);
    const { ctx } = this;
    ctx.fillStyle = '#5d4126';
    ctx.fillRect(p.x - 0.14 * s, p.y - 1.1 * s, 0.28 * s, 1.1 * s);
    const greens = ['#1e5c38', '#257047', '#2f8552'];
    for (let i = 0; i < 3; i++) {
      const wdt = (2.5 - i * 0.62) * s, base = p.y - (0.9 + i * 1.35) * s, top = base - 2.1 * s;
      ctx.fillStyle = greens[i];
      ctx.beginPath();
      ctx.moveTo(p.x - wdt / 2, base); ctx.lineTo(p.x + wdt / 2, base); ctx.lineTo(p.x, top);
      ctx.closePath(); ctx.fill();
    }
  }
  draw_oak(G, p, d) {
    const s = d.s * p.scale; if (s < 2) return;
    this.shadow(p, 1.9 * d.s);
    const { ctx } = this;
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(1.5, 0.34 * s); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 0.12 * s, p.y - 2.1 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p.x + 0.1 * s, p.y - 1.7 * s); ctx.lineTo(p.x - 1.05 * s, p.y - 2.7 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p.x + 0.12 * s, p.y - 1.9 * s); ctx.lineTo(p.x + 1.15 * s, p.y - 2.9 * s); ctx.stroke();
    for (const [ox, oy, r, c] of [[0, -3.5, 1.75, '#3d8b45'], [-1.25, -2.9, 1.2, '#357a3d'], [1.3, -3.05, 1.25, '#469a4e'], [0.2, -4.25, 1.15, '#51a857']]) {
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(p.x + ox * s, p.y + oy * s, r * s, 0, 7); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,120,90,0.85)';
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4 + d.rot;
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(a) * 1.25 * s, p.y - 3.45 * s + Math.sin(a) * 0.75 * s, Math.max(1.2, 0.11 * s), 0, 7);
      ctx.fill();
    }
  }
  draw_palm(G, p, d) {
    const s = d.s * p.scale; if (s < 2) return;
    this.shadow(p, 1.2 * d.s);
    const { ctx } = this;
    ctx.strokeStyle = '#8a6a42'; ctx.lineWidth = Math.max(1.5, 0.26 * s); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.quadraticCurveTo(p.x + 0.5 * s, p.y - 2.2 * s, p.x + 1.15 * s, p.y - 3.6 * s);
    ctx.stroke();
    ctx.strokeStyle = '#2f9e5f'; ctx.lineWidth = Math.max(1.2, 0.15 * s);
    for (let i = 0; i < 7; i++) {
      const a = -0.3 - i * 0.42 + Math.sin(G.time * 1.4 + d.rot) * 0.04;
      ctx.beginPath();
      ctx.moveTo(p.x + 1.15 * s, p.y - 3.6 * s);
      ctx.quadraticCurveTo(
        p.x + 1.15 * s + Math.cos(a) * 1.5 * s, p.y - 3.6 * s + Math.sin(a) * 1.1 * s - 0.5 * s,
        p.x + 1.15 * s + Math.cos(a) * 2.3 * s, p.y - 3.6 * s + Math.sin(a) * 1.5 * s + 0.55 * s);
      ctx.stroke();
    }
  }
  draw_rock(G, p, d) {
    const s = d.s * p.scale; if (s < 1.5) return;
    this.shadow(p, 0.9 * d.s);
    const { ctx } = this;
    ctx.fillStyle = '#7d828c';
    ctx.beginPath();
    ctx.moveTo(p.x - 0.95 * s, p.y);
    ctx.lineTo(p.x - 0.55 * s, p.y - 0.85 * s);
    ctx.lineTo(p.x + 0.18 * s, p.y - 1.2 * s);
    ctx.lineTo(p.x + 0.92 * s, p.y - 0.5 * s);
    ctx.lineTo(p.x + 0.8 * s, p.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.moveTo(p.x - 0.55 * s, p.y - 0.85 * s);
    ctx.lineTo(p.x + 0.18 * s, p.y - 1.2 * s);
    ctx.lineTo(p.x + 0.3 * s, p.y - 0.4 * s);
    ctx.lineTo(p.x - 0.2 * s, p.y - 0.35 * s);
    ctx.closePath(); ctx.fill();
  }
  draw_flowers(G, p, d) {
    const s = d.s * p.scale; if (s < 3) return;
    const { ctx } = this;
    const cols = ['#ff8fab', '#ffd166', '#c39bd3', '#ffffff', '#ff9e6b'];
    for (let i = 0; i < 7; i++) {
      const ox = Math.sin(i * 12.9 + d.hue * 40) * 0.95 * s;
      const oy = Math.cos(i * 7.7) * 0.2 * s;
      ctx.fillStyle = cols[(i + Math.floor(d.hue * 5)) % 5];
      ctx.beginPath(); ctx.arc(p.x + ox, p.y - 0.32 * s + oy, Math.max(1.1, 0.13 * s), 0, 7); ctx.fill();
    }
  }
  draw_reeds(G, p, d) {
    const s = d.s * p.scale; if (s < 2) return;
    const { ctx } = this;
    ctx.strokeStyle = '#3f7a4d'; ctx.lineWidth = Math.max(1, 0.07 * s);
    for (let i = -2; i <= 2; i++) {
      const sway = Math.sin(G.time * 1.8 + i + p.x * 0.02) * 0.12 * s;
      ctx.beginPath();
      ctx.moveTo(p.x + i * 0.22 * s, p.y);
      ctx.quadraticCurveTo(p.x + i * 0.24 * s, p.y - 0.9 * s, p.x + i * 0.3 * s + sway, p.y - 1.5 * s);
      ctx.stroke();
    }
  }
  draw_lamp(G, p, d, sky) {
    const s = p.scale; if (s < 2) return;
    const { ctx } = this;
    ctx.strokeStyle = '#4a3826'; ctx.lineWidth = Math.max(1.4, 0.11 * s);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - 2.7 * s); ctx.stroke();
    const lit = sky.light < 0.78;
    if (lit) {
      const g = ctx.createRadialGradient(p.x, p.y - 2.85 * s, 0, p.x, p.y - 2.85 * s, 2.3 * s);
      g.addColorStop(0, 'rgba(255,205,110,0.75)'); g.addColorStop(1, 'rgba(255,190,90,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y - 2.85 * s, 2.3 * s, 0, 7); ctx.fill();
    }
    ctx.fillStyle = lit ? '#ffd98a' : '#cbb98a';
    ctx.fillRect(p.x - 0.2 * s, p.y - 3.05 * s, 0.4 * s, 0.42 * s);
    ctx.fillStyle = '#3c2c1c';
    ctx.beginPath();
    ctx.moveTo(p.x - 0.34 * s, p.y - 3.05 * s); ctx.lineTo(p.x + 0.34 * s, p.y - 3.05 * s);
    ctx.lineTo(p.x, p.y - 3.42 * s); ctx.closePath(); ctx.fill();
  }
  draw_sign(G, p, d) {
    const s = p.scale; if (s < 3) return;
    const { ctx } = this;
    ctx.fillStyle = '#6b4a2a';
    ctx.fillRect(p.x - 0.09 * s, p.y - 1.7 * s, 0.18 * s, 1.7 * s);
    ctx.fillStyle = '#a97c46';
    const wdt = Math.max(54, 2.6 * s);
    ctx.fillRect(p.x - wdt / 2, p.y - 2.15 * s, wdt, Math.max(15, 0.52 * s));
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 1.6;
    ctx.strokeRect(p.x - wdt / 2, p.y - 2.15 * s, wdt, Math.max(15, 0.52 * s));
    if (s > 9) {
      ctx.fillStyle = '#fff3d6';
      ctx.font = `bold ${Math.max(11, 0.34 * s)}px Georgia, serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(d.label, p.x, p.y - 1.88 * s);
    }
  }
  draw_house(G, p, d, sky) {
    const s = d.s * p.scale; if (s < 3) return;
    this.shadow(p, 3.4 * d.s);
    const { ctx } = this;
    const wdt = 5.6 * s, wallH = 3.1 * s;
    ctx.fillStyle = d.wall;
    ctx.fillRect(p.x - wdt / 2, p.y - wallH, wdt, wallH);
    ctx.fillStyle = 'rgba(120,84,50,0.35)';
    ctx.fillRect(p.x + wdt / 2 - 0.7 * s, p.y - wallH, 0.7 * s, wallH);
    // timber beams
    ctx.strokeStyle = '#7a5a36'; ctx.lineWidth = Math.max(1, 0.13 * s);
    for (const fx of [-0.5, -0.17, 0.17, 0.5]) {
      ctx.beginPath(); ctx.moveTo(p.x + fx * wdt, p.y); ctx.lineTo(p.x + fx * wdt, p.y - wallH); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(p.x - wdt / 2, p.y - wallH * 0.55); ctx.lineTo(p.x + wdt / 2, p.y - wallH * 0.55); ctx.stroke();
    // roof with overhang + chimney smoke
    ctx.fillStyle = d.roof;
    ctx.beginPath();
    ctx.moveTo(p.x - wdt / 2 - 0.75 * s, p.y - wallH);
    ctx.lineTo(p.x + wdt / 2 + 0.75 * s, p.y - wallH);
    ctx.lineTo(p.x, p.y - wallH - 2.5 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - wallH - 2.5 * s);
    ctx.lineTo(p.x + wdt / 2 + 0.75 * s, p.y - wallH);
    ctx.lineTo(p.x + 0.4 * s, p.y - wallH);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8a7a6a';
    ctx.fillRect(p.x + 1.5 * s, p.y - wallH - 2.35 * s, 0.55 * s, 1.25 * s);
    for (let i = 0; i < 3; i++) {
      const raw = G.time * 0.16 + i / 3 + d.rot;
      const t = raw - Math.floor(raw);
      ctx.fillStyle = `rgba(240,240,245,${0.4 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc(p.x + 1.78 * s + t * 0.9 * s, p.y - wallH - 2.5 * s - t * 1.7 * s, (0.24 + t * 0.5) * s, 0, 7);
      ctx.fill();
    }
    // door + glowing windows
    ctx.fillStyle = '#6b4525';
    ctx.fillRect(p.x - 0.42 * s, p.y - 1.95 * s, 0.84 * s, 1.95 * s);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(p.x + 0.24 * s, p.y - 1.0 * s, Math.max(1.2, 0.07 * s), 0, 7); ctx.fill();
    const glow = sky.light < 0.8 ? '#ffd98a' : '#bfe3f2';
    for (const fx of [-1.85, 1.85]) {
      ctx.fillStyle = glow;
      ctx.fillRect(p.x + fx * s - 0.42 * s, p.y - 2.35 * s, 0.84 * s, 0.84 * s);
      ctx.strokeStyle = '#7a5a36'; ctx.lineWidth = Math.max(1, 0.09 * s);
      ctx.strokeRect(p.x + fx * s - 0.42 * s, p.y - 2.35 * s, 0.84 * s, 0.84 * s);
      ctx.beginPath();
      ctx.moveTo(p.x + fx * s, p.y - 2.35 * s); ctx.lineTo(p.x + fx * s, p.y - 1.51 * s);
      ctx.moveTo(p.x + fx * s - 0.42 * s, p.y - 1.93 * s); ctx.lineTo(p.x + fx * s + 0.42 * s, p.y - 1.93 * s);
      ctx.stroke();
    }
  }
  draw_well(G, p) {
    const s = p.scale; const { ctx } = this;
    this.shadow(p, 1.4);
    ctx.fillStyle = '#8d929c';
    ctx.beginPath(); ctx.ellipse(p.x, p.y - 0.55 * s, 1.05 * s, 0.62 * s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#5d6470';
    ctx.beginPath(); ctx.ellipse(p.x, p.y - 0.85 * s, 0.95 * s, 0.4 * s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#2e6f8e';
    ctx.beginPath(); ctx.ellipse(p.x, p.y - 0.88 * s, 0.78 * s, 0.3 * s, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(1.6, 0.16 * s);
    ctx.beginPath(); ctx.moveTo(p.x - 1.05 * s, p.y - 0.4 * s); ctx.lineTo(p.x - 1.05 * s, p.y - 2.5 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p.x + 1.05 * s, p.y - 0.4 * s); ctx.lineTo(p.x + 1.05 * s, p.y - 2.5 * s); ctx.stroke();
    ctx.fillStyle = '#b5522f';
    ctx.beginPath();
    ctx.moveTo(p.x - 1.5 * s, p.y - 2.45 * s); ctx.lineTo(p.x + 1.5 * s, p.y - 2.45 * s);
    ctx.lineTo(p.x, p.y - 3.35 * s); ctx.closePath(); ctx.fill();
  }
  draw_stall(G, p, d) {
    const s = p.scale; const { ctx } = this;
    this.shadow(p, 2.2);
    ctx.fillStyle = '#a97c46';
    ctx.fillRect(p.x - 1.9 * s, p.y - 1.15 * s, 3.8 * s, 0.24 * s);
    ctx.fillRect(p.x - 1.8 * s, p.y - 0.95 * s, 0.22 * s, 0.95 * s);
    ctx.fillRect(p.x + 1.58 * s, p.y - 0.95 * s, 0.22 * s, 0.95 * s);
    const cols = ['#ff8fab', '#ffd166', '#8ac926', '#ff9e6b', '#c39bd3'];
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = cols[i % 5];
      ctx.beginPath(); ctx.arc(p.x - 1.45 * s + i * 0.58 * s, p.y - 1.32 * s, 0.27 * s, 0, 7); ctx.fill();
    }
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? '#f7ecd4' : '#c0392b';
      ctx.beginPath();
      ctx.moveTo(p.x - 2.25 * s + i * 0.9 * s, p.y - 2.5 * s);
      ctx.lineTo(p.x - 1.35 * s + i * 0.9 * s, p.y - 2.5 * s);
      ctx.lineTo(p.x - 1.8 * s + i * 0.9 * s, p.y - 3.25 * s);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(1.4, 0.13 * s);
    ctx.beginPath(); ctx.moveTo(p.x - 2.05 * s, p.y); ctx.lineTo(p.x - 2.05 * s, p.y - 2.5 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p.x + 2.05 * s, p.y); ctx.lineTo(p.x + 2.05 * s, p.y - 2.5 * s); ctx.stroke();
  }
  draw_fence(G, p) {
    const s = p.scale; const { ctx } = this;
    ctx.fillStyle = '#8a6a42';
    for (let i = -3; i <= 3; i++) ctx.fillRect(p.x + i * 0.85 * s - 0.09 * s, p.y - 1.05 * s, 0.18 * s, 1.05 * s);
    ctx.fillRect(p.x - 2.7 * s, p.y - 0.82 * s, 5.4 * s, 0.16 * s);
    ctx.fillRect(p.x - 2.7 * s, p.y - 0.38 * s, 5.4 * s, 0.16 * s);
  }
  draw_windmill(G, p) {
    const s = p.scale; const { ctx } = this;
    this.shadow(p, 3.6);
    ctx.fillStyle = '#f0e3c8';
    ctx.beginPath();
    ctx.moveTo(p.x - 2.3 * s, p.y); ctx.lineTo(p.x - 1.45 * s, p.y - 8.6 * s);
    ctx.lineTo(p.x + 1.45 * s, p.y - 8.6 * s); ctx.lineTo(p.x + 2.3 * s, p.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(140,100,60,0.3)';
    ctx.beginPath();
    ctx.moveTo(p.x + 0.6 * s, p.y); ctx.lineTo(p.x + 1.45 * s, p.y - 8.6 * s);
    ctx.lineTo(p.x + 2.3 * s, p.y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#9c4a2d';
    ctx.beginPath();
    ctx.moveTo(p.x - 2.0 * s, p.y - 8.5 * s); ctx.lineTo(p.x + 2.0 * s, p.y - 8.5 * s);
    ctx.lineTo(p.x, p.y - 11.2 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6b4525';
    ctx.fillRect(p.x - 0.5 * s, p.y - 2.1 * s, 1.0 * s, 2.1 * s);
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(p.x - 0.4 * s, p.y - 6.4 * s, 0.8 * s, 0.95 * s);
    ctx.fillRect(p.x - 0.4 * s, p.y - 4.3 * s, 0.8 * s, 0.95 * s);
    // Four great sails, always turning in the hill wind.
    const hub = { x: p.x, y: p.y - 9.3 * s };
    const ang = G.time * 0.55;
    for (let i = 0; i < 4; i++) {
      const a = ang + i * Math.PI / 2;
      const tx = hub.x + Math.cos(a) * 5.6 * s, ty = hub.y + Math.sin(a) * 5.6 * s;
      ctx.strokeStyle = '#7a5a36'; ctx.lineWidth = Math.max(1.6, 0.22 * s);
      ctx.beginPath(); ctx.moveTo(hub.x, hub.y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.fillStyle = 'rgba(250,244,226,0.92)';
      const px = Math.cos(a + Math.PI / 2), py = Math.sin(a + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(hub.x + Math.cos(a) * 1.1 * s, hub.y + Math.sin(a) * 1.1 * s);
      ctx.lineTo(tx, ty);
      ctx.lineTo(tx + px * 1.35 * s, ty + py * 1.35 * s);
      ctx.lineTo(hub.x + Math.cos(a) * 1.1 * s + px * 1.35 * s, hub.y + Math.sin(a) * 1.1 * s + py * 1.35 * s);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#5d4126';
    ctx.beginPath(); ctx.arc(hub.x, hub.y, Math.max(2, 0.42 * s), 0, 7); ctx.fill();
  }
  draw_lighthouse(G, p, d, sky) {
    const s = p.scale; const { ctx } = this;
    this.shadow(p, 3.2);
    for (let i = 0; i < 5; i++) {
      const y0 = p.y - i * 2.9 * s, y1 = p.y - (i + 1) * 2.9 * s;
      const w0 = (2.5 - i * 0.24) * s, w1 = (2.5 - (i + 1) * 0.24) * s;
      ctx.fillStyle = i % 2 ? '#c0392b' : '#f7f2e6';
      ctx.beginPath();
      ctx.moveTo(p.x - w0, y0); ctx.lineTo(p.x + w0, y0);
      ctx.lineTo(p.x + w1, y1); ctx.lineTo(p.x - w1, y1);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#3c4048';
    ctx.fillRect(p.x - 1.75 * s, p.y - 15.4 * s, 3.5 * s, 0.5 * s);
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(p.x - 1.05 * s, p.y - 17.3 * s, 2.1 * s, 1.9 * s);
    ctx.fillStyle = '#3c4048';
    ctx.beginPath();
    ctx.moveTo(p.x - 1.6 * s, p.y - 17.3 * s); ctx.lineTo(p.x + 1.6 * s, p.y - 17.3 * s);
    ctx.lineTo(p.x, p.y - 19.3 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6b4525';
    ctx.fillRect(p.x - 0.5 * s, p.y - 2.2 * s, 1.0 * s, 2.2 * s);
    // The beam sweeps the sea, day and night.
    const beamA = G.time * 0.45;
    const bx = Math.cos(beamA), by = Math.sin(beamA) * 0.22;
    const lamp = { x: p.x, y: p.y - 16.35 * s };
    const grad = ctx.createLinearGradient(lamp.x, lamp.y, lamp.x + bx * 46 * s, lamp.y + by * 46 * s);
    grad.addColorStop(0, `rgba(255,226,150,${sky.light < 0.7 ? 0.5 : 0.26})`);
    grad.addColorStop(1, 'rgba(255,226,150,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(lamp.x, lamp.y);
    ctx.lineTo(lamp.x + bx * 46 * s, lamp.y + by * 46 * s - 3.4 * s);
    ctx.lineTo(lamp.x + bx * 46 * s, lamp.y + by * 46 * s + 3.4 * s);
    ctx.closePath(); ctx.fill();
    const g = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, 3.4 * s);
    g.addColorStop(0, 'rgba(255,232,170,0.9)'); g.addColorStop(1, 'rgba(255,232,170,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(lamp.x, lamp.y, 3.4 * s, 0, 7); ctx.fill();
  }
  draw_tower(G, p) {
    const s = p.scale; const { ctx } = this;
    this.shadow(p, 3.4);
    ctx.fillStyle = '#9aa0ab';
    ctx.fillRect(p.x - 2.2 * s, p.y - 11.5 * s, 4.4 * s, 11.5 * s);
    ctx.fillStyle = 'rgba(70,76,88,0.45)';
    ctx.fillRect(p.x + 1.1 * s, p.y - 11.5 * s, 1.1 * s, 11.5 * s);
    ctx.strokeStyle = 'rgba(90,96,108,0.6)'; ctx.lineWidth = Math.max(1, 0.08 * s);
    for (let i = 1; i < 6; i++) {
      ctx.beginPath(); ctx.moveTo(p.x - 2.2 * s, p.y - i * 1.9 * s); ctx.lineTo(p.x + 2.2 * s, p.y - i * 1.9 * s); ctx.stroke();
    }
    ctx.fillStyle = '#7d848f';
    for (let i = -2; i <= 2; i++) ctx.fillRect(p.x + i * 0.92 * s - 0.36 * s, p.y - 12.7 * s, 0.72 * s, 1.2 * s);
    ctx.fillRect(p.x - 2.55 * s, p.y - 11.7 * s, 5.1 * s, 0.45 * s);
    // Banner of Pinewatch, snapping in the wind.
    const wave = Math.sin(G.time * 3.2) * 0.24 * s;
    ctx.fillStyle = '#2e7d4f';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 12.6 * s);
    ctx.lineTo(p.x + 2.5 * s, p.y - 12.25 * s + wave);
    ctx.lineTo(p.x + 2.5 * s, p.y - 10.9 * s + wave);
    ctx.lineTo(p.x, p.y - 11.15 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(p.x + 1.1 * s, p.y - 11.7 * s + wave * 0.5, Math.max(1.6, 0.34 * s), 0, 7); ctx.fill();
    ctx.strokeStyle = '#4a3826'; ctx.lineWidth = Math.max(1.6, 0.14 * s);
    ctx.beginPath(); ctx.moveTo(p.x, p.y - 11.2 * s); ctx.lineTo(p.x, p.y - 13.6 * s); ctx.stroke();
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(p.x - 0.42 * s, p.y - 9.6 * s, 0.84 * s, 1.25 * s);
    ctx.fillRect(p.x - 0.42 * s, p.y - 6.2 * s, 0.84 * s, 1.25 * s);
    ctx.fillStyle = '#5d4126';
    ctx.beginPath();
    ctx.moveTo(p.x - 0.65 * s, p.y); ctx.lineTo(p.x - 0.65 * s, p.y - 1.9 * s);
    ctx.quadraticCurveTo(p.x, p.y - 2.7 * s, p.x + 0.65 * s, p.y - 1.9 * s);
    ctx.lineTo(p.x + 0.65 * s, p.y); ctx.closePath(); ctx.fill();
  }
  draw_arch(G, p) {
    const s = p.scale; const { ctx } = this;
    this.shadow(p, 4.6);
    ctx.fillStyle = '#a8a29a';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(p.x + side * 4.4 * s, p.y);
      ctx.lineTo(p.x + side * 3.5 * s, p.y - 7.6 * s);
      ctx.lineTo(p.x + side * 2.1 * s, p.y - 7.6 * s);
      ctx.lineTo(p.x + side * 2.5 * s, p.y);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#b8b2a8';
    ctx.beginPath();
    ctx.moveTo(p.x - 4.3 * s, p.y - 7.4 * s);
    ctx.quadraticCurveTo(p.x, p.y - 10.6 * s, p.x + 4.3 * s, p.y - 7.4 * s);
    ctx.lineTo(p.x + 4.3 * s, p.y - 6.2 * s);
    ctx.quadraticCurveTo(p.x, p.y - 9.1 * s, p.x - 4.3 * s, p.y - 6.2 * s);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,84,74,0.55)'; ctx.lineWidth = Math.max(1, 0.09 * s);
    for (const side of [-1, 1]) for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(p.x + side * (2.5 + i * 0.12) * s, p.y - i * 1.85 * s);
      ctx.lineTo(p.x + side * (4.35 - i * 0.2) * s, p.y - i * 1.85 * s);
      ctx.stroke();
    }
    // Moss and a hanging lantern in the archway.
    ctx.fillStyle = 'rgba(70,140,80,0.75)';
    ctx.beginPath(); ctx.ellipse(p.x - 3.4 * s, p.y - 7.7 * s, 1.15 * s, 0.42 * s, 0.3, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(p.x + 2.9 * s, p.y - 8.15 * s, 0.95 * s, 0.36 * s, -0.25, 0, 7); ctx.fill();
    const sway = Math.sin(G.time * 1.6) * 0.18 * s;
    ctx.strokeStyle = '#4a3826'; ctx.lineWidth = Math.max(1, 0.07 * s);
    ctx.beginPath(); ctx.moveTo(p.x, p.y - 8.6 * s); ctx.lineTo(p.x + sway, p.y - 7.1 * s); ctx.stroke();
    const g = ctx.createRadialGradient(p.x + sway, p.y - 6.8 * s, 0, p.x + sway, p.y - 6.8 * s, 1.7 * s);
    g.addColorStop(0, 'rgba(255,210,120,0.8)'); g.addColorStop(1, 'rgba(255,210,120,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x + sway, p.y - 6.8 * s, 1.7 * s, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(p.x + sway - 0.22 * s, p.y - 7.05 * s, 0.44 * s, 0.5 * s);
  }
  draw_shrine(G, p) {
    const s = p.scale; const { ctx } = this;
    this.shadow(p, 5.2);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ['#b8b2a8', '#a8a29a', '#98928a'][i];
      ctx.fillRect(p.x - (5.2 - i * 0.95) * s, p.y - (i + 1) * 0.62 * s, (10.4 - i * 1.9) * s, 0.62 * s);
    }
    for (const fx of [-3.1, -1.05, 1.05, 3.1]) {
      ctx.fillStyle = '#cfc8ba';
      ctx.fillRect(p.x + fx * s - 0.34 * s, p.y - 6.4 * s, 0.68 * s, 4.55 * s);
      ctx.fillStyle = '#a8a29a';
      ctx.fillRect(p.x + fx * s - 0.52 * s, p.y - 6.75 * s, 1.04 * s, 0.38 * s);
      ctx.fillRect(p.x + fx * s - 0.52 * s, p.y - 2.05 * s, 1.04 * s, 0.38 * s);
    }
    ctx.fillStyle = '#b8b2a8';
    ctx.beginPath();
    ctx.moveTo(p.x - 4.5 * s, p.y - 6.7 * s); ctx.lineTo(p.x + 4.5 * s, p.y - 6.7 * s);
    ctx.lineTo(p.x, p.y - 9.0 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(p.x, p.y - 7.35 * s, Math.max(2, 0.42 * s), 0, 7); ctx.fill();
    // Altar with a sun disc.
    ctx.fillStyle = '#8d867c';
    ctx.fillRect(p.x - 1.15 * s, p.y - 3.1 * s, 2.3 * s, 1.25 * s);
    const pulse = 0.8 + Math.sin(G.time * 2) * 0.2;
    const g = ctx.createRadialGradient(p.x, p.y - 3.75 * s, 0, p.x, p.y - 3.75 * s, 2.1 * s);
    g.addColorStop(0, `rgba(255,214,110,${0.85 * pulse})`); g.addColorStop(1, 'rgba(255,200,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y - 3.75 * s, 2.1 * s, 0, 7); ctx.fill();
  }
  draw_dock(G, p) {
    const s = p.scale; const { ctx } = this;
    ctx.fillStyle = '#8a6a42';
    ctx.fillRect(p.x - 4.6 * s, p.y - 0.85 * s, 9.2 * s, 0.3 * s);
    for (let i = -4; i <= 4; i++) ctx.fillRect(p.x + i * 1.05 * s - 0.11 * s, p.y - 0.85 * s, 0.22 * s, 0.95 * s);
    // A little rowing boat bobbing at the dock.
    const bob = Math.sin(G.time * 1.7) * 0.09 * s;
    ctx.fillStyle = '#9c4a2d';
    ctx.beginPath();
    ctx.moveTo(p.x + 2.2 * s, p.y - 0.25 * s + bob);
    ctx.lineTo(p.x + 5.3 * s, p.y - 0.25 * s + bob);
    ctx.lineTo(p.x + 4.7 * s, p.y + 0.42 * s + bob);
    ctx.lineTo(p.x + 2.8 * s, p.y + 0.42 * s + bob);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(1.2, 0.11 * s);
    ctx.beginPath(); ctx.moveTo(p.x + 3.75 * s, p.y - 0.3 * s + bob); ctx.lineTo(p.x + 3.75 * s, p.y - 2.6 * s + bob); ctx.stroke();
    ctx.fillStyle = '#f7ecd4';
    ctx.beginPath();
    ctx.moveTo(p.x + 3.82 * s, p.y - 2.55 * s + bob);
    ctx.lineTo(p.x + 3.82 * s, p.y - 0.45 * s + bob);
    ctx.lineTo(p.x + 5.05 * s, p.y - 0.45 * s + bob);
    ctx.closePath(); ctx.fill();
  }
  draw_beacon(G, p, d, sky) {
    const s = p.scale; const { ctx } = this;
    this.shadow(p, 1.5);
    ctx.fillStyle = '#8d929c';
    ctx.beginPath();
    ctx.moveTo(p.x - 0.95 * s, p.y); ctx.lineTo(p.x - 0.55 * s, p.y - 3.3 * s);
    ctx.lineTo(p.x + 0.55 * s, p.y - 3.3 * s); ctx.lineTo(p.x + 0.95 * s, p.y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(90,96,108,0.7)'; ctx.lineWidth = Math.max(1, 0.08 * s);
    for (let i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(p.x - (0.95 - i * 0.1) * s, p.y - i * 0.82 * s);
      ctx.lineTo(p.x + (0.95 - i * 0.1) * s, p.y - i * 0.82 * s); ctx.stroke();
    }
    const cy = p.y - 4.05 * s + Math.sin(G.time * 2 + p.x) * 0.08 * s;
    if (d.lit) {
      const grad = ctx.createLinearGradient(0, cy - 30 * s, 0, cy);
      grad.addColorStop(0, 'rgba(255,214,110,0)');
      grad.addColorStop(1, 'rgba(255,214,110,0.42)');
      ctx.fillStyle = grad;
      ctx.fillRect(p.x - 0.5 * s, cy - 30 * s, 1.0 * s, 30 * s);
      const g = ctx.createRadialGradient(p.x, cy, 0, p.x, cy, 3.1 * s);
      g.addColorStop(0, 'rgba(255,226,150,0.95)'); g.addColorStop(1, 'rgba(255,210,110,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, cy, 3.1 * s, 0, 7); ctx.fill();
    }
    ctx.fillStyle = d.lit ? '#ffe9a8' : '#9fc6d8';
    ctx.beginPath();
    ctx.moveTo(p.x, cy - 0.85 * s); ctx.lineTo(p.x + 0.48 * s, cy);
    ctx.lineTo(p.x, cy + 0.85 * s); ctx.lineTo(p.x - 0.48 * s, cy);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(p.x, cy - 0.85 * s); ctx.lineTo(p.x + 0.48 * s, cy); ctx.lineTo(p.x, cy);
    ctx.closePath(); ctx.fill();
  }
  draw_shard(G, p, d) {
    const s = p.scale; const { ctx } = this;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 1.7 * s);
    g.addColorStop(0, 'rgba(255,220,130,0.9)'); g.addColorStop(1, 'rgba(255,205,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, 1.7 * s, 0, 7); ctx.fill();
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.sin(G.time * 2.2 + d.id * 2) * 0.35);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(0, -0.62 * s); ctx.lineTo(0.36 * s, 0); ctx.lineTo(0, 0.62 * s); ctx.lineTo(-0.36 * s, 0);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath();
    ctx.moveTo(0, -0.62 * s); ctx.lineTo(0.36 * s, 0); ctx.lineTo(0, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  draw_crown(G, p) {
    const s = p.scale; const { ctx } = this;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 2.6 * s);
    g.addColorStop(0, 'rgba(255,226,150,0.95)'); g.addColorStop(1, 'rgba(255,205,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.6 * s, 0, 7); ctx.fill();
    ctx.fillStyle = '#f5b921';
    ctx.beginPath();
    ctx.moveTo(p.x - 0.75 * s, p.y + 0.42 * s);
    ctx.lineTo(p.x - 0.75 * s, p.y - 0.4 * s); ctx.lineTo(p.x - 0.38 * s, p.y + 0.02 * s);
    ctx.lineTo(p.x, p.y - 0.72 * s); ctx.lineTo(p.x + 0.38 * s, p.y + 0.02 * s);
    ctx.lineTo(p.x + 0.75 * s, p.y - 0.4 * s); ctx.lineTo(p.x + 0.75 * s, p.y + 0.42 * s);
    ctx.closePath(); ctx.fill();
    for (const [fx, c] of [[-0.42, '#e63950'], [0, '#3aa7d6'], [0.42, '#57cc99']]) {
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(p.x + fx * s, p.y + 0.18 * s, Math.max(1.4, 0.13 * s), 0, 7); ctx.fill();
    }
  }
  draw_npc(G, p, d) {
    this.drawFigure(p, { cloak: d.cloak, hat: d.hat, walk: 0, phase: d.phase, time: G.time, scale: 1 });
    const dist = Math.hypot(d.x - G.player.x, d.z - G.player.z);
    if (dist < 30 && G.mode === 'play') {
      const { ctx } = this;
      ctx.font = 'bold 13px Georgia, serif';
      ctx.textAlign = 'center';
      const label = d.name;
      const wdt = ctx.measureText(label).width + 18;
      ctx.fillStyle = 'rgba(16,14,30,0.62)';
      ctx.beginPath(); ctx.roundRect(p.x - wdt / 2, p.y - 2.45 * p.scale - 24, wdt, 21, 9); ctx.fill();
      ctx.fillStyle = '#ffe9bb';
      ctx.fillText(label, p.x, p.y - 2.45 * p.scale - 9);
    }
  }
  // One cloaked traveller, drawn from behind-ish: hood, cloak, swinging arms,
  // striding legs, a satchel. The player adds a sword and a gold circlet.
  drawFigure(p, o) {
    const s = p.scale * (o.scale || 1); const { ctx } = this;
    const stride = Math.sin(o.phase) * o.walk;
    const bob = Math.abs(Math.cos(o.phase)) * 0.09 * o.walk + Math.sin(o.time * 2 + o.phase) * 0.015;
    const base = p.y - bob * s;
    this.shadow({ x: p.x, y: p.y, scale: p.scale }, 0.55);
    // legs + boots
    ctx.strokeStyle = '#4a3826'; ctx.lineWidth = Math.max(1.6, 0.17 * s); ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const swing = stride * side;
      ctx.beginPath();
      ctx.moveTo(p.x + side * 0.14 * s, base - 0.85 * s);
      ctx.lineTo(p.x + side * 0.16 * s + swing * 0.34 * s, base - 0.42 * s);
      ctx.lineTo(p.x + side * 0.17 * s + swing * 0.5 * s, base - 0.03 * s);
      ctx.stroke();
    }
    // cloak: a flowing trapezoid that flares with speed
    const flare = 0.42 + o.walk * 0.13;
    ctx.fillStyle = o.cloak;
    ctx.beginPath();
    ctx.moveTo(p.x - 0.3 * s, base - 1.52 * s);
    ctx.quadraticCurveTo(p.x - flare * s, base - 0.8 * s, p.x - (flare + 0.08) * s, base - 0.34 * s);
    ctx.quadraticCurveTo(p.x, base - 0.22 * s, p.x + (flare + 0.08) * s, base - 0.34 * s);
    ctx.quadraticCurveTo(p.x + flare * s, base - 0.8 * s, p.x + 0.3 * s, base - 1.52 * s);
    ctx.quadraticCurveTo(p.x, base - 1.66 * s, p.x - 0.3 * s, base - 1.52 * s);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.moveTo(p.x - 0.3 * s, base - 1.52 * s);
    ctx.quadraticCurveTo(p.x - 0.1 * s, base - 0.9 * s, p.x - 0.14 * s, base - 0.3 * s);
    ctx.lineTo(p.x + 0.05 * s, base - 0.3 * s);
    ctx.quadraticCurveTo(p.x + 0.02 * s, base - 1.0 * s, p.x + 0.08 * s, base - 1.58 * s);
    ctx.closePath(); ctx.fill();
    // belt + satchel
    ctx.fillStyle = '#5d4126';
    ctx.fillRect(p.x - 0.32 * s, base - 1.06 * s, 0.64 * s, 0.13 * s);
    ctx.fillStyle = '#a97c46';
    ctx.fillRect(p.x + 0.3 * s, base - 1.02 * s, 0.3 * s, 0.34 * s);
    // arms
    ctx.strokeStyle = o.cloak; ctx.lineWidth = Math.max(1.6, 0.16 * s);
    for (const side of [-1, 1]) {
      if (o.swordSide === side) continue;
      const swing = -stride * side * 0.4;
      ctx.beginPath();
      ctx.moveTo(p.x + side * 0.3 * s, base - 1.44 * s);
      ctx.lineTo(p.x + side * 0.44 * s + swing * 0.3 * s, base - 0.92 * s);
      ctx.stroke();
      ctx.fillStyle = '#e8b48c';
      ctx.beginPath(); ctx.arc(p.x + side * 0.44 * s + swing * 0.3 * s, base - 0.9 * s, Math.max(1.2, 0.09 * s), 0, 7); ctx.fill();
    }
    // head + hood/hat
    ctx.fillStyle = '#e8b48c';
    ctx.beginPath(); ctx.arc(p.x, base - 1.78 * s, 0.21 * s, 0, 7); ctx.fill();
    ctx.fillStyle = o.hat;
    ctx.beginPath();
    ctx.arc(p.x, base - 1.84 * s, 0.27 * s, Math.PI * 0.95, Math.PI * 2.05);
    ctx.quadraticCurveTo(p.x, base - 1.62 * s, p.x - 0.27 * s, base - 1.84 * s);
    ctx.fill();
    ctx.fillRect(p.x - 0.34 * s, base - 1.86 * s, 0.68 * s, 0.07 * s);
    if (o.circlet) {
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = Math.max(1.4, 0.06 * s);
      ctx.beginPath(); ctx.arc(p.x, base - 1.8 * s, 0.23 * s, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    }
    return { base, s };
  }
  draw_player(G, p, d) {
    if (d.riding) { this.drawCartWithRider(G, p, d); return; }
    const { base, s } = this.drawFigure(p, {
      cloak: '#2e6f8e', hat: '#1d4e66', walk: d.moving, phase: d.walkPhase,
      time: G.time, circlet: true, swordSide: 1,
    });
    const { ctx } = this;
    // Sword arm: rests at the side, sweeps in a bright arc when attacking.
    const atk = d.attackT > 0 ? 1 - d.attackT / 0.32 : 0;
    const ang = d.attackT > 0 ? -2.3 + atk * 3.1 : 0.55 + Math.sin(d.walkPhase) * 0.18 * d.moving;
    const hx = p.x + 0.46 * s, hy = base - 1.0 * s;
    ctx.strokeStyle = '#2e6f8e'; ctx.lineWidth = Math.max(1.6, 0.16 * s); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p.x + 0.3 * s, base - 1.44 * s); ctx.lineTo(hx, hy); ctx.stroke();
    const tx = hx + Math.sin(ang) * 1.05 * s, ty = hy - Math.cos(ang) * 1.05 * s;
    if (d.attackT > 0) {
      ctx.strokeStyle = 'rgba(190,230,255,0.55)'; ctx.lineWidth = Math.max(3, 0.3 * s);
      ctx.beginPath(); ctx.arc(hx, hy, 1.05 * s, ang - 2.2, ang - 1.57); ctx.stroke();
    }
    ctx.strokeStyle = '#dfe9f2'; ctx.lineWidth = Math.max(1.8, 0.09 * s);
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = '#8a6a2b'; ctx.lineWidth = Math.max(1.6, 0.08 * s);
    ctx.beginPath();
    ctx.moveTo(hx - Math.cos(ang) * 0.16 * s, hy - Math.sin(ang) * 0.16 * s);
    ctx.lineTo(hx + Math.cos(ang) * 0.16 * s, hy + Math.sin(ang) * 0.16 * s);
    ctx.stroke();
  }
  draw_cart(G, p, d) { this.drawCartBody(G, p, d, false); }
  drawCartWithRider(G, p, d) { this.drawCartBody(G, p, d, true); }
  // The Sun Cart: a two-wheeled solar wagon with a striped canopy, lanterns
  // and a sun-disc prow. Riding it is how the island shrinks.
  drawCartBody(G, p, d, withRider) {
    const s = p.scale; const { ctx } = this;
    const speed = withRider ? Math.abs(G.player.speed) : 0;
    const bounce = Math.sin(G.time * (6 + speed)) * 0.03 * s * Math.min(1, speed / 6);
    const base = p.y + bounce;
    this.shadow(p, 2.3);
    // wheels with spokes
    for (const fx of [-1.45, 1.45]) {
      const wx = p.x + fx * s, wy = base - 0.78 * s, wr = 0.78 * s;
      ctx.strokeStyle = '#5d4126'; ctx.lineWidth = Math.max(2, 0.16 * s);
      ctx.beginPath(); ctx.arc(wx, wy, wr, 0, 7); ctx.stroke();
      ctx.lineWidth = Math.max(1.2, 0.09 * s);
      const spin = (d.wheelSpin || 0) + fx;
      for (let i = 0; i < 4; i++) {
        const a = spin + i * Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(wx - Math.cos(a) * wr, wy - Math.sin(a) * wr);
        ctx.lineTo(wx + Math.cos(a) * wr, wy + Math.sin(a) * wr);
        ctx.stroke();
      }
      ctx.fillStyle = '#8a6a2b';
      ctx.beginPath(); ctx.arc(wx, wy, Math.max(2, 0.17 * s), 0, 7); ctx.fill();
    }
    // bed + side boards
    ctx.fillStyle = '#a97c46';
    ctx.fillRect(p.x - 2.05 * s, base - 1.55 * s, 4.1 * s, 0.85 * s);
    ctx.fillStyle = '#8a6238';
    ctx.fillRect(p.x - 2.05 * s, base - 1.55 * s, 4.1 * s, 0.2 * s);
    ctx.strokeStyle = 'rgba(90,60,30,0.6)'; ctx.lineWidth = Math.max(1, 0.07 * s);
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath(); ctx.moveTo(p.x + i * 0.58 * s, base - 1.5 * s); ctx.lineTo(p.x + i * 0.58 * s, base - 0.75 * s); ctx.stroke();
    }
    // crates and a rolled map in the back
    ctx.fillStyle = '#c49a5e';
    ctx.fillRect(p.x - 1.85 * s, base - 2.25 * s, 0.95 * s, 0.75 * s);
    ctx.strokeStyle = '#8a6238'; ctx.strokeRect(p.x - 1.85 * s, base - 2.25 * s, 0.95 * s, 0.75 * s);
    ctx.fillStyle = '#7fb069';
    ctx.beginPath(); ctx.arc(p.x - 1.38 * s, base - 2.35 * s, 0.34 * s, 0, 7); ctx.fill();
    // canopy on four poles
    ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(1.6, 0.11 * s);
    for (const fx of [-1.85, 1.85]) {
      ctx.beginPath(); ctx.moveTo(p.x + fx * s, base - 1.5 * s); ctx.lineTo(p.x + fx * s, base - 3.5 * s); ctx.stroke();
    }
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#f7ecd4' : '#2e7d8c';
      ctx.beginPath();
      const x0 = p.x - 2.3 * s + i * 0.77 * s;
      ctx.moveTo(x0, base - 3.45 * s);
      ctx.quadraticCurveTo(x0 + 0.38 * s, base - 4.15 * s, x0 + 0.77 * s, base - 3.45 * s);
      ctx.lineTo(x0 + 0.77 * s, base - 3.2 * s);
      ctx.quadraticCurveTo(x0 + 0.38 * s, base - 3.85 * s, x0, base - 3.2 * s);
      ctx.closePath(); ctx.fill();
    }
    // sun-disc prow + lanterns
    const sunX = p.x + 2.35 * s, sunY = base - 1.9 * s;
    const g = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 1.15 * s);
    g.addColorStop(0, 'rgba(255,220,130,0.85)'); g.addColorStop(1, 'rgba(255,205,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sunX, sunY, 1.15 * s, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(sunX, sunY, 0.42 * s, 0, 7); ctx.fill();
    ctx.strokeStyle = '#f5a623'; ctx.lineWidth = Math.max(1.6, 0.1 * s);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + G.time * 0.6;
      ctx.beginPath();
      ctx.moveTo(sunX + Math.cos(a) * 0.52 * s, sunY + Math.sin(a) * 0.52 * s);
      ctx.lineTo(sunX + Math.cos(a) * 0.78 * s, sunY + Math.sin(a) * 0.78 * s);
      ctx.stroke();
    }
    for (const fx of [-2.05, 2.05]) {
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(p.x + fx * s - 0.14 * s, base - 3.15 * s, 0.28 * s, 0.36 * s);
    }
    if (withRider) {
      // Rider seated at the reins, cloak streaming with speed.
      const seat = { x: p.x + 0.55 * s, y: base - 1.35 * s, scale: p.scale };
      this.drawFigure(seat, {
        cloak: '#2e6f8e', hat: '#1d4e66', walk: 0, phase: 0, time: G.time, circlet: true, scale: 0.92,
      });
      ctx.strokeStyle = '#4a3826'; ctx.lineWidth = Math.max(1.2, 0.06 * s);
      ctx.beginPath();
      ctx.moveTo(p.x + 1.0 * s, base - 2.2 * s);
      ctx.quadraticCurveTo(p.x + 1.9 * s, base - 2.0 * s, sunX, sunY + 0.3 * s);
      ctx.stroke();
    }
  }
  draw_wolf(G, p, d) {
    const s = p.scale; const { ctx } = this;
    this.shadow(p, 0.95);
    const trot = Math.sin(G.time * 9 + d.phase) * (d.state === 'chase' ? 1 : 0.4);
    const flash = d.hurtT > 0;
    const fur = flash ? '#e8e2da' : '#4c4a52';
    const dark = flash ? '#c9c2b8' : '#35333c';
    // tail
    ctx.strokeStyle = dark; ctx.lineWidth = Math.max(2, 0.2 * s); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x - 0.95 * s, p.y - 0.95 * s);
    ctx.quadraticCurveTo(p.x - 1.5 * s, p.y - 1.15 * s, p.x - 1.65 * s, p.y - 0.55 * s + trot * 0.1 * s);
    ctx.stroke();
    // legs
    ctx.lineWidth = Math.max(1.8, 0.17 * s);
    for (const [fx, ph] of [[-0.62, 0], [-0.4, Math.PI], [0.55, Math.PI], [0.78, 0]]) {
      const swing = Math.sin(G.time * 9 + d.phase + ph) * 0.3 * s * (d.state === 'chase' ? 1 : 0.35);
      ctx.beginPath();
      ctx.moveTo(p.x + fx * s, p.y - 0.72 * s);
      ctx.lineTo(p.x + fx * s + swing, p.y - 0.02 * s);
      ctx.stroke();
    }
    // body with ember-flecked back
    ctx.fillStyle = fur;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - 0.95 * s, 1.02 * s, 0.46 * s, -0.06, 0, 7);
    ctx.fill();
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.ellipse(p.x - 0.08 * s, p.y - 1.22 * s, 0.9 * s, 0.3 * s, -0.06, Math.PI, 7);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,120,40,0.8)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(p.x - 0.6 * s + i * 0.42 * s, p.y - 1.34 * s + Math.sin(i * 3 + d.phase) * 0.07 * s, Math.max(1.1, 0.07 * s), 0, 7);
      ctx.fill();
    }
    // head: ears, snout, ember eyes, bared teeth when close
    const hx = p.x + 1.05 * s, hy = p.y - 1.28 * s;
    ctx.fillStyle = fur;
    ctx.beginPath(); ctx.arc(hx, hy, 0.4 * s, 0, 7); ctx.fill();
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(hx + side * 0.3 * s, hy - 0.28 * s);
      ctx.lineTo(hx + side * 0.42 * s, hy - 0.72 * s);
      ctx.lineTo(hx + side * 0.05 * s, hy - 0.42 * s);
      ctx.closePath(); ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(hx + 0.25 * s, hy - 0.05 * s);
    ctx.lineTo(hx + 0.85 * s, hy + 0.12 * s);
    ctx.lineTo(hx + 0.3 * s, hy + 0.34 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1c1a20';
    ctx.beginPath(); ctx.arc(hx + 0.82 * s, hy + 0.1 * s, Math.max(1.4, 0.1 * s), 0, 7); ctx.fill();
    ctx.fillStyle = '#ff5a2b';
    ctx.beginPath(); ctx.arc(hx + 0.18 * s, hy - 0.12 * s, Math.max(1.6, 0.09 * s), 0, 7); ctx.fill();
    if (d.state === 'chase') {
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        const tx = hx + (0.45 + i * 0.16) * s;
        ctx.moveTo(tx, hy + 0.3 * s); ctx.lineTo(tx + 0.07 * s, hy + 0.3 * s); ctx.lineTo(tx + 0.035 * s, hy + 0.46 * s);
        ctx.closePath(); ctx.fill();
      }
    }
    if (d.hp < 3) {
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < d.hp ? '#ff6b81' : 'rgba(255,255,255,0.3)';
        ctx.beginPath(); ctx.arc(p.x - 0.3 * s + i * 0.3 * s, p.y - 2.05 * s, Math.max(2, 0.11 * s), 0, 7); ctx.fill();
      }
    }
  }

  drawParticles(G) {
    const { ctx } = this;
    for (const pt of G.particles) {
      const p = this.project(pt.x, pt.y, pt.z);
      if (!p) continue;
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1, pt.size * p.scale), 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Fireflies over the marsh and lake at dusk.
    if (this.sky.light < 0.72) {
      for (let i = 0; i < 26; i++) {
        const fx = 92 + Math.sin(i * 12.3 + G.time * 0.24) * 46;
        const fz = 30 + Math.cos(i * 7.9 + G.time * 0.19) * 34;
        const fy = heightAt(fx, fz) + 1.1 + Math.sin(G.time * 1.7 + i * 2.4) * 0.5;
        const p = this.project(fx, fy, fz);
        if (!p || p.depth > 90) continue;
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(G.time * 2.1 + i * 1.9));
        ctx.fillStyle = `rgba(255,240,160,${tw * 0.9})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, 7); ctx.fill();
      }
    }
  }

  drawRain(G) {
    const { ctx, w, h } = this;
    ctx.strokeStyle = `rgba(190,220,255,${0.34 * G.rain})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 130; i++) {
      const x = ((i * 271.7 + G.time * 190) % (w + 60)) - 30;
      const y = ((i * 173.3 + G.time * 640) % (h + 40)) - 20;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 5, y + 17);
    }
    ctx.stroke();
  }
}
