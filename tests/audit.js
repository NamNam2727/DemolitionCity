// 先回り監査テスト: 既存 tests/sim.js のスタブを流用し、
// ending中のクリア / result後のスコア凍結 / 孤児メッシュ / コンボ持ち越しを検証する。
// Usage: node tests/audit.js [game.jsのパス]   (省略時は修正版 ../game.js)
// 旧コードを指定すると仮説の再現として FAIL が出る想定。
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
let sceneRef = null;
const THREE = {
  Vector2: class { constructor(x, y) { this.x = x; this.y = y; } },
  Vector3: V3, Color, Group: Obj, Mesh, Object3D: Obj,
  Scene: class extends Obj { constructor() { super(); sceneRef = this; } },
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
const sentMessages = [];
sandbox.window.parent = { postMessage: msg => sentMessages.push(msg) };
sandbox.DC_BASE = 'http://example.test/';
vm.createContext(sandbox);
const audioPath = path.join(__dirname, '..', 'js', 'audio.js');
const gamePath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'js', 'game.js');
console.log('対象 game.js:', gamePath);
vm.runInContext(fs.readFileSync(audioPath, 'utf8'), sandbox, { filename: 'audio.js' });
vm.runInContext(fs.readFileSync(gamePath, 'utf8'), sandbox, { filename: 'game.js' });

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
function frames(n) { for (let i = 0; i < n; i++) { const cb = rafCb; rafCb = null; cb(); } }
function framesUntil(cond, max) {
  for (let i = 0; i < max; i++) { if (cond(T.stats())) return true; frames(1); }
  return cond(T.stats());
}

sandbox.startGame();
frames(5);
const T = sandbox.__DC_TEST__;
check('test hooks exist', !!T);

// ---------- 仮説1: ending中に75%へ到達したら街区クリアになるか ----------
(function endingClear() {
  let setup = null;
  for (let attempt = 0; attempt < 12 && !setup; attempt++) {
    T.start(); frames(5);
    const spots = [];
    for (const x of [-21, -11, 0, 11, 21]) for (const z of [-13, -5, 5, 13]) spots.push([x, z]);
    for (const [x, z] of spots) {
      if (T.stats().state !== 'playing' || T.stats().pct >= 55) break;
      T.explode(x, 3, z, 6, 9999);
      frames(90); // 崩壊・連鎖を落ち着かせる
    }
    const s = T.stats();
    if (s.state === 'playing' && s.pct >= 50 && s.pct < 75 && s.pending === 0 && s.falling === 0) setup = s;
  }
  check('[1] 前提: 破壊率50〜74%でplayingを用意できた', !!setup, setup);
  if (!setup) return;
  console.log('INFO [1] timeout直前 pct=' + setup.pct.toFixed(1) + ' score=' + setup.score);
  const scoreBefore = setup.score;
  T.setTime(0.01);
  frames(5);
  let s = T.stats();
  check('[1] 時間切れでending（または落下で既にclear）', s.state === 'ending' || s.state === 'clear', s);
  if (s.state === 'ending') {
    // 時間切れ前に撃った弾／連鎖が ending 中に着弾した想定の爆発。
    // 落下階・連鎖が決着するまで待ち、その間に75%へ届くかを見る。
    for (const [x, z] of [[-14, 0], [14, 0], [0, -10], [0, 10], [0, 0]]) T.explode(x, 4, z, 22, 9999);
    framesUntil(st => st.state === 'clear' || st.state === 'result', 300);
    s = T.stats();
    console.log('INFO [1] ending中の爆発・決着後 pct=' + s.pct.toFixed(1) + ' state=' + s.state + ' timeLeft=' + s.timeLeft);
    check('[1] ending中の爆発で破壊率75%以上になった', s.pct >= 75, s);
    check('[1] ending中に75%到達でclearになる', s.state === 'clear', s);
    check('[1] クリアで時間+30（0→30）', s.timeLeft === 30, s);
    check('[1] クリアボーナス5000以上が加算される', s.score >= scoreBefore + 5000, { before: scoreBefore, after: s.score });
  }
  const advanced = framesUntil(st => st.district >= 2 && st.state === 'playing', 300);
  s = T.stats();
  check('[1] 次街区へ進んでplayingに戻る', advanced, s);
  check('[1] 次街区の残り時間が約30秒', s.timeLeft > 25 && s.timeLeft <= 30, s);
})();

// ---------- 仮説2a: result確定後にスコアが変わらないか ----------
// クラスターは発射から最後の子弾着弾まで約1.66秒 > ending 1.6秒。
// 時間切れ直前に撃つと、旧コードでは result 表示・送信後に子弾が着弾する。
(function resultFreeze() {
  let s = null, atResult = null, sentAtResult = null, shownAtResult = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    sentMessages.length = 0;
    T.start(); frames(5);
    T.explode(0, 2, 0, 14, 90); // 中央を弱らせ、子弾・連鎖で確実に壊れる状態にする
    frames(180);
    s = T.stats();
    if (s.state !== 'playing' || s.pct >= 75) continue;
    T.setEnergy(100);
    const fired = T.fireAt(0, 3, 0, 1); // クラスター
    if (!fired) continue;
    T.setTime(0.01);
    atResult = null;
    for (let i = 0; i < 400 && !atResult; i++) {
      frames(1);
      const st = T.stats();
      if (st.state === 'result') atResult = st;
    }
    if (!atResult) continue;
    sentAtResult = sentMessages.slice();
    shownAtResult = byId.resultScore.textContent;
    break;
  }
  check('[2] 前提: resultへ到達した', !!atResult, atResult);
  if (!atResult) return;
  console.log('INFO [2] result到達時 score=' + atResult.score + ' destroyed=' + atResult.destroyed +
    ' projectiles=' + atResult.projectiles + ' pending=' + atResult.pending + ' falling=' + atResult.falling +
    ' 送信=' + JSON.stringify(sentAtResult) + ' 表示=' + shownAtResult);
  check('[2] result時点で飛んでいる弾・連鎖が残っていない', atResult.projectiles === 0 && atResult.pending === 0, atResult);
  check('[2] スコア送信は1回だけ', sentAtResult.length === 1 && sentAtResult[0].type === 'gameOver', sentAtResult);
  frames(300); // result画面で放置
  s = T.stats();
  console.log('INFO [2] result後300フレーム score=' + s.score + ' destroyed=' + s.destroyed + ' 表示=' + byId.resultScore.textContent);
  check('[2] result後にscoreが増えない', s.score === atResult.score, { atResult: atResult.score, later: s.score });
  check('[2] result後にdestroyedCountが増えない', s.destroyed === atResult.destroyed, { atResult: atResult.destroyed, later: s.destroyed });
  check('[2] 送信値・表示・最終scoreが一致する',
    sentAtResult.length === 1 && sentAtResult[0].score === Math.floor(s.score) &&
    parseInt(String(shownAtResult).replace(/,/g, ''), 10) === Math.floor(s.score),
    { sent: sentAtResult, shown: shownAtResult, score: s.score });
})();

// ---------- 仮説2b: 落下階・連鎖が result 後にスコアを増やさないか ----------
// サーモバリックは着弾1.05秒。土台が消えた上階の落下・着地破壊は
// ending 1.6秒より後にずれ込み、旧コードでは result 表示・送信後に加算される。
(function resultFreezeFalling() {
  sentMessages.length = 0;
  T.start(); frames(5);
  T.setEnergy(100);
  const fired = T.fireAt(0, 3, 0, 2); // サーモバリック
  check('[2b] 前提: サーモバリック発射', fired === true);
  T.setTime(0.01);
  let atResult = null;
  for (let i = 0; i < 400 && !atResult; i++) {
    frames(1);
    const st = T.stats();
    if (st.state === 'result') atResult = st;
  }
  check('[2b] 前提: resultへ到達した', !!atResult, atResult);
  if (!atResult) return;
  const sent = sentMessages.slice();
  const shown = byId.resultScore.textContent;
  console.log('INFO [2b] result到達時 score=' + atResult.score + ' destroyed=' + atResult.destroyed +
    ' pending=' + atResult.pending + ' falling=' + atResult.falling +
    ' 送信=' + JSON.stringify(sent) + ' 表示=' + shown);
  check('[2b] result時点で連鎖・落下が残っていない', atResult.pending === 0 && atResult.falling === 0, atResult);
  frames(300);
  const s = T.stats();
  console.log('INFO [2b] result後300フレーム score=' + s.score + ' destroyed=' + s.destroyed);
  check('[2b] result後にscoreが増えない', s.score === atResult.score, { atResult: atResult.score, later: s.score });
  check('[2b] result後にdestroyedCountが増えない', s.destroyed === atResult.destroyed, { atResult: atResult.destroyed, later: s.destroyed });
  check('[2b] 送信値・表示・最終scoreが一致する',
    sent.length === 1 && sent[0].score === Math.floor(s.score) &&
    parseInt(String(shown).replace(/,/g, ''), 10) === Math.floor(s.score),
    { sent, shown, score: s.score });
})();

// ---------- 仮説2c: 再開時に残存メッシュがsceneへ孤児として残らないか ----------
(function orphans() {
  T.start(); frames(5);
  const beforeFire = new Set(sceneRef.children);
  T.setEnergy(100);
  T.fireAt(0, 3, 0, 0); // ミサイル（メッシュがsceneへ直接追加される）
  const projectileMeshes = sceneRef.children.filter(c => !beforeFire.has(c));
  check('[2c] 前提: 弾メッシュがsceneに追加された', projectileMeshes.length === 1, { n: projectileMeshes.length });
  T.start(); // 「もう一度」相当（startRun→generateDistrict→clearCity）
  frames(2);
  check('[2c] 再開後に弾メッシュがsceneに残らない',
    projectileMeshes.every(m => !sceneRef.children.includes(m)),
    { orphans: projectileMeshes.filter(m => sceneRef.children.includes(m)).length });

  T.start(); frames(5);
  const beforeBoom = new Set(sceneRef.children);
  T.explode(0, 2, 0, 9, 200); // 火球・衝撃波リング・焦げ跡などがsceneへ追加される
  const fxMeshes = sceneRef.children.filter(c => !beforeBoom.has(c));
  check('[2c] 前提: 爆発エフェクトがsceneに追加された', fxMeshes.length >= 2, { n: fxMeshes.length });
  T.start();
  frames(2);
  check('[2c] 再開後に爆発エフェクトがsceneに残らない',
    fxMeshes.every(m => !sceneRef.children.includes(m)),
    { orphans: fxMeshes.filter(m => sceneRef.children.includes(m)).length, total: fxMeshes.length });
})();

// ---------- 仮説3: コンボが次街区へ持ち越されないか ----------
(function comboCarry() {
  T.start(); frames(5);
  for (let i = 0; i < 10 && T.stats().state === 'playing'; i++) {
    T.explode((i % 4 - 1.5) * 13, 4, (Math.floor(i / 4) - 0.5) * 16, 22, 9999);
    frames(30);
  }
  let s = T.stats();
  console.log('INFO [3] クリア前後 state=' + s.state + ' combo=' + s.combo + ' maxCombo=' + s.maxCombo);
  check('[3] 前提: コンボが積み上がった（maxCombo>5）', s.maxCombo > 5, s);
  const advanced = framesUntil(st => st.district >= 2 && st.state === 'playing', 400);
  s = T.stats();
  console.log('INFO [3] 次街区開始直後 district=' + s.district + ' combo=' + s.combo + ' maxCombo=' + s.maxCombo);
  check('[3] 次街区へ進んだ', advanced, s);
  check('[3] 次街区開始でcomboが0にリセットされる', s.combo === 0, s);
  check('[3] maxComboは保持される', s.maxCombo > 5, s);
})();

console.log('結果: PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);
