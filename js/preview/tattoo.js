/* ============================================================
   Tattoo placement
   ------------------------------------------------------------
   - ZONES: the body areas a visitor can choose.
   - TattooManager: wraps a flat design around the mannequin's
     surface (unrolling the limb / torso like a sleeve of paper, so
     it does not stretch on curves), keeps it in place when the body
     shape changes, and lets it be moved, resized, rotated, recoloured
     and made thinner or thicker.

   Left / right are the visitor's OWN left / right (the
   mannequin faces +Z, so its left side is on +X).
   ============================================================ */
import * as THREE from 'three';
import { PART_NAMES } from './mannequin.js';

const pid = (name) => PART_NAMES.indexOf(name);

/* t = height inside the body part (0 = bottom, 1 = top).
   dir = which way the tattoo faces. focus = camera distance in metres. */
const pair = (id, label, group, partBase, t, dirX, dirY, dirZ, focus) =>
  ['L', 'R'].map((s) => {
    const sx = s === 'L' ? 1 : -1;
    return { id: id + s, label: (s === 'L' ? 'Left ' : 'Right ') + label, side: s, group,
      parts: [partBase + s], t, dir: [dirX * sx, dirY, dirZ], focus };
  });

export const ZONES = [
  { id: 'chest',     label: 'Chest',      group: 'Torso & neck', parts: ['torso'], t: [0.57, 0.95], dir: [0, 0, 1],  focus: 1.25 },
  { id: 'stomach',   label: 'Stomach',    group: 'Torso & neck', parts: ['torso'], t: [0.0, 0.57],  dir: [0, 0, 1],  focus: 1.25 },
  { id: 'upperBack', label: 'Upper back', group: 'Torso & neck', parts: ['torso'], t: [0.45, 0.95], dir: [0, 0, -1], focus: 1.25 },
  { id: 'lowerBack', label: 'Lower back', group: 'Torso & neck', parts: ['torso'], t: [0.0, 0.45],  dir: [0, 0, -1], focus: 1.25 },
  { id: 'neck',      label: 'Neck',       group: 'Torso & neck', parts: ['neck'],  t: [0.3, 0.8],   dir: [0, 0, 1],  focus: 0.75 },
  ...pair('upperArm', 'upper arm', 'Arms', 'arm',  [0.42, 1.0], 0.55, 0, 0.83, 0.95),
  ...pair('forearm',  'forearm',   'Arms', 'arm',  [0.0, 0.42], 0.55, 0, 0.83, 0.85),
  ...pair('hand',     'hand',      'Arms', 'hand', [0.0, 1.0],  1.0,  0, 0.2,  0.6),
  ...pair('thigh',    'thigh',     'Legs', 'leg',  [0.43, 1.0], 0.35, 0, 0.94, 1.15),
  ...pair('calf',     'calf',      'Legs', 'leg',  [0.0, 0.43], 0.3,  0, 0.95, 1.0),
  ...pair('foot',     'foot',      'Legs', 'foot', [0.0, 1.0],  0.0,  1, 0.35, 0.65),
];
const ZONE = Object.fromEntries(ZONES.map((z) => [z.id, z]));
export const zoneLabel = (id) => (ZONE[id] ? ZONE[id].label : '');
ZONES.forEach((z) => { z.partIds = z.parts.map(pid); z.dirV = new THREE.Vector3(...z.dir).normalize(); });

/* ---------- design loading: any PNG / SVG / photo becomes an ink mask ---------- */
export async function loadMask(src, maxSide = 1024) {
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i); i.onerror = () => rej(new Error('Could not load ' + src));
    i.src = src;
  });
  const nw = img.naturalWidth || 512, nh = img.naturalHeight || 512;
  const k = maxSide / Math.max(nw, nh);
  const w = Math.max(8, Math.round(nw * k)), h = Math.max(8, Math.round(nh * k));
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const alpha = new Uint8ClampedArray(w * h);
  let hasAlpha = false;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 250) { hasAlpha = true; break; }
  if (hasAlpha) {
    for (let i = 0; i < w * h; i++) alpha[i] = px[i * 4 + 3];
  } else {
    // picture with a background: treat whatever matches the border colour as "no ink"
    let br = 0, bg = 0, bb = 0, n = 0;
    const add = (x, y) => { const o = (y * w + x) * 4; br += px[o]; bg += px[o + 1]; bb += px[o + 2]; n++; };
    for (let x = 0; x < w; x++) { add(x, 0); add(x, h - 1); }
    for (let y = 1; y < h - 1; y++) { add(0, y); add(w - 1, y); }
    br /= n; bg /= n; bb /= n;
    for (let i = 0; i < w * h; i++) {
      const d = Math.hypot(px[i * 4] - br, px[i * 4 + 1] - bg, px[i * 4 + 2] - bb);
      const t = Math.max(0, Math.min(1, (d - 30) / 85));
      alpha[i] = t * t * (3 - 2 * t) * 255;
    }
  }
  for (let x = 0; x < w; x++) { alpha[x] = 0; alpha[(h - 1) * w + x] = 0; }   // transparent frame: no smearing at the edge
  for (let y = 0; y < h; y++) { alpha[y * w] = 0; alpha[y * w + w - 1] = 0; }
  return { alpha, w, h, aspect: w / h };
}

/* ---------- signed distance field (for thinner / thicker lines) ---------- */
function edt(src, w, h, sourceValue) {
  const INF = 1e12, f = new Float32Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = (src[i] >= 128) === sourceValue ? 0 : INF;
  const n = Math.max(w, h), v = new Int32Array(n), z = new Float32Array(n + 1), d1 = new Float32Array(n), col = new Float32Array(n);
  const pass = (get, set, len) => {
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s;
      for (;;) {
        const p = v[k];
        s = ((get(q) + q * q) - (get(p) + p * p)) / (2 * q - 2 * p);
        if (s <= z[k]) k--; else break;
      }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; set(q, (q - v[k]) * (q - v[k]) + get(v[k])); }
  };
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) col[y] = f[y * w + x];
    pass(q => col[q], (q, val) => { d1[q] = val; }, h);
    for (let y = 0; y < h; y++) f[y * w + x] = d1[y];
  }
  const row = new Float32Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) row[x] = f[y * w + x];
    pass(q => row[q], (q, val) => { d1[q] = val; }, w);
    for (let x = 0; x < w; x++) f[y * w + x] = d1[x];
  }
  return f;
}
export function signedDistance(alpha, w, h) {
  const dOut = edt(alpha, w, h, true), dIn = edt(alpha, w, h, false), sdf = new Float32Array(w * h);
  for (let i = 0; i < sdf.length; i++) sdf[i] = alpha[i] >= 128 ? -(Math.sqrt(dIn[i]) - 0.5) : Math.sqrt(dOut[i]) - 0.5;
  return sdf;
}

const hexToRgb = (hex) => { const n = parseInt(hex.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/* ============================================================ */
export class TattooManager {
  constructor({ scene, bodyMesh, maxAniso = 4 }) {
    this.body = bodyMesh;
    this.maxAniso = maxAniso;
    this.inkHex = '#1c1c24';
    this.skinHex = '#d29c70';
    this.intensity = 1;
    this.offsetPx = 0;
    this.placement = null;          // { zone, point, normal, relPoint }
    this.sizeCm = 12;
    this.rotDeg = 0;
    this.design = null;             // { alpha, w, h, aspect, sdf }
    this.texture = null;
    this.subs = new Map();
    this.dirty = false; this.texDirty = false;

    this.mat = new THREE.MeshStandardMaterial({
      transparent: true, depthWrite: false, roughness: 0.55, metalness: 0, envMapIntensity: 0.5,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.decal = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.decal.renderOrder = 1; this.decal.visible = false;
    scene.add(this.decal);

    this.hlMat = new THREE.MeshBasicMaterial({
      color: 0xd2b87f, transparent: true, opacity: 0, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.hl = new THREE.Mesh(new THREE.BufferGeometry(), this.hlMat);
    this.hl.renderOrder = 2; this.hl.visible = false;
    scene.add(this.hl);
    this.hlTime = 0;
    this._raycaster = new THREE.Raycaster();
  }

  get mask() { return this.design; }
  get aspect() { return this.design ? this.design.aspect : 1; }
  get placed() { return !!(this.placement && this.texture); }
  get radius() { return (this.sizeCm / 100) / 2; }

  /* ---- body bookkeeping ---- */
  setBody(geometry, heightM) {
    this.geo = geometry; this.heightM = heightM; this.subs.clear();
    const part = geometry.attributes.part.array, pos = geometry.attributes.position.array;
    this.range = PART_NAMES.map(() => [Infinity, -Infinity]);
    for (let i = 0; i < part.length; i++) {
      const r = this.range[part[i]], y = pos[i * 3 + 1];
      if (y < r[0]) r[0] = y; if (y > r[1]) r[1] = y;
    }
    if (this.placement) this._reproject();
  }
  _t(partId, y) { const r = this.range[partId]; return (y - r[0]) / Math.max(1e-6, r[1] - r[0]); }

  /** Which zone is this surface hit in? */
  zoneAt(hit) {
    const g = this.geo, a = hit.face.a;
    const partId = g.attributes.part.getX(a), name = PART_NAMES[partId];
    const t = this._t(partId, hit.point.y);
    const nz = this._normalAt(hit).z;
    const side = name.endsWith('L') ? 'L' : name.endsWith('R') ? 'R' : '';
    if (name === 'torso') return nz >= 0 ? (t >= 0.57 ? 'chest' : 'stomach') : (t >= 0.45 ? 'upperBack' : 'lowerBack');
    if (name === 'neck') return 'neck';
    if (name.startsWith('arm')) return (t >= 0.42 ? 'upperArm' : 'forearm') + side;
    if (name.startsWith('hand')) return 'hand' + side;
    if (name.startsWith('leg')) return (t >= 0.43 ? 'thigh' : 'calf') + side;
    if (name.startsWith('foot')) return 'foot' + side;
    return null;                    // head: not available yet
  }

  _normalAt(hit) {
    const n = this.geo.attributes.normal, f = hit.face, v = new THREE.Vector3();
    v.set(n.getX(f.a) + n.getX(f.b) + n.getX(f.c), n.getY(f.a) + n.getY(f.b) + n.getY(f.c), n.getZ(f.a) + n.getZ(f.b) + n.getZ(f.c));
    return v.normalize();
  }
  /** Turn a raycast hit into { point, normal, zone } (or null for unsupported areas). */
  hitInfo(hit) {
    const zone = this.zoneAt(hit);
    if (!zone) return null;
    return { point: hit.point.clone(), normal: this._normalAt(hit), zone };
  }

  /* ---- sub-meshes (only the triangles of the parts a zone belongs to) ---- */
  _sub(zoneId) {
    if (this.subs.has(zoneId)) return this.subs.get(zoneId);
    const z = ZONE[zoneId], g = this.geo, idx = g.index.array, part = g.attributes.part.array, keep = [];
    for (let i = 0; i < idx.length; i += 3) if (z.partIds.includes(part[idx[i]])) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', g.attributes.position); sg.setAttribute('normal', g.attributes.normal);
    sg.setIndex(keep);
    const m = new THREE.Mesh(sg); m.updateMatrixWorld(true);
    this.subs.set(zoneId, m);
    return m;
  }
  _castDown(point, normal, zoneId, reach = 0.9) {
    this._raycaster.set(point.clone().addScaledVector(normal, 0.4), normal.clone().negate());
    this._raycaster.far = reach;
    return this._raycaster.intersectObject(this._sub(zoneId), false)[0] || null;
  }

  /** Where is the middle of a zone's surface? */
  anchor(zoneId) {
    const z = ZONE[zoneId], g = this.geo, pos = g.attributes.position.array, part = g.attributes.part.array;
    const c = new THREE.Vector3(); let n = 0;
    for (let i = 0; i < part.length; i++) {
      if (!z.partIds.includes(part[i])) continue;
      const t = this._t(part[i], pos[i * 3 + 1]);
      if (t < z.t[0] || t > z.t[1]) continue;
      c.x += pos[i * 3]; c.y += pos[i * 3 + 1]; c.z += pos[i * 3 + 2]; n++;
    }
    if (!n) return null;
    c.divideScalar(n);
    const d = z.dirV;
    this._raycaster.set(c.clone().addScaledVector(d, 1.5), d.clone().negate());
    this._raycaster.far = 3;
    const hit = this._raycaster.intersectObject(this._sub(zoneId), false)[0];
    if (!hit) return null;
    return { point: hit.point.clone(), normal: this._normalAt(hit), zone: zoneId, focus: z.focus };
  }

  /* ---- highlight a zone for a moment ---- */
  highlight(zoneId) {
    const z = ZONE[zoneId], g = this.geo, idx = g.index.array, part = g.attributes.part.array,
      pos = g.attributes.position.array, nor = g.attributes.normal.array, keep = [];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      if (!z.partIds.includes(part[a])) continue;
      const t = this._t(part[a], (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3);
      if (t < z.t[0] || t > z.t[1]) continue;
      const nx = nor[a * 3] + nor[b * 3] + nor[c * 3], ny = nor[a * 3 + 1] + nor[b * 3 + 1] + nor[c * 3 + 1], nzz = nor[a * 3 + 2] + nor[b * 3 + 2] + nor[c * 3 + 2];
      const l = Math.hypot(nx, ny, nzz) || 1;
      if ((nx * z.dir[0] + ny * z.dir[1] + nzz * z.dir[2]) / l / Math.hypot(...z.dir) < 0.15) continue;
      keep.push(a, b, c);
    }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', g.attributes.position); hg.setIndex(keep);
    this.hl.geometry.dispose(); this.hl.geometry = hg;
    this.hl.visible = true; this.hlTime = 1.8;
  }
  update(dt) {
    if (this.texDirty) { this.texDirty = false; this._paintTexture(); }
    if (this.dirty) { this.dirty = false; this._build(); }
    if (this.hlTime > 0) {
      this.hlTime = Math.max(0, this.hlTime - dt);
      const k = Math.min(1, this.hlTime / 0.7);
      this.hlMat.opacity = 0.42 * k * k * (3 - 2 * k);
      if (this.hlTime === 0) this.hl.visible = false;
    }
  }

  /* ---- design + look ---- */
  async setDesign(src) {
    const d = await loadMask(src);
    this.design = { ...d, sdf: null };
    this._makeCanvasTexture();
    this._paintTexture();
    this.dirty = true;
  }
  _makeCanvasTexture() {
    const d = this.design;
    this._tc = document.createElement('canvas'); this._tc.width = d.w; this._tc.height = d.h;
    this._tx = this._tc.getContext('2d', { willReadFrequently: true });
    this._img = this._tx.createImageData(d.w, d.h);
    if (this.texture) this.texture.dispose();
    this.texture = new THREE.CanvasTexture(this._tc);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = this.maxAniso;
    this.mat.map = this.texture; this.mat.needsUpdate = true;
  }
  /** Ink colour as it really looks: a little of the skin tone shows through it. */
  _displayColor() {
    const ink = hexToRgb(this.inkHex), skin = hexToRgb(this.skinHex);
    const lum = (0.2126 * skin[0] + 0.7152 * skin[1] + 0.0722 * skin[2]) / 255;
    const k = 0.10 + 0.20 * (1 - lum);
    return ink.map((c, i) => Math.round(c * (1 - k) + skin[i] * k));
  }
  _paintTexture() {
    const d = this.design; if (!d || !this._img) return;
    const px = this._img.data, [r, g, b] = this._displayColor(), n = d.w * d.h;
    if (this.offsetPx === 0) {
      for (let i = 0; i < n; i++) { const o = i * 4; px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = d.alpha[i]; }
    } else {
      if (!d.sdf) d.sdf = signedDistance(d.alpha, d.w, d.h);
      const o8 = this.offsetPx, sdf = d.sdf;
      for (let i = 0; i < n; i++) {
        const o = i * 4, a = 0.5 + (o8 - sdf[i]);
        px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = a <= 0 ? 0 : a >= 1 ? 255 : a * 255;
      }
      for (let x = 0; x < d.w; x++) { px[x * 4 + 3] = 0; px[((d.h - 1) * d.w + x) * 4 + 3] = 0; }
      for (let y = 0; y < d.h; y++) { px[y * d.w * 4 + 3] = 0; px[(y * d.w + d.w - 1) * 4 + 3] = 0; }
    }
    this._tx.putImageData(this._img, 0, 0);
    this.texture.needsUpdate = true;
    this.mat.opacity = this.intensity;
  }
  setInk(hex) { this.inkHex = hex; this.texDirty = true; }
  setSkin(hex) { this.skinHex = hex; this.texDirty = true; }
  setIntensity(v) { this.intensity = v; this.mat.opacity = v; }
  /** -100 (thinner) .. +100 (thicker) */
  setThickness(v) { this.offsetPx = v < 0 ? (v / 100) * 3 : (v / 100) * 8; this.texDirty = true; }

  /* ---- placement ---- */
  placeAt({ point, normal, zone }) {
    this.placement = { zone, point: point.clone(), normal: normal.clone() };
    this._storeRel(); this.dirty = true;
  }
  moveTo(info) { if (info) this.placeAt(info); }
  _storeRel() { const p = this.placement; p.relPoint = p.point.clone().divideScalar(this.heightM); }
  _reproject() {
    const p = this.placement;
    const pt = p.relPoint.clone().multiplyScalar(this.heightM);
    const hit = this._castDown(pt, p.normal.clone(), p.zone);
    if (hit) { p.point.copy(hit.point); p.normal.copy(this._normalAt(hit)); }
    else {
      const a = this.anchor(p.zone);
      if (a) { p.point.copy(a.point); p.normal.copy(a.normal); }
    }
    this._storeRel(); this.dirty = true;
  }
  setSize(cm) { this.sizeCm = cm; this.dirty = true; }
  setRotation(deg) { this.rotDeg = deg; this.dirty = true; }
  clear() { this.placement = null; this.dirty = false; this.decal.visible = false; }

  /**
   * Wrap the design around the surface. The body is made of "lofts" (a grid of rings x columns),
   * so we measure real distances along that grid: like unrolling a sleeve, the design keeps its
   * proportions on arms, legs and torso instead of stretching at the sides.
   */
  _build() {
    if (!this.placed) { this.decal.visible = false; return; }
    const p = this.placement, g = this.geo, n = p.normal.clone().normalize();
    const hit = this._castDown(p.point, n, p.zone);
    if (!hit) { this.decal.visible = false; return; }
    const A = g.attributes, pos = A.position.array, nor = A.normal.array;
    const loftId = A.loftId.getX(hit.face.a);
    if (loftId < 0) { this.decal.visible = false; return; }
    const L = g.userData.lofts[loftId], C = L.radial, R = L.rows, base = L.base;
    const vi = (i, j) => base + i * C + (((j % C) + C) % C);
    const dist = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);

    // reference vertex + exact position of the hit inside its triangle
    const tri = [hit.face.a, hit.face.b, hit.face.c];
    const bw = new THREE.Vector3(), V3 = (i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    THREE.Triangle.getBarycoord(hit.point, V3(tri[0]), V3(tri[1]), V3(tri[2]), bw);
    const wts = [bw.x, bw.y, bw.z];
    const near = tri[wts[0] >= wts[1] && wts[0] >= wts[2] ? 0 : wts[1] >= wts[2] ? 1 : 2];
    const i0 = A.ring.getX(near), j0 = A.col.getX(near);

    // distance along the surface: down the column (v) and around each ring (u)
    const vRow = new Float32Array(R), U = new Float32Array(R * C), per = new Float32Array(R), f = new Float32Array(C);
    for (let i = i0 + 1; i < R; i++) vRow[i] = vRow[i - 1] + dist(vi(i - 1, j0), vi(i, j0));
    for (let i = i0 - 1; i >= 0; i--) vRow[i] = vRow[i + 1] - dist(vi(i, j0), vi(i + 1, j0));
    for (let i = 0; i < R; i++) {
      f[0] = 0;
      for (let k = 1; k < C; k++) f[k] = f[k - 1] + dist(vi(i, j0 + k - 1), vi(i, j0 + k));
      const pr = f[C - 1] + dist(vi(i, j0 + C - 1), vi(i, j0)); per[i] = pr;
      for (let k = 0; k < C; k++) U[i * C + ((j0 + k) % C)] = f[k] <= pr / 2 ? f[k] : f[k] - pr;
    }
    let uh = 0, vh = 0;
    for (let k = 0; k < 3; k++) { const v = tri[k]; uh += wts[k] * U[A.ring.getX(v) * C + A.col.getX(v)]; vh += wts[k] * vRow[A.ring.getX(v)]; }

    // keep the design the right way up and not mirrored, as seen from outside
    const up = Math.abs(n.y) > 0.9 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(up, n).normalize();
    const d3 = (a, b) => new THREE.Vector3(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
    const sU = d3(vi(i0, j0 + 1), vi(i0, j0 - 1)).dot(right) >= 0 ? 1 : -1;
    const sV = d3(vi(Math.min(R - 1, i0 + 1), j0), vi(Math.max(0, i0 - 1), j0)).dot(up) >= 0 ? 1 : -1;

    const size = this.sizeCm / 100, asp = this.aspect;
    const w = asp >= 1 ? size : size * asp, h = asp >= 1 ? size / asp : size;
    const a = THREE.MathUtils.degToRad(this.rotDeg), ca = Math.cos(a), sa = Math.sin(a);
    const XR = new Float32Array(R * C), YR = new Float32Array(R * C);
    for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
      const x = sU * (U[i * C + j] - uh), y = sV * (vRow[i] - vh);
      XR[i * C + j] = x * ca + y * sa; YR[i * C + j] = y * ca - x * sa;
    }

    const hw = w / 2 + 0.003, hh = h / 2 + 0.003, rmax = Math.hypot(w, h) / 2 + 0.03, OFF = 0.0004;
    const P = [], N = [], UV = [];
    const emit = (i, j) => {
      const v = base + i * C + j, k = i * C + j;
      P.push(pos[v * 3] + nor[v * 3] * OFF, pos[v * 3 + 1] + nor[v * 3 + 1] * OFF, pos[v * 3 + 2] + nor[v * 3 + 2] * OFF);
      N.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
      UV.push(0.5 + XR[k] / w, 0.5 + YR[k] / h);
    };
    const tryTri = (i1, j1, i2, j2, i3, j3) => {
      const k1 = i1 * C + j1, k2 = i2 * C + j2, k3 = i3 * C + j3;
      const x1 = XR[k1], x2 = XR[k2], x3 = XR[k3], y1 = YR[k1], y2 = YR[k2], y3 = YR[k3];
      if ((x1 > hw && x2 > hw && x3 > hw) || (x1 < -hw && x2 < -hw && x3 < -hw) ||
          (y1 > hh && y2 > hh && y3 > hh) || (y1 < -hh && y2 < -hh && y3 < -hh)) return;
      const lim = per[i1] * 0.46;                       // never wrap past the far side of the limb
      if (Math.abs(U[k1]) > lim || Math.abs(U[k2]) > lim || Math.abs(U[k3]) > lim) return;
      if (Math.abs(U[k1] - U[k2]) > per[i1] * 0.3 || Math.abs(U[k1] - U[k3]) > per[i1] * 0.3) return;
      if (L.flipped) { emit(i1, j1); emit(i3, j3); emit(i2, j2); }   // keep the faces pointing outwards
      else { emit(i1, j1); emit(i2, j2); emit(i3, j3); }
    };
    for (let i = 0; i < R - 1; i++) {
      if (Math.abs(vRow[i] - vh) > rmax && Math.abs(vRow[i + 1] - vh) > rmax) continue;
      for (let j = 0; j < C; j++) {
        const j2 = (j + 1) % C;
        tryTri(i, j, i + 1, j, i, j2);
        tryTri(i, j2, i + 1, j, i + 1, j2);
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    this.decal.geometry.dispose(); this.decal.geometry = out;
    this.decal.visible = P.length > 0;
  }
}
