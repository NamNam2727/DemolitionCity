// Headless logic test: stubs THREE/DOM, runs the real game.js + audio.js.
// Usage: node tests/sim.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  clone() { return new V3(this.x, this.y, this.z); }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  setY(y) { this.y = y; return this; }
  setScalar(s) { this.x = this.y = this.z = s; return this; }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  lerp(v, t) { this.x += (v.x - this.x) * t; this.y += (v.y - this.y) * t; this.z += (v.z - this.z) * t; return this; }
  distanceToSquared(v) { const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z; return dx * dx + dy * dy + dz * dz; }
  project() { return this; }
}
class Color {
  constructor(hex = 0xffffff) { this.set(hex); }
  set(hex) { if (hex instanceof Color) { this.r = hex.r; this.g = hex.g; this.b = hex.b; } else { this.r = ((hex >> 16) & 255) / 255; this.g = ((hex >> 8) & 255) / 255; this.b = (hex & 255) / 255; } return this; }
  clone() { const c = new Color(); c.r = this.r; c.g = this.g; c.b = this.b; return c; }
  multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }
}
class Obj {
  constructor() { this.position = new V3(); this.rotation = new V3(); this.scale = new V3(1, 1, 1); this.visible = true; this.userData = {}; this.children = []; this.isMesh = false; }
  add(c) { this.children.push(c); return this; }
  remove(c) { this.children = this.children.filter(x => x !== c); return this; }
  traverse(fn) { fn(this); this.children.forEach(c => c.traverse && c.traverse(fn)); }
  lookAt() {}
  updateMatrix() { this.matrix = {}; }
}
class Mesh extends Obj {
  constructor(geo, mat) { super(); this.geometry = geo; this.material = mat; this.isMesh = true; }
}
class Mat {
  constructor(opts = {}) { Object.assign(this, opts); this.color = new Color(opts.color !== undefined ? opts.color : 0xffffff); if (opts.opacity === undefined) this.opacity = 1; }
  clone() { const m = new Mat(); Object.assign(m, this); m.color = this.color.clone(); return m; }
  dispose() {}
}
class Geo { dispose() {} }
class Tex {
  constructor() { this.repeat = { set() {} }; }
  clone() { return new Tex(); }
}
const THREE = {
  Vector2: class { constructor(x, y) { this.x = x; this.y = y; } },
  Vector3: V3, Color, Group: Obj, Mesh, Object3D: Obj,
  Scene: class extends Obj {},
  PerspectiveCamera: class extends Obj { updateProjectionMatrix() {} },
  WebGLRenderer: class { constructor() { this.domElement = makeEl('canvas'); this.shadowMap = {}; } setPixelRatio() {} setSize() {} render() {} },
  Clock: class { getDelta() { return 1 / 30; } },
  Raycaster: class { setFromCamera() { this.ray = { origin: new V3(0, 35, 45), direction: new V3(0, -0.6, -0.8) }; } intersectObjects() { return []; } },
  HemisphereLight: class extends Obj { constructor(sky, ground, i) { super(); this.color = new Color(sky); this.groundColor = new Color(ground); this.intensity = i; } },
  DirectionalLight: class extends Obj { constructor(c, i) { super(); this.color = new Color(c); this.intensity = i; this.shadow = { mapSize: { set() {} }, camera: {} }; this.target = new Obj(); } },
  PointLight: class extends Obj { constructor(c, i) { super(); this.intensity = i; } },
  TextureLoader: class { setCrossOrigin() {} load() { return new Tex(); } },
  CanvasTexture: Tex,
  BoxGeometry: Geo, CylinderGeometry: Geo, SphereGeometry: Geo, RingGeometry: Geo, CircleGeometry: Geo, PlaneGeometry: Geo, ConeGeometry: Geo,
  MeshLambertMaterial: Mat, MeshBasicMaterial: Mat, ShaderMaterial: Mat,
  BufferGeometry: class extends Geo { constructor() { super(); this.attributes = {}; } setAttribute(n, a) { this.attributes[n] = a; } },
  BufferAttribute: class { constructor(arr, n) { this.array = arr; this.itemSize = n; } },
  Points: class extends Obj { constructor(geo, mat) { super(); this.geometry = geo; this.material = mat; } },
  InstancedMesh: class extends Obj { constructor() { super(); this.instanceMatrix = { setUsage() {} }; this.instanceColor = {}; } setMatrixAt() {} setColorAt() {} },
  Fog: class { constructor(c, a, b) { this.color = c; } },
  AdditiveBlending: 2, NormalBlending: 1, DoubleSide: 2, RepeatWrapping: 3,
  sRGBEncoding: 1, PCFSoftShadowMap: 1, ACESFilmicToneMapping: 1, DynamicDrawUsage: 1
};

// ---- DOM stub ----
const byId = {};
function makeEl(tag) {
  const el = {
    tag, id: '', children: [], style: {}, dataset: {}, textContent: '', className: '', offsetWidth: 100,
    listeners: {}, firstChild: null,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    addEventListener(n, f) { (this.listeners[n] = this.listeners[n] || []).push(f); },
    appendChild(c) { this.children.push(c); if (!this.firstChild) this.firstChild = c; return c; },
    insertBefore(c) { this.children.unshift(c); this.firstChild = c; return c; },
    remove() {},
    getContext() { return { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, beginPath() {}, arc() {}, fill() {}, set fillStyle(v) {} }; },
    set innerHTML(html) {
      this._html = html;
      for (const m of html.matchAll(/id="([^"]+)"/g)) { if (!byId[m[1]]) { byId[m[1]] = makeEl('div'); byId[m[1]].id = m[1]; } }
      this._weapons = [];
      for (const m of html.matchAll(/class="weapon[^"]*" data-i="(\d+)"/g)) { const b = makeEl('button'); b.dataset.i = m[1]; this._weapons.push(b); }
    },
    get innerHTML() { return this._html || ''; }
  };
  return el;
}
const app = makeEl('div'); app.id = 'app'; byId.app = app;
let rafCb = null;
const sandbox = {
  console, performance, Math, JSON, setTimeout, clearTimeout, setInterval, clearInterval,
  THREE,
  innerWidth: 390, innerHeight: 844, devicePixelRatio: 2,
  document: {
    getElementById: id => byId[id] || (byId[id] = makeEl('div')),
    createElement: tag => makeEl(tag),
    querySelectorAll: sel => sel === '.weapon' ? (app._weapons || []) : [],
    documentElement: { style: { setProperty() {} } },
    addEventListener() {}
  },
  addEventListener() {},
  requestAnimationFrame: cb => { rafCb = cb; }
};
sandbox.window = sandbox;
sandbox.window.parent = sandbox.window;
sandbox.DC_BASE = 'http://example.test/';
vm.createContext(sandbox);
const root = path.join(__dirname, '..');
vm.runInContext(fs.readFileSync(path.join(root, 'js/audio.js'), 'utf8'), sandbox, { filename: 'audio.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'js/game.js'), 'utf8'), sandbox, { filename: 'game.js' });

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
function frames(n) { for (let i = 0; i < n; i++) { const cb = rafCb; rafCb = null; cb(); } }

sandbox.startGame();
frames(5);
const T = sandbox.__DC_TEST__;
check('test hooks exist', !!T);
let s = T.stats();
check('title state with city generated', s.state === 'title' && s.segments > 60 && s.props > 15, s);
T.start();
frames(5);
s = T.stats();
check('playing after start', s.state === 'playing' && s.timeLeft > 85, s);
// fire every weapon
for (let w = 0; w < 4; w++) {
  T.setEnergy(100);
  const ok = T.fireAt((w - 1.5) * 9, 3, (w % 2 ? 6 : -6), w);
  check('weapon ' + w + ' fires', ok === true);
  frames(35);
}
s = T.stats();
console.log('INFO after 4 weapons pct=' + s.pct.toFixed(1) + ' destroyed=' + s.destroyed + '/' + (s.segments + s.props) + ' score=' + s.score);
check('destruction happened', (s.pct > 3 || s.district > 1 || s.state === 'clear') && s.destroyed > 0 && s.score > 0, s);
check('energy gate blocks orbital when empty', (() => { T.setEnergy(10); return T.fireAt(0, 3, 0, 3) === false; })());
// collapse: fresh city, blast low across the center, upper floors should fall & break
T.start(); frames(5);
const before = T.stats();
T.explode(0, 1.5, 0, 9, 400);
T.explode(-11, 1.5, 5, 8, 400);
frames(180);
s = T.stats();
check('collapse destroys more', s.destroyed > before.destroyed + 5, { before: before.destroyed, after: s.destroyed, pct: s.pct });
// chain: big blast triggers tanks/cars via pending queue
T.explode(-10, 2, -5, 14, 300);
frames(200);
s = T.stats();
check('chain explosions resolve (no stuck pending)', s.pending === 0, s);
// force district clear
for (let i = 0; i < 8 && T.stats().state === 'playing'; i++) {
  T.explode((i % 4 - 1.5) * 13, 4, (Math.floor(i / 4) - 0.5) * 16, 22, 9999);
  frames(120);
}
s = T.stats();
check('district clear advances districts', s.district >= 2 || s.state === 'clear', s);
frames(160);
s = T.stats();
check('playing in a later district', s.district >= 2 && (s.state === 'playing' || s.state === 'clear'), s);
check('time bonus applied', s.timeLeft > 60, s);
// timeout -> ending -> result, score sent once
T.setTime(0.05);
frames(10);
check('ending state', T.stats().state === 'ending', T.stats());
frames(80);
s = T.stats();
check('result state + scoreSent', s.state === 'result' && s.scoreSent === true, s);
// restart works
T.start();
frames(10);
s = T.stats();
check('restart resets', s.state === 'playing' && s.district === 1 && s.score === 0, s);
// mid-floor gap: upper floors must fall, not float; destroyed floors crumble, not vanish
T.start(); frames(5);
T.explode(0, 8, 0, 5, 9999);
T.explode(-11, 9, 5, 5, 9999);
frames(2);
s = T.stats();
check('destroyed floors crumble (dying>0)', s.dying > 0, s);
check('upper floors start falling after mid-floor gap', s.falling > 0, s);
const destroyedBeforeFall = s.destroyed;
frames(240);
s = T.stats();
check('falling upper floors break on landing', s.destroyed > destroyedBeforeFall, { before: destroyedBeforeFall, after: s.destroyed });
check('no segment left falling forever', s.falling === 0, s);
// long idle: no crash, timer runs, combo resets
T.explode(0, 3, 0, 8, 200);
frames(400);
s = T.stats();
check('long run stable', s.state === 'playing' && s.combo === 0, s);

// rubble chunks persist and pile up; restart clears them
T.start(); frames(5);
T.explode(0, 3, 0, 9, 9999); frames(240);
s = T.stats();
check('rubble chunks persist after destruction', s.rubble > 10, s);
T.start(); frames(5);
s = T.stats();
check('rubble cleared on restart', s.rubble === 0, s);
// balance bot: spend energy as it comes, aim at lot bases; district 1 should
// take a while (not <30s) but clear within the 90s limit
(function balanceBot() {
  const lots = [];
  for (const x of [-21, -11, 0, 11, 21]) for (const z of [-13, -5, 5, 13]) lots.push([x, z]);
  const times = [];
  for (let run = 0; run < 3; run++) {
    T.start(); frames(5);
    let t = 0, li = run * 7;
    while (t < 90 && T.stats().state === 'playing') {
      const st = T.stats();
      if (st.energy >= 50) { const [x, z] = lots[li++ % lots.length]; T.fireAt(x, 2, z, 2); }
      else if (st.energy >= 30) { const [x, z] = lots[li++ % lots.length]; T.fireAt(x, 2, z, 1); }
      else if (st.energy >= 16) { const [x, z] = lots[li++ % lots.length]; T.fireAt(x, 2, z, 0); }
      frames(15); t += 0.5;
    }
    const st = T.stats();
    times.push(st.state === 'clear' || st.district > 1 ? t : -1);
    console.log('INFO balance run' + run + ' clearTime=' + (times[run] < 0 ? 'timeout' : times[run].toFixed(0) + 's') + ' pct=' + st.pct.toFixed(0) + ' state=' + st.state);
  }
  check('district 1 median clear time >= 7s (bot)', times.slice().sort((a, b) => a - b)[1] >= 7, times);
  check('district 1 clearable within limit by bot', times.some(x => x > 0), times);
})();
console.log('結果: PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);
