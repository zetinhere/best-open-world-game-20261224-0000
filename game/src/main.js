// main.js — Embervale, the Sunken Crown Road. One island, one road, one
// quest in five legs: hear Elder Mara, gather six Sun Shards, light three
// Waybeacons, drive off the Ash Wolves, and carry the Sunken Crown home.
// Walk it or ride the Sun Cart; the map, compass and gold quest-pillar
// always show the way, and every landmark announces itself on arrival.

import { heightAt, buildProps, buildVillage, buildVillagers, buildShards, buildBeacons, buildWolves, LANDMARKS, landmark, CROWN_SPOT, CART_SPOTS, SEA_Y } from './world.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { SoundBank } from './audio.js';
import { drawMap } from './minimap.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const params = new URLSearchParams(location.search);
const shot = params.get('shot');

const canvas = $('scene');
const renderer = new Renderer(canvas);
const input = new Input(canvas);
const sound = new SoundBank();
window.addEventListener('resize', () => renderer.resize());

// ---- game state ------------------------------------------------------------
const G = {
  mode: 'title',           // title | play | map | pause | win
  time: 0,
  hour: 9.2,               // a bright morning to begin the road
  rain: 0, rainTimer: 75,
  camYaw: 2.45, camPitch: 0.32, camDist: 13,
  player: {
    x: -82, z: 104, y: 0, vy: 0, yaw: 2.45, speed: 0, moving: 0,
    walkPhase: 0, hearts: 5, maxHearts: 5, stamina: 1, attackT: 0,
    attackCd: 0, invulnT: 0, riding: false, grounded: true, stepAcc: 0,
  },
  quest: 0,                // 0 Mara · 1 shards · 2 beacons · 3 wolves · 4 crown · 5 return · 6 done
  shardsGot: 0, beaconsLit: 0, wolvesDown: 0,
  crownTaken: false,
  crown: { ...CROWN_SPOT, h: heightAt(CROWN_SPOT.x, CROWN_SPOT.z) + 1.2 },
  discovered: new Set(),
  objective: null,
  particles: [],
  dialog: null,
  startedAt: 0, playSeconds: 0,
  placeName: 'Brindle Village',
};
G.player.y = heightAt(G.player.x, G.player.z);
G.props = [...buildProps(), ...buildVillage()];
G.villagers = buildVillagers();
G.shards = buildShards();
G.beacons = buildBeacons();
G.wolves = buildWolves();
G.carts = CART_SPOTS.map((c) => ({ ...c, h: heightAt(c.x, c.z), speed: 0, wheelSpin: 0, riding: false }));
G.structures = [
  { kind: 'windmill', ...pick(landmark('windmill')) },
  { kind: 'lighthouse', ...pick(landmark('lighthouse')) },
  { kind: 'tower', ...pick(landmark('pinewatch')) },
  { kind: 'arch', ...pick(landmark('arch')) },
  { kind: 'shrine', x: landmark('shrine').x, z: landmark('shrine').z - 4, h: heightAt(landmark('shrine').x, landmark('shrine').z - 4) },
  { kind: 'dock', x: 88, z: 50, h: SEA_Y + 0.4 },
];
function pick(l) { return { x: l.x, z: l.z, h: heightAt(l.x, l.z) }; }

// ---- dialogue --------------------------------------------------------------
const MARA_LINES = {
  0: [
    'Ah, road-walker. You feel it too — the island has gone dim at the edges.',
    'Long ago the Sunken Crown kept Embervale lit: village, lake, tower, shore. Then the Ash Wolves dragged it to the old shrine, and the Waybeacons went dark.',
    'First, gather six Sun Shards along the early road — meadow, arch and lakeshore. The gold pillar of light will show you each one. Then come back to me.',
    'And take the Sun Cart by the well when your feet tire. Press F beside it. The road is long, but it is a good road.',
  ],
  1: ['The shards sing when you near them, child. Six of them — the map (M) marks the way.'],
  2: ['Bright work! Now set those shards into the three Waybeacons: Windmill Hill, the Mirror Lake dock, and Pinewatch Tower. Light them in any order you like.'],
  3: ['The beacons burn again — look at that sky. One shadow remains: the Ash Wolves den on the shrine road, north-west. Drive off three of them with your sword. Click, or press J.'],
  4: ['The wolves scatter and the shrine stands open. Take the Sunken Crown from its altar, north beyond Ember Peak\'s shoulder.'],
  5: ['That glow… that is the Crown itself. Bring it here, road-walker. Bring it home.'],
};
const FOLK_LINES = {
  miller: ['Windmill Hill sees the whole island, near enough. Volcano one way, lighthouse t\'other.',
           'Sails turn, grain grinds, and Tomas eats. That is the whole of my philosophy.'],
  fisher: ['Mirror Lake is calmest at dawn. The reeds hide frogs, and the frogs hide nothing at all.',
           'If you light our beacon, the fish will see their way home too. Probably.'],
  keeper: ['I keep the Lighthouse of Tides. Ships, storms, and one very opinionated gull.',
           'The beam never sleeps, so I do. Fair trade.'],
  warden: ['Pinewatch stands over the pine sea. From the top you can count every roof in Brindle.',
           'Wolves keep to the ash road. Keep your sword loose up there.'],
  child: ['I found a shiny rock! Pip\'s rock. Not a Sun Shard though. Elder checked.',
          'When I grow up I will ride the Sun Cart ALL the way to the lighthouse. Twice.'],
  smith: ['Sword sharp? Boots sound? Then the road owes you nothing, friend.',
          'Ash Wolves hate bright steel and brighter beacons. Remember both.'],
};

// ---- quest bookkeeping -----------------------------------------------------
const QUEST_TEXT = [
  ['Hear the Elder', 'Speak with Elder Mara in Brindle Village.'],
  ['Gather Sun Shards', 'Follow the gold pillar: shards hide by meadow, arch and lakeshore.'],
  ['Light the Waybeacons', 'Windmill Hill, Mirror Lake dock, Pinewatch Tower — any order.'],
  ['Drive Off the Ash Wolves', 'They den on the shrine road, north-west. Sword: click or J.'],
  ['Take the Sunken Crown', 'The shrine altar, north beyond Ember Peak\'s shoulder.'],
  ['Bring the Crown Home', 'Return to Elder Mara in Brindle Village.'],
  ['The Crown Comes Home', 'Embervale is lit again.'],
];
function nearest(list, pred) {
  let best = null, bd = 1e9;
  for (const item of list) {
    if (pred && !pred(item)) continue;
    const d = dist2d(G.player, item);
    if (d < bd) { bd = d; best = item; }
  }
  return best;
}
function refreshObjective() {
  const mara = G.villagers[0];
  switch (G.quest) {
    case 0: case 5: G.objective = { x: mara.x, z: mara.z, label: 'Elder Mara' }; break;
    case 1: { const s = nearest(G.shards, (s) => !s.taken); G.objective = s && { x: s.x, z: s.z, label: 'Sun Shard' }; break; }
    case 2: { const b = nearest(G.beacons, (b) => !b.lit); G.objective = b && { x: b.x, z: b.z, label: b.name }; break; }
    case 3: { const w = nearest(G.wolves, (w) => !w.dead); G.objective = w && { x: w.x, z: w.z, label: 'Ash Wolves' }; break; }
    case 4: G.objective = { x: G.crown.x, z: G.crown.z, label: 'Sunken Crown' }; break;
    default: G.objective = null;
  }
}
function questProgress() {
  switch (G.quest) {
    case 1: return `☀ ${G.shardsGot} / 6 shards`;
    case 2: return `✦ ${G.beaconsLit} / 3 beacons lit`;
    case 3: return `🐺 ${G.wolvesDown} / 3 wolves driven off`;
    case 4: return '👑 the altar waits';
    case 5: return '👑 crown in hand';
    default: return '';
  }
}
function advanceQuest(to) {
  G.quest = to;
  refreshObjective();
  updateQuestHud();
  if (to > 0 && to < 6) { sound.quest(); banner(`✦ New quest: ${QUEST_TEXT[to][0]}`); }
}

// ---- HUD -------------------------------------------------------------------
function updateQuestHud() {
  $('questTitle').textContent = QUEST_TEXT[G.quest][0];
  $('questText').textContent = QUEST_TEXT[G.quest][1];
  $('shardCount').textContent = `${G.shardsGot} / 6`;
  $('placeCount').textContent = `${G.discovered.size} / 8`;
}
let lastHearts = '';
function updateVitals() {
  const p = G.player;
  let hearts = '';
  for (let i = 0; i < p.maxHearts; i++) hearts += i < p.hearts ? '♥' : '<span class="dim">♥</span>';
  if (hearts !== lastHearts) { lastHearts = hearts; $('hearts').innerHTML = hearts; }
  $('staminaFill').style.width = `${Math.round(p.stamina * 100)}%`;
}
let toastTimer = 0;
function toast(big, small) {
  const el = $('toast');
  el.querySelector('.big').textContent = big;
  el.querySelector('.small').textContent = small || '';
  el.style.opacity = '1';
  toastTimer = 3.4;
}
let bannerTimer = 0;
function banner(text) {
  const el = $('banner');
  el.textContent = text;
  el.style.display = 'block';
  bannerTimer = 3.2;
}
// Compass strip: cardinal points repeated so it can scroll forever.
{
  const strip = $('compassStrip');
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  let html = '';
  for (let rep = 0; rep < 3; rep++) {
    for (const pt of points) html += `<span class="${pt.length === 1 ? 'card' : ''}">${pt}</span>`;
  }
  strip.innerHTML = html;
}
function updateCompass() {
  // camYaw 0 faces +z (south on the map); convert to a compass bearing.
  const bearing = ((Math.atan2(Math.sin(G.camYaw), -Math.cos(G.camYaw)) * 180 / Math.PI) + 360) % 360;
  const pxPerDeg = 480 / 360;
  $('compassStrip').style.transform = `translateX(${190 - (bearing + 360) * pxPerDeg - 30}px)`;
}

// ---- particles -------------------------------------------------------------
function burst(x, y, z, n, color, speed = 3.2, up = 3.4, size = 0.11, life = 0.85) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.75);
    G.particles.push({
      x, y, z,
      vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: up * (0.4 + Math.random() * 0.9),
      life: life * (0.6 + Math.random() * 0.7), maxLife: life, color, size,
    });
  }
  if (G.particles.length > 420) G.particles.splice(0, G.particles.length - 420);
}
function updateParticles(dt) {
  for (const pt of G.particles) {
    pt.life -= dt;
    pt.x += pt.vx * dt; pt.z += pt.vz * dt; pt.y += pt.vy * dt;
    pt.vy -= 5.2 * dt;
    const ground = heightAt(pt.x, pt.z) + 0.05;
    if (pt.y < ground) { pt.y = ground; pt.vy *= -0.3; pt.vx *= 0.7; pt.vz *= 0.7; }
  }
  G.particles = G.particles.filter((pt) => pt.life > 0);
}

// ---- interaction -----------------------------------------------------------
function openDialog(name, lines, onDone) {
  G.dialog = { name, lines, index: 0, onDone };
  $('dialogName').textContent = name;
  $('dialogText').textContent = lines[0];
  $('dialog').style.display = 'block';
  sound.talk();
}
function advanceDialog() {
  const d = G.dialog;
  if (!d) return;
  d.index++;
  if (d.index >= d.lines.length) {
    G.dialog = null;
    G.dialogGraceUntil = G.time + 0.3; // the closing E must not reopen it
    $('dialog').style.display = 'none';
    if (d.onDone) d.onDone();
  } else {
    $('dialogText').textContent = d.lines[d.index];
    sound.talk();
  }
}
function talkTo(npc) {
  if (npc.role === 'elder') {
    const stage = Math.min(G.quest, 5);
    openDialog(npc.name, MARA_LINES[stage], () => {
      if (G.quest === 0) advanceQuest(1);
      else if (G.quest === 5) winGame();
    });
  } else {
    const lines = FOLK_LINES[npc.role] || ['Fine day for the road.'];
    openDialog(npc.name, [lines[Math.floor(Math.random() * lines.length)]]);
  }
}
function winGame() {
  G.quest = 6;
  refreshObjective();
  updateQuestHud();
  G.mode = 'win';
  sound.fanfare();
  const mins = Math.floor(G.playSeconds / 60), secs = Math.floor(G.playSeconds % 60);
  $('winStats').innerHTML =
    `Elder Mara sets the Sunken Crown on the village well, and every beacon<br>` +
    `on the island answers with light. Embervale is whole again.<br><br>` +
    `☀ Sun Shards <b>${G.shardsGot} / 6</b> &nbsp;·&nbsp; ✦ Beacons <b>${G.beaconsLit} / 3</b> &nbsp;·&nbsp; ` +
    `🗺 Places found <b>${G.discovered.size} / 8</b><br>` +
    `⏱ The road took <b>${mins}m ${String(secs).padStart(2, '0')}s</b> &nbsp;·&nbsp; ♥ Hearts left <b>${G.player.hearts}</b>`;
  $('winOverlay').style.display = 'flex';
  for (let i = 0; i < 5; i++) {
    burst(G.player.x + (i - 2) * 3, G.player.y + 4 + i, G.player.z, 42,
      ['#ffd166', '#ff8fab', '#8ac926', '#4cc9f0', '#f5b921'][i], 4.5, 5, 0.13, 1.5);
  }
}

// ---- combat ----------------------------------------------------------------
function swordSwing() {
  const p = G.player;
  if (p.attackCd > 0 || p.riding) return;
  p.attackT = 0.32; p.attackCd = 0.42;
  sound.swing();
  const fx = Math.sin(G.camYaw), fz = Math.cos(G.camYaw);
  for (const wolf of G.wolves) {
    if (wolf.dead) continue;
    const dx = wolf.x - p.x, dz = wolf.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 3.1 && (dx * fx + dz * fz) / (d || 1) > 0.25) {
      wolf.hp--;
      wolf.hurtT = 0.35;
      wolf.x += (dx / (d || 1)) * 2.4;
      wolf.z += (dz / (d || 1)) * 2.4;
      wolf.h = heightAt(wolf.x, wolf.z);
      sound.hitFlesh(); sound.wolfYelp();
      burst(wolf.x, wolf.h + 1, wolf.z, 16, '#ffb703', 3.4, 3.2, 0.1, 0.6);
      if (wolf.hp <= 0) {
        wolf.dead = true;
        G.wolvesDown++;
        burst(wolf.x, wolf.h + 1, wolf.z, 46, '#ff8c42', 4.6, 5.2, 0.13, 1.1);
        banner(`🐺 Ash Wolf driven off! (${Math.min(G.wolvesDown, 3)} / 3)`);
        if (G.quest === 3 && G.wolvesDown >= 3) advanceQuest(4);
        else refreshObjective();
      }
    }
  }
}
function hurtPlayer(from) {
  const p = G.player;
  if (p.invulnT > 0 || G.mode !== 'play') return;
  p.hearts--;
  p.invulnT = 0.9;
  $('hurt').style.opacity = '1';
  sound.hurt();
  burst(p.x, p.y + 1.2, p.z, 14, '#ff6b81', 3, 3, 0.1, 0.6);
  updateVitals();
  if (p.hearts <= 0) {
    // The road is kind: wake at the village well, quest intact.
    p.x = -85; p.z = 101; p.y = heightAt(p.x, p.z);
    p.hearts = p.maxHearts; p.riding = false;
    for (const c of G.carts) c.riding = false;
    G.camYaw = 2.45;
    banner('🌅 You wake by the village well. The road forgives.');
    toast('BRINDLE VILLAGE', 'the road forgives — walk on');
    updateVitals();
    refreshObjective();
  }
}

// ---- per-frame update ------------------------------------------------------
function updatePlayer(dt) {
  const p = G.player;
  p.attackCd = Math.max(0, p.attackCd - dt);
  p.attackT = Math.max(0, p.attackT - dt);
  p.invulnT = Math.max(0, p.invulnT - dt);
  if ($('hurt').style.opacity === '1' && p.invulnT < 0.55) $('hurt').style.opacity = '0';

  if (p.riding) {
    const cart = G.carts.find((c) => c.riding);
    const throttle = (input.down('w', 'arrowup') ? 1 : 0) - (input.down('s', 'arrowdown') ? 1 : 0);
    const steer = (input.down('a', 'arrowleft') ? 1 : 0) - (input.down('d', 'arrowright') ? 1 : 0);
    cart.speed += throttle * 13 * dt;
    cart.speed -= cart.speed * (throttle === 0 ? 0.55 : 0.16) * dt;
    cart.speed = clamp(cart.speed, -6, 20.5);
    cart.yaw += steer * dt * clamp(Math.abs(cart.speed) / 7, 0, 1.5) * Math.sign(cart.speed || 1) * 1.05;
    cart.x += Math.sin(cart.yaw) * cart.speed * dt;
    cart.z += Math.cos(cart.yaw) * cart.speed * dt;
    const r = Math.hypot(cart.x, cart.z);
    if (r > 250) { cart.x *= 250 / r; cart.z *= 250 / r; cart.speed *= 0.6; }
    cart.h = heightAt(cart.x, cart.z);
    cart.wheelSpin += cart.speed * dt / 0.78;
    p.x = cart.x; p.z = cart.z; p.y = cart.h + 0.55; p.yaw = cart.yaw;
    p.speed = cart.speed; p.moving = clamp(Math.abs(cart.speed) / 12, 0, 1);
    // Camera settles behind the cart while it rolls.
    if (Math.abs(cart.speed) > 3 && !input.dragging) {
      let diff = cart.yaw - G.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      G.camYaw += diff * Math.min(1, dt * 1.7);
    }
    if (Math.abs(cart.speed) > 7 && Math.random() < dt * 22) {
      burst(cart.x - Math.sin(cart.yaw) * 2, cart.h + 0.3, cart.z - Math.cos(cart.yaw) * 2,
        2, 'rgba(216,196,160,0.85)', 1.1, 1.3, 0.16, 0.7);
    }
    if (input.hit('f')) dismount(cart);
    return;
  }

  const wish = input.wish();
  const wantRun = input.down('shift') && p.stamina > 0.02 && wish.z > 0;
  const inWater = heightAt(p.x, p.z) < SEA_Y - 0.15;
  const baseSpeed = inWater ? 3.4 : wantRun ? 11.4 : 7.1;
  if (wantRun && (wish.x || wish.z)) p.stamina = Math.max(0, p.stamina - dt * 0.24);
  else p.stamina = Math.min(1, p.stamina + dt * 0.3);
  const sin = Math.sin(G.camYaw), cos = Math.cos(G.camYaw);
  const mx = (sin * wish.z + cos * wish.x);
  const mz = (cos * wish.z - sin * wish.x);
  const moving = Math.hypot(mx, mz) > 0.01;
  if (moving) {
    // Hills cost speed; the road gives it back.
    const ahead = heightAt(p.x + mx * 2.2, p.z + mz * 2.2);
    const climb = clamp(1 - Math.max(0, ahead - p.y) * 0.16, 0.45, 1);
    p.x += mx * baseSpeed * climb * dt;
    p.z += mz * baseSpeed * climb * dt;
    p.yaw = Math.atan2(mx, mz);
    p.walkPhase += dt * (wantRun ? 12.5 : 9.2);
    p.stepAcc += baseSpeed * dt;
    if (p.stepAcc > (wantRun ? 3.1 : 2.5) && p.grounded) {
      p.stepAcc = 0;
      sound.step(wantRun);
      if (wantRun) burst(p.x, p.y + 0.15, p.z, 2, 'rgba(216,196,160,0.8)', 0.7, 0.8, 0.12, 0.5);
    }
  }
  p.moving += ((moving ? (wantRun ? 1 : 0.72) : 0) - p.moving) * Math.min(1, dt * 9);
  p.speed = moving ? baseSpeed : 0;
  const r = Math.hypot(p.x, p.z);
  if (r > 252) { p.x *= 252 / r; p.z *= 252 / r; }

  // Leap and land.
  const ground = Math.max(heightAt(p.x, p.z), SEA_Y - 0.55);
  if (input.hit(' ') && p.grounded) {
    p.vy = 6.4; p.grounded = false; sound.leap();
  }
  if (!p.grounded) {
    p.vy -= 17 * dt;
    p.y += p.vy * dt;
    if (p.y <= ground) {
      p.y = ground; p.vy = 0; p.grounded = true;
      sound.land();
      burst(p.x, p.y + 0.12, p.z, 8, 'rgba(216,196,160,0.85)', 1.6, 1.1, 0.11, 0.5);
    }
  } else {
    p.y += (ground - p.y) * Math.min(1, dt * 14);
  }
  if (input.clicked || input.hit('j')) swordSwing();
  if (input.hit('f')) {
    const cart = nearest(G.carts, (c) => !c.riding);
    if (cart && dist2d(p, cart) < 4.2) mount(cart);
  }
}
function mount(cart) {
  cart.riding = true;
  G.player.riding = true;
  G.camDist = Math.max(G.camDist, 15);
  sound.cartBell();
  banner('🛒 Riding the Sun Cart — W roll, A/D steer, F step down');
}
function dismount(cart) {
  cart.riding = false;
  cart.speed = 0;
  const p = G.player;
  p.riding = false;
  p.x = cart.x + Math.cos(cart.yaw) * 2.6;
  p.z = cart.z - Math.sin(cart.yaw) * 2.6;
  p.y = heightAt(p.x, p.z);
  sound.cartBell();
}

function updateWorld(dt) {
  const p = G.player;
  // Villagers idle near home, turning to face a visitor.
  for (const npc of G.villagers) {
    npc.phase += dt * 0.7;
    const d = dist2d(p, npc);
    if (d > 3.4) {
      // Idle around home, never drifting away from their post.
      const tx = npc.homeX + Math.sin(G.time * 0.13 + npc.phase * 3) * 2.6;
      const tz = npc.homeZ + Math.cos(G.time * 0.11 + npc.phase * 2) * 2.6;
      npc.x += (tx - npc.x) * dt * 0.4;
      npc.z += (tz - npc.z) * dt * 0.4;
      npc.h = heightAt(npc.x, npc.z);
    }
  }
  // Shards: walk into the light to gather.
  for (const s of G.shards) {
    if (s.taken) continue;
    if (Math.random() < dt * 2.4) {
      burst(s.x, s.h + 1.2, s.z, 1, '#ffd166', 0.4, 0.9, 0.07, 0.8);
    }
    if (dist2d(p, s) < 2.1) {
      s.taken = true;
      G.shardsGot++;
      sound.shard();
      burst(s.x, s.h + 1.4, s.z, 34, '#ffd166', 3.6, 4.6, 0.12, 1);
      banner(`☀ Sun Shard gathered (${G.shardsGot} / 6)`);
      updateQuestHud();
      if (G.quest === 1 && G.shardsGot >= 6) advanceQuest(2);
      else refreshObjective();
    }
  }
  // Wolves prowl their dens, chase the unwary, bite with a cooldown.
  for (const wolf of G.wolves) {
    if (wolf.dead) continue;
    wolf.hurtT = Math.max(0, wolf.hurtT - dt);
    wolf.biteCd = Math.max(0, wolf.biteCd - dt);
    const d = dist2d(p, wolf);
    const homeD = Math.hypot(wolf.x - wolf.homeX, wolf.z - wolf.homeZ);
    if (d < 27 && !p.riding) wolf.state = 'chase';
    else if (d > 40 || homeD > 46) wolf.state = 'prowl';
    if (wolf.state === 'chase' && d > 1.7) {
      const sp = 6.1;
      wolf.x += ((p.x - wolf.x) / d) * sp * dt;
      wolf.z += ((p.z - wolf.z) / d) * sp * dt;
      if (Math.random() < dt * 0.24) sound.wolfGrowl();
    } else if (wolf.state === 'prowl') {
      const a = G.time * 0.16 + wolf.phase * 2.2;
      const tx = wolf.homeX + Math.cos(a) * 7, tz = wolf.homeZ + Math.sin(a) * 7;
      wolf.x += (tx - wolf.x) * dt * 0.35;
      wolf.z += (tz - wolf.z) * dt * 0.35;
    }
    wolf.h = heightAt(wolf.x, wolf.z);
    if (d < 2.0 && wolf.biteCd <= 0 && !p.riding) {
      wolf.biteCd = 1.15;
      hurtPlayer(wolf);
    }
  }
  // Landmark discovery + current place name.
  let place = null, placeD = 1e9;
  for (const l of LANDMARKS) {
    const d = dist2d(p, l);
    if (d < placeD) { placeD = d; place = l; }
    if (d < l.r && !G.discovered.has(l.id)) {
      G.discovered.add(l.id);
      sound.discover();
      toast(l.name.toUpperCase(), `✦ place discovered · ${G.discovered.size} of 8`);
      updateQuestHud();
    }
  }
  const name = placeD < 46 ? place.name : 'The Gold Road';
  if (name !== G.placeName) { G.placeName = name; $('placeName').textContent = name; }

  // Interaction prompt: nearest usable thing wins.
  let prompt = '';
  if (!G.dialog && G.mode === 'play') {
    const npc = nearest(G.villagers);
    const beacon = nearest(G.beacons, (b) => !b.lit);
    const cart = nearest(G.carts, (c) => !c.riding);
    if (p.riding) prompt = '<b>F</b> step down from the Sun Cart';
    else if (npc && dist2d(p, npc) < 3.6) prompt = `<b>E</b> talk to ${npc.name}`;
    else if (G.quest >= 2 && beacon && dist2d(p, beacon) < 4) prompt = `<b>E</b> light the ${beacon.name}`;
    else if (G.quest === 4 && !G.crownTaken && dist2d(p, G.crown) < 4.2) prompt = '<b>E</b> take the Sunken Crown 👑';
    else if (cart && dist2d(p, cart) < 4.2) prompt = '<b>F</b> ride the Sun Cart 🛒';
    if (input.hit('e') && G.time > (G.dialogGraceUntil || 0)) {
      if (npc && dist2d(p, npc) < 3.6 && !p.riding) talkTo(npc);
      else if (G.quest >= 2 && beacon && dist2d(p, beacon) < 4 && !p.riding) lightBeacon(beacon);
      else if (G.quest === 4 && !G.crownTaken && dist2d(p, G.crown) < 4.2 && !p.riding) takeCrown();
    }
  }
  const promptEl = $('prompt');
  if (prompt) { promptEl.innerHTML = prompt; promptEl.style.display = 'block'; }
  else promptEl.style.display = 'none';

  // Objective distance in the quest card.
  if (G.objective) {
    const d = Math.round(dist2d(p, G.objective));
    $('questMeta').textContent = `${questProgress()}${questProgress() ? ' · ' : ''}✦ ${G.objective.label} · ${d} m`;
  } else $('questMeta').textContent = questProgress();
}
function lightBeacon(beacon) {
  beacon.lit = true;
  G.beaconsLit++;
  sound.beacon();
  burst(beacon.x, beacon.h + 4, beacon.z, 70, '#ffd166', 5.2, 7.5, 0.14, 1.4);
  burst(beacon.x, beacon.h + 4, beacon.z, 34, '#fff3d6', 3.2, 9, 0.1, 1.7);
  G.player.hearts = G.player.maxHearts;
  updateVitals();
  banner(`✦ ${beacon.name} lit! (${G.beaconsLit} / 3) — hearts restored`);
  if (G.quest === 2 && G.beaconsLit >= 3) advanceQuest(3);
  else refreshObjective();
}
function takeCrown() {
  G.crownTaken = true;
  sound.crown();
  burst(G.crown.x, G.crown.h + 2, G.crown.z, 80, '#ffd166', 5.5, 7, 0.14, 1.5);
  toast('THE SUNKEN CROWN', '👑 carry it home to Elder Mara');
  advanceQuest(5);
}

// ---- modes, buttons, screenshot staging ------------------------------------
function startGame() {
  sound.wake();
  G.mode = 'play';
  G.startedAt = performance.now();
  document.body.classList.remove('on-title');
  $('title').style.display = 'none';
  toast('BRINDLE VILLAGE', '✦ the Sunken Crown Road begins');
  refreshObjective();
}
$('startBtn').addEventListener('click', startGame);
$('resumeBtn').addEventListener('click', () => { G.mode = 'play'; $('pauseOverlay').style.display = 'none'; });
$('restartBtn').addEventListener('click', () => { location.href = location.pathname; });
$('againBtn').addEventListener('click', () => { location.href = location.pathname; });

function stageShot(name) {
  const p = G.player;
  $('title').style.display = 'none';
  document.body.classList.remove('on-title');
  G.mode = 'play';
  if (name === 'vista') {
    // Cover: below Windmill Hill looking north-west — windmill sails, the
    // gold road, Ember Peak on the horizon, quest pillar in the meadow.
    p.x = -14; p.z = 56; G.camYaw = -2.62; G.camPitch = 0.27; G.camDist = 13.5;
    G.hour = 9.6; G.quest = 1; G.shardsGot = 2;
    G.shards[0].taken = true; G.shards[2].taken = true;
    G.discovered = new Set(['village', 'windmill']);
  } else if (name === 'map') {
    p.x = 30; p.z = 40; G.camYaw = 1.1; G.hour = 11;
    G.quest = 2; G.shardsGot = 6; G.beaconsLit = 1; G.beacons[0].lit = true;
    G.shards.forEach((s) => { s.taken = true; });
    G.discovered = new Set(['village', 'windmill', 'arch', 'lake']);
    G.mode = 'map';
    $('mapOverlay').style.display = 'flex';
  } else if (name === 'cart') {
    // Riding the gold road at golden hour toward the lighthouse.
    const cart = G.carts[0];
    cart.x = 136; cart.z = 80; cart.yaw = Math.atan2(168 - 136, 118 - 80);
    cart.h = heightAt(cart.x, cart.z); cart.speed = 13; cart.riding = true;
    p.riding = true; p.x = cart.x; p.z = cart.z; p.y = cart.h + 0.55;
    G.camYaw = cart.yaw; G.camPitch = 0.26; G.camDist = 15.5;
    G.hour = 18.15; G.quest = 2; G.shardsGot = 6; G.beaconsLit = 2;
    G.beacons[0].lit = true; G.beacons[1].lit = true;
    G.shards.forEach((s) => { s.taken = true; });
    G.discovered = new Set(['village', 'windmill', 'arch', 'lake']);
  } else if (name === 'title') {
    $('title').style.display = 'flex';
    document.body.classList.add('on-title');
    G.mode = 'title';
    p.x = -52; p.z = 66; G.camYaw = -0.95; G.camPitch = 0.22; G.camDist = 17;
    G.hour = 17.7; G.quest = 0;
  } else if (name === 'shrine') {
    p.x = -46; p.z = -122; G.camYaw = Math.atan2(-34 + 46, -146 + 122);
    G.camPitch = 0.28; G.camDist = 14; G.hour = 16.8;
    G.quest = 4; G.shardsGot = 6; G.beaconsLit = 3; G.wolvesDown = 3;
    G.beacons.forEach((b) => { b.lit = true; });
    G.shards.forEach((s) => { s.taken = true; });
    G.wolves.slice(0, 3).forEach((w) => { w.dead = true; });
    G.discovered = new Set(LANDMARKS.map((l) => l.id));
  }
  p.y = Math.max(p.y, heightAt(p.x, p.z));
  if (!p.riding) p.y = heightAt(p.x, p.z);
  refreshObjective();
  updateQuestHud();
  updateVitals();
  $('placeName').textContent = G.placeName;
}
if (shot) stageShot(shot);
else { refreshObjective(); updateQuestHud(); updateVitals(); }

// ---- main loop --------------------------------------------------------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0.001, 0.05);
  last = now;
  G.time += dt;

  if (input.anyInput) sound.wake();
  if (input.hit('m') && (G.mode === 'play' || G.mode === 'map')) {
    G.mode = G.mode === 'map' ? 'play' : 'map';
    $('mapOverlay').style.display = G.mode === 'map' ? 'flex' : 'none';
    sound.talk();
  }
  if (input.hit('escape') && G.mode === 'map') { G.mode = 'play'; $('mapOverlay').style.display = 'none'; }
  if ((input.hit('p') || input.hit('escape')) && (G.mode === 'play' || G.mode === 'pause')) {
    G.mode = G.mode === 'pause' ? 'play' : 'pause';
    $('pauseOverlay').style.display = G.mode === 'pause' ? 'flex' : 'none';
  }
  if (input.hit('enter') && G.mode === 'title') startGame();
  if (input.hit('n')) banner(sound.toggleMute() ? '🔇 sound off' : '🔊 sound on');

  // Camera: drag to look, wheel to zoom; title screen slowly orbits.
  if (G.mode === 'title' && !shot) G.camYaw += dt * 0.045;
  G.camYaw += input.yawDelta;
  G.camPitch = clamp(G.camPitch + input.pitchDelta, -0.08, 0.95);
  G.camDist = clamp(G.camDist + input.zoomDelta, 7, 26);

  if (G.mode === 'play') {
    G.playSeconds += dt;
    if (G.dialog) { if (input.hit('e') || input.hit('enter')) advanceDialog(); }
    else updatePlayer(dt);
    updateWorld(dt);
    // The island clock: a full day in six minutes, weather in passing showers.
    G.hour = (G.hour + dt * (24 / 360)) % 24;
    G.rainTimer -= dt;
    if (G.rainTimer <= 0) { G.rainTimer = 55 + Math.random() * 70; G.rainTarget = G.rainTarget ? 0 : 1; }
    G.rain += ((G.rainTarget || 0) - G.rain) * Math.min(1, dt * 0.5);
    sound.ambience(dt, G.hour);
  }
  updateParticles(dt);
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('toast').style.opacity = '0'; }
  if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) $('banner').style.display = 'none'; }

  renderer.draw(G);
  updateCompass();
  const mini = $('minimap').getContext('2d');
  drawMap(mini, 176, 176, G, false);
  if (G.mode === 'map') drawMap($('bigmap').getContext('2d'), 860, 620, G, true);
  updateVitals();
  input.endFrame();
}
requestAnimationFrame(frame);

// Hooks for the maker's playtest harness (not used by the game itself).
window.__game = G;
window.__ready = true;
