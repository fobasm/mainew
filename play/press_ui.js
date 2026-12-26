/* Press conference scene: manager profile, microphone, sponsor board backdrop with MM + Amagemu logos. Decorates the existing modal; no game logic touched. */
(function () {
  if (window.__pressUI) return; window.__pressUI = 1;
  var css = document.createElement('style'); css.textContent =
  '.pcScene{position:relative;margin:0 0 12px;border-radius:12px;overflow:hidden;background:linear-gradient(180deg,#0b1220,#16233b);border:1px solid rgba(255,255,255,.12);height:150px}' +
  '.pcBoard{position:absolute;inset:26px 0 34px 0;display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:1fr 1fr;opacity:.95}' +
  '.pcBoard i{display:flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.035)}' +
  '.pcBoard i:nth-child(odd){background:rgba(255,255,255,.07)}' +
  '.pcBoard img,.pcBoard svg{max-height:24px;max-width:80%;width:auto;height:24px;object-fit:contain;border-radius:5px;display:block}' +
  '.pcBoard b{font:800 10px/1 var(--head,sans-serif);letter-spacing:.08em;color:#fff;opacity:.85;text-transform:uppercase}' +
  '.pcShade{position:absolute;inset:0;background:radial-gradient(120% 90% at 50% 40%,transparent 40%,rgba(0,0,0,.55))}' +
  '.pcMgr{z-index:3;position:absolute;left:12px;bottom:6px;display:flex;align-items:flex-end;gap:10px}' +
  '.pcAv{margin-bottom:22px;width:62px;height:62px;border-radius:50%;overflow:hidden;border:2px solid #fff;background:#223;box-shadow:0 4px 14px rgba(0,0,0,.5);flex:0 0 62px}' +
  '.pcAv svg,.pcAv img{width:100%;height:100%;display:block}' +
  '.pcName{padding:0 0 9px;text-shadow:0 1px 4px #000;min-width:0}' +
  '.pcName strong{display:block;font:800 14px/1.1 var(--head,sans-serif);color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}' +
  '.pcName span{display:block;font:600 10.5px/1.3 var(--body,sans-serif);color:#cfd8e6;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}' +
  '.pcDesk{position:absolute;left:0;right:0;bottom:0;height:34px;background:linear-gradient(180deg,#3a2a1c,#1d140c);border-top:2px solid #6b4c2e}' +
  '.pcMic{position:absolute;right:26px;bottom:12px;width:46px;height:74px;z-index:4;filter:drop-shadow(0 3px 4px rgba(0,0,0,.6))}' +
  '.pcLive{position:absolute;right:8px;top:8px;display:flex;align-items:center;gap:5px;background:rgba(0,0,0,.55);padding:3px 8px;border-radius:99px;font:800 9.5px var(--head,sans-serif);letter-spacing:.1em;color:#fff}' +
  '.pcLive u{width:7px;height:7px;border-radius:50%;background:#ff3b30;animation:pcb 1.1s infinite}@keyframes pcb{50%{opacity:.25}}' +
  '.pcTitle{position:absolute;left:12px;top:8px;font:800 9.5px var(--head,sans-serif);letter-spacing:.12em;color:#ffd24a;text-transform:uppercase;background:rgba(0,0,0,.5);padding:3px 8px;border-radius:99px}' +
  '@media (max-height:480px){.pcBoard{top:22px}.pcScene{height:96px}.pcAv{margin-bottom:12px;width:44px;height:44px;flex-basis:44px}.pcBoard{bottom:24px}.pcDesk{height:24px}.pcBoard img,.pcBoard svg{height:16px;max-height:16px}.pcMic{height:54px;width:34px;bottom:8px}.pcName strong{font-size:12px}.pcName span{display:none}.pcMgr{bottom:3px}.pcName{padding-bottom:3px}.pcTitle,.pcLive{top:5px}}';
  document.head.appendChild(css);

  function sponsorHTML() {
    try { var s = me().currentSponsor; if (s) return '<span onerror="this.remove()">' + sponsorLogoSVG(s, 24).replace('<img ', '<img onerror="this.style.display=\'none\'" ') + '</span>'; } catch (e) {}
    return '';
  }
  function build(label) {
    var m = {}, s = null, c = null; try { m = G.manager || {}; } catch (e) {}
    try { s = me().currentSponsor; c = me(); } catch (e) {}
    var cells = [], sp = '';
    try { if (s) sp = sponsorLogoSVG(s, 24).replace('<img ', '<img onerror="this.outerHTML=\'<b>' + esc(s.name).replace(/&#39;|\'/g, '') + '</b>\'" '); } catch (e) {}
    var mm = '<img src="mm-logo.jpg" alt="MM" onerror="this.outerHTML=\'<b>Mzansi Manager</b>\'">';
    var am = '<img src="img/amagemu-studios-white.webp" alt="Amagemu" onerror="this.outerHTML=\'<b>Amagemu</b>\'">';
    var nm = s ? '<b>' + esc(s.name) + '</b>' : '';
    var pat = [sp || mm, mm, am, sp || am, am, sp || mm, mm, sp || am];
    if (!s) pat = [mm, am, mm, am, am, mm, am, mm];
    var av = ''; try { av = avatarSVG(m.avatar, 62); } catch (e) {}
    var club = ''; try { club = G.teams[G.myTeam].n || ''; } catch (e) {}
    var mic = '<svg class="pcMic" viewBox="0 0 46 74"><rect x="21" y="30" width="4" height="44" fill="#222"/><rect x="10" y="68" width="26" height="6" rx="3" fill="#111"/><rect x="14" y="2" width="18" height="34" rx="9" fill="#2b2f36"/><rect x="14" y="2" width="18" height="34" rx="9" fill="none" stroke="#9aa3b0" stroke-width="1.5"/><g stroke="#6d7684" stroke-width="1"><path d="M14 10h18M14 16h18M14 22h18M14 28h18"/><path d="M23 2v34"/></g><rect x="14" y="36" width="18" height="6" rx="2" fill="#c81e24"/></svg>';
    return '<div class="pcScene"><div class="pcBoard">' + pat.map(function (x) { return '<i>' + x + '</i>'; }).join('') + '</div><div class="pcShade"></div>' +
      '<div class="pcTitle">' + label + '</div><div class="pcLive"><u></u>LIVE</div>' +
      '<div class="pcMgr"><div class="pcAv">' + av + '</div><div class="pcName"><strong>' + esc(m.name || 'Manager') + '</strong><span>' + esc(club ? club + ' manager' : 'Manager') + '</span></div></div>' +
      mic + '<div class="pcDesk"></div></div>';
  }
  function decorate() {
    var md = document.getElementById('modal'); if (!md) return;
    var h = md.querySelector('header h3'); if (!h) return;
    var t = (h.textContent || '').trim();
    var body = md.querySelector('.body'); if (!body) return;
    if (!/press conference/i.test(t)) return;
    if (body.querySelector('.pcScene')) return;
    var pre = /pre-match/i.test(t);
    body.insertAdjacentHTML('afterbegin', build(pre ? 'Pre-match press' : 'Post-match press'));
  }
  function start() {
    var md = document.getElementById('modal'); if (!md) return setTimeout(start, 400);
    new MutationObserver(decorate).observe(md, { childList: true, subtree: false });
    decorate();
  }
  start();
})();
