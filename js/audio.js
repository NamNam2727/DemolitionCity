/*
 * 爆破都市 DEMOLITION CITY - audio.js
 * 外部音源なし。WebAudio 合成のみで爆発・発射・崩壊・BGM を鳴らす。
 * 保存は一切しない (localStorage 不使用)。
 *
 * 公開 API: window.DC_AUDIO
 *   init()            ユーザー操作後に呼ぶ。AudioContext 生成 / resume。
 *   explosion(size)   size 0.5〜3 程度。大きいほど低く長く重い。
 *   launch(kind)      'missile' | 'cluster' | 'thermo' | 'orbital'
 *   clusterPop()      子弾の小爆発
 *   chain(n)          連鎖数が増えるほど音程が上がる
 *   collapse()        建物崩壊の轟音
 *   ui() / denied()   操作音 / 拒否音
 *   startBgm() / stopBgm() / setIntensity(x 0..1)
 *   toggleMute()      -> muted (boolean)
 *   result(clear)     リザルトの重厚なフレーズ
 * 未 init のまま呼ばれても安全に無効 (例外を投げない)。
 */
(function () {
  'use strict';

  var ctx = null;
  var master = null;      // 全体の音量 (ミュート制御)
  var sfxBus = null;      // 効果音バス
  var bgmBus = null;      // BGM バス
  var verbSend = null;    // リバーブ送り
  var noiseBuf = null;    // 共有ノイズバッファ
  var muted = false;
  var intensity = 0.3;    // BGM の盛り上がり 0..1

  // 連発制御
  var activeExplosions = 0;
  var lastExplosionAt = -1;
  var lastPopAt = -1;
  var lastChainAt = -1;
  var lastCollapseAt = -1;

  // BGM スケジューラ状態
  var bgm = {
    playing: false,
    step: 0,          // 16分音符ステップ (0..63 = 4小節)
    nextTime: 0,      // 次ステップの AudioContext 時刻
    timer: null
  };
  var BPM = 128;
  var STEP_DUR = 60 / BPM / 4; // 16分音符

  function clamp(v, lo, hi) {
    v = Number(v);
    if (!isFinite(v)) return lo;
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function ready() {
    return !!ctx && !!master;
  }

  // 公開メソッドを例外から守るラッパー
  function safe(fn) {
    return function () {
      try {
        return fn.apply(null, arguments);
      } catch (e) {
        return undefined;
      }
    };
  }

  /* ---------------------------------------------------------- 初期化 */

  function makeNoiseBuffer() {
    var len = Math.floor(ctx.sampleRate * 2);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    var last = 0;
    for (var i = 0; i < len; i++) {
      var white = Math.random() * 2 - 1;
      // 軽く積分して低域寄りにし、爆発の「ゴォッ」という質感を作る
      last = (last + 0.02 * white) / 1.02;
      data[i] = (white * 0.55 + last * 2.6) * 0.7;
    }
    return buf;
  }

  function makeImpulse(duration, decay) {
    var rate = ctx.sampleRate;
    var len = Math.floor(rate * duration);
    var buf = ctx.createBuffer(2, len, rate);
    for (var ch = 0; ch < 2; ch++) {
      var data = buf.getChannelData(ch);
      for (var i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    // master -> compressor -> destination (連発でも割れないように)
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 8;
    comp.attack.value = 0.002;
    comp.release.value = 0.22;
    comp.connect(ctx.destination);

    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(comp);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = 1.0;
    sfxBus.connect(master);

    bgmBus = ctx.createGain();
    bgmBus.gain.value = 0.42;
    bgmBus.connect(master);

    // 簡易リバーブ (生成インパルス応答) : 爆発の残響用
    try {
      var verb = ctx.createConvolver();
      verb.buffer = makeImpulse(1.9, 2.6);
      var verbGain = ctx.createGain();
      verbGain.gain.value = 0.5;
      verbSend = ctx.createGain();
      verbSend.gain.value = 1.0;
      verbSend.connect(verb);
      verb.connect(verbGain);
      verbGain.connect(master);
    } catch (e) {
      verbSend = null;
    }

    noiseBuf = makeNoiseBuffer();

    if (ctx.state === 'suspended') ctx.resume();
    return true;
  }

  /* ------------------------------------------------------ 基本パーツ */

  // ノイズ源。dest へ接続して開始し、終了時刻を返す。
  function noiseHit(t, dur, filterType, freqStart, freqEnd, peak, dest, pan) {
    var src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.75 + Math.random() * 0.5;

    var filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(30, freqStart), t);
    if (freqEnd && freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t + dur);
    }
    filter.Q.value = 0.6;

    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    var out = gain;
    if (pan && ctx.createStereoPanner) {
      var panner = ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -0.8, 0.8);
      gain.connect(panner);
      out = panner;
    }
    src.connect(filter);
    filter.connect(gain);
    out.connect(dest || sfxBus);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
    return t + dur;
  }

  // オシレーター 1 音。ピッチドロップと簡易エンベロープ付き。
  function tone(t, dur, type, freqStart, freqEnd, peak, dest, filterFreq) {
    var osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    }
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    var head = osc;
    if (filterFreq) {
      var filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      osc.connect(filter);
      head = filter;
    }
    head.connect(gain);
    gain.connect(dest || sfxBus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
    return t + dur;
  }

  function sendVerb(amount) {
    if (!verbSend) return null;
    var g = ctx.createGain();
    g.gain.value = amount;
    g.connect(verbSend);
    return g;
  }

  /* ------------------------------------------------------------ 爆発 */

  function explosion(size) {
    if (!ready()) return;
    size = clamp(size == null ? 1 : size, 0.3, 3.5);
    var t = ctx.currentTime;

    // スロットル: 極端な連発は間引く。大きい爆発は優先して通す。
    if (t - lastExplosionAt < 0.045 && size < 1.4) return;
    if (activeExplosions >= 6 && size < 1.6) return;
    lastExplosionAt = t;
    activeExplosions++;

    var dur = 0.55 + size * 0.55;                 // 大きいほど長く
    var scale = 1 / Math.sqrt(1 + activeExplosions * 0.55); // 重なりで割れない
    var pan = (Math.random() * 2 - 1) * 0.35;
    var verb = sendVerb(0.35 + size * 0.18);

    // 1) サブのうなり: ピッチドロップする重低音
    tone(t, dur, 'sine',
      clamp(105 / Math.pow(size, 0.45), 52, 130),
      26,
      clamp(0.55 + size * 0.22, 0, 1.05) * scale,
      sfxBus);
    if (verb) {
      tone(t, dur * 0.9, 'sine', 70 / Math.pow(size, 0.3), 30, 0.35 * scale, verb);
    }

    // 2) 本体のノイズ: 高域から一気に落ちる「ドォン」
    noiseHit(t, dur, 'lowpass',
      clamp(4200 / Math.pow(size, 0.7), 900, 6000),
      70,
      clamp(0.6 + size * 0.2, 0, 1.0) * scale,
      sfxBus, pan);
    if (verb) {
      noiseHit(t + 0.02, dur * 1.15, 'lowpass', 1400 / size, 60, 0.4 * scale, verb, pan);
    }

    // 3) 着火のクラック: 最初の鋭い一撃
    noiseHit(t, 0.09 + size * 0.02, 'highpass', 1600, 3200,
      0.32 * scale, sfxBus, pan);

    // 4) 遅れて来る地響き
    noiseHit(t + 0.1 + size * 0.05, dur * 0.9, 'lowpass', 220, 45,
      0.4 * scale, sfxBus, -pan);

    // 5) 破片のパラパラ音 (大きな爆発のみ)
    if (size >= 1.1) {
      var pieces = Math.min(7, 2 + Math.floor(size * 2));
      for (var i = 0; i < pieces; i++) {
        var dt = 0.15 + Math.random() * (0.35 + size * 0.3);
        noiseHit(t + dt, 0.05 + Math.random() * 0.06, 'bandpass',
          700 + Math.random() * 2400, 500,
          (0.05 + Math.random() * 0.09) * scale,
          sfxBus, (Math.random() * 2 - 1) * 0.6);
      }
    }

    window.setTimeout(function () {
      activeExplosions = Math.max(0, activeExplosions - 1);
    }, Math.ceil(dur * 1000));
  }

  function clusterPop() {
    if (!ready()) return;
    var t = ctx.currentTime;
    if (t - lastPopAt < 0.04) return;
    lastPopAt = t;
    var pan = (Math.random() * 2 - 1) * 0.6;
    // 子弾らしい軽く鋭い破裂
    noiseHit(t, 0.22, 'lowpass', 5200, 240, 0.4, sfxBus, pan);
    tone(t, 0.2, 'sine', 190, 55, 0.34, sfxBus);
    noiseHit(t, 0.05, 'highpass', 2400, 4200, 0.18, sfxBus, pan);
  }

  function collapse() {
    if (!ready()) return;
    var t = ctx.currentTime;
    if (t - lastCollapseAt < 0.35) return;
    lastCollapseAt = t;
    var verb = sendVerb(0.5);
    // 長い轟音 + 落下する低音 + 瓦礫の雪崩
    noiseHit(t, 1.9, 'lowpass', 900, 55, 0.55, sfxBus, 0);
    if (verb) noiseHit(t + 0.05, 2.2, 'lowpass', 600, 45, 0.4, verb, 0);
    tone(t, 1.5, 'sine', 64, 27, 0.55, sfxBus);
    for (var i = 0; i < 10; i++) {
      var dt = 0.08 + Math.random() * 1.25;
      noiseHit(t + dt, 0.07 + Math.random() * 0.1, 'bandpass',
        300 + Math.random() * 1500, 220,
        0.06 + Math.random() * 0.13,
        sfxBus, (Math.random() * 2 - 1) * 0.65);
    }
  }

  function chain(n) {
    if (!ready()) return;
    var t = ctx.currentTime;
    if (t - lastChainAt < 0.05) return;
    lastChainAt = t;
    n = clamp(n == null ? 1 : n, 1, 40);
    // 連鎖数が増えるほど半音ずつ上がる (上限あり)。金属的なピン + 胴鳴り。
    var semis = Math.min(19, Math.floor(n));
    var freq = 392 * Math.pow(2, semis / 12);
    tone(t, 0.34, 'triangle', freq, freq * 0.995, 0.2, sfxBus);
    tone(t, 0.22, 'sine', freq * 2.02, freq * 1.98, 0.07, sfxBus);
    tone(t, 0.16, 'sine', freq / 2, freq / 2, 0.1, sfxBus);
    if (n >= 5) {
      // 5連鎖以上は和音を重ねて派手に
      tone(t + 0.045, 0.36, 'triangle', freq * 1.5, freq * 1.49, 0.13, sfxBus);
    }
    if (n >= 10) {
      tone(t + 0.09, 0.42, 'triangle', freq * 2, freq * 1.99, 0.11, sfxBus);
    }
  }

  /* ------------------------------------------------------------ 発射 */

  function launch(kind) {
    if (!ready()) return;
    var t = ctx.currentTime;
    if (kind === 'cluster') {
      // 投下: ヒューンと落ちる笛音 + 風切り
      tone(t, 0.75, 'sine', 1900, 420, 0.1, sfxBus);
      noiseHit(t, 0.75, 'bandpass', 2600, 700, 0.1, sfxBus, 0);
    } else if (kind === 'thermo') {
      // 気化爆弾: 低いうなりが膨らむ
      tone(t, 0.9, 'sawtooth', 58, 118, 0.16, sfxBus, 420);
      tone(t, 0.9, 'sine', 44, 66, 0.3, sfxBus);
      noiseHit(t, 0.9, 'lowpass', 320, 1400, 0.14, sfxBus, 0);
    } else if (kind === 'orbital') {
      // 軌道砲: 充電の上昇音 -> 落下の轟音
      tone(t, 0.55, 'sawtooth', 220, 1760, 0.07, sfxBus, 3200);
      tone(t, 0.55, 'sine', 440, 3520, 0.045, sfxBus);
      tone(t + 0.58, 0.65, 'sine', 2600, 300, 0.11, sfxBus);
      noiseHit(t + 0.58, 0.65, 'bandpass', 3400, 500, 0.13, sfxBus, 0);
    } else {
      // missile (既定): 発射のシュッ + 上昇する噴射音
      noiseHit(t, 0.5, 'bandpass', 900, 3400, 0.2, sfxBus, 0);
      tone(t, 0.55, 'sawtooth', 320, 980, 0.045, sfxBus, 1800);
      noiseHit(t, 0.14, 'highpass', 2000, 4000, 0.12, sfxBus, 0);
      tone(t, 0.3, 'sine', 90, 48, 0.22, sfxBus);
    }
  }

  /* ---------------------------------------------------------- UI 音 */

  function ui() {
    if (!ready()) return;
    var t = ctx.currentTime;
    tone(t, 0.09, 'triangle', 880, 880, 0.12, sfxBus);
    tone(t + 0.035, 0.1, 'triangle', 1320, 1320, 0.08, sfxBus);
  }

  function denied() {
    if (!ready()) return;
    var t = ctx.currentTime;
    tone(t, 0.13, 'square', 150, 118, 0.09, sfxBus, 900);
    tone(t + 0.15, 0.17, 'square', 128, 92, 0.09, sfxBus, 900);
  }

  function result(clear) {
    if (!ready()) return;
    var t = ctx.currentTime + 0.03;
    var verb = sendVerb(0.55);
    var dest = verb || sfxBus;
    // 重厚な金管風 (saw + lowpass)。clear は上昇、失敗は下降。
    var seq = clear
      ? [[146.83, 0], [220.0, 0.16], [293.66, 0.32], [440.0, 0.5], [587.33, 0.72]]
      : [[293.66, 0], [261.63, 0.22], [220.0, 0.44], [146.83, 0.7]];
    for (var i = 0; i < seq.length; i++) {
      var freq = seq[i][0];
      var at = t + seq[i][1];
      var dur = i === seq.length - 1 ? 1.15 : 0.42;
      tone(at, dur, 'sawtooth', freq, freq, 0.13, sfxBus, 1500);
      tone(at, dur, 'sawtooth', freq * 1.005, freq * 1.005, 0.09, dest, 1500);
      tone(at, dur, 'sine', freq / 2, freq / 2, 0.16, sfxBus);
    }
    // 締めの太鼓と地響き
    var hitAt = t + seq[seq.length - 1][1];
    tone(hitAt, 0.8, 'sine', 82, 34, 0.5, sfxBus);
    noiseHit(hitAt, 0.7, 'lowpass', 700, 60, 0.3, sfxBus, 0);
    if (clear) {
      // 勝利の余韻に小さな連鎖音
      tone(hitAt + 0.28, 0.5, 'triangle', 880, 880, 0.08, dest);
      tone(hitAt + 0.42, 0.6, 'triangle', 1174.66, 1174.66, 0.07, dest);
    }
  }

  /* -------------------------------------------------------------- BGM
   * AudioContext 時刻ベースの先読みスケジューラ。
   * 4小節ループ: Dm - Bb - F - A (重いマイナーの進行)
   * intensity で層が増える:
   *   常時: キック + ベース + パッド
   *   >0.3: ハット / スネア
   *   >0.55: 16分ハット + アルペジオ
   *   >0.8: 追加パーカッション + 高音アルペジオ
   */

  var ROOTS = [73.42, 58.27, 87.31, 55.0];            // D2, Bb1, F2, A1
  var CHORDS = [
    [146.83, 174.61, 220.0],   // Dm
    [116.54, 146.83, 174.61],  // Bb
    [174.61, 220.0, 261.63],   // F
    [110.0, 138.59, 164.81]    // A
  ];
  var ARP = [0, 3, 7, 12, 10, 7, 3, 7, 0, 3, 7, 12, 15, 12, 10, 7]; // 半音

  function kick(t, peak) {
    tone(t, 0.24, 'sine', 130, 38, peak, bgmBus);
    noiseHit(t, 0.03, 'highpass', 2500, 5000, peak * 0.18, bgmBus, 0);
  }

  function snare(t, peak) {
    noiseHit(t, 0.16, 'bandpass', 1900, 1100, peak, bgmBus, 0);
    tone(t, 0.1, 'triangle', 196, 150, peak * 0.5, bgmBus);
  }

  function hat(t, peak, open) {
    noiseHit(t, open ? 0.22 : 0.045, 'highpass', 7500, 9500, peak, bgmBus, 0);
  }

  function scheduleStep(step, t) {
    var bar = Math.floor(step / 16) % 4;
    var s16 = step % 16;
    var root = ROOTS[bar];
    var chord = CHORDS[bar];

    // キック: 四つ打ち + 小節末の食い
    if (s16 % 4 === 0) kick(t, 0.85);
    if (s16 === 14 && intensity > 0.45) kick(t, 0.55);

    // ベース: 8分刻み、裏でオクターブ跳ね
    if (s16 % 2 === 0) {
      var bf = (s16 % 8 === 6) ? root * 2 : root;
      tone(t, STEP_DUR * 1.8, 'sawtooth', bf, bf, 0.2, bgmBus, 520);
      tone(t, STEP_DUR * 1.8, 'sine', bf, bf, 0.22, bgmBus);
    }

    // パッド: 小節頭に和音を薄く
    if (s16 === 0) {
      for (var i = 0; i < chord.length; i++) {
        tone(t, STEP_DUR * 16, 'sawtooth', chord[i], chord[i],
          0.028 + intensity * 0.02, bgmBus, 1100);
      }
    }

    if (intensity > 0.3) {
      // スネア: 2拍目・4拍目
      if (s16 === 4 || s16 === 12) snare(t, 0.34);
      // ハット: 裏拍
      if (s16 % 4 === 2) hat(t, 0.13, s16 === 14);
    }

    if (intensity > 0.55) {
      // 16分ハット (表は弱く)
      if (s16 % 2 === 1) hat(t, 0.055, false);
      // アルペジオ
      var semi = ARP[s16];
      var af = root * 4 * Math.pow(2, semi / 12);
      tone(t, STEP_DUR * 1.4, 'square', af, af, 0.045, bgmBus, 2600);
    }

    if (intensity > 0.8) {
      // 追加のタム的な打撃と高音のきらめき
      if (s16 === 7 || s16 === 15) {
        tone(t, 0.16, 'sine', 160, 70, 0.22, bgmBus);
      }
      if (s16 % 4 === 0) {
        var hf = root * 8 * Math.pow(2, ARP[s16] / 12);
        tone(t, STEP_DUR * 2, 'triangle', hf, hf, 0.035, bgmBus);
      }
    }
  }

  function bgmScheduler() {
    if (!bgm.playing || !ready()) return;
    var ahead = ctx.currentTime + 0.14;
    while (bgm.nextTime < ahead) {
      scheduleStep(bgm.step, bgm.nextTime);
      bgm.nextTime += STEP_DUR;
      bgm.step = (bgm.step + 1) % 64;
    }
  }

  function startBgm() {
    if (!ready()) return;
    if (ctx.state === 'suspended') ctx.resume();
    if (bgm.playing) return; // 二重再生防止
    bgm.playing = true;
    bgm.step = 0;
    bgm.nextTime = ctx.currentTime + 0.06;
    bgmScheduler();
    bgm.timer = window.setInterval(function () {
      try { bgmScheduler(); } catch (e) { /* 落とさない */ }
    }, 27);
  }

  function stopBgm() {
    bgm.playing = false;
    if (bgm.timer !== null) {
      window.clearInterval(bgm.timer);
      bgm.timer = null;
    }
    // 先読み済み (最大0.14秒) の音は自然に終わる
  }

  function setIntensity(x) {
    intensity = clamp(x, 0, 1);
  }

  function toggleMute() {
    muted = !muted;
    if (ready()) {
      var t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(muted ? 0 : 0.9, t + 0.06);
    }
    return muted;
  }

  /* ------------------------------------------------------------ 公開 */

  window.DC_AUDIO = {
    init: safe(init),
    explosion: safe(explosion),
    launch: safe(launch),
    clusterPop: safe(clusterPop),
    chain: safe(chain),
    collapse: safe(collapse),
    ui: safe(ui),
    denied: safe(denied),
    startBgm: safe(startBgm),
    stopBgm: safe(stopBgm),
    setIntensity: safe(setIntensity),
    toggleMute: safe(toggleMute),
    result: safe(result)
  };
})();
