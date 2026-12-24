// 爆破都市 DEMOLITION CITY - 3D demolition action
// 街区を爆破して破壊率75%で次の街区へ。保存なし・1回完結。
(function () {
  'use strict';
  var BASE = window.DC_BASE || '';
  var WEAPONS = [
    { id: 'missile', name: 'ミサイル', icon: '🚀', cost: 25, radius: 5.4, dmg: 155 },
    { id: 'cluster', name: 'クラスター', icon: '💣', cost: 45, radius: 3.5, dmg: 62 },
    { id: 'thermo', name: 'サーモバリック', icon: '🔥', cost: 80, radius: 8.5, dmg: 215 },
    { id: 'orbital', name: '軌道砲', icon: '☄️', cost: 100, radius: 11, dmg: 305 }
  ];
  var DISTRICTS = [
    { name: '夕焼けの商業区', sky: 0x2b1a2e, fog: 0x4a2430, sun: 0xffa050, sunI: 1.35, sunPos: [-40, 26, -30], hemiSky: 0xffc9a0, hemiGround: 0x3a2418, hemiI: 0.75 },
    { name: 'ネオンの歓楽街', sky: 0x070b1e, fog: 0x0d1430, sun: 0x8fb4ff, sunI: 0.55, sunPos: [30, 40, -20], hemiSky: 0x5a70c8, hemiGround: 0x141020, hemiI: 0.65 },
    { name: '朝霧の港湾区', sky: 0x24383e, fog: 0x39545a, sun: 0xffe0b0, sunI: 1.1, sunPos: [45, 22, -25], hemiSky: 0xbfe0e0, hemiGround: 0x2a3430, hemiI: 0.85 },
    { name: '嵐の工業区', sky: 0x1c1a20, fog: 0x33303a, sun: 0xffc080, sunI: 0.8, sunPos: [-25, 34, -40], hemiSky: 0x9a94b0, hemiGround: 0x241e18, hemiI: 0.7 },
    { name: '真夜中の摩天楼', sky: 0x04060f, fog: 0x0a1024, sun: 0xaac4ff, sunI: 0.65, sunPos: [20, 48, -30], hemiSky: 0x4a5fa8, hemiGround: 0x100c18, hemiI: 0.6 }
  ];
  var TARGETS = [70, 75, 80, 85, 90]; // destruction % per district; clearing district 5 wins
  var TINTS = [0xffffff, 0xe8d8c0, 0xbcc8d8, 0xd8b8a8, 0x9fb4c8, 0xe0e0e0, 0xc8a898, 0xa8c0b8];

  var renderer, scene, camera, clock, sunLight, hemiLight, flashLight, groundMesh, cityGroup, skylineGroup;
  var facadeTex, asphaltTex, unitBox, roofMat, slabMat;
  var segments = [], buildings = [], props = [], projectiles = [], pendingBooms = [], fxList = [], scorches = [];
  var state = 'title'; // title | playing | clear | ending | result
  var score = 0, district = 1, timeLeft = 90, energy = 100, weaponIdx = 0;
  var combo = 0, comboTimer = 0, maxCombo = 0, destroyedCount = 0, shotsFired = 0;
  var totalValue = 0, destroyedValue = 0, scoreSent = false;
  var shake = 0, slowmoTimer = 0, hitstopTimer = 0, fovKick = 0, rollKick = 0, edgeGlow = 0, clearTimer = 0, endTimer = 0, endElapsed = 0, elapsed = 0, hintTimer = 0;
  var aiming = false, aimPoint = null, muted = false, rng = Math.random;
  var els = {}, aimRing, aimDot, raycaster, pools = {}, debris = null;
  var collapseSndAt = 0;

  function rand(a, b) { return a + rng() * (b - a); }
  function randi(a, b) { return Math.floor(rand(a, b + 1)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function audio() { return window.DC_AUDIO || null; }
  function snd(name) { var a = audio(); if (a && a[name]) { try { a[name].apply(a, Array.prototype.slice.call(arguments, 1)); } catch (e) {} } }
  function mulberry(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function adjustLayout() {
    var h = window.innerHeight >= 812 ? 98 : 74;
    document.documentElement.style.setProperty('--exclusion-height', h + 'px');
  }

  function buildDom() {
    var app = document.getElementById('app');
    app.innerHTML =
      '<div id="vignette"></div><div id="edgeGlow"></div><div id="flash"></div>' +
      '<div id="hud"><div id="hudTop">' +
        '<div class="hudBox" id="scoreBox"><div class="hudLabel">SCORE</div><div id="scoreVal">0</div></div>' +
        '<div class="hudBox"><div class="hudLabel">DISTRICT</div><div id="districtVal">1</div></div>' +
        '<div class="hudBox"><div class="hudLabel">TIME</div><div id="timerVal">120</div></div>' +
        '<button id="muteBtn" aria-label="音声切替">🔊</button>' +
      '</div>' +
      '<div id="destroyWrap"><div id="destroyHead"><span id="destroyLabel">破壊率</span><span id="destroyPct">0%</span></div>' +
      '<div id="destroyBar"><div id="destroyFill"></div><div id="destroyTarget"></div></div></div></div>' +
      '<div id="combo"><div id="comboNum">0</div><div id="comboLabel">CHAIN</div></div>' +
      '<div id="banner"><div id="bannerMain"></div><div id="bannerSub"></div></div>' +
      '<div id="hint">狙って、指を離すと発射！</div>' +
      '<div id="bottomUi"><div id="energyWrap"><span id="energyLabel">ENERGY</span><div id="energyBar"><div id="energyFill"></div></div></div>' +
      '<div id="weapons">' + WEAPONS.map(function (w, i) {
        return '<button class="weapon' + (i === 0 ? ' selected' : '') + '" data-i="' + i + '"><span class="wIcon">' + w.icon + '</span><span class="wName">' + w.name + '</span><span class="wCost">⚡' + w.cost + '</span></button>';
      }).join('') + '</div></div>' +
      '<div class="screen" id="titleScreen">' +
        '<h1 id="gameTitle">爆破都市</h1><div id="gameSub">DEMOLITION CITY</div>' +
        '<p id="titleDesc">街区を丸ごと吹き飛ばせ。<br>狙って指を離すだけ。土台と燃料タンクを狙って<br><b>連鎖爆発</b>と<b>崩壊</b>で<b>全5街区</b>を制圧せよ！</p>' +
        '<div id="weaponGuide">' + WEAPONS.map(function (w) { return '<div><span>' + w.icon + '</span>' + w.name + '<br>⚡' + w.cost + '</div>'; }).join('') + '</div>' +
        '<button class="bigBtn" id="startBtn">💥 爆破開始</button>' +
      '</div>' +
      '<div class="screen" id="resultScreen">' +
        '<h2 id="resultTitle">爆破完了</h2><div id="resultScoreLabel">FINAL SCORE</div><div id="resultScore">0</div>' +
        '<div id="resultStats">' +
          '<div><div class="rsLabel">到達街区</div><div class="rsVal" id="rsDistrict">1</div></div>' +
          '<div><div class="rsLabel">最大チェーン</div><div class="rsVal" id="rsCombo">0</div></div>' +
          '<div><div class="rsLabel">破壊したもの</div><div class="rsVal" id="rsDestroyed">0</div></div>' +
          '<div><div class="rsLabel">発射数</div><div class="rsVal" id="rsShots">0</div></div>' +
        '</div>' +
        '<button class="bigBtn" id="againBtn">もう一度爆破する</button>' +
      '</div>';
    ['hud', 'scoreVal', 'districtVal', 'timerVal', 'destroyFill', 'destroyPct', 'destroyLabel', 'destroyTarget', 'resultTitle', 'combo', 'comboNum', 'banner', 'bannerMain', 'bannerSub', 'hint', 'bottomUi', 'energyBar', 'energyFill', 'titleScreen', 'resultScreen', 'resultScore', 'rsDistrict', 'rsCombo', 'rsDestroyed', 'rsShots', 'flash', 'muteBtn', 'edgeGlow'].forEach(function (id) { els[id] = document.getElementById(id); });
    els.titleScreen.style.backgroundImage = 'url(' + BASE + 'assets/title.jpg)';
    els.weaponBtns = Array.prototype.slice.call(document.querySelectorAll('.weapon'));
    els.weaponBtns.forEach(function (btn) {
      btn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      btn.addEventListener('click', function () { selectWeapon(parseInt(btn.dataset.i, 10)); });
    });
    document.getElementById('startBtn').addEventListener('click', startRun);
    document.getElementById('againBtn').addEventListener('click', startRun);
    els.muteBtn.addEventListener('click', function () {
      var a = audio(); if (a && a.toggleMute) muted = a.toggleMute(); else muted = !muted;
      els.muteBtn.textContent = muted ? '🔇' : '🔊';
    });
  }

  function selectWeapon(i) {
    weaponIdx = i;
    els.weaponBtns.forEach(function (b, j) { b.classList.toggle('selected', j === i); });
    snd('ui');
    updateAimRing();
  }

  // ---------- particles ----------
  function makeSprite(soft) {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d');
    if (soft) {
      for (var i = 0; i < 14; i++) {
        var x = 32 + (Math.random() - 0.5) * 26, y = 32 + (Math.random() - 0.5) * 26, r = 9 + Math.random() * 15;
        var gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(255,255,255,0.20)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      }
    } else {
      var gr2 = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr2.addColorStop(0, 'rgba(255,255,255,1)'); gr2.addColorStop(0.35, 'rgba(255,255,255,0.65)'); gr2.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr2; g.fillRect(0, 0, 64, 64);
    }
    return new THREE.CanvasTexture(c);
  }
  function Pool(cap, tex, blending, opacity) {
    this.cap = cap; this.cursor = 0; this.items = [];
    this.pos = new Float32Array(cap * 3); this.col = new Float32Array(cap * 3);
    this.size = new Float32Array(cap); this.alpha = new Float32Array(cap);
    for (var i = 0; i < cap; i++) { this.items.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, grav: 0, drag: 0, size0: 1, grow: 0, alpha0: 1, r: 1, g: 1, b: 1, r2: 1, g2: 1, b2: 1 }); this.pos[i * 3 + 1] = -999; }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    var mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, uOpacity: { value: opacity } },
      vertexShader: 'attribute vec3 aColor; attribute float aSize; attribute float aAlpha; varying vec3 vC; varying float vA;' +
        'void main(){ vC=aColor; vA=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.0);' +
        'gl_PointSize=aSize*(320.0/max(1.0,-mv.z)); gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'uniform sampler2D map; uniform float uOpacity; varying vec3 vC; varying float vA;' +
        'void main(){ vec4 t=texture2D(map,gl_PointCoord); gl_FragColor=vec4(vC,t.a*vA*uOpacity); if(gl_FragColor.a<0.003) discard; }',
      transparent: true, depthWrite: false, blending: blending
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false; this.points.renderOrder = 20;
    scene.add(this.points);
  }
  Pool.prototype.spawn = function (x, y, z, vx, vy, vz, life, size, grow, grav, drag, c1, c2, alpha) {
    var i = this.cursor; this.cursor = (this.cursor + 1) % this.cap;
    var p = this.items[i];
    p.life = life; p.maxLife = life; p.vx = vx; p.vy = vy; p.vz = vz; p.grav = grav; p.drag = drag;
    p.size0 = size; p.grow = grow; p.alpha0 = alpha;
    p.r = c1.r; p.g = c1.g; p.b = c1.b; p.r2 = c2.r; p.g2 = c2.g; p.b2 = c2.b;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
  };
  Pool.prototype.update = function (dt) {
    for (var i = 0; i < this.cap; i++) {
      var p = this.items[i];
      if (p.life <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      p.life -= dt;
      if (p.life <= 0) { this.alpha[i] = 0; this.size[i] = 0; this.pos[i * 3 + 1] = -999; continue; }
      var t = 1 - p.life / p.maxLife;
      p.vy -= p.grav * dt;
      var dr = Math.max(0, 1 - p.drag * dt); p.vx *= dr; p.vy *= dr; p.vz *= dr;
      this.pos[i * 3] += p.vx * dt; this.pos[i * 3 + 1] += p.vy * dt; this.pos[i * 3 + 2] += p.vz * dt;
      if (this.pos[i * 3 + 1] < 0.3) this.pos[i * 3 + 1] = 0.3;
      this.col[i * 3] = lerp(p.r, p.r2, t); this.col[i * 3 + 1] = lerp(p.g, p.g2, t); this.col[i * 3 + 2] = lerp(p.b, p.b2, t);
      this.size[i] = p.size0 * (1 + p.grow * t);
      this.alpha[i] = p.alpha0 * (t < 0.12 ? t / 0.12 : 1 - Math.pow((t - 0.12) / 0.88, 1.6));
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aColor.needsUpdate = true;
    this.points.geometry.attributes.aSize.needsUpdate = true;
    this.points.geometry.attributes.aAlpha.needsUpdate = true;
  };
  var C = function (hex) { return new THREE.Color(hex); };
  var COL = {
    fire1: C(0xfff3b0), fire2: C(0xff4400), fire3: C(0xff9500),
    smoke1: C(0x4a4038), smoke2: C(0x1c1815), dust1: C(0xc8a878), dust2: C(0x8a7455),
    spark1: C(0xffffff), spark2: C(0xffaa00),
    glass1: C(0xd8f2ff), glass2: C(0x4a7a9a)
  };

  // ---------- debris / rubble ----------
  var rubbleGrid = null; // heightmap so chunks pile up instead of sinking into each other
  function rubbleCell(x, z) {
    var gx = Math.floor((x + 28.8) / 2.4), gz = Math.floor((z + 21.6) / 2.4);
    if (gx < 0 || gx >= 24 || gz < 0 || gz >= 18) return -1;
    return gz * 24 + gx;
  }
  function rubbleHeight(x, z) { var i = rubbleCell(x, z); return i < 0 || !rubbleGrid ? 0 : rubbleGrid[i]; }
  function initDebris() {
    rubbleGrid = new Float32Array(24 * 18);
    var cap = 600;
    var mesh = new THREE.InstancedMesh(unitBox, new THREE.MeshLambertMaterial({ color: 0xffffff }), cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.castShadow = false;
    var items = [];
    var dummy = new THREE.Object3D(); dummy.position.set(0, -999, 0); dummy.scale.setScalar(0.001); dummy.updateMatrix();
    for (var i = 0; i < cap; i++) { items.push({ life: 0, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, ax: 0, ay: 0, az: 0, s: 1, sx: 1, sy: 1, sz: 1, big: false, piled: false, settled: false }); mesh.setMatrixAt(i, dummy.matrix); mesh.setColorAt(i, C(0x999999)); }
    scene.add(mesh);
    debris = { mesh: mesh, items: items, cursor: 0, dummy: dummy };
  }
  function spawnDebris(x, y, z, count, power, colorHex) {
    if (!debris) return;
    var col = C(colorHex);
    for (var n = 0; n < count; n++) {
      var i = debris.cursor; debris.cursor = (debris.cursor + 1) % debris.items.length;
      var d = debris.items[i];
      var a = Math.random() * Math.PI * 2, sp = (0.3 + Math.random()) * power;
      d.life = rand(2.2, 4); d.settled = false;
      d.x = x + rand(-1, 1); d.y = y + rand(-0.5, 1); d.z = z + rand(-1, 1);
      d.vx = Math.cos(a) * sp; d.vz = Math.sin(a) * sp; d.vy = rand(2, 7) * (power / 6 + 0.4);
      d.rx = rand(0, 3); d.ry = rand(0, 3); d.rz = rand(0, 3);
      d.ax = rand(-6, 6); d.ay = rand(-6, 6); d.az = rand(-6, 6);
      d.s = rand(0.25, 1.1); d.sx = d.s; d.sy = d.s * 0.7; d.sz = d.s; d.big = false; d.piled = false;
      debris.mesh.setColorAt(i, col.clone().multiplyScalar(rand(0.55, 1.05)));
    }
    if (debris.mesh.instanceColor) debris.mesh.instanceColor.needsUpdate = true;
  }
  function spawnChunks(x, y, z, count, power, colorHex) {
    // large persistent rubble: flies, tumbles, bounces, piles up, stays for the district
    if (!debris) return;
    var col = C(colorHex);
    for (var n = 0; n < count; n++) {
      var i = debris.cursor; debris.cursor = (debris.cursor + 1) % debris.items.length;
      var d = debris.items[i];
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random() * 0.9) * power;
      d.life = 9999; d.settled = false; d.big = true; d.piled = false;
      d.x = x + rand(-2.4, 2.4); d.y = y + rand(-0.6, 0.9); d.z = z + rand(-1.8, 1.8);
      d.vx = Math.cos(a) * sp; d.vz = Math.sin(a) * sp; d.vy = rand(1.5, 5.5);
      d.rx = rand(0, 3); d.ry = rand(0, 3); d.rz = rand(0, 3);
      d.ax = rand(-4.5, 4.5); d.ay = rand(-4.5, 4.5); d.az = rand(-4.5, 4.5);
      d.sx = rand(1.1, 2.6); d.sy = rand(0.7, 1.5); d.sz = rand(1.1, 2.4); d.s = d.sx;
      debris.mesh.setColorAt(i, col.clone().multiplyScalar(rand(0.4, 0.85)));
    }
    if (debris.mesh.instanceColor) debris.mesh.instanceColor.needsUpdate = true;
  }
  function updateDebris(dt) {
    if (!debris) return;
    for (var i = 0; i < debris.items.length; i++) {
      var d = debris.items[i];
      if (d.life <= 0) continue;
      if (d.life < 9000) d.life -= dt;
      if (!d.settled) {
        d.vy -= 22 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        d.rx += d.ax * dt; d.ry += d.ay * dt; d.rz += d.az * dt;
        var ground = (d.big ? rubbleHeight(d.x, d.z) : 0) + d.sy * 0.5;
        if (d.y < ground) {
          d.y = ground;
          var impact = Math.abs(d.vy);
          if (impact > 4) {
            d.vy *= -0.3; d.vx *= 0.55; d.vz *= 0.55; d.ax *= 0.5; d.ay *= 0.5; d.az *= 0.5;
            if (d.big && impact > 7) {
              if (state === 'playing' || state === 'clear' || state === 'ending') score += Math.round(impact * 2);
              pools.dust.spawn(d.x, d.y + 0.4, d.z, rand(-1.5, 1.5), rand(0.6, 1.8), rand(-1.5, 1.5),
                rand(0.8, 1.6), rand(2.4, 4.2), 2, 0.3, 1.1, COL.dust1, COL.dust2, 0.5);
              if (elapsed - collapseSndAt > 0.18) { collapseSndAt = elapsed; snd('collapse', clamp(impact / 22, 0.15, 0.6)); }
            }
          } else {
            d.settled = true;
            if (d.big && !d.piled) {
              d.piled = true;
              var ci = rubbleCell(d.x, d.z);
              if (ci >= 0 && rubbleGrid) rubbleGrid[ci] = Math.min(3.2, rubbleGrid[ci] + d.sy * 0.5);
            }
          }
        }
      }
      var shrink = (d.life < 9000 && d.life < 0.5) ? Math.max(0.001, d.life / 0.5) : 1;
      debris.dummy.position.set(d.x, d.life <= 0 ? -999 : d.y, d.z);
      debris.dummy.rotation.set(d.rx, d.ry, d.rz);
      debris.dummy.scale.set(d.sx * shrink, d.sy * shrink, d.sz * shrink);
      debris.dummy.updateMatrix();
      debris.mesh.setMatrixAt(i, debris.dummy.matrix);
    }
    debris.mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- city ----------
  function clearProjectiles() {
    // projectile meshes live directly in the scene, not in cityGroup
    projectiles.forEach(function (p) { if (p.mesh) scene.remove(p.mesh); });
    projectiles = [];
  }
  function clearFx() {
    fxList.forEach(function (fx) {
      if (fx.mesh) { scene.remove(fx.mesh); fx.mesh.geometry.dispose(); fx.mesh.material.dispose(); }
      if (fx.el) fx.el.remove();
    });
    fxList = [];
  }
  function clearCity() {
    if (cityGroup) {
      scene.remove(cityGroup);
      cityGroup.traverse(function (o) {
        if (o.isMesh && o.material && o.material !== roofMat && o.material !== slabMat) {
          (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { if (m !== roofMat && m !== slabMat) m.dispose(); });
        }
      });
    }
    cityGroup = new THREE.Group(); scene.add(cityGroup);
    segments = []; buildings = []; props = []; pendingBooms = [];
    clearProjectiles(); clearFx();
    scorches.forEach(function (s) { scene.remove(s); }); scorches = [];
    if (rubbleGrid) rubbleGrid.fill(0);
    if (debris) debris.items.forEach(function (d) { d.life = 0; d.y = -999; d.settled = false; d.piled = false; });
    totalValue = 0; destroyedValue = 0;
  }
  function addSlab(x, z, w, d) {
    var m = new THREE.Mesh(unitBox, slabMat);
    m.scale.set(w + 1.6, 0.35, d + 1.6); m.position.set(x, 0.17, z);
    m.receiveShadow = true; cityGroup.add(m);
  }
  function makeBuilding(x, z, maxFloors) {
    var w = rand(7, 9.2), d = rand(6, 7.8);
    var centerBoost = 1 - Math.min(1, Math.sqrt(x * x + z * z) / 34);
    var floors = Math.max(4, Math.round(rand(5, maxFloors) * (0.8 + centerBoost * 0.55)));
    var tint = TINTS[randi(0, TINTS.length - 1)];
    var tex = facadeTex.clone(); tex.needsUpdate = true;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(Math.max(1, Math.round(w / 5)), 1);
    var baseMat = new THREE.MeshLambertMaterial({ map: tex, color: tint });
    var b = { x: x, z: z, w: w, d: d, segments: [], tint: tint };
    var floorH = 2.5;
    for (var f = 0; f < floors; f++) {
      var side = baseMat.clone();
      var mesh = new THREE.Mesh(unitBox, [side, side, roofMat, roofMat, side, side]);
      mesh.scale.set(w, floorH * 0.97, d);
      mesh.position.set(x, floorH * (f + 0.5) + 0.3, z);
      mesh.castShadow = true; mesh.receiveShadow = true;
      cityGroup.add(mesh);
      var hp = (230 + floors * 5 + district * 24) * (f === 0 ? 0.62 : f === 1 ? 0.85 : 1); // base floors are the weak point
      var seg = { mesh: mesh, building: b, floor: f, floorH: floorH, hp: hp, maxHp: hp, alive: true, falling: false, delay: 0, vy: 0, vx: 0, vz: 0, rx: 0, rz: 0, tint: tint, value: 100, burning: 0, credited: 0, dying: false, dyingT: 0, dyingDur: 0.45, tiltX: 0, tiltZ: 0, origScale: null };
      mesh.userData.seg = seg;
      b.segments.push(seg); segments.push(seg); totalValue += seg.value;
    }
    // rooftop clutter: water tank / AC units (visual, rides the top floor)
    if (rng() < 0.75) {
      var topY = floorH * floors + 0.3;
      var hut = new THREE.Mesh(unitBox, new THREE.MeshLambertMaterial({ color: 0x8a8078 }));
      hut.scale.set(rand(1.6, 2.6), 1.1, rand(1.6, 2.4));
      hut.position.set(x + rand(-w / 4, w / 4), topY + 0.55, z + rand(-d / 4, d / 4));
      hut.castShadow = true; cityGroup.add(hut);
      b.roofHut = hut;
    }
    buildings.push(b);
    addSlab(x, z, w, d);
    return b;
  }
  function addProp(kind, x, z, mesh, hp, radius, dmg, value) {
    mesh.position.x += x; mesh.position.z += z;
    cityGroup.add(mesh);
    var p = { kind: kind, x: x, z: z, y: mesh.position.y || 1, mesh: mesh, hp: hp, alive: true, triggered: false, radius: radius, dmg: dmg, value: value };
    props.push(p); totalValue += value;
    return p;
  }
  function makeTank(x, z, big) {
    var g = new THREE.Group();
    var r = big ? 1.7 : 1.25, h = big ? 4.6 : 3.4;
    var body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 18), new THREE.MeshLambertMaterial({ color: rng() < 0.5 ? 0xc23a22 : 0xd8d4cc }));
    body.position.y = h / 2 + 0.3; body.castShadow = true; g.add(body);
    var cap = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), body.material);
    cap.position.y = h + 0.3; cap.scale.y = 0.45; g.add(cap);
    var stripe = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.5, 18), new THREE.MeshLambertMaterial({ color: 0xffc21a }));
    stripe.position.y = h * 0.62; g.add(stripe);
    return addProp('tank', x, z, g, 42, big ? 6.2 : 5.2, big ? 82 : 66, 220);
  }
  function makeCar(x, z, rotY) {
    var g = new THREE.Group();
    var colors = [0xb03028, 0x2850a0, 0xd8d8d8, 0x222226, 0xc8a028, 0x3a7a4a, 0x888c94];
    var mat = new THREE.MeshLambertMaterial({ color: colors[randi(0, colors.length - 1)] });
    var body = new THREE.Mesh(unitBox, mat); body.scale.set(2.5, 0.62, 1.25); body.position.y = 0.62; body.castShadow = true; g.add(body);
    var cabin = new THREE.Mesh(unitBox, new THREE.MeshLambertMaterial({ color: 0x141a22 })); cabin.scale.set(1.35, 0.55, 1.12); cabin.position.set(-0.1, 1.18, 0); g.add(cabin);
    var wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 10);
    var wheelMat = new THREE.MeshLambertMaterial({ color: 0x101012 });
    [[-0.85, 0.62], [0.85, 0.62], [-0.85, -0.62], [0.85, -0.62]].forEach(function (p) {
      var wh = new THREE.Mesh(wheelGeo, wheelMat); wh.rotation.x = Math.PI / 2; wh.position.set(p[0], 0.34, p[1]); g.add(wh);
    });
    g.rotation.y = rotY;
    return addProp('car', x, z, g, 22, 3.1, 48, 90);
  }
  function makeDepot(x, z) {
    addSlab(x, z, 8, 6.4);
    makeTank(x - 2.2, z - 1.5, true); makeTank(x + 2.2, z - 1.5, false);
    makeTank(x - 2.2, z + 1.8, false); makeTank(x + 2.3, z + 1.8, true);
    makeCar(x, z + 0.2, rand(0, 3));
  }
  function makeParking(x, z) {
    addSlab(x, z, 8.4, 6.8);
    for (var i = 0; i < 6; i++) makeCar(x - 3 + (i % 3) * 3, z - 1.9 + Math.floor(i / 3) * 3.8, (rng() < 0.5 ? 0 : Math.PI) + rand(-0.12, 0.12));
    if (rng() < 0.6) makeTank(x + 3.4, z + 2.6, false);
  }
  function makeGasStation(x, z) {
    addSlab(x, z, 8.6, 6.8);
    var canopy = new THREE.Mesh(unitBox, new THREE.MeshLambertMaterial({ color: 0xe8e4da }));
    canopy.scale.set(7.6, 0.4, 5); canopy.position.set(x, 4.4, z - 0.6); canopy.castShadow = true; cityGroup.add(canopy);
    var trim = new THREE.Mesh(unitBox, new THREE.MeshLambertMaterial({ color: 0xd83a1e }));
    trim.scale.set(7.7, 0.5, 5.1); trim.position.set(x, 4.15, z - 0.6); cityGroup.add(trim);
    [[-3.3, -2.6], [3.3, -2.6], [-3.3, 1.4], [3.3, 1.4]].forEach(function (p) {
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 4.2, 8), new THREE.MeshLambertMaterial({ color: 0x9aa0a8 }));
      pole.position.set(x + p[0], 2.1, z + p[1]); cityGroup.add(pole);
    });
    makeTank(x - 2.6, z + 2.4, false); makeTank(x + 0.2, z + 2.5, true); makeTank(x + 2.8, z + 2.4, false);
    makeCar(x - 1.6, z - 0.8, 0.1); makeCar(x + 1.9, z - 0.6, Math.PI - 0.1);
  }
  function generateDistrict(n) {
    clearCity();
    rng = mulberry(1234567 + n * 99991 + Math.floor(Math.random() * 100000));
    var pal = DISTRICTS[(n - 1) % DISTRICTS.length];
    scene.background = C(pal.sky);
    scene.fog = new THREE.Fog(pal.fog, 70, 165);
    sunLight.color.set(pal.sun); sunLight.intensity = pal.sunI;
    sunLight.position.set(pal.sunPos[0], pal.sunPos[1], pal.sunPos[2]);
    hemiLight.color.set(pal.hemiSky); hemiLight.groundColor.set(pal.hemiGround); hemiLight.intensity = pal.hemiI;
    var maxFloors = Math.min(17, 10 + n);
    var cols = [-21.5, -10.8, 0, 10.8, 21.5], rows = [-13.5, -4.6, 4.6, 13.5];
    var lots = [];
    cols.forEach(function (x) { rows.forEach(function (z) { lots.push([x + rand(-0.7, 0.7), z + rand(-0.5, 0.5)]); }); });
    // guarantee explosive lots so chains are always available
    var specialIdx = {};
    var specials = ['depot', 'gas', 'parking'];
    for (var s = 0; s < 3 + Math.min(2, n - 1); s++) {
      var idx = randi(0, lots.length - 1);
      if (!specialIdx[idx]) specialIdx[idx] = specials[s % specials.length];
    }
    lots.forEach(function (lot, i) {
      var kind = specialIdx[i];
      if (!kind) { var r = rng(); kind = r < 0.82 ? 'building' : (r < 0.86 ? 'depot' : (r < 0.94 ? 'parking' : 'gas')); }
      if (kind === 'building') makeBuilding(lot[0], lot[1], maxFloors);
      else if (kind === 'depot') makeDepot(lot[0], lot[1]);
      else if (kind === 'parking') makeParking(lot[0], lot[1]);
      else makeGasStation(lot[0], lot[1]);
    });
    // street cars between lots
    for (var c = 0; c < 7; c++) {
      makeCar(rand(-25, 25), [-9, 0, 9][randi(0, 2)] + rand(-0.8, 0.8), rng() < 0.5 ? 0 : Math.PI);
    }
  }
  function buildSkyline() {
    skylineGroup = new THREE.Group(); scene.add(skylineGroup);
    var tex = facadeTex.clone(); tex.needsUpdate = true; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(2, 6);
    for (var i = 0; i < 46; i++) {
      var a = (i / 46) * Math.PI * 2 + rand(-0.05, 0.05);
      var dist = rand(72, 98);
      var h = rand(16, 44);
      var mat = new THREE.MeshLambertMaterial({ map: tex, color: C(0x5a6070).multiplyScalar(rand(0.5, 1)) });
      var m = new THREE.Mesh(unitBox, mat);
      m.scale.set(rand(9, 16), h, rand(9, 16));
      m.position.set(Math.cos(a) * dist, h / 2 - 1, Math.sin(a) * dist - 8);
      m.rotation.y = -a;
      skylineGroup.add(m);
    }
  }

  // ---------- explosion & destruction ----------
  function addScore(base, x, y, z) {
    var mult = 1 + Math.min(combo, 60) * 0.05;
    var gained = Math.round(base * mult);
    score += gained;
    if (base >= 200 || combo > 0 && combo % 12 === 0) scorePop('+' + gained.toLocaleString(), x, y, z, base >= 200 ? 22 : 17);
    return gained;
  }
  function bumpCombo() {
    combo++; comboTimer = 2.6;
    if (combo > maxCombo) maxCombo = combo;
    if (combo === 10 || combo === 25 || combo === 50 || combo === 80) {
      showBanner(combo + ' CHAIN!', combo >= 50 ? '街が崩れていく……！' : '連鎖が止まらない！', 1.1);
      snd('chain', combo);
    }
  }
  function scorePop(text, x, y, z, size) {
    var v = new THREE.Vector3(x, y, z).project(camera);
    if (v.z > 1) return;
    var el = document.createElement('div');
    el.className = 'scorePop'; el.textContent = text; el.style.fontSize = size + 'px';
    el.style.left = ((v.x * 0.5 + 0.5) * window.innerWidth) + 'px';
    el.style.top = ((-v.y * 0.5 + 0.5) * window.innerHeight) + 'px';
    document.getElementById('app').appendChild(el);
    fxList.push({ kind: 'pop', el: el, t: 0, dur: 0.9, y0: parseFloat(el.style.top) });
  }
  function explosionFx(pos, radius, kind) {
    var i, a, sp;
    var fireN = Math.min(220, Math.round(radius * 16));
    for (i = 0; i < fireN; i++) {
      a = Math.random() * Math.PI * 2; sp = rand(2, radius * 1.5);
      pools.fire.spawn(pos.x + rand(-1, 1), pos.y + rand(-0.5, 1.5), pos.z + rand(-1, 1),
        Math.cos(a) * sp, rand(1, radius * 0.9), Math.sin(a) * sp,
        rand(0.45, 1.05), rand(2.2, 4.6) * (0.6 + radius / 10), 1.6, -2, 1.6,
        Math.random() < 0.4 ? COL.fire1 : COL.fire3, COL.fire2, 0.95);
    }
    var smokeN = Math.min(90, Math.round(radius * 8));
    for (i = 0; i < smokeN; i++) {
      a = Math.random() * Math.PI * 2; sp = rand(0.5, radius * 0.55);
      pools.smoke.spawn(pos.x + rand(-1.5, 1.5), pos.y + rand(0, 2.5), pos.z + rand(-1.5, 1.5),
        Math.cos(a) * sp, rand(2.2, 5), Math.sin(a) * sp,
        rand(2, 4.6), rand(3.5, 7), 2.2, -0.6, 0.55,
        Math.random() < 0.5 ? COL.smoke1 : COL.smoke2, COL.smoke2, 0.5);
    }
    var dustN = Math.min(110, Math.round(radius * 10));
    for (i = 0; i < dustN; i++) {
      a = Math.random() * Math.PI * 2; sp = rand(radius * 0.7, radius * 1.7);
      pools.dust.spawn(pos.x, Math.max(0.6, pos.y * 0.35), pos.z,
        Math.cos(a) * sp, rand(0.4, 2.4), Math.sin(a) * sp,
        rand(0.9, 2.2), rand(2.6, 5.2), 2.4, 0.4, 1.7, COL.dust1, COL.dust2, 0.55);
    }
    var sparkN = Math.min(160, Math.round(radius * 13));
    for (i = 0; i < sparkN; i++) {
      a = Math.random() * Math.PI * 2; sp = rand(6, radius * 2.6);
      pools.sparks.spawn(pos.x, pos.y + 0.5, pos.z,
        Math.cos(a) * sp, rand(3, 13), Math.sin(a) * sp,
        rand(0.4, 1.1), rand(0.5, 1.1), 0, 20, 0.25, COL.spark1, COL.spark2, 1);
    }
    spawnDebris(pos.x, Math.max(1, pos.y), pos.z, Math.min(46, Math.round(radius * 4)), radius * 0.85, 0x9a8d80);
    // fireball sphere
    var fb = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshBasicMaterial({ color: kind === 'orbital' ? 0xcfe6ff : 0xff8a2a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    fb.position.copy(pos); fb.renderOrder = 25; scene.add(fb);
    fxList.push({ kind: 'fireball', mesh: fb, t: 0, dur: 0.5 + radius * 0.035, max: radius * 0.95 });
    // shockwave ring
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48),
      new THREE.MeshBasicMaterial({ color: 0xffe0b8, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(pos.x, 0.4, pos.z); ring.renderOrder = 24; scene.add(ring);
    fxList.push({ kind: 'ring', mesh: ring, t: 0, dur: 0.65, max: radius * 2.1 });
    // scorch mark
    if (pos.y < 4) {
      var sc = new THREE.Mesh(new THREE.CircleGeometry(radius * rand(0.55, 0.8), 24),
        new THREE.MeshBasicMaterial({ color: 0x0d0a08, transparent: true, opacity: 0.62, depthWrite: false }));
      sc.rotation.x = -Math.PI / 2; sc.rotation.z = rand(0, 3);
      sc.position.set(pos.x, 0.42 + scorches.length * 0.004, pos.z); sc.renderOrder = 2;
      scene.add(sc); scorches.push(sc);
      if (scorches.length > 46) { var old = scorches.shift(); scene.remove(old); }
    }
    // rising dust column
    for (i = 0; i < Math.min(26, Math.round(radius * 2.4)); i++) {
      pools.smoke.spawn(pos.x + rand(-radius * 0.3, radius * 0.3), pos.y + rand(0, 3), pos.z + rand(-radius * 0.3, radius * 0.3),
        rand(-0.7, 0.7), rand(6, 11), rand(-0.7, 0.7),
        rand(1.6, 3.2), rand(3, 5.6), 2.6, -1.2, 0.7, COL.dust1, COL.smoke2, 0.5);
    }
    if (pos.y < 4) {
      var rim = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 36),
        new THREE.MeshBasicMaterial({ color: 0x6a5138, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
      rim.rotation.x = -Math.PI / 2; rim.position.set(pos.x, 0.44, pos.z);
      rim.scale.setScalar(radius * 0.85); rim.renderOrder = 2; scene.add(rim); scorches.push(rim);
      if (scorches.length > 46) { var oldRim = scorches.shift(); scene.remove(oldRim); }
    }
    if (radius >= 8) {
      fovKick = Math.min(9, fovKick + (radius - 6) * 1.1);
      rollKick = clamp(rollKick + (Math.random() < 0.5 ? -1 : 1) * radius * 0.006, -0.09, 0.09);
      edgeGlow = Math.min(1, edgeGlow + radius * 0.07);
    }
    if (radius >= 10) hitstopTimer = Math.max(hitstopTimer, 0.07);
    flashLight.position.set(pos.x, pos.y + 3, pos.z);
    flashLight.intensity = Math.min(3.2, radius * 0.34);
    shake = Math.min(1.9, shake + radius * 0.062);
    if (radius >= 10) els.flash.style.opacity = String(Math.min(0.55, radius * 0.032));
    snd('explosion', radius / 6);
  }
  function destroySegment(seg, fromPos, scoreScale) {
    if (!seg.alive) return;
    seg.alive = false; seg.falling = false;
    // crumble in place over ~0.45s (shrink, sink, tilt, shed debris) instead of vanishing
    seg.dying = true; seg.dyingT = 0; seg.dyingDur = rand(0.55, 0.8);
    seg.origScale = seg.mesh.scale.clone();
    seg.tiltX = rand(-0.9, 0.9); seg.tiltZ = rand(-0.9, 0.9);
    seg.mesh.material[0].color.set(seg.tint).multiplyScalar(0.32);
    destroyedValue += seg.value - (seg.credited || 0); destroyedCount++;
    /* no energy refund for floors: shots must be chosen */
    bumpCombo();
    addScore(seg.value * (scoreScale || 1), seg.mesh.position.x, seg.mesh.position.y + 1, seg.mesh.position.z);
    var p = seg.mesh.position;
    spawnDebris(p.x, p.y, p.z, 10, 6.5, seg.tint);
    spawnChunks(p.x, p.y, p.z, 4, 4.2, seg.tint);
    for (var i = 0; i < 10; i++) {
      pools.dust.spawn(p.x + rand(-seg.building.w / 2, seg.building.w / 2), p.y + rand(-1, 1), p.z + rand(-seg.building.d / 2, seg.building.d / 2),
        rand(-2, 2), rand(0.5, 2.5), rand(-2, 2), rand(1, 2.4), rand(3, 5.6), 2, 0.3, 1, COL.dust1, COL.dust2, 0.5);
    }
    for (var j = 0; j < 7; j++) {
      pools.fire.spawn(p.x + rand(-2.4, 2.4), p.y + rand(-0.8, 0.8), p.z + rand(-2, 2),
        rand(-2.4, 2.4), rand(1, 4), rand(-2.4, 2.4), rand(0.4, 0.9), rand(2, 3.8), 1.4, -2, 1.4, COL.fire3, COL.fire2, 0.9);
    }
    for (var gI = 0; gI < 14; gI++) {
      var ga = Math.random() * Math.PI * 2, gsp = rand(4, 11);
      pools.sparks.spawn(p.x + rand(-seg.building.w / 2, seg.building.w / 2), p.y + rand(-0.8, 0.8), p.z + rand(-seg.building.d / 2, seg.building.d / 2),
        Math.cos(ga) * gsp, rand(1, 7), Math.sin(ga) * gsp,
        rand(0.5, 1.1), rand(0.7, 1.4), 0, 18, 0.2, COL.glass1, COL.glass2, 0.95);
    }
    if (seg.building.roofHut && seg.floor === seg.building.segments.length - 1) {
      seg.building.roofHut.userData.falling = true;
    }
    checkSupports(fromPos);
    checkClear();
  }
  function checkSupports(fromPos) {
    buildings.forEach(function (b) {
      // find the first floor whose support below is gone or falling
      var gap = -1;
      for (var f = 1; f < b.segments.length; f++) {
        var seg = b.segments[f], below = b.segments[f - 1];
        if (seg.alive && !seg.falling && (!below.alive || below.falling)) { gap = f; break; }
      }
      // also: ground floor gone while floor 1 somehow already falling handled above;
      // if the lowest surviving floor is above ground, it falls too
      if (gap < 0) {
        for (var f2 = 1; f2 < b.segments.length; f2++) {
          if (b.segments[f2].alive && !b.segments[f2].falling && !b.segments[0].alive) { gap = f2; break; }
        }
      }
      if (gap > 0) {
        for (var g = gap; g < b.segments.length; g++) {
          var s2 = b.segments[g];
          if (!s2.alive || s2.falling) continue;
          s2.falling = true; s2.delay = (g - gap) * 0.03 + 0.02;
          s2.vy = -0.6;
          var dx = b.x - (fromPos ? fromPos.x : b.x), dz = b.z - (fromPos ? fromPos.z : b.z);
          var len = Math.sqrt(dx * dx + dz * dz) || 1;
          s2.vx = dx / len * rand(0.4, 1.3); s2.vz = dz / len * rand(0.4, 1.3);
          s2.rx = rand(-0.22, 0.22); s2.rz = rand(-0.22, 0.22);
        }
        if (b.roofHut) b.roofHut.userData.falling = true;
      }
    });
  }
  function explode(pos, radius, dmg, kind) {
    explosionFx(pos, radius, kind);
    if (dmg > 0) {
      var touchedBuildings = false;
      segments.forEach(function (seg) {
        if (!seg.alive || seg.falling) return;
        var p = seg.mesh.position;
        var dx = p.x - pos.x, dy = p.y - pos.y, dz = p.z - pos.z;
        var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        var eff = Math.max(0, dist - Math.max(seg.building.w, seg.building.d) * 0.34);
        if (eff >= radius) return;
        var fall = Math.pow(1 - eff / radius, 0.65);
        seg.hp -= dmg * (0.25 + 0.75 * fall);
        touchedBuildings = true;
        if (seg.hp <= 0) destroySegment(seg, pos, 1);
        else {
          var creditTarget = seg.value * 0.35 * (1 - clamp(seg.hp / seg.maxHp, 0, 1));
          if (creditTarget > seg.credited) { destroyedValue += creditTarget - seg.credited; seg.credited = creditTarget; }
          var ratio = clamp(seg.hp / seg.maxHp, 0, 1);
          var side = seg.mesh.material[0];
          side.color.set(seg.tint).multiplyScalar(0.35 + 0.65 * ratio);
          if (ratio < 0.45) { seg.burning = 6; seg.mesh.rotation.z = rand(-0.02, 0.02); seg.mesh.rotation.x = rand(-0.015, 0.015); }
        }
      });
      props.forEach(function (prop) {
        if (!prop.alive || prop.triggered) return;
        var dx = prop.x - pos.x, dy = prop.y - pos.y, dz = prop.z - pos.z;
        var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist >= radius + 1.2) return;
        prop.hp -= dmg * (0.35 + 0.65 * Math.max(0, 1 - dist / (radius + 1.2)));
        if (prop.hp <= 0) triggerProp(prop);
      });
      if (touchedBuildings) checkSupports(pos);
    }
    checkClear();
  }
  function triggerProp(prop) {
    if (prop.triggered || !prop.alive) return;
    prop.triggered = true;
    var delay = prop.kind === 'tank' ? rand(0.14, 0.42) : rand(0.05, 0.22);
    pendingBooms.push({ t: delay, prop: prop });
    for (var i = 0; i < 8; i++) {
      pools.fire.spawn(prop.x + rand(-0.8, 0.8), prop.y + rand(0, 1.4), prop.z + rand(-0.8, 0.8),
        rand(-1.4, 1.4), rand(2, 5), rand(-1.4, 1.4), rand(0.3, 0.7), rand(1.6, 3), 1.2, -2, 1.2, COL.fire1, COL.fire2, 0.95);
    }
  }
  function detonateProp(prop) {
    if (!prop.alive) return;
    prop.alive = false;
    prop.mesh.visible = false;
    destroyedValue += prop.value; destroyedCount++;
    energy = Math.min(100, energy + (prop.kind === 'tank' ? 10 : 4)); // chaining props refuels you
    bumpCombo();
    addScore(prop.value, prop.x, prop.y + 2, prop.z);
    spawnDebris(prop.x, prop.y + 0.6, prop.z, prop.kind === 'tank' ? 20 : 12, 7, prop.kind === 'tank' ? 0xb04028 : 0x555a60);
    explode(new THREE.Vector3(prop.x, prop.y + 0.8, prop.z), prop.radius, prop.dmg, prop.kind);
  }
  function destructionPct() { return totalValue > 0 ? destroyedValue / totalValue * 100 : 0; }
  function targetPct() { return TARGETS[Math.min(district, 5) - 1]; }
  function endingBusy() {
    // shots fired before time-up, their chain explosions and falling floors
    return projectiles.length > 0 ||
      pendingBooms.some(function (pb) { return !!pb.prop; }) ||
      segments.some(function (seg) { return seg.alive && seg.falling; });
  }
  function checkClear() {
    // a last shot / chain landing during 'ending' can still clear the district
    if (state !== 'playing' && state !== 'ending') return;
    if (destructionPct() >= targetPct()) {
      state = 'clear'; clearTimer = 2.6;
      combo = 0; comboTimer = 0; // combo does not carry into the next district
      var bonus = 5000 * district;
      score += bonus; timeLeft = Math.min(110, timeLeft + 20);
      showBanner(district >= 5 ? '全街区制圧！！' : '街区制圧！', 'ボーナス +' + bonus.toLocaleString() + (district >= 5 ? '' : '　／　時間 +20秒'), 2.4);
      slowmoTimer = Math.max(slowmoTimer, 0.7);
      snd('chain', 60);
      for (var i = 0; i < 5; i++) {
        pendingBooms.push({ t: 0.25 + i * 0.32, fxOnly: new THREE.Vector3(rand(-22, 22), rand(6, 18), rand(-14, 14)), radius: rand(5, 8) });
      }
    }
  }

  // ---------- weapons ----------
  function makeProjectileMesh(kind) {
    var g = new THREE.Group();
    if (kind === 'missile') {
      var body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 2.4, 10), new THREE.MeshLambertMaterial({ color: 0xd8dce2 }));
      body.rotation.x = Math.PI / 2; g.add(body);
      var nose = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.8, 10), new THREE.MeshLambertMaterial({ color: 0xc23a22 }));
      nose.rotation.x = Math.PI / 2; nose.position.z = 1.6; g.add(nose);
      for (var i = 0; i < 4; i++) {
        var fin = new THREE.Mesh(unitBox, new THREE.MeshLambertMaterial({ color: 0x8a9098 }));
        fin.scale.set(0.06, 0.85, 0.6); fin.position.z = -1.05;
        fin.rotation.z = i * Math.PI / 2;
        var holder = new THREE.Group(); holder.rotation.z = i * Math.PI / 2;
        fin.position.y = 0.42; holder.add(fin); g.add(holder);
      }
    } else if (kind === 'thermo') {
      var tb = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 3.4, 14), new THREE.MeshLambertMaterial({ color: 0x4a5058 }));
      tb.rotation.x = Math.PI / 2; g.add(tb);
      var tn = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.4, 14), new THREE.MeshLambertMaterial({ color: 0x2e333a }));
      tn.rotation.x = Math.PI / 2; tn.position.z = 2.4; g.add(tn);
      var band = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 0.55, 14), new THREE.MeshLambertMaterial({ color: 0xff7a1a }));
      band.rotation.x = Math.PI / 2; band.position.z = -0.6; g.add(band);
    } else {
      var bomb = new THREE.Mesh(new THREE.SphereGeometry(kind === 'sub' ? 0.34 : 0.62, 12, 9), new THREE.MeshLambertMaterial({ color: 0x33383f }));
      bomb.scale.z = 1.5; g.add(bomb);
      var tip = new THREE.Mesh(new THREE.ConeGeometry(kind === 'sub' ? 0.2 : 0.36, 0.7, 10), new THREE.MeshLambertMaterial({ color: 0xffc21a }));
      tip.rotation.x = Math.PI / 2; tip.position.z = kind === 'sub' ? 0.75 : 1.15; g.add(tip);
    }
    scene.add(g);
    return g;
  }
  function fireAt(point, idx) {
    var w = WEAPONS[idx];
    if (state !== 'playing') return false;
    if (energy < w.cost) {
      els.energyBar.classList.remove('denied'); void els.energyBar.offsetWidth; els.energyBar.classList.add('denied');
      snd('denied');
      return false;
    }
    energy -= w.cost; shotsFired++;
    var target = point.clone();
    snd('launch', w.id);
    if (w.id === 'missile') {
      var side = Math.random() < 0.5 ? -1 : 1;
      projectiles.push({ kind: 'missile', mesh: makeProjectileMesh('missile'), t: 0, dur: 0.62,
        from: new THREE.Vector3(side * 38, 30, 34), to: target, arc: 7, weapon: w });
    } else if (w.id === 'cluster') {
      projectiles.push({ kind: 'cluster', mesh: makeProjectileMesh('cluster'), t: 0, dur: 0.72,
        from: new THREE.Vector3(target.x + rand(-6, 6), 44, target.z - 14), to: new THREE.Vector3(target.x, 15, target.z), arc: 0, weapon: w, target: target });
    } else if (w.id === 'thermo') {
      projectiles.push({ kind: 'thermo', mesh: makeProjectileMesh('thermo'), t: 0, dur: 1.05,
        from: new THREE.Vector3(target.x + rand(-9, 9), 48, target.z - 18), to: target, arc: 2, weapon: w });
    } else if (w.id === 'orbital') {
      projectiles.push({ kind: 'orbital', mesh: null, t: 0, dur: 0.78, to: target, weapon: w });
      var marker = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48),
        new THREE.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
      marker.rotation.x = -Math.PI / 2; marker.position.set(target.x, 0.5, target.z);
      marker.scale.setScalar(w.radius); marker.renderOrder = 24; scene.add(marker);
      fxList.push({ kind: 'marker', mesh: marker, t: 0, dur: 0.78, max: w.radius });
    }
    return true;
  }
  function updateProjectiles(dt) {
    for (var i = projectiles.length - 1; i >= 0; i--) {
      var p = projectiles[i];
      if (p.delay > 0) { p.delay -= dt; if (p.mesh) p.mesh.visible = false; continue; }
      if (p.mesh) p.mesh.visible = true;
      p.t += dt;
      var k = clamp(p.t / p.dur, 0, 1);
      if (p.kind === 'orbital') {
        if (k >= 1) {
          projectiles.splice(i, 1);
          var beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.2, 70, 18, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xbfe2ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
          beam.position.set(p.to.x, 35, p.to.z); beam.renderOrder = 26; scene.add(beam);
          fxList.push({ kind: 'beam', mesh: beam, t: 0, dur: 0.55, max: 1 });
          slowmoTimer = Math.max(slowmoTimer, 0.55);
          explode(p.to.clone().setY(Math.max(1.2, p.to.y)), p.weapon.radius, p.weapon.dmg, 'orbital');
        }
        continue;
      }
      var pos = p.from.clone().lerp(p.to, k);
      pos.y += Math.sin(k * Math.PI) * (p.arc || 0);
      var ahead = p.from.clone().lerp(p.to, clamp(k + 0.04, 0, 1));
      ahead.y += Math.sin(clamp(k + 0.04, 0, 1) * Math.PI) * (p.arc || 0);
      p.mesh.position.copy(pos);
      if (ahead.distanceToSquared(pos) > 0.0001) p.mesh.lookAt(ahead);
      // trail
      var trailN = p.kind === 'missile' ? 3 : 2;
      for (var n = 0; n < trailN; n++) {
        pools.fire.spawn(pos.x + rand(-0.3, 0.3), pos.y + rand(-0.3, 0.3), pos.z + rand(-0.3, 0.3),
          rand(-0.6, 0.6), rand(-0.4, 0.8), rand(-0.6, 0.6), rand(0.25, 0.55), rand(1.1, 2), 1.6, 0, 1.2, COL.fire1, COL.fire2, 0.9);
        pools.smoke.spawn(pos.x, pos.y, pos.z, rand(-0.5, 0.5), rand(0.2, 1), rand(-0.5, 0.5),
          rand(0.8, 1.6), rand(1.2, 2.2), 2.2, -0.4, 0.8, COL.smoke1, COL.smoke2, 0.42);
      }
      if (k >= 1) {
        scene.remove(p.mesh);
        projectiles.splice(i, 1);
        if (p.kind === 'cluster') {
          snd('clusterPop');
          for (var s = 0; s < 9; s++) {
            var a = (s / 9) * Math.PI * 2 + rand(-0.3, 0.3);
            var dist = s === 0 ? 0 : rand(3.2, 7.6);
            var tx = clamp(p.target.x + Math.cos(a) * dist, -29, 29);
            var tz = clamp(p.target.z + Math.sin(a) * dist, -20, 20);
            projectiles.push({ kind: 'sub', mesh: makeProjectileMesh('sub'), t: 0, delay: s * 0.055, dur: 0.5,
              from: p.to.clone(), to: new THREE.Vector3(tx, 0.8, tz), arc: 0, weapon: p.weapon });
          }
          explosionFx(p.to.clone(), 3.2, 'cluster');
        } else if (p.kind === 'sub') {
          explode(p.to.clone(), p.weapon.radius, p.weapon.dmg, 'sub');
        } else {
          if (p.kind === 'thermo') slowmoTimer = Math.max(slowmoTimer, 0.45);
          explode(p.to.clone().setY(Math.max(1.2, p.to.y)), p.weapon.radius, p.weapon.dmg, p.kind);
        }
      }
    }
  }
  function updateFalling(dt) {
    segments.forEach(function (seg) {
      if (seg.dying) {
        seg.dyingT += dt;
        var dk = clamp(seg.dyingT / seg.dyingDur, 0, 1);
        var dm = seg.mesh;
        if (seg.origScale) {
          dm.scale.y = seg.origScale.y * (1 - dk * 0.94);
          dm.scale.x = seg.origScale.x * (1 + dk * 0.16);
          dm.scale.z = seg.origScale.z * (1 + dk * 0.16);
        }
        dm.position.y -= dt * (0.8 + dk * 3.2);
        dm.rotation.x += seg.tiltX * dt; dm.rotation.z += seg.tiltZ * dt;
        if (Math.random() < dt * 26) {
          spawnDebris(dm.position.x + rand(-seg.building.w / 2, seg.building.w / 2), dm.position.y + rand(-0.6, 0.8), dm.position.z + rand(-seg.building.d / 2, seg.building.d / 2), 2, 3.4, seg.tint);
          pools.dust.spawn(dm.position.x + rand(-2, 2), dm.position.y, dm.position.z + rand(-2, 2),
            rand(-1.6, 1.6), rand(0.4, 1.8), rand(-1.6, 1.6), rand(0.9, 1.9), rand(2.8, 5), 2.2, 0.3, 1.1, COL.dust1, COL.dust2, 0.55);
        }
        if (dk >= 1) { seg.dying = false; dm.visible = false; }
        return;
      }
      if (!seg.alive) return;
      if (seg.burning > 0) {
        seg.burning -= dt;
        if (Math.random() < dt * 7) {
          var p = seg.mesh.position;
          pools.fire.spawn(p.x + rand(-seg.building.w / 3, seg.building.w / 3), p.y + rand(-0.7, 0.9), p.z + rand(-seg.building.d / 3, seg.building.d / 3),
            rand(-0.5, 0.5), rand(1.6, 3.6), rand(-0.5, 0.5), rand(0.5, 1), rand(1.8, 3.2), 1.3, -2, 1, COL.fire3, COL.fire2, 0.9);
          pools.smoke.spawn(p.x + rand(-2, 2), p.y + 1.2, p.z + rand(-2, 2),
            rand(-0.4, 0.4), rand(2.4, 4.2), rand(-0.4, 0.4), rand(2, 3.6), rand(2.6, 4.6), 2.2, -0.5, 0.5, COL.smoke1, COL.smoke2, 0.5);
        }
      }
      if (!seg.falling) return;
      if (seg.delay > 0) { seg.delay -= dt; return; }
      seg.vy -= 19 * dt;
      var m = seg.mesh;
      m.position.y += seg.vy * dt;
      m.position.x += seg.vx * dt; m.position.z += seg.vz * dt;
      m.rotation.x += seg.rx * dt; m.rotation.z += seg.rz * dt;
      var groundY = seg.floorH * 0.5 + 0.3 + (seg.floor % 3) * 0.35;
      if (m.position.y <= groundY) {
        m.position.y = groundY;
        var impact = Math.abs(seg.vy);
        destroySegment(seg, m.position, 0.75);
        for (var i = 0; i < 16; i++) {
          var a = Math.random() * Math.PI * 2, sp = rand(3, 9);
          pools.dust.spawn(m.position.x, 0.8, m.position.z, Math.cos(a) * sp, rand(0.6, 3), Math.sin(a) * sp,
            rand(1, 2.2), rand(3, 6), 2.4, 0.4, 1.6, COL.dust1, COL.dust2, 0.6);
        }
        shake = Math.min(1.4, shake + clamp(impact * 0.012, 0.08, 0.34));
        var now = performance.now();
        if (now - collapseSndAt > 260) { collapseSndAt = now; snd('collapse'); }
        // falling rubble crushes props below
        props.forEach(function (prop) {
          if (!prop.alive || prop.triggered) return;
          var dx = prop.x - m.position.x, dz = prop.z - m.position.z;
          if (dx * dx + dz * dz < 22) { prop.hp -= 60; if (prop.hp <= 0) triggerProp(prop); }
        });
      }
    });
    buildings.forEach(function (b) {
      if (b.roofHut && b.roofHut.visible && b.roofHut.userData.falling) {
        b.roofHut.position.y -= 14 * dt;
        b.roofHut.rotation.z += dt * 0.7;
        if (b.roofHut.position.y < 1) { b.roofHut.visible = false; spawnDebris(b.roofHut.position.x, 1, b.roofHut.position.z, 10, 6, 0x8a8078); }
      }
    });
  }
  function updateFx(dt) {
    for (var i = fxList.length - 1; i >= 0; i--) {
      var fx = fxList[i];
      fx.t += dt;
      var k = clamp(fx.t / fx.dur, 0, 1);
      if (fx.kind === 'fireball') {
        var s = fx.max * (0.25 + 0.75 * (1 - Math.pow(1 - k, 2.4)));
        fx.mesh.scale.set(s, s * 0.88, s);
        fx.mesh.material.opacity = 0.85 * (1 - k * k);
        fx.mesh.position.y += dt * 2.2;
      } else if (fx.kind === 'ring') {
        fx.mesh.scale.setScalar(Math.max(0.01, fx.max * (1 - Math.pow(1 - k, 2))));
        fx.mesh.material.opacity = 0.75 * (1 - k);
      } else if (fx.kind === 'marker') {
        fx.mesh.scale.setScalar(fx.max * (1.25 - 0.25 * k) * (1 + Math.sin(fx.t * 26) * 0.03));
        fx.mesh.material.opacity = 0.55 + 0.45 * Math.sin(fx.t * 20);
      } else if (fx.kind === 'beam') {
        fx.mesh.material.opacity = 0.85 * (1 - k);
        fx.mesh.scale.x = fx.mesh.scale.z = 1 + k * 1.6;
      } else if (fx.kind === 'pop') {
        fx.el.style.top = (fx.y0 - k * 56) + 'px';
        fx.el.style.opacity = String(1 - k * k);
      }
      if (k >= 1) {
        if (fx.mesh) { scene.remove(fx.mesh); fx.mesh.geometry.dispose(); fx.mesh.material.dispose(); }
        if (fx.el) fx.el.remove();
        fxList.splice(i, 1);
      }
    }
    flashLight.intensity *= Math.pow(0.0018, dt);
    if (flashLight.intensity < 0.01) flashLight.intensity = 0;
    var fo = parseFloat(els.flash.style.opacity || '0');
    if (fo > 0) els.flash.style.opacity = String(Math.max(0, fo - dt * 1.7));
  }

  // ---------- flow & UI ----------
  var bannerTimer = 0;
  function showBanner(main, sub, dur) {
    els.bannerMain.textContent = main;
    els.bannerSub.textContent = sub || '';
    bannerTimer = dur || 1.6;
    els.banner.style.opacity = '1';
    els.banner.style.transform = 'scale(1)';
  }
  function startRun() {
    snd('init'); snd('ui'); snd('startBgm');
    score = 0; district = 1; timeLeft = 90; energy = 50;
    combo = 0; comboTimer = 0; maxCombo = 0; destroyedCount = 0; shotsFired = 0;
    scoreSent = false; shake = 0; slowmoTimer = 0; hitstopTimer = 0; fovKick = 0; rollKick = 0; edgeGlow = 0;
    selectWeapon(0);
    generateDistrict(1);
    state = 'playing';
    els.titleScreen.style.display = 'none';
    els.resultScreen.style.display = 'none';
    els.hud.style.display = 'block';
    els.bottomUi.style.display = 'block';
    hintTimer = 5; els.hint.style.opacity = '1';
    showBanner('第1街区', DISTRICTS[0].name + ' ― 破壊率' + targetPct() + '%を目指せ', 2);
    updateHud();
  }
  function finishRun() {
    state = 'result';
    // score is final from here: drop anything still in flight (ending cap case)
    clearProjectiles(); pendingBooms = [];
    snd('stopBgm'); snd('result', district > 1);
    els.hud.style.display = 'none';
    els.bottomUi.style.display = 'none';
    els.hint.style.opacity = '0';
    els.resultTitle.textContent = (district >= 5 && destructionPct() >= targetPct()) ? '全街区制圧！' : '爆破完了';
    els.resultScore.textContent = score.toLocaleString();
    els.rsDistrict.textContent = String(district);
    els.rsCombo.textContent = String(maxCombo);
    els.rsDestroyed.textContent = String(destroyedCount);
    els.rsShots.textContent = String(shotsFired);
    els.resultScreen.style.display = 'flex';
    if (!scoreSent) {
      scoreSent = true;
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'gameOver', score: Math.floor(score) }, '*');
      }
    }
  }
  function updateHud() {
    els.scoreVal.textContent = score.toLocaleString();
    els.districtVal.textContent = district + ' ／ ' + DISTRICTS[(district - 1) % DISTRICTS.length].name;
    var t = Math.max(0, Math.ceil(timeLeft));
    els.timerVal.textContent = String(t);
    els.timerVal.classList.toggle('danger', t <= 15 && state === 'playing');
    var pct = destructionPct();
    els.destroyFill.style.width = clamp(pct, 0, 100) + '%';
    els.destroyLabel.textContent = '破壊率 ― ' + targetPct() + '%で' + (district >= 5 ? '全制圧' : '次の街区へ') + '（全5街区）';
    els.destroyTarget.style.left = targetPct() + '%';
    els.destroyPct.textContent = Math.floor(pct) + '%';
    els.energyFill.style.width = clamp(energy, 0, 100) + '%';
    els.weaponBtns.forEach(function (b, i) { b.classList.toggle('locked', energy < WEAPONS[i].cost); });
    if (combo >= 3 && comboTimer > 0) {
      els.combo.style.opacity = String(clamp(comboTimer / 0.6, 0, 1));
      var s = 0.85 + Math.min(combo, 60) * 0.012 + Math.max(0, comboTimer - 2.35) * 1.4;
      els.combo.style.transform = 'scale(' + s + ')';
      els.comboNum.textContent = String(combo);
    } else {
      els.combo.style.opacity = '0';
    }
  }
  function updateAimRing() {
    if (!aimRing) return;
    var w = WEAPONS[weaponIdx];
    aimRing.scale.setScalar(w.id === 'cluster' ? 8.6 : w.radius);
    aimRing.material.color.set(energy >= w.cost ? 0xffa02a : 0xff3b30);
  }
  function pickPoint(clientX, clientY) {
    var ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    var targets = [groundMesh];
    segments.forEach(function (seg) { if (seg.alive && !seg.falling) targets.push(seg.mesh); });
    var hits = raycaster.intersectObjects(targets, false);
    var p;
    if (hits.length) p = hits[0].point.clone();
    else {
      var o = raycaster.ray.origin, d = raycaster.ray.direction;
      if (Math.abs(d.y) < 0.0001) return null;
      var t = -o.y / d.y;
      if (t < 0) return null;
      p = o.clone().add(d.clone().multiplyScalar(t));
    }
    p.x = clamp(p.x, -29, 29); p.z = clamp(p.z, -20.5, 20.5); p.y = clamp(p.y, 0.6, 34);
    return p;
  }
  function bindInput() {
    var canvas = renderer.domElement;
    canvas.addEventListener('pointerdown', function (e) {
      if (state !== 'playing') return;
      e.preventDefault();
      aiming = true;
      aimPoint = pickPoint(e.clientX, e.clientY);
      if (aimPoint) { aimRing.visible = true; aimDot.visible = true; positionAim(); }
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!aiming || state !== 'playing') return;
      aimPoint = pickPoint(e.clientX, e.clientY);
      if (aimPoint) positionAim();
    });
    function release(e, fire) {
      if (!aiming) return;
      aiming = false;
      aimRing.visible = false; aimDot.visible = false;
      if (fire && state === 'playing') {
        var p = pickPoint(e.clientX, e.clientY) || aimPoint;
        if (p && fireAt(p, weaponIdx)) { els.hint.style.opacity = '0'; hintTimer = 0; }
      }
      aimPoint = null;
    }
    canvas.addEventListener('pointerup', function (e) { release(e, true); });
    canvas.addEventListener('pointercancel', function (e) { release(e, false); });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  }
  function positionAim() {
    aimRing.position.set(aimPoint.x, 0.48, aimPoint.z);
    aimDot.position.copy(aimPoint);
    updateAimRing();
  }
  function onResize() {
    adjustLayout();
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
  function animate() {
    requestAnimationFrame(animate);
    var rawDt = Math.min(clock.getDelta(), 0.05);
    var timeScale = slowmoTimer > 0 ? 0.32 : 1;
    if (slowmoTimer > 0) slowmoTimer -= rawDt;
    var dt = rawDt * timeScale;
    if (hitstopTimer > 0) { hitstopTimer -= rawDt; dt = 0; }
    elapsed += dt;
    if (bannerTimer > 0) {
      bannerTimer -= rawDt;
      if (bannerTimer <= 0) els.banner.style.opacity = '0';
      else if (bannerTimer < 0.4) els.banner.style.opacity = String(bannerTimer / 0.4);
    }
    if (hintTimer > 0) { hintTimer -= rawDt; if (hintTimer <= 0) els.hint.style.opacity = '0'; }
    if (state === 'playing') {
      timeLeft -= dt;
      energy = Math.min(100, energy + 5.5 * dt);
      if (comboTimer > 0) { comboTimer -= dt; if (comboTimer <= 0) combo = 0; }
      if (timeLeft <= 0) {
        timeLeft = 0;
        if (destructionPct() >= targetPct()) checkClear();
        else { state = 'ending'; endTimer = 1.6; endElapsed = 0; showBanner('時間切れ', '爆煙が晴れる……', 1.6); }
      }
      snd('setIntensity', clamp(combo / 45 + (timeLeft < 20 ? 0.3 : 0), 0, 1));
    } else if (state === 'clear') {
      energy = Math.min(100, energy + 22 * dt);
      clearTimer -= rawDt;
      if (clearTimer <= 0 && district >= 5) {
        score += Math.round(timeLeft) * 100; // remaining-time bonus
        finishRun();
      } else if (clearTimer <= 0) {
        district++;
        generateDistrict(district);
        combo = 0; comboTimer = 0; // clear-period chains must not carry over either
        state = 'playing';
        showBanner('第' + district + '街区', DISTRICTS[(district - 1) % DISTRICTS.length].name + ' ― 破壊率' + targetPct() + '%を目指せ', 2);
      }
    } else if (state === 'ending') {
      endTimer -= rawDt; endElapsed += rawDt;
      // wait for the last shot / chain / falling floors to settle (max 6s)
      if (endTimer <= 0 && (!endingBusy() || endElapsed >= 6)) finishRun();
    }
    if (state !== 'result') {
      // pending chain explosions
      for (var i = pendingBooms.length - 1; i >= 0; i--) {
        var pb = pendingBooms[i];
        pb.t -= dt;
        if (pb.t <= 0) {
          pendingBooms.splice(i, 1);
          if (pb.prop) detonateProp(pb.prop);
          else if (pb.fxOnly) explosionFx(pb.fxOnly, pb.radius, 'celebration');
        }
      }
      updateProjectiles(dt);
      updateFalling(dt);
    }
    pools.fire.update(dt); pools.smoke.update(dt); pools.dust.update(dt); pools.sparks.update(dt);
    updateDebris(dt);
    updateFx(rawDt);
    if (aimRing && aimRing.visible) {
      var pulse = 1 + Math.sin(elapsed * 9) * 0.035;
      updateAimRing();
      aimRing.scale.multiplyScalar(pulse);
      aimDot.scale.setScalar(1 + Math.sin(elapsed * 12) * 0.35);
    }
    // camera: gentle sway + shake
    shake *= Math.pow(0.0016, rawDt);
    if (shake < 0.001) shake = 0;
    var sway = Math.sin(elapsed * 0.11) * 3.2;
    var titleDrift = state === 'title' ? Math.sin(elapsed * 0.07) * 7 : 0;
    camera.position.set(
      sway + titleDrift + (Math.random() - 0.5) * shake * 1.7,
      31 + Math.sin(elapsed * 0.09) * 1 + (Math.random() - 0.5) * shake * 1.6,
      40 + (Math.random() - 0.5) * shake * 1.4
    );
    camera.lookAt(0, 5, -1);
    rollKick *= Math.pow(0.02, rawDt);
    camera.rotation.z += rollKick + (Math.random() - 0.5) * shake * 0.05;
    fovKick *= Math.pow(0.008, rawDt);
    var targetFov = 55 + fovKick;
    if (Math.abs(camera.fov - targetFov) > 0.05) { camera.fov = targetFov; camera.updateProjectionMatrix(); }
    edgeGlow *= Math.pow(0.05, rawDt);
    var comboGlow = (state === 'playing' && combo >= 15) ? Math.min(0.45, combo * 0.008) : 0;
    els.edgeGlow.style.opacity = String(clamp(edgeGlow + comboGlow, 0, 1));
    if (state !== 'title') updateHud();
    renderer.render(scene, camera);
  }
  function init() {
    adjustLayout();
    buildDom();
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.domElement.id = 'gameCanvas';
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    document.getElementById('app').insertBefore(renderer.domElement, document.getElementById('app').firstChild);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 320);
    camera.position.set(0, 31, 40);
    clock = new THREE.Clock();
    raycaster = new THREE.Raycaster();
    hemiLight = new THREE.HemisphereLight(0xffc9a0, 0x3a2418, 0.75); scene.add(hemiLight);
    sunLight = new THREE.DirectionalLight(0xffa050, 1.35);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -42; sunLight.shadow.camera.right = 42;
    sunLight.shadow.camera.top = 42; sunLight.shadow.camera.bottom = -42;
    sunLight.shadow.camera.far = 160; sunLight.shadow.bias = -0.0006;
    scene.add(sunLight); scene.add(sunLight.target);
    flashLight = new THREE.PointLight(0xffa040, 0, 60, 1.6); scene.add(flashLight);
    var loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    facadeTex = loader.load(BASE + 'assets/facade.jpg');
    facadeTex.encoding = THREE.sRGBEncoding;
    asphaltTex = loader.load(BASE + 'assets/asphalt.jpg');
    asphaltTex.encoding = THREE.sRGBEncoding;
    asphaltTex.wrapS = asphaltTex.wrapT = THREE.RepeatWrapping;
    asphaltTex.repeat.set(7, 5);
    unitBox = new THREE.BoxGeometry(1, 1, 1);
    roofMat = new THREE.MeshLambertMaterial({ color: 0x4c4640 });
    slabMat = new THREE.MeshLambertMaterial({ color: 0x8d8880 });
    groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(190, 140), new THREE.MeshLambertMaterial({ map: asphaltTex, color: 0xb8b4ae }));
    groundMesh.rotation.x = -Math.PI / 2; groundMesh.receiveShadow = true;
    scene.add(groundMesh);
    pools.fire = new Pool(1500, makeSprite(false), THREE.AdditiveBlending, 1);
    pools.sparks = new Pool(900, makeSprite(false), THREE.AdditiveBlending, 1);
    pools.smoke = new Pool(1000, makeSprite(true), THREE.NormalBlending, 0.85);
    pools.dust = new Pool(1100, makeSprite(true), THREE.NormalBlending, 0.8);
    initDebris();
    buildSkyline();
    generateDistrict(1);
    aimRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 56),
      new THREE.MeshBasicMaterial({ color: 0xffa02a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    aimRing.rotation.x = -Math.PI / 2; aimRing.visible = false; aimRing.renderOrder = 23; scene.add(aimRing);
    aimDot = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 9),
      new THREE.MeshBasicMaterial({ color: 0xffd23e, transparent: true, opacity: 0.95, depthWrite: false }));
    aimDot.visible = false; aimDot.renderOrder = 23; scene.add(aimDot);
    bindInput();
    window.addEventListener('resize', onResize);
    animate();
    // headless verification hooks (not shown to players)
    window.__DC_TEST__ = {
      start: startRun,
      fireAt: function (x, y, z, idx) { return fireAt(new THREE.Vector3(x, y, z), idx || 0); },
      explode: function (x, y, z, r, d) { explode(new THREE.Vector3(x, y, z), r, d, 'test'); },
      setEnergy: function (v) { energy = v; },
      setTime: function (v) { timeLeft = v; },
      stats: function () {
        return { state: state, score: score, district: district, timeLeft: timeLeft, energy: energy,
          pct: destructionPct(), combo: combo, maxCombo: maxCombo, destroyed: destroyedCount,
          segments: segments.length, aliveSegments: segments.filter(function (s) { return s.alive; }).length,
          falling: segments.filter(function (s) { return s.falling && s.alive; }).length,
          dying: segments.filter(function (s) { return s.dying; }).length,
          rubble: debris ? debris.items.filter(function (d) { return d.big && d.life > 0; }).length : 0,
          props: props.length, aliveProps: props.filter(function (p) { return p.alive; }).length,
          projectiles: projectiles.length, pending: pendingBooms.length, scoreSent: scoreSent };
      }
    };
  }
  window.startGame = init;
})();
