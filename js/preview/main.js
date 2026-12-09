import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildMannequin } from './mannequin.js';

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
let tween = null;
controls.addEventListener('start', () => { tween = null; });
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
const applySkin = () => skinMat.color.copy(skinColor());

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

  /* ---- Tabs ---- */
  const panes = [['Body', bodyPane], ['Shape', shapePane], ['Skin', skinPane]];
  const tabBtns = panes.map(([name, pane], i) => h('button', { type: 'button', class: 'pv-tab', role: 'tab', 'aria-selected': String(i === 0), text: name,
    onclick: () => { tabBtns.forEach((b, j) => b.setAttribute('aria-selected', String(i === j))); panes.forEach(([, p], j) => { p.hidden = i !== j; }); } }));

  const foot = h('div', { class: 'pv-foot' },
    h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Reset everything', onclick: () => {
      const keepSkin = state.skin; state = freshState(state.sex); state.skin = keepSkin;
      touched.height = touched.weight = false; sync(); requestRebuild(); } }),
    h('button', { type: 'button', class: 'btn btn-brass', disabled: true, text: 'Next: choose tattoo area' }),
    h('p', { class: 'pv-note', text: 'Step 1 of 4 — the body model. Tattoo placement is coming in the next step.' }));

  panel.append(h('div', { class: 'pv-tabs', role: 'tablist' }, tabBtns), ...panes.map(p => p[1]), foot);
  sync();
}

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
  controls.update();
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
