// minimap.js — the parchment map of Embervale, painted once from the same
// heightfield the 3D view uses, so the map always matches the world: the
// gold road, the lake, the ash slopes, the snow shoulder, every landmark
// by name, the quest star, and the traveller's own arrow.

import { heightAt, groundColor, distToRoad, LANDMARKS, SEA_Y } from './world.js';

const EXTENT = 272; // world metres from centre to map edge
let parchment = null;

function paintParchment() {
  const size = 384;
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px / size * 2 - 1) * EXTENT;
      const z = (py / size * 2 - 1) * EXTENT;
      const h = heightAt(x, z);
      let r, g, b;
      if (h < SEA_Y) {           // sea, deeper away from shore
        const t = Math.min(1, (SEA_Y - h) / 9);
        r = 66 - t * 34; g = 138 - t * 48; b = 178 - t * 40;
      } else {
        const col = groundColor(x, z, h);
        const relief = 0.82 + Math.min(0.34, h * 0.011);
        r = col[0] * 255 * relief; g = col[1] * 255 * relief; b = col[2] * 255 * relief;
        if (distToRoad(x, z) < 3.6) { r = 238; g = 196; b = 110; } // the gold road
      }
      const i = (py * size + px) * 4;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Soft vignette so it reads as a drawn chart, not a screenshot.
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.34, size / 2, size / 2, size * 0.72);
  grad.addColorStop(0, 'rgba(60,40,10,0)');
  grad.addColorStop(1, 'rgba(60,40,10,0.34)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
}

// The island is round, so the chart is square even on a wide canvas:
// fit it centred and map world metres through that square.
let view = { ox: 0, oy: 0, size: 0 };
const toMap = (x, z) => ({
  x: view.ox + (x / EXTENT * 0.5 + 0.5) * view.size,
  y: view.oy + (z / EXTENT * 0.5 + 0.5) * view.size,
});

export function drawMap(ctx, w, h, G, big) {
  if (!parchment) parchment = paintParchment();
  const size = Math.min(w, h);
  view = { ox: (w - size) / 2, oy: (h - size) / 2, size };
  ctx.clearRect(0, 0, w, h);
  if (big) { ctx.fillStyle = '#205a8a'; ctx.fillRect(0, 0, w, h); }
  ctx.drawImage(parchment, view.ox, view.oy, size, size);

  // Waybeacons: grey until lit, then a gold sun.
  for (const b of G.beacons) {
    const p = toMap(b.x, b.z);
    ctx.fillStyle = b.lit ? '#ffd166' : 'rgba(240,240,240,0.85)';
    ctx.strokeStyle = 'rgba(60,40,10,0.8)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(p.x, p.y, big ? 6 : 3.4, 0, 7); ctx.fill(); ctx.stroke();
    if (b.lit) {
      ctx.strokeStyle = 'rgba(255,190,70,0.85)';
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(p.x + Math.cos(a) * (big ? 8 : 5), p.y + Math.sin(a) * (big ? 8 : 5));
        ctx.lineTo(p.x + Math.cos(a) * (big ? 12 : 7.5), p.y + Math.sin(a) * (big ? 12 : 7.5));
        ctx.stroke();
      }
    }
  }

  // Landmarks: icon discs, names on the big map, ticks on the small one.
  for (const l of LANDMARKS) {
    const p = toMap(l.x, l.z);
    const found = G.discovered.has(l.id);
    ctx.fillStyle = found ? '#fff3d6' : 'rgba(255,243,214,0.55)';
    ctx.strokeStyle = 'rgba(90,58,18,0.9)'; ctx.lineWidth = big ? 1.8 : 1.1;
    ctx.beginPath(); ctx.arc(p.x, p.y, big ? 13 : 7.5, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#6b4525';
    ctx.font = `${big ? 15 : 10}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(l.icon, p.x, p.y + 0.5);
    if (big) {
      ctx.font = 'bold 16px Georgia, serif';
      ctx.fillStyle = 'rgba(255,247,230,0.92)';
      const label = l.name;
      const tw = ctx.measureText(label).width + 14;
      const lx = Math.max(tw / 2 + 4, Math.min(w - tw / 2 - 4, p.x));
      const ly = p.y > h - 56 ? p.y - 26 : p.y + 26;
      ctx.beginPath(); ctx.roundRect(lx - tw / 2, ly - 12, tw, 24, 8); ctx.fill();
      ctx.fillStyle = '#4a3010';
      ctx.fillText(label, lx, ly + 0.5);
    }
  }

  // The Sun Cart waits where it was left.
  for (const cart of G.carts) {
    if (cart.riding) continue;
    const p = toMap(cart.x, cart.z);
    ctx.font = `${big ? 17 : 11}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🛒', p.x, p.y);
  }

  // Quest star, pulsing.
  if (G.objective) {
    const p = toMap(G.objective.x, G.objective.z);
    const r = (big ? 13 : 8) + Math.sin(G.time * 4) * 2;
    ctx.fillStyle = '#ffb703';
    ctx.strokeStyle = '#7a4a12'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rr = i % 2 ? r * 0.45 : r;
      const x = p.x + Math.cos(a) * rr, y = p.y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }

  // The traveller's arrow, pointing where the camera faces.
  const me = toMap(G.player.x, G.player.z);
  ctx.save();
  ctx.translate(me.x, me.y);
  ctx.rotate(Math.PI - G.camYaw);
  ctx.fillStyle = '#e63950';
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6;
  const s = big ? 13 : 8.5;
  ctx.beginPath();
  ctx.moveTo(0, -s); ctx.lineTo(s * 0.62, s * 0.75); ctx.lineTo(0, s * 0.34); ctx.lineTo(-s * 0.62, s * 0.75);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();

  // North rose.
  ctx.fillStyle = 'rgba(255,243,214,0.92)';
  ctx.strokeStyle = 'rgba(90,58,18,0.85)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(w - (big ? 34 : 20), big ? 34 : 20, big ? 21 : 13, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#6b4525';
  ctx.font = `bold ${big ? 18 : 12}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('N', w - (big ? 34 : 20), (big ? 34 : 20) - (big ? 4 : 2));
  ctx.beginPath();
  const nx = w - (big ? 34 : 20), ny = big ? 34 : 20;
  ctx.moveTo(nx, ny + (big ? 14 : 8)); ctx.lineTo(nx - 4, ny + 4); ctx.lineTo(nx + 4, ny + 4);
  ctx.closePath(); ctx.fill();

  if (big) {
    ctx.font = 'italic 17px Georgia, serif';
    ctx.fillStyle = 'rgba(74,48,16,0.95)';
    ctx.textAlign = 'left';
    ctx.fillText('— surveyed by the road-wardens of Brindle', 18, h - 20);
  }
}
