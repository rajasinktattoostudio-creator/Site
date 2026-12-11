/* ============================================================
   Procedural mannequin
   ------------------------------------------------------------
   The body is built in code from "lofted" cross-sections (rings
   stacked along an axis). All dimensions below are centimetres for
   a 175 cm reference figure; at the end the whole figure is scaled
   so its height is exactly the height chosen by the visitor.

   Everything is merged into ONE mesh and every vertex carries a
   `part` id (torso, head, arms, legs...) so the next phase can
   tell which body area was tapped when placing a tattoo.

   Anatomical sides: the mannequin faces +Z, so its RIGHT side is
   on -X and its LEFT side is on +X.
   ============================================================ */
import * as THREE from 'three';

export const PART_NAMES = ['torso','head','neck','armR','armL','handR','handL','legR','legL','footR','footL'];
const P = Object.fromEntries(PART_NAMES.map((n, i) => [n, i]));

/* ---------- small math helpers ---------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const gauss = (x, c, s) => Math.exp(-0.5 * ((x - c) / s) ** 2);
const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

/** Smooth, overshoot-free interpolation through [t, value] keys (PCHIP). */
function pchip(keys) {
  const n = keys.length;
  const x = keys.map(k => k[0]), y = keys.map(k => k[1]);
  const h = [], d = [];
  for (let i = 0; i < n - 1; i++) { h[i] = x[i + 1] - x[i]; d[i] = (y[i + 1] - y[i]) / h[i]; }
  const m = new Array(n);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return (t) => {
    if (t <= x[0]) return y[0];
    if (t >= x[n - 1]) return y[n - 1];
    let i = 0; while (t > x[i + 1]) i++;
    const s = (t - x[i]) / h[i], s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * y[i] + (s3 - 2 * s2 + s) * h[i] * m[i]
         + (-2 * s3 + 3 * s2) * y[i + 1] + (s3 - s2) * h[i] * m[i + 1];
  };
}

/* ---------- geometry primitives ---------- */
/** Stack rings: ring(t, theta) -> [x,y,z]. Returns a raw part {pos, idx, part}. */
function loft({ ts, ring, radial = 48, capStart = false, capEnd = false, part = 0 }) {
  const rows = ts.length, pos = [], idx = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < radial; j++) {
      const p = ring(ts[i], (j / radial) * Math.PI * 2);
      pos.push(p[0], p[1], p[2]);
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const j2 = (j + 1) % radial;
      const a = i * radial + j, b = i * radial + j2, c = (i + 1) * radial + j, d = (i + 1) * radial + j2;
      idx.push(a, c, b, b, c, d);
    }
  }
  const cap = (row, start) => {
    const base = pos.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < radial; j++) {
      const k = (row * radial + j) * 3;
      pos.push(pos[k], pos[k + 1], pos[k + 2]);
      cx += pos[k]; cy += pos[k + 1]; cz += pos[k + 2];
    }
    pos.push(cx / radial, cy / radial, cz / radial);
    const c = base + radial;
    for (let j = 0; j < radial; j++) {
      const j2 = (j + 1) % radial;
      if (start) idx.push(c, base + j, base + j2); else idx.push(c, base + j2, base + j);
    }
  };
  if (capStart) cap(0, true);
  if (capEnd) cap(rows - 1, false);
  const p = { pos, idx, part, rows, radial, nRing: rows * radial };
  p.flipped = ensureOutward(p);   // true when the grid order is inside-out (arms, hands, feet are built top-down)
  return p;
}

/** Ellipsoid as a loft (used for nose, ears, thumbs). */
function ellipsoid(cx, cy, cz, rx, ry, rz, part, radial = 14, rows = 10) {
  const ts = []; for (let i = 0; i <= rows; i++) ts.push((i / rows) * Math.PI);
  return loft({
    ts, radial, part,
    ring: (t, th) => [cx + rx * Math.sin(t) * Math.cos(th), cy - ry * Math.cos(t), cz + rz * Math.sin(t) * Math.sin(th)],
  });
}

/** Flip triangle winding if the part's signed volume is negative (inside-out). */
function ensureOutward(p) {
  const a = p.pos, t = p.idx;
  let vol = 0;
  for (let i = 0; i < t.length; i += 3) {
    const i0 = t[i] * 3, i1 = t[i + 1] * 3, i2 = t[i + 2] * 3;
    const x0 = a[i0], y0 = a[i0 + 1], z0 = a[i0 + 2];
    const x1 = a[i1], y1 = a[i1 + 1], z1 = a[i1 + 2];
    const x2 = a[i2], y2 = a[i2 + 1], z2 = a[i2 + 2];
    vol += x0 * (y1 * z2 - z1 * y2) - y0 * (x1 * z2 - z1 * x2) + z0 * (x1 * y2 - y1 * x2);
  }
  if (vol < 0) { for (let i = 0; i < t.length; i += 3) { const k = t[i + 1]; t[i + 1] = t[i + 2]; t[i + 2] = k; } return true; }
  return false;
}

function mapVerts(p, fn) {
  const a = p.pos;
  for (let i = 0; i < a.length; i += 3) { const r = fn(a[i], a[i + 1], a[i + 2]); a[i] = r[0]; a[i + 1] = r[1]; a[i + 2] = r[2]; }
  return p;
}
const move = (dx, dy, dz) => (x, y, z) => [x + dx, y + dy, z + dz];
const rotZ = (ang, px, py) => (x, y, z) => {
  const dx = x - px, dy = y - py, c = Math.cos(ang), s = Math.sin(ang);
  return [px + dx * c - dy * s, py + dx * s + dy * c, z];
};
const rotY = (ang, px, pz) => (x, y, z) => {
  const dx = x - px, dz = z - pz, c = Math.cos(ang), s = Math.sin(ang);
  return [px + dx * c + dz * s, y, pz - dx * s + dz * c];
};
const seq = (...fns) => (x, y, z) => { let v = [x, y, z]; for (const f of fns) v = f(v[0], v[1], v[2]); return v; };

/* ---------- base proportions: [y, halfWidth, frontDepth, backDepth] ---------- */
const TORSO_M = [
  [84, 9.5, 7.8, 8.2], [88, 13.6, 9.8, 10.6], [92, 16.0, 10.6, 12.0], [96, 16.6, 10.6, 12.6], [102, 16.0, 10.3, 11.4],
  [108, 14.8, 10.0, 10.0], [114, 14.6, 9.8, 9.4], [122, 15.8, 10.2, 9.8], [130, 17.6, 11.6, 10.8],
  [137, 18.0, 10.6, 10.2], [142, 16.0, 8.6, 8.8], [146, 10.2, 6.8, 7.2], [150, 5.2, 5.0, 5.0],
];
const TORSO_F = [
  [84, 9.3, 7.6, 8.0], [88, 14.0, 9.8, 10.8], [92, 16.8, 10.4, 12.2], [96, 17.6, 10.4, 13.0], [102, 16.2, 10.0, 11.0],
  [108, 13.4, 9.4, 9.4], [114, 12.8, 9.0, 8.8], [122, 13.6, 9.4, 9.0], [130, 14.6, 10.4, 9.4],
  [137, 15.2, 9.6, 9.4], [142, 13.2, 8.0, 8.4], [146, 8.6, 6.2, 6.6], [150, 4.8, 4.6, 4.8],
];

/**
 * Build the mannequin geometry.
 * @param {object} o  { sex:'male'|'female', heightCm, weightKg, muscle:0..1, adj:{ ...-1..1 } }
 * @returns {{geometry:THREE.BufferGeometry, heightM:number}}
 */
export function buildMannequin(o) {
  const s = o.sex === 'male' ? 1 : 0;
  const S = (f, m) => lerp(f, m, s);              // female -> male blend
  const H = clamp(o.heightCm, 100, 230);
  const bmi = o.weightKg / Math.pow(H / 100, 2);
  const adip = clamp((bmi - 22) / 9, -1, 2.6);     // body-fat factor derived from weight
  const adipPos = Math.max(adip, 0);
  const m = clamp(o.muscle ?? 0, 0, 1);
  const a = Object.assign({ head: 0, neck: 0, shoulders: 0, chest: 0, waist: 0, belly: 0, hips: 0, glutes: 0,
    arms: 0, forearms: 0, hands: 0, thighs: 0, calves: 0, legLen: 0, torsoLen: 0, feet: 0 }, o.adj || {});

  /* ----- vertical warp: leg length / torso length ----- */
  const kL = 1 + 0.12 * a.legLen, kT = 1 + 0.10 * a.torsoLen;
  const wp = (y) => {
    if (y <= 8) return y;
    if (y <= 96) return 8 + (y - 8) * kL;
    const y96 = 8 + 88 * kL;
    if (y <= 146) return y96 + (y - 96) * kT;
    return y96 + 50 * kT + (y - 146);
  };

  /* ----- torso ----- */
  const keys = (A, B, c) => A.map((row, i) => [row[0], S(row[c], B[i][c])]);
  const Wp = pchip(keys(TORSO_F, TORSO_M, 1)), Fp = pchip(keys(TORSO_F, TORSO_M, 2)), Bp = pchip(keys(TORSO_F, TORSO_M, 3));
  const dims = (y) => {
    let w = Wp(y), f = Fp(y), b = Bp(y);
    w *= 1 + adip * (0.10 + 0.09 * gauss(y, 104, 10));
    f *= 1 + adip * (0.12 + 0.10 * gauss(y, 106, 9));
    b *= 1 + adip * (0.10 + 0.06 * gauss(y, 106, 9));
    w *= 1 + m * (0.05 * gauss(y, 139, 7) + 0.03 * gauss(y, 126, 8) - 0.03 * gauss(y, 111, 7));
    f *= 1 + m * 0.04 * gauss(y, 130, 7);
    b *= 1 + m * 0.05 * gauss(y, 128, 10);
    w *= 1 + 0.10 * a.shoulders * gauss(y, 139, 6) + 0.14 * a.waist * gauss(y, 112, 7) + 0.12 * a.hips * gauss(y, 95, 8);
    f *= 1 + 0.12 * a.waist * gauss(y, 112, 7);
    b *= 1 + 0.12 * a.waist * gauss(y, 112, 7) + 0.06 * a.hips * gauss(y, 95, 8);
    return { w, f, b };
  };
  const bustAmp = Math.max(0.2, S(3.6, 1.0) + 3.0 * a.chest + 1.5 * adipPos * S(1, 0.6) + m * S(0.8, 1.4));
  const bustX = S(8.8, 8.2), bustSx = S(5.0, 5.8), bustY = S(126.5, 129);
  const bellyAmp = clamp(4.0 * a.belly + adip * S(5.0, 6.5), -1.5, 16);
  const gluteAmp = Math.max(0.2, S(3.0, 2.2) + 3.2 * a.glutes + 1.8 * adipPos * S(1.2, 0.7) + 0.6 * m);
  const frontBump = (x, y) =>
    bustAmp * (gauss(x, bustX, bustSx) + gauss(x, -bustX, bustSx)) * gauss(y, bustY, 5.0) +
    bellyAmp * gauss(x, 0, 9.5) * gauss(y, 103, 7.5);
  const backBump = (x, y) =>
    gluteAmp * (gauss(x, 8.3, 5.8) + gauss(x, -8.3, 5.8)) * gauss(y, 94, 6.5) +
    0.8 * m * (gauss(x, 7, 6) + gauss(x, -7, 6)) * gauss(y, 132, 7);

  const torsoYs = []; for (let y = 84; y <= 150.001; y += 1) torsoYs.push(y);
  const torso = loft({
    ts: torsoYs, radial: 72, capStart: true, part: P.torso,
    ring: (y, th) => {
      const c = Math.cos(th), sn = Math.sin(th);
      const E = 2 / lerp(2.0, 2.4, smoothstep(88, 110, y));
      const xu = Math.sign(c) * Math.pow(Math.abs(c), E);
      const zu = Math.sign(sn) * Math.pow(Math.abs(sn), E);
      const d = dims(y);
      const x = xu * d.w;
      let z = zu >= 0 ? zu * d.f : zu * d.b;
      if (zu > 0) z += smoothstep(0.12, 0.7, zu) * frontBump(x, y);
      else if (zu < 0) z -= smoothstep(0.12, 0.7, -zu) * backBump(x, y);
      return [x, y, z];
    },
  });
  mapVerts(torso, (x, y, z) => [x, wp(y), z]);

  /* ----- neck + head (rigidly lifted by the torso warp) ----- */
  const lift = wp(146) - 146;
  const nk = S(4.8, 5.8) * (1 + 0.14 * a.neck + 0.12 * adip);
  const nrx = pchip([[134, nk * 1.25], [146, nk], [152, nk * 0.95], [162, nk * 0.95]]);
  const nrz = pchip([[134, nk * 1.3], [146, nk * 1.05], [152, nk], [162, nk]]);
  const ncz = pchip([[134, 0], [162, 1.4]]);
  const neckYs = []; for (let y = 134; y <= 162.001; y += 2) neckYs.push(y);
  const neck = loft({
    ts: neckYs, radial: 40, part: P.neck,
    ring: (y, th) => [nrx(y) * Math.cos(th), y, ncz(y) + nrz(y) * Math.sin(th)],
  });
  mapVerts(neck, move(0, lift, 0));

  const hs = 1 + 0.15 * a.head + 0.025 * adip;
  const hy = 164.5, hcz = 1.6;
  const hrx = 7.6 * hs * S(0.96, 1.0) * (1 + 0.04 * adip), hry = 11.6 * hs, hrz = 9.4 * hs;
  const headTs = []; for (let i = 0; i <= 28; i++) headTs.push((i / 28) * Math.PI);
  const head = loft({
    ts: headTs, radial: 40, part: P.head,
    ring: (t, th) => {
      const y = hy - hry * Math.cos(t), v = (y - hy) / hry;
      const rr = hrx * (1 + 0.10 * v), rzz = hrz * (1 + 0.05 * v);
      return [rr * Math.sin(t) * Math.cos(th), y, hcz + rzz * Math.sin(t) * Math.sin(th)];
    },
  });
  const nose = ellipsoid(0, hy - 3.0 * hs, hcz + hrz * 0.95, 1.3 * hs, 2.4 * hs, 1.9 * hs, P.head);
  const earL = ellipsoid(hrx * 0.97, hy - 1.0 * hs, hcz - 0.8, 0.9 * hs, 2.8 * hs, 1.8 * hs, P.head);
  const earR = ellipsoid(-hrx * 0.97, hy - 1.0 * hs, hcz - 0.8, 0.9 * hs, 2.8 * hs, 1.8 * hs, P.head);
  for (const p of [head, nose, earL, earR]) mapVerts(p, move(0, lift, 0));

  /* ----- arms + hands ----- */
  const shoulderY = wp(140.5);
  const xs = dims(139).w - 0.5;
  const armBase = pchip([[-5, 0.6], [-3.5, 3.6], [-1, 5.0], [3, 5.6], [10, 5.2], [16, 4.7], [24, 4.0],
    [30, 3.5], [34, 3.7], [40, 3.6], [48, 2.9], [54, 2.4], [56, 2.3]]);
  const upperF = Math.max(0.65, 1 + 0.22 * a.arms + 0.26 * adip + 0.18 * m);
  const foreF = Math.max(0.65, 1 + 0.20 * a.forearms + 0.14 * adip + 0.10 * m);
  const armR_ = (d) => armBase(d) * S(0.84, 1.0) * lerp(upperF, foreF, smoothstep(26, 36, d));
  const armYs = []; for (let d = -5; d <= 56.001; d += 1.5) armYs.push(d);
  const hsz = (1 + 0.2 * a.hands) * S(0.9, 1.0);
  const handRx = pchip([[0, 2.1], [3, 1.9], [8, 1.7], [12, 1.5], [16, 1.1], [18.5, 0.5]]);
  const handRz = pchip([[0, 2.9], [3, 3.9], [8, 4.3], [12, 3.8], [16, 2.9], [18.5, 1.4]]);
  const handUs = []; for (let u = 0; u <= 18.501; u += 1.5) handUs.push(u);

  const sides = [['R', -1], ['L', 1]];
  const out = [torso, neck, head, nose, earL, earR];

  for (const [nm, sd] of sides) {
    const arm = loft({
      ts: armYs, radial: 36, capEnd: true, part: P['arm' + nm],
      ring: (d, th) => {
        const r = armR_(d), wr = smoothstep(40, 56, d);
        return [r * (1 - 0.18 * wr) * Math.cos(th), -d, r * (1 + 0.12 * wr) * Math.sin(th)];
      },
    });
    const hand = loft({
      ts: handUs, radial: 24, capStart: true, capEnd: true, part: P['hand' + nm],
      ring: (u, th) => [hsz * handRx(u) * Math.cos(th), -u * hsz, hsz * handRz(u) * Math.sin(th)],
    });
    const thumb = ellipsoid(0.3, -8 * hsz, 4.6 * hsz, 1.2 * hsz, 3.8 * hsz, 1.3 * hsz, P['hand' + nm]);
    mapVerts(hand, move(0, -54, 0));
    mapVerts(thumb, move(0, -54, 0));
    for (const p of [arm, hand, thumb]) {
      mapVerts(p, seq(rotZ(sd * 0.16, 0, 0), move(sd * xs, shoulderY, 0)));
      out.push(p);
    }
  }

  /* ----- legs + feet ----- */
  const legRx = pchip([[6, 3.0], [8, 3.2], [14, 3.3], [24, 4.3], [33, 5.6], [40, 5.4], [47, 5.2], [52, 5.8],
    [64, 7.0], [80, 8.6], [90, 9.2], [96, 8.2], [102, 6.0]]);
  const legRz = pchip([[6, 3.0], [8, 3.3], [14, 3.7], [24, 4.8], [33, 6.1], [40, 5.8], [47, 5.5], [52, 6.1],
    [64, 7.3], [80, 8.9], [90, 9.8], [96, 8.6], [102, 6.4]]);
  const legCz = pchip([[6, 0.6], [14, 0.2], [33, -0.4], [47, 0.2], [64, 0.6], [90, 0.2], [102, 0]]);
  const thighAmt = 0.22 * a.thighs + 0.26 * adip + 0.10 * m;
  const calfAmt = 0.25 * a.calves + 0.16 * adip + 0.12 * m;
  const legF = (y) => Math.max(0.6,
    (1 + S(0.07, 0) * smoothstep(50, 75, y)) * (1 - S(0.04, 0) * gauss(y, 32, 10)) *
    (1 + thighAmt * smoothstep(50, 68, y) + calfAmt * gauss(y, 32, 9) + 0.06 * adip * (1 - smoothstep(8, 22, y))));
  const legYs = []; for (let y = 6; y <= 102.001; y += 2) legYs.push(y);

  const kf = S(0.92, 1.0) * (1 + 0.16 * a.feet);
  const fW = pchip([[0, 2.6], [0.15, 3.3], [0.4, 3.4], [0.7, 4.4], [0.9, 3.6], [1, 1.4]]);
  const fTop = pchip([[0, 6.8], [0.2, 8.6], [0.45, 6.4], [0.7, 3.8], [0.92, 2.6], [1, 1.8]]);
  const fBot = pchip([[0, 0.4], [0.3, 1.3], [0.55, 1.2], [0.75, 0.3], [1, 0.3]]);
  const footTs = []; for (let i = 0; i <= 22; i++) footTs.push(i / 22);
  const hipX = 0.55 * dims(96).w;
  const pivotY = wp(98);

  for (const [nm, sd] of sides) {
    const leg = loft({
      ts: legYs, radial: 40, capStart: true, part: P['leg' + nm],
      ring: (y, th) => {
        const f = legF(y);
        return [legRx(y) * f * Math.cos(th), y, legCz(y) + legRz(y) * f * Math.sin(th)];
      },
    });
    const foot = loft({
      ts: footTs, radial: 24, capStart: true, capEnd: true, part: P['foot' + nm],
      ring: (t, th) => {
        const w = fW(t) * kf * (1 + 0.05 * adip), top = fTop(t) * kf, bot = fBot(t);
        const yc = (top + bot) / 2, ry = (top - bot) / 2;
        return [w * Math.cos(th), yc + ry * Math.sin(th), -6 * kf + 26 * kf * t];
      },
    });
    mapVerts(foot, rotY(sd * 0.14, 0, 0));
    for (const p of [leg, foot]) {
      mapVerts(p, (x, y, z) => [x, wp(y), z]);
      mapVerts(p, seq(rotZ(sd * 0.045, 0, pivotY), move(sd * hipX, 0, 0)));
      out.push(p);
    }
  }

  /* ----- merge, normalise to the requested height, centre on the floor ----- */
  let minY = Infinity, maxY = -Infinity, nV = 0, nI = 0;
  for (const p of out) {
    nV += p.pos.length / 3; nI += p.idx.length;
    for (let i = 1; i < p.pos.length; i += 3) { if (p.pos[i] < minY) minY = p.pos[i]; if (p.pos[i] > maxY) maxY = p.pos[i]; }
  }
  const k = (H / 100) / (maxY - minY);
  const pos = new Float32Array(nV * 3), part = new Float32Array(nV), idx = new Uint32Array(nI);
  const loftId = new Float32Array(nV).fill(-1), ring = new Float32Array(nV).fill(-1), col = new Float32Array(nV).fill(-1);
  const lofts = [];
  let vo = 0, io = 0;
  for (const p of out) {
    const base = vo;
    const id = lofts.length;
    lofts.push({ id, base, rows: p.rows, radial: p.radial, flipped: !!p.flipped });
    for (let k = 0; k < p.nRing; k++) { loftId[base + k] = id; ring[base + k] = Math.floor(k / p.radial); col[base + k] = k % p.radial; }
    for (let i = 0; i < p.pos.length; i += 3) {
      pos[vo * 3] = p.pos[i] * k; pos[vo * 3 + 1] = (p.pos[i + 1] - minY) * k; pos[vo * 3 + 2] = p.pos[i + 2] * k;
      part[vo] = p.part; vo++;
    }
    for (let i = 0; i < p.idx.length; i++) idx[io++] = p.idx[i] + base;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('part', new THREE.BufferAttribute(part, 1));
  geometry.setAttribute('loftId', new THREE.BufferAttribute(loftId, 1));
  geometry.setAttribute('ring', new THREE.BufferAttribute(ring, 1));
  geometry.setAttribute('col', new THREE.BufferAttribute(col, 1));
  geometry.userData.lofts = lofts;
  geometry.setIndex(new THREE.BufferAttribute(idx, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, heightM: H / 100 };
}
