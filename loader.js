// loader.js - 爆破都市 DEMOLITION CITY
// GRAVITY側の index.html はこのファイルだけを読む。本体はGitHub Pages側で更新できる。
(function () {
  var baseURL = document.currentScript.src.replace(/[^/]*$/, '');
  window.DC_BASE = baseURL;
  var link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = baseURL + 'style.css?v=' + Date.now();
  document.head.appendChild(link);
  var scripts = [
    'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
    baseURL + 'js/audio.js?v=' + Date.now(),
    baseURL + 'js/game.js?v=' + Date.now()
  ];
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Failed to load: ' + src)); };
      document.head.appendChild(s);
    });
  }
  (async function init() {
    try {
      for (var i = 0; i < scripts.length; i++) await loadScript(scripts[i]);
      if (typeof window.startGame === 'function') window.startGame();
    } catch (e) {
      console.error(e);
      var top = (window.innerHeight >= 812 ? 98 : 74) + 24;
      document.getElementById('app').innerHTML =
        '<p style="color:#ffb36b;text-align:center;margin-top:' + top + 'px;font-family:sans-serif;line-height:1.8">街へ接続できませんでした。<br>通信環境を確認して、もう一度開いてください。</p>';
    }
  })();
})();
