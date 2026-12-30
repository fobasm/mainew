/* Match sound effects: replaces the synthetic whistle, adds pass/shot sounds, fans singing, penalty call,
   end-of-match whistles, and re-balances the goal sounds. Files live in sfx/ next to index.html. */
(function () {
  'use strict';
  var BUF0 = 0, FILES = { whistle: 'sfx/whistle.wav', end1: 'sfx/endwhistle1.wav', end2: 'sfx/endwhistle2.wav', pen: 'sfx/penalty.wav', pass: 'sfx/pass.wav', lpass: 'sfx/longpass.wav', sing: 'sfx/fanssing.wav' };
  var DBG = (window.MM_DBG = window.MM_DBG || {}); DBG.sfx = { plays: {}, skip: '', err: [], loadErr: [] };
  var FAIL = {}, BUF = {}, LAST = {}, endIdx = Math.floor(Math.random() * 2), singNode = null;
  function ctxOk() { try { return typeof ac === 'function' ? ac() : null; } catch (e) { return null; } }
  var DEC = null; function decCtx() { try { if (!DEC) { var C = window.AudioContext || window.webkitAudioContext; DEC = new C(); } } catch (e) { } return DEC; }
  function load(k) {
    if (BUF[k] || FAIL[k]) return; var c = decCtx(); if (!c) return; BUF[k] = 1;
    fetch(FILES[k], { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); })
      .then(function (b) { return c.decodeAudioData(b); })
      .then(function (buf) { BUF[k] = buf; }).catch(function (e) { delete BUF[k]; FAIL[k] = 1; DBG.sfx.loadErr.push(k + ': ' + (e && e.message || e)); });
  }
  function loadAll() { Object.keys(FILES).concat(['goal.mp3']).forEach(function (k) { if (FILES[k]) load(k); }); }
  loadAll(); document.addEventListener('click', loadAll, { once: true });
  document.addEventListener('touchstart', loadAll, { once: true, passive: true });
  function vol() { try { return typeof sfxVol === 'number' ? sfxVol : 1; } catch (e) { return 1; } }
  function on() { try { return !(typeof soundOn !== 'undefined' && !soundOn) && !document.hidden && vol() > 0; } catch (e) { return true; } }

  /* play a buffer; opts: gain, maxSec (cut + fade), minGap ms between repeats */
  function play(k, gain, o) {
    o = o || {}; var c = ctxOk(); if (!c) { DBG.sfx.skip = k + ': no audio context'; return null; } if (!on()) { DBG.sfx.skip = k + ': sound off/hidden/vol0 (sfxVol=' + vol() + ')'; return null; } var b = BUF[k]; if (!b || !b.duration) { DBG.sfx.skip = k + ': buffer not decoded yet'; load(k); return null; }
    var now = performance.now(); if (o.minGap && LAST[k] && now - LAST[k] < o.minGap) return null; LAST[k] = now;
    try {
      if (c.state === 'suspended') c.resume();
      var s = c.createBufferSource(), g = c.createGain(), t = c.currentTime, d = o.maxSec ? Math.min(o.maxSec, b.duration) : b.duration, v = gain * vol();
      s.buffer = b; g.gain.setValueAtTime(v, t); if (o.maxSec) { g.gain.setValueAtTime(v, t + d - 0.3); g.gain.linearRampToValueAtTime(0.0001, t + d); }
      s.connect(g); g.connect(c.destination); s.start(t, 0, d + 0.05); DBG.sfx.plays[k] = (DBG.sfx.plays[k] || 0) + 1; return { s: s, g: g, d: d, c: c };
    } catch (e) { DBG.sfx.err.push(String(e && e.message || e)); return null; }
  }
  /* ---- goals: goal.mp3 quieter; goal2.mp3 (fans clapping/cheering) follows when the HOME team scores; no "Goaaal!" voice ---- */
  function lastGoalSide() {
    try { var ls = liveState, g = ls.ctx.ev.filter(function (e) { return e.type === 'goal' && e.min <= ls.minute; }); return g.length ? g[g.length - 1].side : null; } catch (e) { return null; }
  }
  function goalClip(f, gain, fadeSec, cb) {
    var c = ctxOk(); if (!c || !BUF[f] || !BUF[f].duration) { load(f); return null; }
    var s = c.createBufferSource(), g = c.createGain(), t = c.currentTime, d = BUF[f].duration, v = gain * vol();
    s.buffer = BUF[f]; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.06); g.gain.setValueAtTime(v, t + Math.max(0.1, d - fadeSec)); g.gain.linearRampToValueAtTime(0.0001, t + d);
    s.connect(g); g.connect(c.destination); s.start(t); return { d: d, c: c };
  }
  FILES['goal.mp3'] = null;
  var origLoad = load; load = function (k) { if (k === 'goal.mp3' || k === 'goal2.mp3') { var c = ctxOk(); if (!c || BUF[k]) return; BUF[k] = 1; fetch(k).then(function (r) { return r.arrayBuffer(); }).then(function (b) { return new Promise(function (ok, no) { c.decodeAudioData(b, ok, no); }); }).then(function (buf) { BUF[k] = buf; }).catch(function () { delete BUF[k]; }); return; } origLoad(k); };
  var _fn = loadAll; document.addEventListener('click', function () { load('goal.mp3'); load('goal2.mp3'); }, { once: true });
  window.playGoalClip = function () {
    if (vol() <= 0) return true;
    var side = lastGoalSide(), a = goalClip('goal.mp3', 0.17, 1.4);
    if (!a) { load('goal.mp3'); load('goal2.mp3'); return true; }
    if (side === 'h') setTimeout(function () { try { if (liveState) goalClip('goal2.mp3', 0.35, 2.6); } catch (e) { } }, Math.max(0, (a.d - 0.8) * 1000));
    return true;
  };
  window.shoutGoal = function () { };
  /* ---- whistles ---- */
  var _ps = window.playSound;
  window.playSound = function (name) {
    if (name === 'whistle' && BUF.whistle && BUF.whistle.duration) { if (play('whistle', 0.55, { maxSec: 1.7, minGap: 400 })) return; }
    return _ps.apply(this, arguments);
  };
  var _ui = window.uiSound;
  window.uiSound = function (name) {
    if (name === 'whistle2') {
      var full = false; try { full = liveState && liveState.half === 2; } catch (e) { }
      if (full) { var k = (endIdx++ % 2) ? 'end1' : 'end2'; if (BUF[k] && BUF[k].duration) { play(k, 0.7); return; } }
      else if (BUF.whistle && BUF.whistle.duration) { play('whistle', 0.55, { maxSec: 1.7 }); return; }
    }
    return _ui.apply(this, arguments);
  };
  /* ---- passes and shots (3D engine) ---- */
  function wrapBall() {
    var bp = window.bsPass, bsh = window.bsShot; if (typeof bp !== 'function' || bp.__sfx) return false;
    window.bsPass = function (ls) {
      var bs = ls && ls.bs, fx = bs ? bs.x : 0, fz = bs ? bs.z : 0, r = bp.apply(this, arguments);
      try { if (bs && bs.mode === 'pass' && bs.to) { var d = Math.hypot(bs.to.x - fx, bs.to.z - fz); if (d > 27) play('lpass', 0.5, { minGap: 160 }); else play('pass', 0.45, { minGap: 160 }); } } catch (e) { }
      return r;
    }; window.bsPass.__sfx = 1;
    if (typeof bsh === 'function') { window.bsShot = function (ls) { var bs = ls && ls.bs, m0 = bs && bs.mode, r = bsh.apply(this, arguments); try { if (bs && bs.mode === 'shot' && m0 !== 'shot') play('lpass', 0.6, { minGap: 160 }); } catch (e) { } return r; }; }
    return true;
  }
  /* ---- fans singing (home leads after 80') and the penalty call ---- */
  function score(ls) {
    var h = 0, a = 0, n3 = false; try { n3 = typeof l3on === 'function' && l3on(); } catch (e) { }
    ls.ctx.ev.forEach(function (e) { if (e.type !== 'goal' || e.min > ls.minute) return; if (n3 && !ls.ft && !e._netted) return; if (e.side === 'h') h++; else a++; });
    return [h, a];
  }
  function stopSing(fade) {
    var n = singNode; singNode = null; if (!n) return; 
    try { var t = n.c.currentTime; n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(n.g.gain.value, t); n.g.gain.linearRampToValueAtTime(0.0001, t + (fade || 1.2)); n.s.stop(t + (fade || 1.2) + 0.1); } catch (e) { }
  }
  window.MM_VER = window.MM_VER || {}; window.MM_VER.sfx = 'l';
  var musicHeld = false;
  function musicDuck() {
    try {
      var live = typeof liveState !== 'undefined' && liveState && liveState.started && !liveState.ft;
      if (typeof bgMusic === 'undefined' || !bgMusic) return;
      if (live) { if (!bgMusic.paused) { bgMusic.pause(); musicHeld = true; } }
      else if (musicHeld) { musicHeld = false; if (typeof musicOn !== 'undefined' && musicOn) bgMusic.play().catch(function () { }); }
    } catch (e) { }
  }
  setInterval(function () {
    musicDuck();
    try {
      DBG.sfx.bufs = Object.keys(BUF).filter(function (k) { return BUF[k] && BUF[k].duration; }).join(',');
      DBG.sfx.wrapped = !!(window.bsPass && window.bsPass.__sfx);
      wrapBall();
      var ls = typeof liveState !== 'undefined' ? liveState : null;
      if (!ls || !ls.ctx) { stopSing(0.3); return; }
      if (ls.paused) return;
      var sc = score(ls), lead = sc[0] > sc[1];
      if (singNode && (!lead || ls._singEnd && performance.now() > ls._singEnd)) { stopSing(lead ? 2 : 0.8); if (!lead) ls._sung = ls._sung || 1; }
      if (!singNode && lead && ls.minute >= 80 && !ls.ft && (ls._sung || 0) < 2 && BUF.sing && BUF.sing.duration) {
        var p = play('sing', 0.4); if (p) { singNode = p; ls._sung = (ls._sung || 0) + 1; ls._singEnd = performance.now() + p.d * 1000 + 200; }
      } else if (!BUF.sing) load('sing');
      if (ls.sp && ls.sp.type === 'penalty' && !ls.sp._sfx) { ls.sp._sfx = 1; play('pen', 0.85); }
    } catch (e) { }
  }, 250);
  document.addEventListener('visibilitychange', function () { if (document.hidden) stopSing(0.2); });
})();
