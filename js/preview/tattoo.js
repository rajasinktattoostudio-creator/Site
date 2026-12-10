/* ============================================================
   Tattoo placement
   ------------------------------------------------------------
   - ZONES: the body areas a visitor can choose.
   - TattooManager: projects a flat design onto the mannequin
     ("decal"), keeps it in place when the body shape changes,
     and lets it be moved / resized / rotated.

   Left / right are the visitor's OWN left / right (the
   mannequin faces +Z, so its left side is on +X).
   ============================================================ */
import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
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

/* ---------- design loading: any PNG / SVG becomes an ink mask ---------- */
export async function loadMask(src, maxSide = 1024) {
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i); i.onerror = () => rej(new Error('Could not load ' + src));
    i.src = src;
  });
  const nw = img.naturalWidth || 512, nh = img.naturalHeight || 512;
  const k = maxSide / Math.max(nw, nh);
  const w = Math.max(2, Math.round(nw * k)), h = Math.max(2, Math.round(nh * k));
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h), px = data.data;
  let hasAlpha = false;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 250) { hasAlpha = true; break; }
  for (let i = 0; i < px.length; i += 4) {
    if (!hasAlpha) {            // opaque picture: dark = ink, light = skin
      const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      px[i + 3] = Math.max(0, Math.min(255, ((235 - lum) / 200) * 255));
    }
    px[i] = px[i + 1] = px[i + 2] = 0;
  }
  ctx.putImageData(data, 0, 0);
  return { canvas, aspect: w / h };
}

function inkTexture(mask, color, maxAniso) {
  const c = document.createElement('canvas'); c.width = mask.width; c.height = mask.height;
  const x = c.getContext('2d');
  x.drawImage(mask, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

/* ============================================================ */
export class TattooManager {
  constructor({ scene, bodyMesh, maxAniso = 4 }) {
    this.body = bodyMesh;
    this.maxAniso = maxAniso;
    this.inkColor = '#1c1c24';
    this.placement = null;          // { zone, point, normal, rel, relPoint }
    this.sizeCm = 12;
    this.rotDeg = 0;
    this.mask = null; this.aspect = 1; this.texture = null;
    this.subs = new Map();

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
    this.dirty = false;
    this._raycaster = new THREE.Raycaster();
  }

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
    if (this.dirty) { this.dirty = false; this._build(); }
    if (this.hlTime > 0) {
      this.hlTime = Math.max(0, this.hlTime - dt);
      const k = Math.min(1, this.hlTime / 0.7);
      this.hlMat.opacity = 0.42 * k * k * (3 - 2 * k);
      if (this.hlTime === 0) this.hl.visible = false;
    }
  }

  /* ---- design ---- */
  async setDesign(src) {
    const { canvas, aspect } = await loadMask(src);
    this.mask = canvas; this.aspect = aspect;
    this._makeTexture();
    this._build();
  }
  _makeTexture() {
    if (!this.mask) return;
    if (this.texture) this.texture.dispose();
    this.texture = inkTexture(this.mask, this.inkColor, this.maxAniso);
    this.mat.map = this.texture; this.mat.needsUpdate = true;
  }

  /* ---- placement ---- */
  placeAt({ point, normal, zone }) {
    this.placement = { zone, point: point.clone(), normal: normal.clone() };
    this._storeRel(); this.dirty = true;
  }
  moveTo(info) { if (info) this.placeAt(info); }
  _storeRel() {
    const p = this.placement;
    p.relPoint = p.point.clone().divideScalar(this.heightM);
  }
  _reproject() {
    const p = this.placement;
    const pt = p.relPoint.clone().multiplyScalar(this.heightM), n = p.normal.clone();
    this._raycaster.set(pt.clone().addScaledVector(n, 0.4), n.clone().negate());
    this._raycaster.far = 0.9;
    const hit = this._raycaster.intersectObject(this._sub(p.zone), false)[0];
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

  _build() {
    if (!this.placed) { this.decal.visible = false; return; }
    const p = this.placement, n = p.normal.clone().normalize();
    const size = this.sizeCm / 100;
    const w = this.aspect >= 1 ? size : size * this.aspect, h = this.aspect >= 1 ? size / this.aspect : size;
    const depth = Math.max(0.07, size * 0.45);

    // projector axes: z = outward normal, y ~ world up (or forward on horizontal surfaces)
    const up = Math.abs(n.y) > 0.9 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    let x = new THREE.Vector3().crossVectors(up, n).normalize();
    let y = new THREE.Vector3().crossVectors(n, x).normalize();
    const a = THREE.MathUtils.degToRad(this.rotDeg), ca = Math.cos(a), sa = Math.sin(a);
    const x2 = x.clone().multiplyScalar(ca).addScaledVector(y, sa);
    const y2 = y.clone().multiplyScalar(ca).addScaledVector(x, -sa);
    const euler = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x2, y2, n));

    const dg = new DecalGeometry(this._sub(p.zone), p.point, euler, new THREE.Vector3(w, h, depth));
    // keep only the triangles that face the projector (no ink bleeding through to the far side)
    const P = dg.attributes.position.array, N = dg.attributes.normal.array, U = dg.attributes.uv.array;
    const keepP = [], keepN = [], keepU = [];
    for (let i = 0; i < P.length / 9; i++) {
      let d = 0;
      for (let v = 0; v < 3; v++) { const o = i * 9 + v * 3; d += N[o] * n.x + N[o + 1] * n.y + N[o + 2] * n.z; }
      if (d / 3 < 0.12) continue;
      for (let k = 0; k < 9; k++) { keepP.push(P[i * 9 + k]); keepN.push(N[i * 9 + k]); }
      for (let k = 0; k < 6; k++) keepU.push(U[i * 6 + k]);
    }
    dg.dispose();
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(keepP, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(keepN, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(keepU, 2));
    this.decal.geometry.dispose(); this.decal.geometry = out;
    this.decal.visible = keepP.length > 0;
  }
}
