import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildMannequin } from './mannequin.js';
import { TattooManager, ZONES, zoneLabel } from './tattoo.js';
import { DESIGNS } from './designs.js';
import { setupBooking } from './booking.js';

/* ============================================================
   Data
   ============================================================ */
const TONES = [
  { name: 'Very light',   hex: '#FBE4D6' },
  { name: 'Light',        hex: '#F4D3BF' },
  { name: 'Fair',         hex: '#ECC4A4' },
  { name: 'Light medium', hex: '#E2AF87' },
  { name: 'Medium',       hex: '#D29C70' },
  { name: 'Medium tan',   hex: '#BF8559' },
  { name: 'Tan',          hex: '#A96E47' },
  { name: 'Brown',        hex: '#8F5A3A' },
  { name: 'Deep brown',   hex: '#764830' },
  { name: 'Dark brown',   hex: '#5F3A28' },
  { name: 'Very deep',    hex: '#4A2D1F' },
  { name: 'Deepest',      hex: '#38231A' },
];
const UNDERTONES = {
  cool:    { label: 'Cool',    dh: -0.012, ds: -0.02 },
  neutral: { label: 'Neutral', dh: 0,      ds: 0 },
  warm:    { label: 'Warm',    dh: 0.012,  ds: 0.04 },
  olive:   { label: 'Olive',   dh: 0.035,  ds: -0.06 },
};
const PRESETS = [
  { id: 'skinny',   label: 'Skinny',    bmi: 17.0, muscle: 0 },
  { id: 'slim',     label: 'Slim',      bmi: 19.8, muscle: 0.1 },
  { id: 'average',  label: 'Average',   bmi: 23.0, muscle: 0.15 },
  { id: 'athletic', label: 'Athletic',  bmi: 23.8, muscle: 0.65, adj: { shoulders: 0.25, waist: -0.2, belly: -0.4, thighs: 0.15, glutes: 0.15 } },
  { id: 'muscular', label: 'Muscular',  bmi: 27.0, muscle: 1.0,  adj: { shoulders: 0.4, waist: -0.1, belly: -0.3, arms: 0.25, thighs: 0.2, calves: 0.2 } },
  { id: 'curvy',    label: 'Curvy',     bmi: 25.0, muscle: 0.1,  adj: { chest: 0.35, waist: -0.35, hips: 0.55, glutes: 0.55, thighs: 0.3 } },
  { id: 'chubby',   label: 'Chubby',    bmi: 29.0, muscle: 0.05, adj: { belly: 0.25, arms: 0.1 } },
  { id: 'plus',     label: 'Plus-size', bmi: 36.0, muscle: 0.05 },
];
const ADJ_GROUPS = [
  { title: 'Upper body', items: [
    ['head', 'Head size'], ['neck', 'Neck'], ['shoulders', 'Shoulder width'], ['chest', 'Chest / bust size'],
    ['arms', 'Upper arms'], ['forearms', 'Forearms'], ['hands', 'Hands'] ] },
  { title: 'Torso & hips', items: [
    ['waist', 'Waist'], ['belly', 'Belly'], ['hips', 'Hips'], ['glutes', 'Glutes'], ['torsoLen', 'Torso length'] ] },
  { title: 'Legs', items: [
    ['thighs', 'Thighs'], ['calves', 'Calves'], ['legLen', 'Leg length'], ['feet', 'Feet size'] ] },
];
const DEFAULT_BODY = { female: { height: 165, weight: 60 }, male: { height: 178, weight: 75 } };
const INKS = [['Black', '#1c1c24'], ['Grey', '#4a4d57'], ['Blue', '#1f3f86'], ['Red', '#9a1f24'], ['Green', '#1f6b46'], ['Purple', '#5b2f8f'], ['Gold', '#b58a2a'], ['White', '#f4f1ea']];
const ADJ_KEYS = ADJ_GROUPS.flatMap(g => g.items.map(i => i[0]));

const freshState = (sex = 'female') => ({
  sex,
  height: DEFAULT_BODY[sex].height,
  weight: DEFAULT_BODY[sex].weight,
  muscle: 0.15,
  adj: Object.fromEntries(ADJ_KEYS.map(k => [k, 0])),
  skin: { tone: 3, undertone: 'neutral', light: 0, custom: null },
  preset: null,
});
let state = freshState();
const touched = { height: false, weight: false };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ============================================================
   Scene
   ============================================================ */
const stage = document.getElementById('stage');
const canvas = document.getElementById('view');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (e) {
  document.getElementById('fallback').hidden = false;
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);

const key = new THREE.DirectionalLight(0xfff0e0, 2.2);
key.position.set(2.2, 3.6, 3.2);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2.6, bottom: -0.4, near: 0.5, far: 12 });
key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
scene.add(key);
const rim = new THREE.DirectionalLight(0xffd9a8, 1.0);
rim.position.set(-2.5, 2.4, -3);
scene.add(rim);
scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2118, 0.45));

/* ground: soft shadow + brass ring */
const ground = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.42 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);
const ringMat = new THREE.MeshBasicMaterial({ color: 0xb79355, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
const ring1 = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.628, 96), ringMat);
const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.703, 96), ringMat.clone());
ring2.material.opacity = 0.25;
for (const r of [ring1, ring2]) { r.rotation.x = -Math.PI / 2; r.position.y = 0.002; scene.add(r); }

/* the mannequin */
const skinMat = new THREE.MeshStandardMaterial({ color: 0xd29c70, roughness: 0.62, metalness: 0, envMapIntensity: 0.55 });
const mesh = new THREE.Mesh(new THREE.BufferGeometry(), skinMat);
mesh.castShadow = true;
scene.add(mesh);
const tattoo = new TattooManager({ scene, bodyMesh: mesh, maxAniso: renderer.capabilities.getMaxAnisotropy() });
const tat = { zone: null, design: null, designName: '', size: 12, rot: 0, ink: '#1c1c24', intensity: 100, thick: 0 };

/* controls */
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.45;
controls.maxDistance = 8;
controls.maxPolarAngle = Math.PI * 0.53;
controls.screenSpacePanning = true;
controls.autoRotateSpeed = 1.4;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function fitView() {
  const h = state.height / 100;
  const vf = THREE.MathUtils.degToRad(camera.fov);
  const distH = (h * 1.18 / 2) / Math.tan(vf / 2);
  const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
  const distW = (0.95 / 2) / Math.tan(hf / 2);
  const dist = Math.max(distH, distW);
  controls.target.set(0, h * 0.5, 0);
  camera.position.set(0, h * 0.58, dist);
  controls.update();
}

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

/* camera angle buttons: smoothly swing around the body */
let tween = null, focusTw = null;
controls.addEventListener('start', () => { tween = null; focusTw = null; });
function focusOn(anchor) {
  controls.autoRotate = false; btnAuto.setAttribute('aria-pressed', 'false'); tween = null;
  const n = anchor.normal.clone(); n.y = clamp(n.y, -0.2, 0.6); n.normalize();
  focusTw = { t: 0, fromPos: camera.position.clone(), fromTgt: controls.target.clone(),
    toTgt: anchor.point.clone(), toPos: anchor.point.clone().addScaledVector(n, anchor.focus || 1) };
}
function stepFocus(dt) {
  if (!focusTw) return;
  focusTw.t = Math.min(1, focusTw.t + dt / (reduceMotion ? 0.01 : 0.8));
  const e = 1 - Math.pow(1 - focusTw.t, 3);
  camera.position.lerpVectors(focusTw.fromPos, focusTw.toPos, e);
  controls.target.lerpVectors(focusTw.fromTgt, focusTw.toTgt, e);
  if (focusTw.t >= 1) focusTw = null;
}
function swingTo(deg) {
  controls.autoRotate = false;
  btnAuto.setAttribute('aria-pressed', 'false');
  const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  tween = { from: sph.theta, to: THREE.MathUtils.degToRad(deg), phi: sph.phi, r: sph.radius, t: 0 };
}
function stepTween(dt) {
  if (!tween) return;
  tween.t = Math.min(1, tween.t + dt / (reduceMotion ? 0.01 : 0.7));
  const e = 1 - Math.pow(1 - tween.t, 3);
  const diff = ((tween.to - tween.from + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  const sph = new THREE.Spherical(tween.r, tween.phi, tween.from + diff * e);
  camera.position.copy(new THREE.Vector3().setFromSpherical(sph).add(controls.target));
  if (tween.t >= 1) tween = null;
}

const btnAuto = document.getElementById('btn-auto');
btnAuto.addEventListener('click', () => {
  controls.autoRotate = !controls.autoRotate;
  btnAuto.setAttribute('aria-pressed', String(controls.autoRotate));
});
document.getElementById('btn-reset').addEventListener('click', () => { tween = null; fitView(); });
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => swingTo(+b.dataset.view)));

/* ============================================================
   Rebuild the body when something changes (coalesced per frame)
   ============================================================ */
let dirty = true, lastHeight = null;
const requestRebuild = () => { dirty = true; };

function rebuild() {
  const { geometry } = buildMannequin({
    sex: state.sex, heightCm: state.height, weightKg: state.weight, muscle: state.muscle, adj: state.adj,
  });
  mesh.geometry.dispose();
  mesh.geometry = geometry;
  tattoo.setBody(geometry, state.height / 100);
  if (lastHeight !== null && lastHeight !== state.height) {
    const dy = state.height / 100 * 0.5 - controls.target.y;
    controls.target.y += dy; camera.position.y += dy;
  }
  lastHeight = state.height;
  refreshPresets();
}

function skinColor() {
  const c = new THREE.Color(state.skin.custom || TONES[state.skin.tone].hex);
  const hsl = {}; c.getHSL(hsl, THREE.SRGBColorSpace);
  const u = UNDERTONES[state.skin.undertone];
  const h = (hsl.h + u.dh + 1) % 1;
  const s = clamp(hsl.s + u.ds, 0, 1);
  const l = clamp(hsl.l + state.skin.light * 0.08, 0.04, 0.95);
  return c.setHSL(h, s, l, THREE.SRGBColorSpace);
}
const applySkin = () => { const c = skinColor(); skinMat.color.copy(c); tattoo.setSkin('#' + c.getHexString(THREE.SRGBColorSpace)); };

/* ============================================================
   UI
   ============================================================ */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
}

let refreshPresets = () => {};
let goTab = () => {}, activeTab = 0;
const syncers = [];          // functions that refresh the UI from `state`
const sync = () => syncers.forEach(fn => fn());

function slider({ id, label, min, max, step = 1, get, set, format, reset = null }) {
  const out = h('output', { for: id });
  const input = h('input', { type: 'range', id, min, max, step, 'aria-label': label });
  const refresh = () => { input.value = get(); out.textContent = format(+input.value); };
  input.addEventListener('input', () => { set(+input.value); out.textContent = format(+input.value); });
  if (reset !== null) input.addEventListener('dblclick', () => { set(reset); refresh(); });
  syncers.push(refresh); refresh();
  return h('div', { class: 'pv-row' }, h('label', { for: id, text: label }), out, input);
}

const signed = v => (v > 0 ? `+${v}` : v < 0 ? `\u2212${Math.abs(v)}` : '0');
const cmToFtIn = cm => { const t = cm / 2.54; let ft = Math.floor(t / 12), inch = Math.round(t - ft * 12); if (inch === 12) { ft++; inch = 0; } return `${ft}\u2032${inch}\u2033`; };
const kgToLb = kg => `${Math.round(kg * 2.20462)} lb`;

function numberRow({ id, label, unit, min, max, get, set, alt }) {
  const num = h('input', { type: 'number', id: id + '-n', min, max, step: 1, inputmode: 'numeric', 'aria-label': label + ' (' + unit + ')' });
  const altOut = h('span', { class: 'pv-alt' });
  const range = h('input', { type: 'range', id, min, max, step: 1, 'aria-label': label });
  const refresh = () => { num.value = get(); range.value = get(); altOut.textContent = alt(get()); };
  range.addEventListener('input', () => { set(+range.value); num.value = range.value; altOut.textContent = alt(+range.value); });
  num.addEventListener('change', () => { const v = clamp(Math.round(+num.value || get()), min, max); set(v); refresh(); });
  syncers.push(refresh); refresh();
  return h('div', { class: 'pv-row' },
    h('label', { for: id + '-n', text: label }), h('span'),
    h('div', { class: 'pv-numrow' }, num, h('span', { class: 'pv-unit', text: unit }), altOut),
    range);
}

function segmented(items, isActive, onPick) {
  const btns = items.map(([val, text]) => h('button', { type: 'button', onclick: () => { onPick(val); sync(); } , text }));
  const refresh = () => btns.forEach((b, i) => b.setAttribute('aria-pressed', String(isActive(items[i][0]))));
  syncers.push(refresh); refresh();
  return h('div', { class: 'pv-seg', role: 'group' }, btns);
}

function applyPreset(p) {
  ADJ_KEYS.forEach(k => { state.adj[k] = 0; });
  Object.assign(state.adj, p.adj || {});
  state.muscle = p.muscle;
  state.weight = clamp(Math.round(p.bmi * Math.pow(state.height / 100, 2)), 35, 200);
  state.preset = p.id;
  sync(); requestRebuild();
}

function build() {
  const panel = document.getElementById('panel');

  /* ---- Body tab ---- */
  const bodyPane = h('div', { class: 'pv-pane', id: 'pane-body', role: 'tabpanel' },
    h('div', { class: 'pv-group' }, h('h3', { text: 'Body type' }),
      segmented([['female', 'Female'], ['male', 'Male']], v => state.sex === v, v => {
        state.sex = v;
        if (!touched.height) state.height = DEFAULT_BODY[v].height;
        if (!touched.weight) state.weight = DEFAULT_BODY[v].weight;
        requestRebuild();
      })),
    h('div', { class: 'pv-group' }, h('h3', { text: 'Size' }),
      numberRow({ id: 'height', label: 'Height', unit: 'cm', min: 120, max: 220, get: () => state.height,
        set: v => { state.height = v; touched.height = true; state.preset = null; requestRebuild(); }, alt: cmToFtIn }),
      numberRow({ id: 'weight', label: 'Weight', unit: 'kg', min: 35, max: 200, get: () => state.weight,
        set: v => { state.weight = v; touched.weight = true; state.preset = null; requestRebuild(); }, alt: kgToLb })),
    h('div', { class: 'pv-group' }, h('h3', { text: 'Physique' }),
      (() => {
        const btns = PRESETS.map(p => h('button', { type: 'button', text: p.label, onclick: () => applyPreset(p) }));
        const refresh = () => btns.forEach((b, i) => b.setAttribute('aria-pressed', String(state.preset === PRESETS[i].id)));
        refreshPresets = refresh; syncers.push(refresh); refresh();
        return h('div', { class: 'pv-presets' }, btns);
      })(),
      h('div', { style: 'height:1.1rem' }),
      slider({ id: 'muscle', label: 'Muscle', min: 0, max: 100, get: () => Math.round(state.muscle * 100),
        set: v => { state.muscle = v / 100; state.preset = null; requestRebuild(); }, format: v => v + '%', reset: 15 })));

  /* ---- Shape tab ---- */
  const shapePane = h('div', { class: 'pv-pane', id: 'pane-shape', role: 'tabpanel', hidden: true },
    h('p', { class: 'pv-note', style: 'margin-bottom:1.2rem', text: 'Fine-tune each area. Double-click a slider to reset it.' }),
    ADJ_GROUPS.map(g => h('div', { class: 'pv-group' }, h('h3', { text: g.title }),
      g.items.map(([k, label]) => slider({ id: 'adj-' + k, label, min: -100, max: 100, get: () => Math.round(state.adj[k] * 100),
        set: v => { state.adj[k] = v / 100; state.preset = null; requestRebuild(); }, format: signed, reset: 0 })))));

  /* ---- Skin tab ---- */
  const toneName = h('p', { class: 'pv-tonename' });
  const swatches = TONES.map((t, i) => h('button', { type: 'button', class: 'swatch', style: `--c:${t.hex}`, title: t.name, 'aria-label': t.name,
    onclick: () => { state.skin.tone = i; state.skin.custom = null; sync(); applySkin(); } }));
  syncers.push(() => {
    swatches.forEach((b, i) => b.setAttribute('aria-pressed', String(!state.skin.custom && state.skin.tone === i)));
    toneName.textContent = state.skin.custom ? 'Custom colour' : TONES[state.skin.tone].name;
  });
  const colorInput = h('input', { type: 'color', id: 'custom-skin', value: '#d29c70', 'aria-label': 'Custom skin colour',
    oninput: e => { state.skin.custom = e.target.value; sync(); applySkin(); } });
  const skinPane = h('div', { class: 'pv-pane', id: 'pane-skin', role: 'tabpanel', hidden: true },
    h('div', { class: 'pv-group' }, h('h3', { text: 'Skin tone' }), h('div', { class: 'pv-swatches' }, swatches), toneName),
    h('div', { class: 'pv-group' }, h('h3', { text: 'Undertone' }),
      segmented(Object.entries(UNDERTONES).map(([k, u]) => [k, u.label]), v => state.skin.undertone === v,
        v => { state.skin.undertone = v; applySkin(); })),
    h('div', { class: 'pv-group' }, h('h3', { text: 'Fine-tune' }),
      slider({ id: 'skin-light', label: 'Lighter / darker', min: -100, max: 100, get: () => Math.round(state.skin.light * 100),
        set: v => { state.skin.light = v / 100; applySkin(); }, format: signed, reset: 0 }),
      h('label', { class: 'pv-custom', for: 'custom-skin' }, colorInput, 'Pick any colour')));

  const tattooPane = buildTattooPane();

  /* ---- Tabs ---- */
  const panes = [['Body', bodyPane], ['Shape', shapePane], ['Skin', skinPane], ['Tattoo', tattooPane]];
  const tabBtns = panes.map(([name], i) => h('button', { type: 'button', class: 'pv-tab', role: 'tab', 'aria-selected': String(i === 0), text: name,
    onclick: () => goTab(i) }));
  goTab = (i) => {
    activeTab = i;
    tabBtns.forEach((b, j) => b.setAttribute('aria-selected', String(i === j)));
    panes.forEach(([, p], j) => { p.hidden = i !== j; });
    nextBtn.hidden = i === 3;
  };

  const nextBtn = h('button', { type: 'button', class: 'btn btn-brass', text: 'Next: add a tattoo', onclick: () => goTab(3) });
  const foot = h('div', { class: 'pv-foot' },
    h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Reset everything', onclick: () => {
      const keepSkin = state.skin; state = freshState(state.sex); state.skin = keepSkin;
      touched.height = touched.weight = false; sync(); requestRebuild(); } }),
    nextBtn,
    h('p', { class: 'pv-note', text: 'Build your look, add a tattoo, then save your concept or send it to the studio.' }));

  panel.append(h('div', { class: 'pv-tabs', role: 'tablist' }, tabBtns), ...panes.map(p => p[1]), foot);
  sync();
}


/* ============================================================
   Tattoo tab: choose an area, choose a design, adjust it
   ============================================================ */
function buildTattooPane() {
  const status = h('p', { class: 'pv-status', 'aria-live': 'polite' });
  const say = (t) => { status.textContent = t; };
  const zoneBtn = new Map(), designBtn = new Map();

  const zb = (z, text) => {
    const b = h('button', { type: 'button', text: text || z.label, onclick: () => selectZone(z.id) });
    zoneBtn.set(z.id, b); return b;
  };
  const byId = Object.fromEntries(ZONES.map(z => [z.id, z]));
  const rowFor = (label, base) => h('div', { class: 'pv-zonerow' }, h('span', { text: label }),
    zb(byId[base + 'L'], 'Left'), zb(byId[base + 'R'], 'Right'));

  /* ink colour */
  const setInk = (hex) => { tat.ink = hex; tattoo.setInk(hex); refreshTattooUI(); };
  const inkBtns = INKS.map(([name, hex]) => h('button', { type: 'button', class: 'swatch swatch-sm', style: `--c:${hex}`, title: name, 'aria-label': name, onclick: () => setInk(hex) }));
  const inkPicker = h('input', { type: 'color', id: 'ink-custom', value: '#1c1c24', 'aria-label': 'Custom ink colour', oninput: e => setInk(e.target.value) });

  const removeBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Remove tattoo', onclick: () => {
    tattoo.clear(); tat.design = null; refreshTattooUI(); say('Tattoo removed. Choose a design to try another one.');
  } });
  const adjust = h('div', { class: 'pv-group', hidden: true },
    h('h3', { text: '3 · Adjust' }),
    slider({ id: 'tat-size', label: 'Size', min: 3, max: 45, get: () => tat.size, format: v => v + ' cm', reset: 12,
      set: v => { tat.size = v; tattoo.setSize(v); } }),
    slider({ id: 'tat-rot', label: 'Rotation', min: -180, max: 180, step: 5, get: () => tat.rot, format: v => v + '\u00B0', reset: 0,
      set: v => { tat.rot = v; tattoo.setRotation(v); } }),
    slider({ id: 'tat-thick', label: 'Line thickness', min: -100, max: 100, get: () => tat.thick, reset: 0,
      format: v => (v === 0 ? 'Original' : v < 0 ? `Thinner ${Math.abs(v)}` : `Thicker ${v}`),
      set: v => { tat.thick = v; tattoo.setThickness(v); } }),
    slider({ id: 'tat-int', label: 'Ink intensity', min: 30, max: 100, get: () => tat.intensity, reset: 100, format: v => v + '%',
      set: v => { tat.intensity = v; tattoo.setIntensity(v / 100); } }),
    h('div', { class: 'pv-row' }, h('label', { for: 'ink-custom', text: 'Ink colour' }), h('span'),
      h('div', { class: 'pv-inks' }, inkBtns, h('label', { class: 'pv-custom', for: 'ink-custom', title: 'Pick any colour' }, inkPicker))),
    h('p', { class: 'pv-note', text: 'Drag the tattoo on the body to move it, or tap another spot to place it there. Double-click a slider to reset it.' }),
    h('div', { style: 'height:.8rem' }), removeBtn);

  const actions = h('div', { class: 'pv-group', hidden: true },
    h('h3', { text: '4 \u00B7 Save or book' }),
    h('p', { class: 'pv-note', text: 'Rotate the model so your tattoo is clearly visible, then save your concept or send it to the studio.' }),
    h('div', { class: 'pv-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', text: 'Save concept', onclick: () => booking.save() }),
      h('button', { type: 'button', class: 'btn btn-brass', text: 'Book your tattoo', onclick: () => booking.open() })));

  /* designs + upload */
  const grid = h('div', { class: 'pv-designs' });
  const addDesignBtn = (d, first = false) => {
    const b = h('button', { type: 'button', class: 'pv-design', onclick: () => chooseDesign(d) },
      h('img', { src: d.src, alt: '', loading: 'lazy' }), h('span', { text: d.name }));
    designBtn.set(d.id, b);
    if (first) grid.prepend(b); else grid.append(b);
    return b;
  };
  DESIGNS.forEach(d => addDesignBtn(d));
  let uploadUrl = null;
  const fileInput = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', hidden: true,
    onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) handleUpload(f); } });
  function handleUpload(file) {
    if (!/^image\//.test(file.type)) { say('Please choose an image file (PNG, JPG, WEBP or SVG).'); return; }
    if (file.size > 12 * 1024 * 1024) { say('That image is too large. Please use one under 12 MB.'); return; }
    if (uploadUrl) URL.revokeObjectURL(uploadUrl);
    uploadUrl = URL.createObjectURL(file);
    const d = { id: 'upload', name: 'Your design', src: uploadUrl };
    if (designBtn.has('upload')) { designBtn.get('upload').querySelector('img').src = uploadUrl; } else addDesignBtn(d, true);
    chooseDesign(d);
  }
  const uploadBlock = h('div', { class: 'pv-upload' },
    h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Upload your own design', onclick: () => fileInput.click() }), fileInput,
    h('p', { class: 'pv-note', text: 'For the best result, upload a high-resolution image with a transparent background. If you upload a photo of a tattoo or an image with a background, our tool will try to clean it up as much as possible so you can get an idea of the concept, but please contact the studio for more information about your design.' }),
    h('p', { class: 'pv-note', text: 'Your image stays on your device unless you choose to send your concept to the studio.' }));

  const pane = h('div', { class: 'pv-pane', id: 'pane-tattoo', role: 'tabpanel', hidden: true },
    h('div', { class: 'pv-group' }, h('h3', { text: '1 · Choose an area' }),
      h('p', { class: 'pv-note', style: 'margin-bottom:.9rem', text: 'Pick a spot below, or tap the body model directly.' }),
      h('div', { class: 'pv-zones' }, ['chest', 'stomach', 'upperBack', 'lowerBack', 'neck'].map(id => zb(byId[id]))),
      h('div', { style: 'height:.6rem' }),
      rowFor('Upper arm', 'upperArm'), rowFor('Forearm', 'forearm'), rowFor('Hand', 'hand'),
      rowFor('Thigh', 'thigh'), rowFor('Calf', 'calf'), rowFor('Foot', 'foot')),
    h('div', { class: 'pv-group' }, h('h3', { text: '2 · Choose a design' }), grid, h('div', { style: 'height:1rem' }), uploadBlock),
    adjust,
    actions,
    status);

  function refreshTattooUI() {
    zoneBtn.forEach((b, id) => b.setAttribute('aria-pressed', String(tat.zone === id)));
    designBtn.forEach((b, id) => b.setAttribute('aria-pressed', String(tat.design === id)));
    inkBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(tat.ink.toLowerCase() === INKS[i][1])));
    adjust.hidden = !tat.design;
    actions.hidden = !(tat.design && tattoo.placed);
  }
  syncers.push(refreshTattooUI);
  tattooUI.refresh = refreshTattooUI; tattooUI.say = say;
  say('Pick an area of the body, then a design.');
  refreshTattooUI();
  return pane;
}
const tattooUI = { refresh() {}, say() {} };

function selectZone(id) {
  const a = tattoo.anchor(id);
  if (!a) return;
  tat.zone = id;
  tattoo.highlight(id);
  if (tat.design && tattoo.mask) { tattoo.placeAt(a); tattooUI.say(`Placed on your ${zoneLabel(id).toLowerCase()}. Drag it to fine-tune.`); }
  else tattooUI.say(`${zoneLabel(id)} selected. Now choose a design.`);
  focusOn(a);
  tattooUI.refresh();
}

async function chooseDesign(d) {
  tat.design = d.id; tat.designName = d.name; tattooUI.refresh(); tattooUI.say('Loading design\u2026');
  try { await tattoo.setDesign(d.src); }
  catch (e) { tat.design = null; tattooUI.refresh(); tattooUI.say('Sorry, that design could not be loaded.'); return; }
  if (!tattoo.placement) selectZone(tat.zone || 'chest');
  else { tattoo.setSize(tat.size); tattoo.setRotation(tat.rot); }
  tattooUI.say(`${d.name} on your ${zoneLabel(tat.zone).toLowerCase()}. Drag it on the body to move it.`);
}

/* the tattoo's real position is the source of truth for the area (also used later for the message to the studio) */
function onZoneChanged(zone) {
  tat.zone = zone;
  tattooUI.say(`${tat.designName || 'Tattoo'} is now on your ${zoneLabel(zone).toLowerCase()}.`);
  tattooUI.refresh();
}
export function currentConcept() {
  return { zone: tattoo.placement ? tattoo.placement.zone : null, zoneLabel: tattoo.placement ? zoneLabel(tattoo.placement.zone) : '',
    design: tat.designName, inkName: (INKS.find(i => i[1].toLowerCase() === tat.ink.toLowerCase()) || ['Custom colour'])[0], sizeCm: tat.size, rotation: tat.rot, ink: tat.ink, thickness: tat.thick, intensity: tat.intensity, body: { ...state, adj: { ...state.adj } } };
}

/* ============================================================
   Touching the model: tap to choose an area, drag the tattoo
   ============================================================ */
const rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pickBody(e) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  rc.setFromCamera(ndc, camera);
  return rc.intersectObject(mesh, false)[0] || null;
}
const pointers = new Set();
let down = null, drag = null;
function endDrag() { if (drag) { drag = null; controls.enabled = true; canvas.style.cursor = ''; } }

stage.addEventListener('pointerdown', (e) => {
  if (e.target !== canvas) return;
  pointers.add(e.pointerId);
  if (pointers.size > 1) { endDrag(); down = null; return; }      // pinch / two-finger gesture
  down = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, hit: pickBody(e) };
  if (down.hit && tattoo.placed && activeTab === 3) {
    const info = tattoo.hitInfo(down.hit);
    if (info && info.point.distanceTo(tattoo.placement.point) < tattoo.radius * 1.2) {
      drag = { id: e.pointerId };
      controls.enabled = false;                                   // dragging the tattoo, not the camera
      canvas.style.cursor = 'grabbing';
    }
  }
}, true);

window.addEventListener('pointermove', (e) => {
  if (down && e.pointerId === down.id && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.moved = true;
  if (drag && e.pointerId === drag.id) {
    const hit = pickBody(e), info = hit && tattoo.hitInfo(hit);
    if (info) {
      tattoo.moveTo(info);
      if (info.zone !== tat.zone) onZoneChanged(info.zone);
    }
  }
});

function release(e) {
  pointers.delete(e.pointerId);
  if (drag && e.pointerId === drag.id) {
    endDrag(); down = null;
    if (tattoo.placement && tattoo.placement.zone !== tat.zone) onZoneChanged(tattoo.placement.zone);
    return;
  }
  if (down && e.pointerId === down.id) {
    const d = down; down = null;
    if (!d.moved && d.hit && activeTab === 3 && e.type === 'pointerup') tapBody(d.hit);
  }
}
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);

function tapBody(hit) {
  const info = tattoo.hitInfo(hit);
  if (!info) { tattooUI.say('That area is not available yet. Try the chest, arms, legs or back.'); return; }
  tat.zone = info.zone;
  tattoo.highlight(info.zone);
  if (tat.design && tattoo.mask) { tattoo.placeAt(info); tattooUI.say(`Placed on your ${zoneLabel(info.zone).toLowerCase()}.`); }
  else tattooUI.say(`${zoneLabel(info.zone)} selected. Now choose a design.`);
  tattooUI.refresh();
}

const booking = setupBooking({
  capture: () => { renderer.render(scene, camera); return canvas; },
  getConcept: currentConcept,
});

/* ============================================================
   Start
   ============================================================ */
build();
resize();
rebuild();
applySkin();
fitView();

let last = performance.now(), visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(stage);
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!visible) return;
  if (dirty) { dirty = false; rebuild(); }
  stepTween(dt);
  stepFocus(dt);
  tattoo.update(dt);
  controls.update();
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
