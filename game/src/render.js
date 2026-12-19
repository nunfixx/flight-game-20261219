// Canvas renderer: golden-hour archipelago in true 3D projection.
// Chase camera behind a procedurally drawn plane; heightfield terrain with
// slope shading and fog, sea glitter, town lights, lighthouse beam, glowing
// rings, lit instrument gauges and a minimap. No assets, all vector shapes.

import {
  ISLANDS, RUNWAY, LIGHTHOUSE, terrainHeight, makeTown, makeClouds,
} from './world.js';
import { clamp, lerp } from './rng.js';
import { forwardVector, nextRingInfo, courseStars } from './flight.js';

const SUN_AZIMUTH = -1.25; // radians, west-northwest
const SUN_ELEVATION = 0.13;
const FOG = [247, 178, 128];
const FONT = '"Avenir Next","Segoe UI",system-ui,sans-serif';

function mix(a, b, t) {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ];
}
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function terrainColor(h, slope, x, z) {
  // Height bands in warm evening light, with a little patchiness.
  const patch = 0.975 + 0.05 * ((Math.sin(x * 0.011) * Math.cos(z * 0.013)) * 0.5 + 0.5);
  let c;
  if (h < 1.5) c = [238, 205, 150]; // wet sand
  else if (h < 5) c = [246, 220, 165]; // beach
  else if (h < 42) c = [116, 168, 92]; // meadow
  else if (h < 105) c = [74, 138, 84]; // forest
  else if (h < 190) c = [88, 122, 88]; // high scrub
  else if (h < 320) c = [128, 112, 104]; // rock
  else if (h < 455) c = [105, 92, 96]; // ash
  else c = [240, 226, 214]; // summit snow catching the sun
  if (h > 60 && h < 200 && slope > 0.55) c = mix(c, [140, 118, 100], 0.55);
  const light = clamp(0.78 + slope * 0.5, 0.62, 1.18) * patch;
  return [clamp(c[0] * light, 0, 255), clamp(c[1] * light, 0, 255), clamp(c[2] * light, 0, 255)];
}

export function createRenderer(canvas, seed) {
  const ctx = canvas.getContext('2d');
  const town = makeTown(seed);
  const clouds = makeClouds(seed);
  let w = 1280;
  let h = 820;
  let dpr = 1;

  function resize() {
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  resize();
  window.addEventListener('resize', resize);

  // Camera basis for this frame, filled by draw().
  let cam = null;
  function project(x, y, z) {
    const dx = x - cam.x;
    const dy = y - cam.y;
    const dz = z - cam.z;
    const cz = dx * cam.fx + dy * cam.fy + dz * cam.fz;
    if (cz < 4) return null;
    const cx = dx * cam.rx + dy * cam.ry + dz * cam.rz;
    const cy = dx * cam.ux + dy * cam.uy + dz * cam.uz;
    return {
      x: w / 2 + (cx / cz) * cam.focal,
      y: h / 2 - (cy / cz) * cam.focal,
      depth: cz,
      scale: cam.focal / cz,
    };
  }

  function poly(points, fill, stroke, lineWidth) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth || 1; ctx.stroke(); }
  }

  function drawSky(time) {
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.78);
    g.addColorStop(0, '#232a5e');
    g.addColorStop(0.34, '#5b3a7d');
    g.addColorStop(0.58, '#b34a72');
    g.addColorStop(0.8, '#f07f4f');
    g.addColorStop(1, '#ffc46b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Early stars in the indigo band.
    ctx.save();
    for (let i = 0; i < 90; i++) {
      const sx = ((i * 197.3) % w + w) % w;
      const sy = ((i * 89.7) % (h * 0.34));
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * 0.7 + i * 1.7));
      ctx.fillStyle = `rgba(255,244,214,${(0.55 * tw * (1 - sy / (h * 0.34))).toFixed(3)})`;
      ctx.fillRect(sx, sy, 1.6, 1.6);
    }
    ctx.restore();

    // Sun disc + glow, projected from its fixed direction.
    const sd = {
      x: Math.sin(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
      y: Math.sin(SUN_ELEVATION),
      z: -Math.cos(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
    };
    const sun = project(cam.x + sd.x * 6000, cam.y + sd.y * 6000, cam.z + sd.z * 6000);
    if (sun) {
      const glow = ctx.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, h * 0.55);
      glow.addColorStop(0, 'rgba(255,214,140,0.85)');
      glow.addColorStop(0.25, 'rgba(255,160,90,0.38)');
      glow.addColorStop(1, 'rgba(255,140,80,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.beginPath();
      ctx.arc(sun.x, sun.y, h * 0.045, 0, Math.PI * 2);
      ctx.fillStyle = '#fff3cf';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sun.x, sun.y, h * 0.062, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,205,130,0.35)';
      ctx.fill();
    }
    return sun;
  }

  function drawSea(sun, time, plane) {
    // Horizon line from camera pitch: project a far point at sea level ahead.
    const ahead = project(cam.x + cam.fx * 7000, 0, cam.z + cam.fz * 7000);
    const horizonY = ahead ? clamp(ahead.y, -h * 0.2, h * 1.1) : h * 0.55;
    const g = ctx.createLinearGradient(0, horizonY, 0, h);
    g.addColorStop(0, '#e8906a');
    g.addColorStop(0.18, '#9a5f7e');
    g.addColorStop(0.5, '#3d4a7d');
    g.addColorStop(1, '#232c56');
    ctx.fillStyle = g;
    ctx.fillRect(0, Math.max(0, horizonY), w, h - Math.max(0, horizonY));

    // Sun glitter path: shimmering dashes in a column under the sun.
    if (sun && sun.y < h) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 130; i++) {
        const t = i / 130;
        const yy = horizonY + Math.pow(t, 1.6) * (h - horizonY);
        const spread = 14 + t * w * 0.16;
        const seedOff = Math.sin(i * 127.1 + Math.floor(time * 2.2) * 311.7) * 43758.5;
        const frac = seedOff - Math.floor(seedOff);
        const xx = sun.x + (frac - 0.5) * 2 * spread;
        const len = 6 + t * 46 * (0.4 + frac);
        ctx.strokeStyle = `rgba(255,196,110,${(0.10 + t * 0.30).toFixed(3)})`;
        ctx.lineWidth = 1 + t * 2.4;
        ctx.beginPath();
        ctx.moveTo(xx - len / 2, yy);
        ctx.lineTo(xx + len / 2, yy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Wave sparkle grid on the water near the plane.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,220,180,0.20)';
    ctx.lineWidth = 1.4;
    const cell = 130;
    const gx = Math.floor(plane.x / cell);
    const gz = Math.floor(plane.z / cell);
    for (let ix = -14; ix <= 14; ix++) {
      for (let iz = -14; iz <= 14; iz++) {
        const wx = (gx + ix) * cell + ((ix * 37 + iz * 91) % 60);
        const wz = (gz + iz) * cell + ((ix * 53 + iz * 29) % 60);
        if (terrainHeight(wx, wz) > -2) continue;
        const p = project(wx, 0.4, wz);
        if (!p || p.depth > 2600) continue;
        const tw = Math.sin(time * 2.6 + ix * 1.3 + iz * 2.1);
        if (tw < 0.25) continue;
        const len = clamp(p.scale * 9, 2, 26);
        ctx.globalAlpha = clamp(tw, 0, 1) * clamp(1 - p.depth / 2600, 0, 1) * 0.8;
        ctx.beginPath();
        ctx.moveTo(p.x - len / 2, p.y);
        ctx.lineTo(p.x + len / 2, p.y);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawTerrain() {
    const CELL = 105;
    const N = 96;
    const cx = Math.round((cam.x + cam.fx * 1100) / CELL) * CELL;
    const cz = Math.round((cam.z + cam.fz * 1100) / CELL) * CELL;
    const half = (N * CELL) / 2;
    // Vertex heights + projections.
    const verts = new Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const x = cx - half + i * CELL;
        const z = cz - half + j * CELL;
        const y = terrainHeight(x, z);
        verts[j * (N + 1) + i] = { x, y, z, p: project(x, Math.max(y, -1.5), z) };
      }
    }
    const quads = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = verts[j * (N + 1) + i];
        const b = verts[j * (N + 1) + i + 1];
        const c = verts[(j + 1) * (N + 1) + i + 1];
        const d = verts[(j + 1) * (N + 1) + i];
        if (!a.p || !b.p || !c.p || !d.p) continue;
        const maxH = Math.max(a.y, b.y, c.y, d.y);
        if (maxH < 0.6) continue; // open water / shoreline, sea already drawn
        const depth = (a.p.depth + b.p.depth + c.p.depth + d.p.depth) / 4;
        if (depth > 7600) continue;
        quads.push({ a, b, c, d, depth, maxH });
      }
    }
    quads.sort((p, q) => q.depth - p.depth);
    for (const q of quads) {
      const avgH = (q.a.y + q.b.y + q.c.y + q.d.y) / 4;
      const dhdx = (q.b.y + q.c.y - q.a.y - q.d.y) / (2 * CELL);
      const dhdz = (q.d.y + q.c.y - q.a.y - q.b.y) / (2 * CELL);
      const slope = clamp(Math.hypot(dhdx, dhdz), 0, 1.4);
      let col = terrainColor(Math.max(avgH, 0.4), slope, q.a.x, q.a.z);
      const sunFace = clamp(1 + dhdx * 0.55 - dhdz * 0.18, 0.72, 1.22);
      col = [col[0] * sunFace, col[1] * sunFace, col[2] * sunFace];
      const fogCol = avgH < 26 ? mix([74, 72, 124], FOG, clamp(avgH / 26, 0, 1)) : FOG;
      const fogT = clamp((q.depth - 1100) / 3400, 0, 0.97);
      col = mix(col, fogCol, fogT);
      poly([q.a.p, q.b.p, q.c.p, q.d.p], rgb(col));
    }
  }

  function drawRunway(time) {
    const y = RUNWAY.elevation + 0.6;
    const hw = RUNWAY.width / 2;
    const hl = RUNWAY.length / 2;
    const corners = [
      project(RUNWAY.cx - hl, y, RUNWAY.cz - hw),
      project(RUNWAY.cx + hl, y, RUNWAY.cz - hw),
      project(RUNWAY.cx + hl, y, RUNWAY.cz + hw),
      project(RUNWAY.cx - hl, y, RUNWAY.cz + hw),
    ];
    if (corners.some((p) => !p)) return;
    poly(corners, '#3a3f4d');
    // Apron + threshold bars + centreline dashes.
    const quad = (x0, z0, x1, z1, fill) => {
      const pts = [
        project(x0, y + 0.15, z0), project(x1, y + 0.15, z0),
        project(x1, y + 0.15, z1), project(x0, y + 0.15, z1),
      ];
      if (pts.every(Boolean)) poly(pts, fill);
    };
    for (let i = 0; i < 6; i++) {
      const off = -hw + 4 + i * ((RUNWAY.width - 8) / 5);
      quad(RUNWAY.cx - hl + 6, RUNWAY.cz + off - 1.6, RUNWAY.cx - hl + 42, RUNWAY.cz + off + 1.6, '#f4ead2');
      quad(RUNWAY.cx + hl - 42, RUNWAY.cz + off - 1.6, RUNWAY.cx + hl - 6, RUNWAY.cz + off + 1.6, '#f4ead2');
    }
    for (let x = -hl + 80; x < hl - 60; x += 64) {
      quad(RUNWAY.cx + x, RUNWAY.cz - 1.4, RUNWAY.cx + x + 34, RUNWAY.cz + 1.4, 'rgba(244,234,210,0.85)');
    }
    // Edge lights, warm amber, brighter as dusk deepens.
    for (let x = -hl; x <= hl; x += 72) {
      for (const side of [-1, 1]) {
        const p = project(RUNWAY.cx + x, y + 1.2, RUNWAY.cz + side * (hw + 3));
        if (!p) continue;
        const r = clamp(p.scale * 1.1, 1, 5);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 2.1, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,176,84,0.28)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd9a0';
        ctx.fill();
      }
    }
    // Approach light bar west of the threshold, sequencing toward the strip.
    for (let i = 1; i <= 5; i++) {
      const p = project(RUNWAY.cx - hl - i * 55, y + 1, RUNWAY.cz);
      if (!p) continue;
      const on = Math.floor(time * 2.4 + i) % 5 === 0;
      ctx.beginPath();
      ctx.arc(p.x, p.y, clamp(p.scale * 1.4, 1.2, 6), 0, Math.PI * 2);
      ctx.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.35)';
      ctx.fill();
    }
  }

  function drawTown() {
    const items = [];
    for (const b of town) {
      const base = project(b.x, b.ground, b.z);
      if (!base || base.depth > 3400) continue;
      items.push({ b, depth: base.depth });
    }
    items.sort((p, q) => q.depth - p.depth);
    for (const { b, depth } of items) {
      const cos = Math.cos(b.rot);
      const sin = Math.sin(b.rot);
      const corner = (lx, lz, ly) => project(
        b.x + lx * cos - lz * sin, b.ground + ly, b.z + lx * sin + lz * cos);
      const hw = b.w / 2;
      const hd = b.depth / 2;
      const fogT = clamp((depth - 1200) / 3200, 0, 0.8);
      const wall = mix(mix([236, 214, 190], [196, 150, 140], b.tone), FOG, fogT);
      const wallDark = mix(wall, [90, 70, 90], 0.42);
      const roof = mix(mix([168, 84, 72], [120, 80, 96], b.tone), FOG, fogT);
      const faces = [
        { pts: [corner(-hw, hd, 0), corner(hw, hd, 0), corner(hw, hd, b.height), corner(-hw, hd, b.height)], fill: rgb(wall) },
        { pts: [corner(hw, -hd, 0), corner(hw, hd, 0), corner(hw, hd, b.height), corner(hw, -hd, b.height)], fill: rgb(wallDark) },
        { pts: [corner(-hw, -hd, b.height), corner(hw, -hd, b.height), corner(hw, hd, b.height), corner(-hw, hd, b.height)], fill: rgb(roof) },
      ];
      for (const face of faces) {
        if (face.pts.every(Boolean)) poly(face.pts, face.fill);
      }
      // Lit windows on the south face.
      if (depth < 1900) {
        ctx.fillStyle = 'rgba(255,205,120,0.95)';
        for (const [fx, fy] of b.windows) {
          const p = corner(-hw + fx * b.w, hd + 0.3, 3 + fy * (b.height - 6));
          if (!p) continue;
          const s = clamp(p.scale * 1.7, 0.8, 4.2);
          ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s * 1.25);
        }
      }
    }
  }

  function drawLighthouse(time) {
    const ground = Math.max(terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z), 2);
    const base = project(LIGHTHOUSE.x, ground, LIGHTHOUSE.z);
    if (!base || base.depth > 4200) return;
    const height = 64;
    const bands = 5;
    for (let i = 0; i < bands; i++) {
      const y0 = ground + (height * i) / bands;
      const y1 = ground + (height * (i + 1)) / bands;
      const r0 = 9 - i * 0.9;
      const r1 = 9 - (i + 1) * 0.9;
      // Billboard-ish tapered band: offset perpendicular to view in screen space.
      const p0 = project(LIGHTHOUSE.x, y0, LIGHTHOUSE.z);
      const p1 = project(LIGHTHOUSE.x, y1, LIGHTHOUSE.z);
      if (!p0 || !p1) return;
      poly([
        { x: p0.x - r0 * p0.scale, y: p0.y },
        { x: p0.x + r0 * p0.scale, y: p0.y },
        { x: p1.x + r1 * p1.scale, y: p1.y },
        { x: p1.x - r1 * p1.scale, y: p1.y },
      ], i % 2 ? '#f2e7d5' : '#d9574a');
    }
    const lamp = project(LIGHTHOUSE.x, ground + height + 5, LIGHTHOUSE.z);
    if (!lamp) return;
    // Rotating double beam.
    const ang = time * 0.55;
    for (const dir of [0, Math.PI]) {
      const a = ang + dir;
      const tip = project(
        LIGHTHOUSE.x + Math.sin(a) * 900,
        ground + height - 26,
        LIGHTHOUSE.z - Math.cos(a) * 900);
      if (!tip) continue;
      const grad = ctx.createLinearGradient(lamp.x, lamp.y, tip.x, tip.y);
      grad.addColorStop(0, 'rgba(255,236,180,0.42)');
      grad.addColorStop(1, 'rgba(255,236,180,0)');
      ctx.beginPath();
      ctx.moveTo(lamp.x, lamp.y);
      ctx.lineTo(tip.x, tip.y - 26 * tip.scale * 4);
      ctx.lineTo(tip.x, tip.y + 26 * tip.scale * 4);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(lamp.x, lamp.y, clamp(lamp.scale * 5, 2, 10), 0, Math.PI * 2);
    ctx.fillStyle = '#fff6d8';
    ctx.fill();
  }

  function ringBasis(ring) {
    // Two unit vectors spanning the ring plane.
    let ux = -ring.nz, uy = 0, uz = ring.nx;
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uz /= ul;
    const vx = ring.ny * uz - ring.nz * uy;
    const vy = ring.nz * ux - ring.nx * uz;
    const vz = ring.nx * uy - ring.ny * ux;
    return { ux, uy, uz, vx, vy, vz };
  }

  function drawRings(state, time) {
    const items = state.rings.map((ring, i) => {
      const p = project(ring.x, ring.y, ring.z);
      return { ring, i, depth: p ? p.depth : 1e9 };
    }).sort((a, b) => b.depth - a.depth);
    for (const { ring, i } of items) {
      const isNext = i === state.ringIndex && state.status !== 'complete';
      const { ux, uy, uz, vx, vy, vz } = ringBasis(ring);
      const pulse = isNext ? 1 + Math.sin(time * 4.2) * 0.035 : 1;
      const pts = [];
      const SEG = 30;
      let visible = true;
      for (let k = 0; k <= SEG; k++) {
        const a = (k / SEG) * Math.PI * 2;
        const ca = Math.cos(a) * ring.r * pulse;
        const sa = Math.sin(a) * ring.r * pulse;
        const p = project(
          ring.x + ux * ca + vx * sa,
          ring.y + uy * ca + vy * sa,
          ring.z + uz * ca + vz * sa);
        if (!p) { visible = false; break; }
        pts.push(p);
      }
      if (!visible) continue;
      const depth = pts[0].depth;
      const width = clamp(pts[0].scale * 1.5, 1.6, 15);
      let color;
      let alpha;
      if (ring.passed) { color = '110,255,170'; alpha = 0.5; }
      else if (isNext) { color = '255,196,64'; alpha = 1; }
      else { color = '94,234,212'; alpha = 0.5; }
      if (isNext) {
        // Light pillar so the gate reads from across the bay.
        const top = project(ring.x, ring.y + 560, ring.z);
        const bot = project(ring.x, Math.max(terrainHeight(ring.x, ring.z), 0), ring.z);
        if (top && bot) {
          const grad = ctx.createLinearGradient(bot.x, bot.y, top.x, top.y);
          grad.addColorStop(0, 'rgba(255,196,64,0.20)');
          grad.addColorStop(1, 'rgba(255,196,64,0)');
          ctx.beginPath();
          ctx.moveTo(bot.x - width * 1.6, bot.y);
          ctx.lineTo(bot.x + width * 1.6, bot.y);
          ctx.lineTo(top.x + width * 0.7, top.y);
          ctx.lineTo(top.x - width * 0.7, top.y);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }
        // Faint disc inside the gate.
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (const p of pts) ctx.lineTo(p.x, p.y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,196,64,0.07)';
        ctx.fill();
      }
      const strokeRing = (wdt, style) => {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (const p of pts) ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = style;
        ctx.lineWidth = wdt;
        ctx.lineJoin = 'round';
        ctx.stroke();
      };
      if (isNext) strokeRing(width * 2.6, 'rgba(255,170,40,0.30)');
      strokeRing(width, `rgba(${color},${alpha})`);
      strokeRing(Math.max(1, width * 0.38), `rgba(255,255,255,${alpha * 0.85})`);
      // Beacon beads around the next ring.
      if (isNext && depth < 2600) {
        for (let k = 0; k < 8; k++) {
          const p = pts[Math.floor((k / 8) * SEG)];
          const tw = 0.5 + 0.5 * Math.sin(time * 6 + k * 1.57);
          ctx.beginPath();
          ctx.arc(p.x, p.y, width * (0.55 + tw * 0.4), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255,240,200,${0.55 + tw * 0.45})`;
          ctx.fill();
        }
      }
    }
  }

  function drawStars(state, time) {
    for (const star of state.stars) {
      if (star.taken) continue;
      const bob = Math.sin(time * 2 + star.x * 0.01) * 4;
      const p = project(star.x, star.y + bob, star.z);
      if (!p || p.depth > 3200) continue;
      const r = clamp(p.scale * 7, 3, 30);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(time * 1.8 + star.z * 0.01);
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const rr = k % 2 ? r * 0.38 : r;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#ffd94d';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(1, r * 0.09);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawClouds(time) {
    const items = [];
    for (const cloud of clouds) {
      const drift = (time * 6) % 400;
      const p = project(cloud.x + drift, cloud.y, cloud.z);
      if (!p || p.depth > 6500 || p.depth < 240) continue;
      items.push({ cloud, p, drift });
    }
    items.sort((a, b) => b.p.depth - a.p.depth);
    for (const { cloud, drift } of items) {
      const puffs = cloud.puffs.map((puff) => ({
        puff,
        p: project(cloud.x + drift + puff.dx, cloud.y + puff.dy, cloud.z + puff.dz),
      })).filter((e) => e.p);
      // Mauve bellies first, then sunlit tops.
      for (const pass of [0, 1]) {
        for (const { puff, p } of puffs) {
          const r = puff.r * p.scale;
          if (r < 2) continue;
          const yOff = pass === 0 ? r * 0.16 : -r * 0.10;
          const g = ctx.createRadialGradient(p.x, p.y + yOff - r * 0.3, r * 0.1, p.x, p.y + yOff, r);
          if (pass === 0) {
            g.addColorStop(0, 'rgba(150,104,150,0.55)');
            g.addColorStop(1, 'rgba(150,104,150,0)');
          } else {
            g.addColorStop(0, 'rgba(255,224,196,0.88)');
            g.addColorStop(0.7, 'rgba(250,190,170,0.55)');
            g.addColorStop(1, 'rgba(250,190,170,0)');
          }
          ctx.beginPath();
          ctx.ellipse(p.x, p.y + yOff, r, r * 0.52, 0, 0, Math.PI * 2);
          ctx.fillStyle = g;
          ctx.fill();
        }
      }
    }
  }

  function drawParticles(particles) {
    for (const pt of particles) {
      const p = project(pt.x, pt.y, pt.z);
      if (!p) continue;
      const lifeT = clamp(pt.life / pt.maxLife, 0, 1);
      const r = clamp(pt.size * p.scale * (1.6 - lifeT * 0.6), 0.6, 20);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${pt.color},${(pt.alpha * lifeT).toFixed(3)})`;
      ctx.fill();
    }
  }

  // The plane, drawn in screen space from a chase view. Roll rotates the
  // airframe; pitch slides it against the horizon.
  function drawPlane(state, time, ui) {
    if (state.status === 'crashed') return;
    const bob = Math.sin(time * 2.1) * 3;
    const cx = w / 2 - Math.sin(state.roll) * w * 0.035;
    const cy = h * 0.615 + state.pitch * h * 0.10 + bob + (ui.shakeY || 0);
    const S = Math.min(w, h) / 820; // design scale
    ctx.save();
    ctx.translate(cx + (ui.shakeX || 0), cy);
    ctx.rotate(-state.roll * 0.88);
    ctx.scale(S, S);

    const wing = 215; // half-span in design px
    const cream = '#f7ead2';
    const coral = '#e4573d';
    const teal = '#1f7a78';

    // Wingtip vortices in hard banks.
    if (Math.abs(state.roll) > 0.62) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 3;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * wing, 6);
        ctx.quadraticCurveTo(side * (wing + 46), 34, side * (wing + 30), 86);
        ctx.stroke();
      }
    }

    // Tailplane + fin (behind fuselage).
    poly([{ x: -74, y: 58 }, { x: 74, y: 58 }, { x: 58, y: 76 }, { x: -58, y: 76 }], coral);
    poly([{ x: -7, y: 62 }, { x: 7, y: 62 }, { x: 5, y: 8 }, { x: -5, y: 8 }], coral);
    poly([{ x: -5, y: 26 }, { x: 5, y: 26 }, { x: 5, y: 12 }, { x: -5, y: 12 }], cream);

    // Main wings with dihedral, coral tips and roundels.
    for (const side of [-1, 1]) {
      const tipY = -16;
      poly([
        { x: side * 26, y: 18 }, { x: side * wing, y: tipY },
        { x: side * wing, y: tipY + 17 }, { x: side * 30, y: 44 },
      ], cream);
      poly([
        { x: side * (wing - 52), y: tipY + 4.5 }, { x: side * wing, y: tipY },
        { x: side * wing, y: tipY + 17 }, { x: side * (wing - 52), y: tipY + 21 },
      ], coral);
      // Aileron line + roundel.
      ctx.strokeStyle = 'rgba(120,90,70,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(side * 92, 14);
      ctx.lineTo(side * (wing - 58), tipY + 19);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(side * 138, 2, 15, 0, Math.PI * 2);
      ctx.fillStyle = teal;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(side * 138, 2, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd94d';
      ctx.fill();
      // Navigation light: red left, green right, blinking.
      const blink = (time * 1.4 + (side < 0 ? 0 : 0.5)) % 1 < 0.14;
      ctx.beginPath();
      ctx.arc(side * wing, tipY + 8, blink ? 7 : 3.6, 0, Math.PI * 2);
      ctx.fillStyle = side < 0 ? '#ff4d4d' : '#4dff88';
      ctx.fill();
    }

    // Fuselage: tapered body seen from behind-above.
    const bodyGrad = ctx.createLinearGradient(-34, 0, 34, 0);
    bodyGrad.addColorStop(0, '#d9c39c');
    bodyGrad.addColorStop(0.5, cream);
    bodyGrad.addColorStop(1, '#e8b48c');
    ctx.beginPath();
    ctx.moveTo(0, -64);
    ctx.bezierCurveTo(30, -58, 36, -18, 30, 26);
    ctx.bezierCurveTo(26, 56, 14, 78, 0, 82);
    ctx.bezierCurveTo(-14, 78, -26, 56, -30, 26);
    ctx.bezierCurveTo(-36, -18, -30, -58, 0, -64);
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    // Coral cheatline.
    ctx.beginPath();
    ctx.moveTo(-31, 8);
    ctx.quadraticCurveTo(0, 20, 31, 8);
    ctx.lineTo(30, 22);
    ctx.quadraticCurveTo(0, 34, -30, 22);
    ctx.closePath();
    ctx.fillStyle = coral;
    ctx.fill();
    // Canopy with sky reflection.
    const canopy = ctx.createLinearGradient(0, -52, 0, -6);
    canopy.addColorStop(0, '#ffe9c4');
    canopy.addColorStop(0.45, '#7fb6c9');
    canopy.addColorStop(1, '#2c4a6e');
    ctx.beginPath();
    ctx.ellipse(0, -28, 17, 27, 0, 0, Math.PI * 2);
    ctx.fillStyle = canopy;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-6, -40, 6, 12, -0.35, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fill();
    // Exhaust stacks.
    ctx.fillStyle = '#5a4a42';
    ctx.fillRect(-34, -34, 7, 16);
    ctx.fillRect(27, -34, 7, 16);

    // Propeller disc + spinning blades at the nose.
    ctx.beginPath();
    ctx.arc(0, -60, 37, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40,36,48,0.13)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,36,48,0.38)';
    ctx.lineWidth = 2;
    ctx.stroke();
    const propA = time * (26 + state.throttle * 40);
    for (let k = 0; k < 3; k++) {
      const a = propA + (k * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(0, -60);
      ctx.lineTo(Math.cos(a) * 36, -60 + Math.sin(a) * 36);
      ctx.strokeStyle = 'rgba(30,28,40,0.5)';
      ctx.lineWidth = 4.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, -60, 7, 0, Math.PI * 2);
    ctx.fillStyle = coral;
    ctx.fill();
    ctx.restore();
  }

  function roundRect(x, y, rw, rh, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + rw, y, x + rw, y + rh, r);
    ctx.arcTo(x + rw, y + rh, x, y + rh, r);
    ctx.arcTo(x, y + rh, x, y, r);
    ctx.arcTo(x, y, x + rw, y, r);
    ctx.closePath();
  }

  function text(str, x, y, size, color, align = 'left', weight = 700) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawGauge(cx, cy, r, label, value, frac, needleColor) {
    // Lit instrument face.
    const face = ctx.createRadialGradient(cx, cy - r * 0.3, r * 0.15, cx, cy, r);
    face.addColorStop(0, '#3d4468');
    face.addColorStop(1, '#171c33');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = face;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(255,196,110,0.85)';
    ctx.stroke();
    // Tick arc from -210deg to 30deg.
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (0.75 + (i / 10) * 1.5);
      const inner = i % 5 === 0 ? r * 0.72 : r * 0.8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
      ctx.strokeStyle = 'rgba(255,226,180,0.8)';
      ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.2;
      ctx.stroke();
    }
    const na = Math.PI * (0.75 + clamp(frac, 0, 1) * 1.5);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * r * 0.78, cy + Math.sin(na) * r * 0.78);
    ctx.strokeStyle = needleColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.12, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd9a0';
    ctx.fill();
    text(label, cx, cy - r * 0.42, r * 0.30, 'rgba(255,217,160,0.95)', 'center', 800);
    text(value, cx, cy + r * 0.52, r * 0.40, '#ffffff', 'center', 800);
    // Glass glint.
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.34, cy - r * 0.44, r * 0.34, r * 0.18, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();
  }

  function drawMinimap(state, time) {
    const r = Math.min(w, h) * 0.098;
    const cx = w - r - 22;
    const cy = r + 22;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(24,30,58,0.72)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,196,110,0.8)';
    ctx.stroke();
    ctx.clip();
    const scale = r / 5700;
    // Islands as warm blobs.
    for (const isle of ISLANDS) {
      ctx.beginPath();
      ctx.ellipse(cx + isle.x * scale, cy + isle.z * scale,
        isle.r * isle.squash * scale, isle.r * scale, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(122,178,110,0.85)';
      ctx.fill();
    }
    // Runway tick.
    ctx.strokeStyle = '#f4ead2';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx + (RUNWAY.cx - RUNWAY.length / 2) * scale, cy + RUNWAY.cz * scale);
    ctx.lineTo(cx + (RUNWAY.cx + RUNWAY.length / 2) * scale, cy + RUNWAY.cz * scale);
    ctx.stroke();
    // Rings.
    state.rings.forEach((ring, i) => {
      const px = cx + ring.x * scale;
      const py = cy + ring.z * scale;
      ctx.beginPath();
      ctx.arc(px, py, i === state.ringIndex ? 4.6 + Math.sin(time * 5) * 1.2 : 3, 0, Math.PI * 2);
      ctx.fillStyle = ring.passed ? '#6effaa' : i === state.ringIndex ? '#ffc440' : 'rgba(94,234,212,0.85)';
      ctx.fill();
    });
    // Plane arrow.
    ctx.save();
    ctx.translate(cx + state.x * scale, cy + state.z * scale);
    ctx.rotate(state.heading);
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    ctx.restore();
    text('N', cx, cy - r - 2, 13, 'rgba(255,226,180,0.95)', 'center', 800);
  }

  function drawHUD(state, time, ui) {
    const S = Math.min(w, h) / 820;
    // Score block, top-left.
    text('SCORE', 26, 30 * S + 6, 13 * S + 3, 'rgba(255,217,160,0.9)', 'left', 800);
    text(String(state.score).padStart(6, '0'), 24, 62 * S + 8, 34 * S + 8, '#ffffff', 'left', 800);
    text(state.course.name, 26, 92 * S + 10, 14 * S + 3, 'rgba(255,240,220,0.85)', 'left', 600);
    if (state.combo > 1 && state.comboTimer > 0) {
      const pulse = 1 + Math.sin(time * 8) * 0.06;
      text(`COMBO x${state.combo}`, 26, 118 * S + 12, (19 * S + 5) * pulse, '#ffc440', 'left', 800);
    }
    // Lives as little planes.
    for (let i = 0; i < 3; i++) {
      const lx = 38 + i * 30;
      const ly = 140 * S + 16;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.globalAlpha = i < state.lives ? 1 : 0.22;
      ctx.beginPath();
      ctx.moveTo(0, -9); ctx.lineTo(3, 2); ctx.lineTo(11, 6); ctx.lineTo(11, 9);
      ctx.lineTo(3, 7); ctx.lineTo(2, 11); ctx.lineTo(-2, 11); ctx.lineTo(-3, 7);
      ctx.lineTo(-11, 9); ctx.lineTo(-11, 6); ctx.lineTo(-3, 2);
      ctx.closePath();
      ctx.fillStyle = '#ffd9a0';
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    text(`RING ${Math.min(state.ringIndex + 1, state.rings.length)}/${state.rings.length}`,
      26, 166 * S + 18, 15 * S + 3, 'rgba(160,255,230,0.95)', 'left', 800);

    // Timer bar, top-centre.
    const barW = Math.min(430, w * 0.36);
    const barX = (w - barW) / 2;
    const frac = clamp(state.timeLeft / state.course.time, 0, 1);
    roundRect(barX, 20, barW, 17, 8);
    ctx.fillStyle = 'rgba(16,20,40,0.66)';
    ctx.fill();
    const urgent = state.timeLeft < 20;
    roundRect(barX + 2, 22, (barW - 4) * frac, 13, 6);
    ctx.fillStyle = urgent
      ? (Math.sin(time * 9) > 0 ? '#ff5a4d' : '#ffb03a')
      : 'linear-gradient';
    if (!urgent) {
      const tg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      tg.addColorStop(0, '#ffd94d');
      tg.addColorStop(1, '#ff8a4d');
      ctx.fillStyle = tg;
    }
    ctx.fill();
    const secs = Math.max(0, Math.ceil(state.timeLeft));
    text(`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`,
      w / 2, 52, 21 * S + 5, urgent ? '#ff8a7a' : '#ffffff', 'center', 800);

    drawMinimap(state, time);

    // Instruments, bottom-left.
    const gr = 47 * S + 12;
    const gy = h - gr - 18;
    roundRect(14, gy - gr - 12, gr * 6.55, gr * 2 + 24, 16);
    ctx.fillStyle = 'rgba(14,17,36,0.58)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,110,0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    const altFt = Math.max(0, Math.round(state.y * 3.281));
    const spdKt = Math.round(state.speed * 1.944);
    const hdg = ((Math.round(state.heading * 180 / Math.PI) % 360) + 360) % 360;
    drawGauge(14 + gr + 8, gy, gr, 'ALT FT', String(altFt), altFt / 3000, '#ffd94d');
    drawGauge(14 + gr * 3 + 20, gy, gr, 'SPD KT', String(spdKt), spdKt / 270, '#7ef0c9');
    drawGauge(14 + gr * 5 + 32, gy, gr, 'HDG', `${String(hdg).padStart(3, '0')}°`, hdg / 360, '#ffb03a');
    // Throttle + boost bars.
    const bx = 14 + gr * 6.55 + 16;
    const bh = gr * 2;
    const bar = (x, fracVal, color, label) => {
      roundRect(x, gy - gr, 15, bh, 6);
      ctx.fillStyle = 'rgba(14,17,36,0.66)';
      ctx.fill();
      const fh = (bh - 4) * clamp(fracVal, 0, 1);
      roundRect(x + 2, gy - gr + bh - 2 - fh, 11, fh, 5);
      ctx.fillStyle = color;
      ctx.fill();
      text(label, x + 7.5, gy + gr + 12, 11, 'rgba(255,226,180,0.9)', 'center', 800);
    };
    bar(bx, state.throttle, state.boosting ? '#ff8a4d' : '#ffd94d', 'THR');
    bar(bx + 24, state.boostMeter, '#5eead4', 'BST');

    // Next-ring marker with distance.
    const info = nextRingInfo(state);
    if (info && state.status === 'flying') {
      const p = project(info.ring.x, info.ring.y, info.ring.z);
      let mx, my, offscreen = false;
      if (p && p.x > 30 && p.x < w - 30 && p.y > 30 && p.y < h - 30) {
        mx = p.x; my = p.y - clamp(info.ring.r * p.scale, 18, 90) - 16;
      } else {
        offscreen = true;
        const ang = Math.atan2(
          (p ? p.y : h / 2) - h / 2, (p ? p.x : w / 2) - w / 2);
        mx = w / 2 + Math.cos(ang) * (w * 0.40);
        my = h / 2 + Math.sin(ang) * (h * 0.36);
        if (!p) { // behind us: point down-ish by bearing error
          const err = Math.atan2(Math.sin(info.bearing - state.heading), Math.cos(info.bearing - state.heading));
          mx = w / 2 + Math.sin(err) * w * 0.40;
          my = h * 0.86;
        }
      }
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(Math.PI / 4);
      const ms = 9 + Math.sin(time * 5) * 1.6;
      ctx.fillStyle = '#ffc440';
      ctx.fillRect(-ms / 2, -ms / 2, ms, ms);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(-ms / 2, -ms / 2, ms, ms);
      ctx.restore();
      text(`${Math.round(info.distance)} m`, mx, my + 24, 15, '#ffe9c4', 'center', 800);
      void offscreen;
    }

    // Centre reticle.
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w / 2 - 22, h / 2); ctx.lineTo(w / 2 - 16, h / 2);
    ctx.moveTo(w / 2 + 16, h / 2); ctx.lineTo(w / 2 + 22, h / 2);
    ctx.stroke();

    // Stall warning.
    if (state.stall && state.status === 'flying' && Math.sin(time * 10) > -0.2) {
      roundRect(w / 2 - 170, h * 0.20, 340, 42, 10);
      ctx.fillStyle = 'rgba(150,30,20,0.82)';
      ctx.fill();
      ctx.strokeStyle = '#ffb03a';
      ctx.lineWidth = 2;
      ctx.stroke();
      text('⚠ STALL — PUSH NOSE DOWN', w / 2, h * 0.20 + 21, 19, '#ffe9c4', 'center', 800);
    }

    // Score popup.
    if (ui.popup && ui.popup.age < 1.5) {
      const t = ui.popup.age / 1.5;
      const scale = 1 + Math.max(0, 0.35 - ui.popup.age) * 1.1;
      ctx.globalAlpha = 1 - t * t;
      text(ui.popup.text, w / 2, h * 0.30 - t * 44, (30 * S + 10) * scale, '#ffd94d', 'center', 800);
      if (ui.popup.sub) {
        text(ui.popup.sub, w / 2, h * 0.30 - t * 44 + 36 * S + 8, 17 * S + 5, '#ffffff', 'center', 700);
      }
      ctx.globalAlpha = 1;
    }

    if (ui.hintAge !== undefined && ui.hintAge < 13 && state.status === 'flying') {
      ctx.globalAlpha = clamp(1 - (ui.hintAge - 10) / 3, 0, 1);
      text('←→ / A D bank · ↑↓ pitch · Shift/Ctrl throttle · Space boost · P pause',
        w / 2, h - 22, 14.5, 'rgba(255,240,220,0.92)', 'center', 600);
      ctx.globalAlpha = 1;
    }
    if (ui.muted) text('MUTED (M)', w - 24, h - 22, 13, 'rgba(255,226,180,0.8)', 'right', 700);
  }

  function panel(cx, cy, pw, ph) {
    roundRect(cx - pw / 2, cy - ph / 2, pw, ph, 20);
    ctx.fillStyle = 'rgba(17,20,42,0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,110,0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function drawTitle(state, time, ui) {
    const S = Math.min(w, h) / 820;
    const grad = ctx.createLinearGradient(0, h * 0.30, 0, h);
    grad.addColorStop(0, 'rgba(18,16,44,0)');
    grad.addColorStop(0.55, 'rgba(18,16,44,0.42)');
    grad.addColorStop(1, 'rgba(14,13,38,0.88)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    try { ctx.letterSpacing = `${Math.round(10 * S)}px`; } catch { /* older canvas */ }
    text('SUNDOWN SKIES', w / 2, h * 0.135, 74 * S + 22, '#fff3d6', 'center', 800);
    ctx.restore();
    text('— ISLAND RING RUN —', w / 2, h * 0.135 + 52 * S + 14, 21 * S + 7, '#ffc46b', 'center', 700);
    text('Thread the golden rings over Port Sable before the light goes.',
      w / 2, h * 0.135 + 84 * S + 18, 16.5 * S + 5, 'rgba(255,240,220,0.92)', 'center', 600);

    const pw = Math.min(760, w * 0.86);
    const ph = 252 * S + 70;
    const px = w / 2;
    const py = h - ph / 2 - 26;
    panel(px, py, pw, ph);
    const colX = [px - pw / 2 + 42, px + 26];
    const rows = [
      ['BANK', '← →  or  A / D'],
      ['PITCH', '↑ ↓  or  W / S'],
      ['THROTTLE', 'Shift / Ctrl  (or + / −)'],
      ['BOOST', 'Space — refills at rings'],
    ];
    const rows2 = [
      ['GOLD RING', 'fly through, centre = PERFECT'],
      ['STARS', '+150 pts and +4 seconds'],
      ['RUNWAY', 'gentle touchdown = +750'],
      ['WATCH OUT', 'stalls, terrain and the clock'],
    ];
    const drawRows = (list, x) => {
      list.forEach(([k, v], i) => {
        const y = py - ph / 2 + 44 * S + 16 + i * (34 * S + 9);
        text(k, x, y, 14.5 * S + 4, '#ffc46b', 'left', 800);
        text(v, x + 118 * S + 30, y, 14.5 * S + 4, '#f4ead2', 'left', 600);
      });
    };
    drawRows(rows, colX[0]);
    drawRows(rows2, colX[1]);

    // Course select chips.
    const chipY = py + ph / 2 - 34 * S - 8;
    ui.buttons = [];
    state.courseList.forEach((course, i) => {
      const cw = 196 * S + 40;
      const cx = px + (i - 1) * (cw + 16);
      const selected = i === ui.selectedCourse;
      roundRect(cx - cw / 2, chipY - 21, cw, 42, 12);
      ctx.fillStyle = selected ? 'rgba(255,170,64,0.92)' : 'rgba(40,46,84,0.85)';
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffe9c4' : 'rgba(255,196,110,0.5)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      text(`${i + 1} · ${course.rings.length} RINGS`, cx, chipY, 15 * S + 4,
        selected ? '#3a2410' : '#f4ead2', 'center', 800);
      ui.buttons.push({ x: cx - cw / 2, y: chipY - 21, w: cw, h: 42, action: `course${i}` });
    });

    const blink = 0.65 + 0.35 * Math.sin(time * 3.4);
    ctx.globalAlpha = blink;
    text('PRESS ENTER TO TAKE OFF', w / 2, h * 0.315, 22 * S + 7, '#ffffff', 'center', 800);
    ctx.globalAlpha = 1;
    if (ui.best > 0) {
      text(`BEST ${ui.best}`, w - 26, 34, 16, 'rgba(255,226,180,0.9)', 'right', 800);
    }
  }

  function drawEnd(state, time, ui, won) {
    const S = Math.min(w, h) / 820;
    ctx.fillStyle = won ? 'rgba(24,18,48,0.38)' : 'rgba(30,10,18,0.55)';
    ctx.fillRect(0, 0, w, h);
    const pw = Math.min(560, w * 0.8);
    const ph = 400 * S + 90;
    const px = w / 2;
    const py = h / 2;
    panel(px, py, pw, ph);
    text(won ? 'COURSE COMPLETE!' : 'FLIGHT OVER', px, py - ph / 2 + 52 * S + 14,
      38 * S + 12, won ? '#ffd94d' : '#ff9a8a', 'center', 800);
    if (won) {
      const stars = courseStars(state);
      for (let i = 0; i < 3; i++) {
        const sx = px + (i - 1) * (64 * S + 16);
        const sy = py - ph / 2 + 116 * S + 26;
        const r = 26 * S + 8;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(Math.sin(time * 2 + i) * 0.12);
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
          const rr = k % 2 ? r * 0.45 : r;
          const vx = Math.cos(a) * rr;
          const vy = Math.sin(a) * rr;
          if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.fillStyle = i < stars ? '#ffd94d' : 'rgba(255,255,255,0.16)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
    } else {
      text(state.message || 'The light has gone.', px, py - ph / 2 + 104 * S + 22,
        18 * S + 6, '#f4ead2', 'center', 600);
    }
    const stats = [
      ['SCORE', String(state.score)],
      ['RINGS', `${state.ringIndex} / ${state.rings.length}`],
      ['PERFECT LINES', String(state.perfects)],
      ['STARS', String(state.starsTaken)],
      ['BEST COMBO', `x${Math.max(1, state.bestCombo)}`],
      [won ? 'TIME LEFT' : 'TIME FLOWN',
        won ? `${Math.ceil(state.timeLeft)}s` : `${Math.round(state.timeUsed)}s`],
    ];
    stats.forEach(([k, v], i) => {
      const y = py - ph / 2 + (won ? 168 : 150) * S + 34 + i * (30 * S + 8);
      text(k, px - pw / 2 + 56, y, 15.5 * S + 4, 'rgba(255,217,160,0.9)', 'left', 700);
      text(v, px + pw / 2 - 56, y, 17 * S + 5, '#ffffff', 'right', 800);
    });
    const blink = 0.65 + 0.35 * Math.sin(time * 3.4);
    ctx.globalAlpha = blink;
    text(won ? 'ENTER — NEXT COURSE · R — REPLAY' : 'ENTER — FLY AGAIN · ESC — TITLE',
      px, py + ph / 2 - 30 * S - 6, 16.5 * S + 5, '#ffffff', 'center', 800);
    ctx.globalAlpha = 1;
    ui.buttons = [{ x: px - pw / 2, y: py - ph / 2, w: pw, h: ph, action: 'confirm' }];
  }

  function drawPause(ui) {
    ctx.fillStyle = 'rgba(14,13,38,0.62)';
    ctx.fillRect(0, 0, w, h);
    const S = Math.min(w, h) / 820;
    text('PAUSED', w / 2, h * 0.38, 44 * S + 14, '#fff3d6', 'center', 800);
    text('P / ESC — resume · R — restart course · M — mute',
      w / 2, h * 0.38 + 52 * S + 14, 17 * S + 5, '#f4ead2', 'center', 600);
    text('Bank ←→ · Pitch ↑↓ · Throttle Shift/Ctrl · Boost Space',
      w / 2, h * 0.38 + 86 * S + 18, 15.5 * S + 5, 'rgba(255,226,180,0.85)', 'center', 600);
    ui.buttons = [];
  }

  /**
   * Draw one frame. `state` is the flight simulation, `ui` carries screen,
   * popups, particles, shake and menu bookkeeping from main.js.
   */
  function draw(state, ui) {
    const time = ui.time;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Chase camera: behind and above the plane, rolled a little with it.
    const f = forwardVector(state);
    const back = 36;
    const camX = state.x - f.x * back;
    const camY = Math.max(state.y - f.y * back + 11.5, terrainHeight(camX, state.z - f.z * back) + 4);
    const camZ = state.z - f.z * back;
    // Look direction: mostly the plane's heading, pitch softened.
    const lookPitch = state.pitch * 0.72;
    let fx = Math.sin(state.heading) * Math.cos(lookPitch);
    let fy = Math.sin(lookPitch);
    let fz = -Math.cos(state.heading) * Math.cos(lookPitch);
    const fl = Math.hypot(fx, fy, fz);
    fx /= fl; fy /= fl; fz /= fl;
    // Right = forward x world-up, then roll the frame a touch.
    let rx = -fz, ry = 0, rz = fx;
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl; rz /= rl;
    let ux = ry * fz - rz * fy;
    let uy = rz * fx - rx * fz;
    let uz = rx * fy - ry * fx;
    const camRoll = state.roll * 0.30;
    const cr = Math.cos(camRoll);
    const sr = Math.sin(camRoll);
    const r2x = rx * cr + ux * sr;
    const r2y = ry * cr + uy * sr;
    const r2z = rz * cr + uz * sr;
    const u2x = ux * cr - rx * sr;
    const u2y = uy * cr - ry * sr;
    const u2z = uz * cr - rz * sr;
    cam = {
      x: camX, y: camY, z: camZ,
      fx, fy, fz, rx: r2x, ry: r2y, rz: r2z, ux: u2x, uy: u2y, uz: u2z,
      focal: (h / 2) / Math.tan(0.54), // ~62 degree vertical fov
    };

    const sun = drawSky(time);
    drawSea(sun, time, state);
    drawTerrain();
    drawRunway(time);
    drawTown();
    drawLighthouse(time);
    drawRings(state, time);
    drawStars(state, time);
    drawClouds(time);
    drawParticles(ui.particles || []);
    drawPlane(state, time, ui);

    // Crash flash.
    if (ui.crashFlash > 0) {
      ctx.fillStyle = `rgba(255,90,50,${(ui.crashFlash * 0.45).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
    // Vignette.
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.78);
    vg.addColorStop(0, 'rgba(20,12,40,0)');
    vg.addColorStop(1, 'rgba(20,12,40,0.34)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);

    if (ui.screen === 'title') drawTitle(state, time, ui);
    else if (ui.screen === 'complete') { drawHUD(state, time, ui); drawEnd(state, time, ui, true); }
    else if (ui.screen === 'gameover') { drawHUD(state, time, ui); drawEnd(state, time, ui, false); }
    else if (ui.screen === 'pause') { drawHUD(state, time, ui); drawPause(ui); }
    else drawHUD(state, time, ui);
  }

  return { draw, resize, size: () => ({ w, h }) };
}
