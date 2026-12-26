/* Mzansi Manager - real 3D (WebGL / three.js) renderer for the 3D live match.
   It only DRAWS. The match engine (live_engine.js) and the overlays (live3d.js) are unchanged:
   live3dFrame() hands this module the finished list of people, the ball and the camera each frame.
   Coordinates: game (x along the pitch 0..105, y up, z across 0..68, camera side z<0)  ->  three (x, y, -z).
   If WebGL or three.js fail to load, or the device is too slow, GL3 switches itself off and the canvas renderer carries on. */
(function () {
  'use strict';
  var BASE = (function () { try { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/[^\/]*$/, '') : ''; } catch (e) { return ''; } })();
  var VER = (function () { try { var m = (document.currentScript.src || '').match(/\?v=([\w]+)/); return m ? m[1] : ''; } catch (e) { return ''; } })();
  var T = null;                       /* three namespace once loaded */
  var GL3 = window.GL3 = { state: 'idle', fails: 0, noAdapt: !!window.__noAdapt };   /* idle -> loading -> on | off */
  var R = null;                       /* renderer state */

  GL3.use = function (cv, ls) {
    if (GL3.state === 'off') return null;
    if (window.__noGL) { GL3.state = 'off'; GL3.why = 'switched off'; }
    if (GL3.state === 'off') return null;
    if (GL3.state === 'idle') { GL3.state = 'loading'; load(); return null; }
    if (GL3.state !== 'on') return null;
    var wrap = cv.parentElement;
    if (!R || R.wrap !== wrap) { try { setup(wrap, cv); } catch (e) { fail(e); return null; } }
    if (R.ls !== ls) { try { buildMatch(ls); } catch (e) { fail(e); return null; } }
    R.gl.style.display = 'block';
    return GL3;
  };
  GL3._R = function () { return R; }; GL3._T = function () { return T; };
  GL3.hide = function () { if (R && R.gl) R.gl.style.display = 'none'; };

  function fail(e) { try { console.error('GL3 off:', e); } catch (x) { } try { GL3.why = String((e && (e.message || e.name)) || e).replace(/\s+/g, ' ').slice(0, 70); } catch (x) { GL3.why = 'error'; } GL3.state = 'off'; try { if (R && R.gl) R.gl.remove(); if (R && R.r) R.r.dispose(); } catch (x) { } R = null; }
  GL3.fail = fail;

  function load() {
    try {
      var c = document.createElement('canvas'); var ok = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
      if (!ok) { GL3.why = 'WebGL not available'; GL3.state = 'off'; return; }
      var urls = [BASE + 'three.module.min.js' + (VER ? '?v=' + VER : ''), 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js', 'https://unpkg.com/three@0.160.0/build/three.module.min.js'];
      (function next(i, last) {
        if (i >= urls.length) { fail(last || 'library not found'); return; }
        import(urls[i]).then(function (m) { if (!m || !m.WebGLRenderer) throw new Error('bad library'); T = m; GL3.state = 'on'; GL3.src = i === 0 ? 'local' : 'cdn'; }).catch(function (e) { next(i + 1, e); });
      })(0);
    } catch (e) { fail(e); }
  }

  /* ------------------------------------------------------------------ helpers */
  var V = function (x, y, z) { return new T.Vector3(x, y, -z); };
  var col = function (h) { return new T.Color(h || '#888888'); };
  var cache = {};
  function cached(k, f) { return cache[k] || (cache[k] = f()); }
  function cnv(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function tex(c, rep) { var t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; } return t; }
  function mat(c, o) { return new T.MeshStandardMaterial(Object.assign({ color: col(c), roughness: 0.85, metalness: 0 }, o || {})); }
  function skinMat(c) { return cached('sk' + c, function () { return mat(c, { roughness: 0.7 }); }); }
  function clMat(c, r) { return cached('m' + c + (r || ''), function () { return mat(c, r ? { roughness: r } : {}); }); }

  function mobQ() { try { return /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (window.matchMedia && matchMedia('(pointer:coarse)').matches); } catch (e) { return false; } }
  /* ------------------------------------------------------------------ one-time renderer setup */
  function setup(wrap, cv) {
    var gl = wrap.querySelector('#live3dGl');
    if (!gl) { gl = document.createElement('canvas'); gl.id = 'live3dGl'; gl.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;border-radius:inherit'; wrap.insertBefore(gl, cv); }
    cv.style.position = 'absolute'; cv.style.inset = '0'; cv.style.zIndex = '1'; cv.style.background = 'transparent';
    var r = new T.WebGLRenderer({ canvas: gl, antialias: !mobQ(), alpha: false, powerPreference: 'high-performance' });
    r.outputColorSpace = T.SRGBColorSpace; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 0.96;
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
    r.debug.onShaderError = function (g, pr, vs, fs) { try { console.error('GL3 shader: ' + g.getProgramInfoLog(pr).slice(0, 600) + ' VS:' + g.getShaderInfoLog(vs).slice(0, 600)); } catch (e) { } };
    var mob = false; try { mob = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (window.matchMedia && matchMedia('(pointer:coarse)').matches); } catch (e) { }
    if (mob) { r.shadowMap.enabled = false; }
    R = { mob: mob, wrap: wrap, cv: cv, gl: gl, r: r, ls: null, q: 1, shadow: true, dtAvg: 16, frames: 0, lastT: 0, stage: 0 };
    gl.addEventListener('webglcontextlost', function (e) { e.preventDefault(); fail('context lost'); });
  }

  /* ------------------------------------------------------------------ world textures */
  function pitchTexture(L) {
    var W = 2048, H = Math.round(2048 * 74 / 111), c = cnv(W, H), g = c.getContext('2d');
    var px = function (x) { return (x + 3) / 111 * W; }, pz = function (z) { return (71 - z) / 74 * H; };
    for (var i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#2c8a43' : '#35994d'; var x0 = px(i * 7 - 3 + 3 - 3 + (i ? 0 : 0)); g.fillRect(px(-3 + i * 7) , 0, px(4 + i * 7) - px(-3 + i * 7) + 1, H); }
    for (var k = 0; k < 9000; k++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)'; g.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 5, 1 + Math.random() * 2); }
    g.strokeStyle = 'rgba(255,255,255,.92)'; g.lineWidth = 0.13 / 111 * W * 1.1; g.lineCap = 'round'; g.lineJoin = 'round';
    (L.lines || []).forEach(function (pl) { g.beginPath(); pl.forEach(function (p, i) { if (i) g.lineTo(px(p[0]), pz(p[2])); else g.moveTo(px(p[0]), pz(p[2])); }); g.stroke(); });
    g.fillStyle = '#fff'; [[52.5, 34], [11, 34], [94, 34]].forEach(function (s) { g.beginPath(); g.arc(px(s[0]), pz(s[1]), 0.22 / 111 * W, 0, 6.3); g.fill(); });
    var t = tex(c); t.anisotropy = 8; return t;
  }
  function netTexture() { var c = cnv(128, 128), g = c.getContext('2d'); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 3; for (var i = 0; i <= 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); } var t = tex(c, true); return t; }
  function glowTexture() { var c = cnv(128, 128), g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,250,225,1)'); r.addColorStop(0.2, 'rgba(255,244,200,.55)'); r.addColorStop(1, 'rgba(255,244,200,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return tex(c); }
  function ballTexture() { var c = cnv(256, 128), g = c.getContext('2d'); g.fillStyle = '#f6f6f6'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#16181d'; [[32, 32], [96, 90], [160, 32], [224, 90], [128, 64], [0, 90], [256, 90]].forEach(function (p) { g.beginPath(); for (var k = 0; k < 5; k++) { var a = k * 1.2566 - 1.57; g.lineTo(p[0] + Math.cos(a) * 15, p[1] + Math.sin(a) * 15); } g.closePath(); g.fill(); }); return tex(c); }
  function faceTexture(skin) {
    return cached('face' + skin, function () {
      var c = cnv(256, 128), g = c.getContext('2d'); g.fillStyle = skin; g.fillRect(0, 0, 256, 128);
      var cx = 64; /* u = .25 is the front of the head */
      g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); g.ellipse(cx - 13, 62, 6, 4, 0, 0, 6.3); g.ellipse(cx + 13, 62, 6, 4, 0, 0, 6.3); g.fill();
      g.fillStyle = '#1b1410'; g.beginPath(); g.arc(cx - 13, 62, 3, 0, 6.3); g.arc(cx + 13, 62, 3, 0, 6.3); g.fill();
      g.strokeStyle = 'rgba(20,12,8,.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - 21, 52); g.lineTo(cx - 6, 51); g.moveTo(cx + 6, 51); g.lineTo(cx + 21, 52); g.stroke();
      g.strokeStyle = 'rgba(70,25,20,.55)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx - 8, 88); g.quadraticCurveTo(cx, 93, cx + 8, 88); g.stroke();
      g.fillStyle = 'rgba(0,0,0,.12)'; g.beginPath(); g.ellipse(cx, 76, 4, 6, 0, 0, 6.3); g.fill();
      var t = tex(c); return t;
    });
  }
  function shirtTexture(shirt, alt, pat) {
    return cached('sh' + shirt + alt + pat, function () {
      var c = cnv(128, 128), g = c.getContext('2d'); g.fillStyle = shirt; g.fillRect(0, 0, 128, 128);
      if (pat && alt) { g.fillStyle = alt; if (pat === 1) for (var i = 0; i < 128; i += 32) g.fillRect(i + 8, 0, 16, 128); else if (pat === 2) for (var j = 0; j < 128; j += 32) g.fillRect(0, j + 8, 128, 16); else g.fillRect(0, 0, 64, 128); }
      var gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(0,0,0,.14)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      return tex(c, true);
    });
  }
  function numberTexture(n, color) {
    return cached('num' + n + color, function () {
      var c = cnv(64, 64), g = c.getContext('2d'); var lum = (function (h) { var q = new T.Color(h); return q.r * 0.3 + q.g * 0.59 + q.b * 0.11; })(color);
      g.fillStyle = lum > 0.55 ? '#10131a' : '#ffffff'; g.font = '800 46px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 32, 36); return tex(c);
    });
  }

  /* ------------------------------------------------------------------ the match scene (rebuilt when a new match starts) */
  function buildMatch(ls) {
    var r = R.r;
    if (R.scene) { R.scene.traverse(function (o) { if (o.geometry && !o.userData.shared) o.geometry.dispose(); }); }
    var L = ls.l3 || (ls.l3 = typeof l3init === 'function' ? l3init(ls) : null);
    var scene = new T.Scene(); R.scene = scene; R.ls = ls; R.L = L; R.people = {}; R.fixed = {};
    scene.background = col('#05080f'); scene.fog = new T.Fog('#070c16', 150, 420);
    var cam = new T.PerspectiveCamera(40, 16 / 9, 0.3, 700); R.cam = cam;

    /* lights */
    scene.add(new T.HemisphereLight('#bcd0ff', '#1d3a24', 0.68));
    var sun = new T.DirectionalLight('#fff1d6', 2.2); sun.position.set(30, 70, 40); sun.castShadow = !R.mob; sun.shadow.mapSize.set(1536, 1536);
    var sc = sun.shadow.camera; sc.left = -42; sc.right = 42; sc.top = 36; sc.bottom = -36; sc.near = 10; sc.far = 200; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    scene.add(sun); scene.add(sun.target); R.sun = sun;
    var fill = new T.DirectionalLight('#9fb8ff', 0.5); fill.position.set(-40, 40, -30); scene.add(fill);

    /* pitch */
    var pt = pitchTexture(L), pitch = new T.Mesh(new T.PlaneGeometry(111, 74), new T.MeshStandardMaterial({ map: pt, roughness: 0.95 }));
    pitch.rotation.x = -Math.PI / 2; pitch.position.set(52.5, 0, -34); pitch.receiveShadow = true; scene.add(pitch);
    var ground = new T.Mesh(new T.PlaneGeometry(600, 600), mat('#0e1a14', { roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.position.set(52.5, -0.04, -34); ground.receiveShadow = true; scene.add(ground);
    var apron = new T.Mesh(new T.PlaneGeometry(136, 100), mat('#1a4d2b', { roughness: 1 })); apron.rotation.x = -Math.PI / 2; apron.position.set(52.5, -0.02, -34); apron.receiveShadow = true; scene.add(apron);

    /* goals */
    var netMap = netTexture(); R.goals = [];
    [0, 105].forEach(function (gx) {
      var o = gx === 0 ? -1 : 1, g = new T.Group(), white = mat('#f4f4f4', { roughness: 0.4, metalness: 0.2 });
      var post = function (z) { var m = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 2.44, 10), white); m.position.set(gx, 1.22, -z); m.castShadow = true; g.add(m); };
      post(34 - 3.66); post(34 + 3.66);
      var bar = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 7.32, 10), white); bar.rotation.x = Math.PI / 2; bar.position.set(gx, 2.44, -34); bar.castShadow = true; g.add(bar);
      var netM = new T.MeshBasicMaterial({ map: netMap.clone(), transparent: true, opacity: 0.55, side: T.DoubleSide, depthWrite: false }); netM.map.needsUpdate = true;
      var net = new T.Group();
      var back = new T.Mesh(new T.PlaneGeometry(7.32, 2.44), netM.clone()); back.material.map.repeat.set(10, 4); back.position.set(gx + o * 2, 1.22, -34); back.rotation.y = Math.PI / 2; net.add(back);
      var top = new T.Mesh(new T.PlaneGeometry(2, 7.32), netM.clone()); top.material.map.repeat.set(3, 10); top.rotation.x = Math.PI / 2; top.position.set(gx + o, 2.44, -34); top.rotation.z = Math.PI / 2; net.add(top);
      [-1, 1].forEach(function (s) { var sd = new T.Mesh(new T.PlaneGeometry(2, 2.44), netM.clone()); sd.material.map.repeat.set(3, 4); sd.position.set(gx + o, 1.22, -(34 + s * 3.66)); net.add(sd); });
      g.add(net); scene.add(g); R.goals.push({ side: gx === 0 ? 'a' : 'h', gx: gx, net: net, back: back });
    });

    /* corner flags */
    [[0, 0], [105, 0], [105, 68], [0, 68]].forEach(function (p) { var m = new T.Mesh(new T.CylinderGeometry(0.02, 0.02, 1.5, 6), mat('#f0f0f0')); m.position.set(p[0], 0.75, -p[1]); scene.add(m); var f = new T.Mesh(new T.PlaneGeometry(0.4, 0.3), new T.MeshBasicMaterial({ color: '#e0252d', side: T.DoubleSide })); f.position.set(p[0] + (p[0] ? -0.2 : 0.2), 1.35, -p[1]); scene.add(f); });

    /* ad boards: LED strips round the pitch */
    var mkBoards = function () {
      var tx = (L.tex && L.tex.mm) ? L.tex : null, c = cnv(1536, 120), g = c.getContext('2d');
      if (tx) { g.drawImage(tx.mm, 0, 0); g.drawImage(tx.pa, 768, 0); } else { g.fillStyle = '#18222f'; g.fillRect(0, 0, 1536, 120); g.fillStyle = '#f2b928'; g.font = '800 50px Arial'; g.textAlign = 'center'; g.fillText('MZANSI MANAGER', 384, 76); g.fillStyle = '#fff'; g.fillRect(768, 0, 768, 120); g.fillStyle = '#0e2a3a'; g.fillText('panar.co.za', 1152, 76); }
      return c;
    };
    R.boardCanvas = mkBoards(); R.boardTexSrc = L.tex || null;
    var bt = tex(R.boardCanvas, true); R.boardTex = bt;
    var bmat = new T.MeshBasicMaterial({ map: bt, color: '#e8e8e8' });
    var board = function (len, x, z, ry) { var m = bt.clone(); m.needsUpdate = true; m.wrapS = m.wrapT = T.RepeatWrapping; m.repeat.set(len / 14.8, 1); var mm = new T.Mesh(new T.PlaneGeometry(len, 0.95), new T.MeshBasicMaterial({ map: m, color: '#e8e8e8', side: T.DoubleSide })); mm.position.set(x, 0.48, -z); mm.rotation.y = ry; scene.add(mm); R.boardMats = (R.boardMats || []).concat(mm.material); };
    board(112, 52.5, -2.8, 0); board(112, 52.5, 70.8, Math.PI); board(74, -2.8, 34, Math.PI / 2); board(74, 107.8, 34, -Math.PI / 2);

    /* floodlight towers */
    var glow = glowTexture(), tower = mat('#2b3342', { roughness: 0.6 });
    [[-9, -9], [114, -9], [-9, 77], [114, 77]].forEach(function (p) {
      var pole = new T.Mesh(new T.CylinderGeometry(0.35, 0.55, 36, 8), tower); pole.position.set(p[0], 18, -p[1]); scene.add(pole);
      var head = new T.Mesh(new T.BoxGeometry(5, 3, 0.6), new T.MeshBasicMaterial({ color: '#fff7dc' })); head.position.set(p[0], 36, -p[1]); head.lookAt(52.5, 20, -34); scene.add(head);
      var sp = new T.Sprite(new T.SpriteMaterial({ map: glow, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.95 })); sp.scale.set(26, 26, 1); sp.position.set(p[0], 36, -p[1]); scene.add(sp);
    });

    /* stands + crowd */
    R.stands = {};
    var S = typeof L3STANDS !== 'undefined' ? L3STANDS : null;
    var bodyGeo = new T.BoxGeometry(0.46, 0.6, 0.34), headGeo = new T.SphereGeometry(0.17, 6, 4);
    var uni = { uTime: { value: 0 }, uJump: { value: 0 } };
    R.crowdU = uni;
    var patch = function (m) { m.onBeforeCompile = function (sh) { sh.uniforms.uTime = uni.uTime; sh.uniforms.uJump = uni.uJump; sh.vertexShader = 'uniform float uTime;uniform float uJump;attribute float aPh;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += abs(sin(uTime*3.0+aPh*6.28))*(0.05+uJump*0.34) + max(0.0, sin(uTime*1.1 - instanceMatrix[3].x*0.05))*0.0;'); }; return m; };
    ['N', 'S', 'W', 'E'].forEach(function (id) {
      var st = S[id], grp = new T.Group();
      var P0 = st(0, 0), P1 = st(1, 0), P2 = st(1, 1), P3 = st(0, 1);
      var geo = new T.BufferGeometry(), v = [].concat(P0, P1, P2, P0, P2, P3).map(function (n, i) { return n; });
      var arr = []; [P0, P1, P2, P0, P2, P3].forEach(function (p) { arr.push(p[0], p[1], -p[2]); });
      geo.setAttribute('position', new T.Float32BufferAttribute(arr, 3)); geo.computeVertexNormals();
      var slope = new T.Mesh(geo, mat('#2a3750', { roughness: 0.9, side: T.DoubleSide })); slope.receiveShadow = true; grp.add(slope);
      /* back wall + roof lip */
      var wall = function (a, b) { var g2 = new T.BufferGeometry(), A = st(a[0], a[1]), B = st(b[0], b[1]); var ps = [A[0], 0, -A[2], B[0], 0, -B[2], B[0], B[1], -B[2], A[0], 0, -A[2], B[0], B[1], -B[2], A[0], A[1], -A[2]]; g2.setAttribute('position', new T.Float32BufferAttribute(ps, 3)); g2.computeVertexNormals(); var m = new T.Mesh(g2, mat('#10161f', { side: T.DoubleSide })); grp.add(m); };
      wall([0, 1], [1, 1]); wall([0, 0], [0, 1]); wall([1, 0], [1, 1]);
      var fans = L.fans[id] || [], n = fans.length; if (R.mob) { n = Math.round(n * 0.55); fans = fans.slice(0, n); }
      var bm = patch(new T.MeshStandardMaterial({ roughness: 0.9 })), hm = patch(new T.MeshStandardMaterial({ roughness: 0.8 }));
      var ib = new T.InstancedMesh(bodyGeo, bm, n), ih = new T.InstancedMesh(headGeo, hm, n), ph = new Float32Array(n), mx = new T.Matrix4(), q = new T.Quaternion(), sc2 = new T.Vector3(1, 1, 1), pos = new T.Vector3();
      var inward = (id === 'N' || id === 'S') ? (id === 'N' ? 0 : Math.PI) : (id === 'W' ? -Math.PI / 2 : Math.PI / 2);
      /* face the pitch */
      q.setFromAxisAngle(new T.Vector3(0, 1, 0), { N: 0, S: Math.PI, W: Math.PI / 2, E: -Math.PI / 2 }[id]);
      fans.forEach(function (f, i) {
        var m = st(f.u, f.v); pos.set(m[0], m[1] + 0.62, -m[2]); mx.compose(pos, q, sc2); ib.setMatrixAt(i, mx);
        pos.y += 0.52; mx.compose(pos, q, sc2); ih.setMatrixAt(i, mx);
        ib.setColorAt(i, col(f.c || f.col)); ih.setColorAt(i, col(f.skin || '#8a5a3a')); ph[i] = f.ph / 6.28;
      });
      bodyGeo.setAttribute('aPh', new T.InstancedBufferAttribute(ph, 1)); ib.geometry = bodyGeo.clone(); ib.geometry.setAttribute('aPh', new T.InstancedBufferAttribute(ph, 1));
      ih.geometry = headGeo.clone(); ih.geometry.setAttribute('aPh', new T.InstancedBufferAttribute(ph, 1));
      ib.frustumCulled = false; ih.frustumCulled = false; ib.instanceColor.needsUpdate = true; ih.instanceColor.needsUpdate = true;
      grp.add(ib); grp.add(ih); scene.add(grp); R.stands[id] = grp;
    });

    /* sky dome */
    var skyC = cnv(8, 256), sg = skyC.getContext('2d'), gr = sg.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#03060d'); gr.addColorStop(0.6, '#0b1424'); gr.addColorStop(1, '#1b2a44'); sg.fillStyle = gr; sg.fillRect(0, 0, 8, 256);
    var sky = new T.Mesh(new T.SphereGeometry(520, 16, 12), new T.MeshBasicMaterial({ map: tex(skyC), side: T.BackSide, fog: false })); scene.add(sky);

    /* ball */
    var ball = new T.Mesh(new T.SphereGeometry(0.15, 20, 14), new T.MeshStandardMaterial({ map: ballTexture(), roughness: 0.45 })); ball.castShadow = true; ball.scale.setScalar(1.3); scene.add(ball); R.ball = ball; R.bpos = null;
    var TN = 16, tpA = new Float32Array(TN * 3), tcA = new Float32Array(TN * 3), tgG = new T.BufferGeometry(); tgG.setAttribute('position', new T.BufferAttribute(tpA, 3)); tgG.setAttribute('color', new T.BufferAttribute(tcA, 3));
    var trail = new T.Points(tgG, new T.PointsMaterial({ size: 0.3, vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: true })); trail.frustumCulled = false; scene.add(trail); R.trail = { p: tpA, c: tcA, g: tgG, N: TN, h: [] };
    var bsh = new T.Mesh(new T.CircleGeometry(0.22, 16), new T.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.4, depthWrite: false })); bsh.rotation.x = -Math.PI / 2; bsh.position.y = 0.012; scene.add(bsh); R.bsh = bsh;

    /* goal-celebration flares */
    var N = 90, fp = new Float32Array(N * 3), fg = new T.BufferGeometry(); fg.setAttribute('position', new T.BufferAttribute(fp, 3));
    var flares = new T.Points(fg, new T.PointsMaterial({ map: glow, size: 3.2, transparent: true, depthWrite: false, blending: T.AdditiveBlending, color: '#ff5a2a', sizeAttenuation: true })); flares.frustumCulled = false; flares.visible = false; scene.add(flares); R.flares = flares; R.flareSeed = Array.from({ length: N }, function (_, i) { return { a: Math.random(), b: Math.random(), c: Math.random() }; });

    R.blobTex = (function () { var c = cnv(64, 64), g = c.getContext('2d'), r2 = g.createRadialGradient(32, 32, 0, 32, 32, 32); r2.addColorStop(0, 'rgba(0,0,0,.55)'); r2.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r2; g.fillRect(0, 0, 64, 64); return tex(c); })();
    R.blobGeo = new T.PlaneGeometry(1.5, 1.5); R.blobMat = new T.MeshBasicMaterial({ map: R.blobTex, transparent: true, depthWrite: false });
  }

  /* ------------------------------------------------------------------ people (articulated figures) */
  function makeFigure(o) {
    var S = (o.hs || 1) * 1.06, kit = o.kit, g = new T.Group(), root = new T.Group(); g.add(root);
    var skin = skinMat(o.skin || '#8a5a3a'), shirt = new T.MeshStandardMaterial({ map: shirtTexture(kit.shirt, kit.alt || l3lt(kit.shirt, 0.4), kit.pat || 0), roughness: 0.75 });
    var sleeve = new T.MeshStandardMaterial({ map: shirtTexture(kit.shirt, kit.alt || l3lt(kit.shirt, 0.4), 0), roughness: 0.75, color: kit.sleeve ? col(kit.sleeve) : 0xffffff });
    var shorts = clMat(kit.shorts || '#1b1e26', 0.8), sock = clMat(kit.sock || kit.shirt, 0.8), boot = clMat(o.boot || '#0b0b0e', 0.5);
    var P = { g: g, root: root, S: S, o: o, mats: [shirt] };
    var add = function (par, geo, m, x, y, z) { var me = new T.Mesh(geo, m); me.position.set(x || 0, y || 0, z || 0); me.castShadow = true; par.add(me); return me; };
    P.hip = new T.Group(); P.hip.position.y = 0.92; root.add(P.hip);
    var torso = add(P.hip, new T.CapsuleGeometry(0.165, 0.36, 4, 12), shirt, 0, 0.3, 0); torso.scale.set(1.2, 1, 0.72); P.torso = torso;
    add(P.hip, new T.CylinderGeometry(0.175, 0.19, 0.22, 12), shorts, 0, -0.03, 0).scale.set(1.15, 1, 0.78);
    P.chest = new T.Group(); P.chest.position.y = 0.5; P.hip.add(P.chest);
    if (o.num) { var np = new T.Mesh(new T.PlaneGeometry(0.28, 0.28), new T.MeshBasicMaterial({ map: numberTexture(o.num, kit.shirt), transparent: true, depthWrite: false })); np.position.set(0, -0.08, -0.125); np.rotation.y = Math.PI; P.chest.add(np); }
    P.neck = new T.Group(); P.neck.position.y = 0.13; P.chest.add(P.neck);
    var head = new T.Mesh(new T.SphereGeometry(0.118, 16, 12), new T.MeshStandardMaterial({ map: faceTexture(o.skin || '#8a5a3a'), roughness: 0.65 })); head.position.set(0, 0.14, 0.01); head.scale.set(0.95, 1.08, 1); head.castShadow = true; P.neck.add(head); P.head = head;
    var hs = o.hairStyle || 'fade', hc = clMat(o.hair || '#1d1713', 0.9);
    if (hs !== 'bald') {
      var big = hs === 'afro' || hs === 'curly' || hs === 'bun', cap = new T.Mesh(new T.SphereGeometry(big ? 0.15 : 0.126, 14, 10, 0, 6.2832, 0, big ? 2.1 : 1.52), hc); cap.position.set(0, big ? 0.16 : 0.15, -0.012); cap.rotation.x = -0.12; cap.castShadow = true; P.neck.add(cap);
      if (hs === 'long' || hs === 'dreads') { var bk = new T.Mesh(new T.CapsuleGeometry(0.1, 0.16, 3, 8), hc); bk.position.set(0, 0.06, -0.075); bk.scale.set(1, 1, 0.6); P.neck.add(bk); }
    }
    if (o.beard) { var bd = new T.Mesh(new T.SphereGeometry(0.1, 10, 8, 0, 6.2832, 1.2, 1.5), hc); bd.position.set(0, 0.1, 0.035); bd.scale.set(1, 0.9, 1.05); P.neck.add(bd); }
    /* arms */
    P.arm = [];
    [-1, 1].forEach(function (i) {
      var sh = new T.Group(); sh.position.set(i * 0.215, 0.08, 0); P.chest.add(sh);
      add(sh, new T.CapsuleGeometry(0.048, 0.2, 3, 8), sleeve, 0, -0.13, 0);
      var el = new T.Group(); el.position.y = -0.29; sh.add(el);
      add(el, new T.CapsuleGeometry(0.04, 0.2, 3, 8), skin, 0, -0.12, 0);
      add(el, new T.SphereGeometry(0.045, 8, 6), skin, 0, -0.27, 0);
      P.arm.push({ sh: sh, el: el, i: i });
    });
    if (o.key === 'ref') { var cm = new T.Mesh(new T.PlaneGeometry(0.12, 0.17), new T.MeshBasicMaterial({ color: '#f5c518', side: T.DoubleSide })); cm.position.set(0, -0.36, 0.03); cm.visible = false; P.arm[1].el.add(cm); P.card = cm; }
    /* legs */
    P.leg = [];
    [-1, 1].forEach(function (i) {
      var hp = new T.Group(); hp.position.set(i * 0.105, -0.04, 0); P.hip.add(hp);
      add(hp, new T.CapsuleGeometry(0.078, 0.3, 3, 8), skin, 0, -0.22, 0);
      var kn = new T.Group(); kn.position.y = -0.46; hp.add(kn);
      add(kn, new T.CapsuleGeometry(0.058, 0.3, 3, 8), sock, 0, -0.22, 0);
      var an = new T.Group(); an.position.y = -0.46; kn.add(an);
      add(an, new T.BoxGeometry(0.1, 0.075, 0.27), boot, 0, -0.035, 0.06);
      P.leg.push({ hp: hp, kn: kn, an: an, i: i });
    });
    /* shadow blob under every figure */
    var blob = new T.Mesh(R.blobGeo, R.blobMat); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.015; blob.scale.setScalar(S * 1.25); g.add(blob); P.blob = blob;
    /* linesman flag */
    if (o.flag) { var fl = new T.Group(), pole = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 0.5, 6), mat('#ddd')); pole.position.y = 0.25; fl.add(pole); var cl = new T.Mesh(new T.PlaneGeometry(0.34, 0.28), new T.MeshBasicMaterial({ color: '#e8d21c', side: T.DoubleSide })); cl.position.set(0.18, 0.4, 0); fl.add(cl); fl.position.set(0, -0.28, 0.04); P.arm[1].el.add(fl); }
    g.scale.setScalar(S);
    P.st = { x: o.x, z: o.z, hd: o.key && o.key[0] === 'a' ? -Math.PI / 2 : Math.PI / 2, ph: Math.random() * 6, sp: 0, t: 0, bx: 0 };
    R.scene.add(g); return P;
  }
  function lt(c, a) { return typeof l3lt === 'function' ? l3lt(c, a) : '#ffffff'; }
  var l3lt = function (c, a) { return typeof window.l3lt === 'function' ? window.l3lt(c, a) : '#ffffff'; };

  function figureFor(o) {
    var k = o.key, F = R.people[k];
    var sig = [o.kit && o.kit.shirt, o.kit && o.kit.shorts, o.skin, o.hair, o.hairStyle, o.num, o.p && o.p.id, o.beard ? 1 : 0, o.boot, o.kit && o.kit.alt, o.kit && o.kit.pat].join('|');
    if (F && F.sig !== sig) { R.scene.remove(F.g); F = null; }
    if (!F) { F = R.people[k] = makeFigure(o); F.sig = sig; }
    return F;
  }

  var ZERO = 0;
  function pose(F, o, dt, ball, ls, now) {
    var st = F.st, S = F.S;
    /* ground speed from the eased positions */
    var dx = o.x - st.x, dz = o.z - st.z, dist = Math.hypot(dx, dz); if (dist > 6) { st.x = o.x; st.z = o.z; dist = 0; dx = dz = 0; }
    var sp = dt > 0 ? dist / dt : 0; var spPrev = st.sp; st.sp += (sp - st.sp) * Math.min(1, dt * 7); var v = Math.min(1, st.sp / 7.2);
    if (F.vr === undefined) { var hh = 0; for (var q = 0; q < o.key.length; q++) hh = (hh * 31 + o.key.charCodeAt(q)) % 997; F.vr = (hh % 100) / 100; F.vr2 = ((hh * 7) % 100) / 100; }
    var acc = dt > 0 ? (st.sp - spPrev) / dt : 0; st.ac = (st.ac || 0) + (acc - (st.ac || 0)) * Math.min(1, dt * 4);
    if (dist > 0.0004) st.ph += dist * 2.05; /* ~3.1 m per stride cycle */
    /* heading */
    var tgt = null;
    if (st.sp > 1.1) tgt = Math.atan2(dx, -dz); else if (ball) tgt = Math.atan2(ball.x - o.x, -(ball.z - o.z));
    if (o.key[0] === 'l') tgt = (o.z < 34) ? Math.PI : 0;
    var turn = 0;
    if (tgt != null) { var d = tgt - st.hd; d = Math.atan2(Math.sin(d), Math.cos(d)); var stp = d * Math.min(1, dt * (st.sp > 1.1 ? 7 : 3.2)); st.hd += stp; turn = dt > 0 ? stp / dt : 0; }
    st.tr = (st.tr || 0) + (turn - (st.tr || 0)) * Math.min(1, dt * 6);
    st.x = o.x; st.z = o.z;
    var ps = (o.pose || '').split(':'), pz = ps[0], pr = ps.length > 1 ? +ps[1] : 0.5;
    if (pz === 'cheer' && o.p && ls && ls.sp && ls.sp.gEv && ls.sp.gEv.scorer === o.p.id) { var ge = ls.sp.gEv, vv = (ge.scorer + ge.min) % 5; pz = v > 0.35 ? 'plane' : (vv === 0 ? 'kneel' : vv === 2 ? 'slide' : 'cheer'); }
    var ph = st.ph, A = (0.88 + 0.14 * F.vr) * 0.95 * v, run = v > 0.04;
    var legs = [], arms = [];
    [0, 1].forEach(function (k) {
      var i = k ? 1 : -1, phi = ph + (i > 0 ? 0 : Math.PI);
      var hipA = Math.sin(phi) * A + 0.03, knee = 0.12 + v * (0.15 + 1.05 * Math.max(0, Math.cos(phi))), ank = 0.25 * v * Math.cos(phi + 0.6);
      if ((pz === 'kick' || pz === 'pass') && i > 0) { var pw = pz === 'kick' ? 1 : 0.6, bk = -0.95 * pw, fw = 1.2 * pw + 0.1, k0 = 0.3 + 1.4 * pw; if (pr < 0.35) { hipA = bk * pr / 0.35; knee = 0.3 + 1.3 * pw * pr / 0.35; } else if (pr < 0.6) { var s2 = (pr - 0.35) / 0.25; hipA = bk + (fw - bk) * s2; knee = k0 + (0.15 - k0) * s2; } else { hipA = fw + 0.2 * (pr - 0.6) / 0.4; knee = 0.15; } ank = 0.5; }
      if ((pz === 'kick' || pz === 'pass') && i < 0) { knee = 0.3; hipA = 0.05; }
      if (pz === 'head') { hipA = 0.3 * i + 0.2; knee = 0.8 + 0.3 * i; }
      if (pz === 'kneel') { hipA = i > 0 ? 1.5 : -0.1; knee = i > 0 ? 1.5 : 2.5; }
      if (pz === 'slide') { hipA = i > 0 ? 1.45 : 0.4; knee = i > 0 ? 0.05 : 1.6; }
      if (pz === 'down') { hipA = 0.5 * i + 0.3; knee = 0.9 + 0.3 * i; }
      if (pz === 'dive') { hipA = 0.35 * i; knee = 0.5 + 0.4 * i; }
      legs.push({ h: hipA, k: knee, a: ank });
      var sw = -Math.sin(phi) * (0.7 + 0.3 * F.vr2) * 0.85 * v, el = 0.35 + 0.85 * v, sd = i * (0.1 + 0.1 * (1 - v)), up = 0;
      if (pz === 'cheer' || pz === 'kneel') { sw = 3.0 + Math.sin(now / 120 + k * 2) * 0.35; el = 0.25; sd = i * 0.5; }
      if (pz === 'plane') { sw = 0.0; el = 0.05; sd = i * 1.45; }
      if (pz === 'throw') { sw = 3.0; el = 0.5; sd = i * 0.12; }
      if (pz === 'point') { sw = i > 0 ? 1.45 : 0.1; el = 0.05; sd = i > 0 ? 0.35 : 0.1; }
      if (pz === 'card') { if (i > 0) { sw = 3.05; el = 0.08; sd = 0.14; } else { sw = 0.25; el = 0.45; sd = 0.1; } }
      if (pz === 'head') { sw = 2.4; el = 0.3; sd = i * 0.6; }
      if (pz === 'dive') { sw = 3.0; el = 0.1; sd = i * 0.2; }
      if (pz === 'down') { sw = 0.6 * i; el = 0.5; sd = i * 0.5; }
      if (pz === 'slide') { sw = 1.3; el = 0.3; sd = i * 0.9; }
      if (o.flag && i > 0) { sw = 2.5; el = 0.2; sd = 0.15; }
      arms.push({ s: sw, e: el, d: sd });
    });
    /* body attitude */
    var lean = 0.06 + 0.24 * v, twist = Math.sin(ph) * 0.22 * v, rollZ = 0, hipLift = 0, pitchBody = 0, jump = 0, yaw = st.hd;
    if (pz === 'cheer') { jump = Math.abs(Math.sin(now / 190 + st.bx)) * 0.2; lean = -0.1; }
    if (pz === 'plane') { lean = 0.25; }
    if (pz === 'head') { jump = 0.55 * Math.sin(Math.min(1, pr) * Math.PI); lean = -0.2 + 0.5 * pr; }
    if (pz === 'throw') { lean = -0.2; }
    if (pz === 'kneel') { lean = -0.35; hipLift = -0.42; }
    if (pz === 'slide') { pitchBody = -1.05; lean = 0; hipLift = -0.58; }
    if (pz === 'kick' || pz === 'pass') lean = pr < 0.35 ? -0.1 : 0.18;
    if (pz === 'down') { rollZ = Math.PI / 2 * 0.98; hipLift = -0.7; lean = 0; }
    if (pz === 'dive') { var dz2 = 1; if (ls && ls.bs && ls.bs.to) dz2 = ls.bs.to.z > o.z ? 1 : -1; rollZ = -dz2 * 1.25 * Math.min(1, st.t); jump = 0.35 * Math.sin(Math.min(1, st.t) * 2.2); hipLift = -0.2; yaw = st.hd; }
    st.t = (pz === 'dive') ? st.t + dt * 2.2 : 0;
    /* blend every pose value so nothing snaps: movement flows from one action into the next */
    var C = F.cur; if (!C) { C = F.cur = { legs: [{ h: 0, k: 0.12, a: 0 }, { h: 0, k: 0.12, a: 0 }], arms: [{ s: 0, e: 0.35, d: 0.1 }, { s: 0, e: 0.35, d: 0.1 }], lean: 0.06, twist: 0, pitch: 0, roll: 0, lift: 0, jump: 0, ny: 0 }; }
    var act = pz && pz !== 'point', kb = 1 - Math.exp(-dt * (act ? 13 : 26)), kslow = 1 - Math.exp(-dt * 9);
    if (pz === 'kick' || pz === 'pass' || pz === 'head') kb = 1 - Math.exp(-dt * 34);
    legs.forEach(function (l, k) { var c = C.legs[k]; c.h += (l.h - c.h) * kb; c.k += (l.k - c.k) * kb; c.a += (l.a - c.a) * kb; });
    arms.forEach(function (a, k) { var c = C.arms[k]; c.s += (a.s - c.s) * kb; c.e += (a.e - c.e) * kb; c.d += (a.d - c.d) * kb; });
    var accL = Math.max(-0.1, Math.min(0.2, (st.ac || 0) * 0.014)), tiltZ = (pz ? 0 : Math.max(-0.14, Math.min(0.14, st.tr * Math.min(1, st.sp / 5) * 0.045)));
    C.lean += ((lean + accL * (pz ? 0 : 1)) - C.lean) * kslow; C.twist += (twist - C.twist) * kb; C.pitch += (pitchBody - C.pitch) * kslow * 1.4; C.roll += ((rollZ + tiltZ) - C.roll) * kslow * 1.2; C.lift += (hipLift - C.lift) * kslow * 1.4; C.jump += (jump - C.jump) * (1 - Math.exp(-dt * 22));
    /* foot contact: lowest foot decides the hip height */
    var low = 1e9; C.legs.forEach(function (l) { var y = -(0.46 * Math.cos(l.h) + 0.46 * Math.cos(l.h - l.k)) - 0.06; if (y < low) low = y; });
    var hipY = (pz === 'slide' || pz === 'kneel' || pz === 'down') ? 0.92 + C.lift : (-low) + C.jump + (run ? Math.abs(Math.cos(ph)) * 0.03 * v : 0) + (1 - v) * Math.sin(now / 820 + F.vr * 6) * 0.004;
    F.root.position.y = 0; F.hip.position.y = hipY;
    F.hip.position.x = Math.sin(ph) * 0.022 * v;
    F.g.position.set(o.x, 0, -o.z); F.g.rotation.set(0, yaw, 0);
    var idle = 1 - v, brth = Math.sin(now / 760 + F.vr * 6.28) * 0.012 * idle, sway = Math.sin(now / 1900 + F.vr2 * 6.28) * 0.018 * idle;
    F.hip.rotation.set(C.pitch, C.twist * 0.5, C.roll + sway); F.chest.rotation.set(C.lean + brth, -C.twist, -sway * 0.6);
    F.leg.forEach(function (L2, k) { var l = C.legs[k]; L2.hp.rotation.set(-l.h, 0, L2.i * 0.03); L2.kn.rotation.set(l.k, 0, 0); L2.an.rotation.set(-l.a * 0.6, 0, 0); });
    F.arm.forEach(function (A2, k) { var a = C.arms[k]; A2.sh.rotation.set(-a.s, 0, A2.i * a.d); A2.el.rotation.set(-a.e, 0, 0); });
    /* head looks at the ball */
    var look = 0; if (ball && !pz && o.key[0] !== 'l') { look = Math.atan2(ball.x - o.x, -(ball.z - o.z)) - st.hd; look = Math.atan2(Math.sin(look), Math.cos(look)); look = Math.max(-0.95, Math.min(0.95, look)) * (0.35 + 0.4 * idle); }
    C.ny += (look - C.ny) * (1 - Math.exp(-dt * 7));
    F.neck.rotation.set(-C.lean * 0.7, C.ny, 0);
    if (F.card) { F.card.visible = pz === 'card'; if (pz === 'card') F.card.material.color.set(ps[1] === 'r' ? '#e5322d' : '#f5c518'); }
    F.blob.position.y = 0.015 - hipY * 0; F.blob.scale.setScalar(F.S * (1.25 - jump * 0.6)); F.blob.material = R.blobMat;
  }

  /* ------------------------------------------------------------------ per-frame render */
  GL3.render = function (ls, L, now, people, ball, shk, W, H, dprEff) {
    var r = R.r, cam = R.cam, gl = R.gl;
    var cw = R.wrap.clientWidth, ch = R.wrap.clientHeight;
    var pr = Math.min(window.devicePixelRatio || 1, 2) * R.q;
    if (R.pw !== cw || R.ph !== ch || R.ppr !== pr) { r.setPixelRatio(pr); r.setSize(cw, ch, false); R.pw = cw; R.ph = ch; R.ppr = pr; cam.aspect = cw / ch; cam.updateProjectionMatrix(); }
    var dt = R.lastT ? Math.min(0.1, Math.max(0.004, (now - R.lastT) / 1000)) : 0.016; R.lastT = now;
    /* adaptive quality: shadows off, then lower resolution, then give up */
    if (R.mob && R.stage === 0) R.stage = 1;
    R.dtAvg = R.dtAvg * 0.96 + dt * 1000 * 0.04; R.frames++;
    if (!GL3.noAdapt && R.frames % 90 === 0 && R.frames > 100) {
      if (R.dtAvg > 26 && R.stage === 0) { R.stage = 1; r.shadowMap.enabled = false; R.sun.castShadow = false; R.scene.traverse(function (o) { if (o.material) { var m = o.material; (Array.isArray(m) ? m : [m]).forEach(function (q) { q.needsUpdate = true; }); } }); }
      else if (R.dtAvg > 30 && R.stage === 1) { R.stage = 2; R.q = 0.75; }
      else if (R.dtAvg > 38 && R.stage === 2) { R.stage = 3; R.q = 0.6; }
      else if (R.dtAvg > 46 && R.stage === 3) { R.stage = 4; R.q = 0.5; }
    }
    R.stats = { stage: R.stage, ms: R.dtAvg };
    /* camera */
    if (GL3.dbgCam) shk = GL3.dbgCam;
    cam.fov = shk.fov; cam.updateProjectionMatrix();
    cam.position.copy(V(shk.x, shk.y, shk.z)); cam.lookAt(V(shk.tx, shk.ty, shk.tz)); cam.updateMatrixWorld();
    /* stands near the camera hide for the goal-end cameras */
    ['N', 'S', 'W', 'E'].forEach(function (id) { if (R.stands[id]) R.stands[id].visible = (L.hide || []).indexOf(id) < 0; });
    /* sun follows play so the shadow map stays sharp */
    R.sun.position.set(ball.x + 26, 70, -ball.z + 34); R.sun.target.position.set(ball.x, 0, -ball.z); R.sun.target.updateMatrixWorld();
    /* crowd */
    var ex = ls.goalAt && now - ls.goalAt < 4200 ? 1 : 0, sv = ls.saveAt && now - ls.saveAt < 1200 ? 0.3 : 0;
    R.crowdU.uTime.value = now / 1000; R.crowdU.uJump.value = Math.max(ex ? 1 - Math.max(0, (now - ls.goalAt - 2500) / 1700) : 0, sv);
    /* ball: eased, rolls */
    var bp = R.bpos || (R.bpos = { x: ball.x, y: ball.y, z: ball.z });
    if (Math.hypot(ball.x - bp.x, ball.z - bp.z) > 25) { bp.x = ball.x; bp.z = ball.z; bp.y = ball.y; }
    var kb = 1 - Math.exp(-dt * 26), ox = bp.x, oz = bp.z; bp.x += (ball.x - bp.x) * kb; bp.z += (ball.z - bp.z) * kb; bp.y += (ball.y - bp.y) * (1 - Math.exp(-dt * 20));
    var mdx = bp.x - ox, mdz = bp.z - oz, md = Math.hypot(mdx, mdz);
    R.ball.position.set(bp.x, Math.max(0.2, bp.y), -bp.z);
    { var TR = R.trail, spd = dt > 0 ? md / dt : 0, fa = Math.max(0, Math.min(1, (spd - 6) / 9));
      if (fa > 0.02) { TR.h.unshift([bp.x, Math.max(0.2, bp.y), -bp.z]); if (TR.h.length > TR.N) TR.h.pop(); } else if (TR.h.length) TR.h.pop();
      for (var ti = 0; ti < TR.N; ti++) { var hp = TR.h[ti] || TR.h[TR.h.length - 1] || [bp.x, 0.2, -bp.z], br = TR.h[ti] ? (1 - ti / TR.N) * 0.75 * Math.max(fa, TR.h.length / TR.N * 0.4) : 0; TR.p[ti * 3] = hp[0]; TR.p[ti * 3 + 1] = hp[1]; TR.p[ti * 3 + 2] = hp[2]; TR.c[ti * 3] = br; TR.c[ti * 3 + 1] = br * 0.97; TR.c[ti * 3 + 2] = br * 0.85; }
      TR.g.attributes.position.needsUpdate = true; TR.g.attributes.color.needsUpdate = true; }
    if (md > 1e-5) { var ax = new T.Vector3(mdz, 0, mdx).normalize(); R.ball.rotateOnWorldAxis(ax, md / 0.15); }
    R.bsh.position.set(bp.x, 0.012, -bp.z); R.bsh.scale.setScalar(1 + Math.max(0, bp.y - 0.15) * 0.25); R.bsh.material.opacity = Math.max(0.12, 0.42 - bp.y * 0.06);
    /* goal nets ripple */
    R.goals.forEach(function (g) { var hit = ls.goalAt && ((g.gx > 50) === (ls.goalSide === 'h')) ? (now - ls.goalAt) / 1000 : 99; var o2 = g.gx === 0 ? -1 : 1; g.net.position.x = hit < 1.6 ? o2 * Math.sin(hit * 14) * 0.35 * Math.exp(-hit * 2.6) : 0; });
    /* flares behind the scoring end */
    var fl = R.flares; if (ex && ls.goalAt) { fl.visible = true; var t0 = (now - ls.goalAt) / 1000, gxx = ls.goalSide === 'h' ? -13 : 118, pos = fl.geometry.attributes.position; R.flareSeed.forEach(function (s, i) { var tt = (t0 * 0.6 + s.a) % 1; pos.setXYZ(i, gxx + (s.b - 0.5) * 14 + (gxx > 50 ? 1 : -1) * tt * 4, 2 + tt * 12 + s.c * 3, -(34 + (s.c - 0.5) * 70)); }); pos.needsUpdate = true; } else fl.visible = false;
    /* people */
    var seen = {}, bq = { x: bp.x, z: bp.z };
    people.forEach(function (o) {
      var F = figureFor(o); seen[o.key] = 1;
      var a = o.alpha == null ? 1 : o.alpha; F.g.visible = a > 0.4; if (!F.g.visible) { F.st.x = o.x; F.st.z = o.z; return; }
      if (!F.st.bx) F.st.bx = Math.random() * 6;
      pose(F, o, dt, bq, ls, now);
    });
    Object.keys(R.people).forEach(function (k) { if (!seen[k] && R.people[k].g.visible) R.people[k].g.visible = false; });
    /* board textures pick up the sponsor art once it has loaded */
    if (L.tex && R.boardTexSrc !== L.tex) { R.boardTexSrc = L.tex; var g2 = R.boardCanvas.getContext('2d'); g2.drawImage(L.tex.mm, 0, 0); g2.drawImage(L.tex.pa, 768, 0); (R.boardMats || []).forEach(function (m) { m.map.needsUpdate = true; }); R.boardTex.needsUpdate = true; }
    r.render(R.scene, cam);
    return true;
  };
})();
