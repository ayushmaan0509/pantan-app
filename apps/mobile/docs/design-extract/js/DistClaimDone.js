SCREENS["DistClaimDone"] = { props: {}, C: (function(){
class Component extends DCLogic {
  renderVals() {
    return {};
  }
}
return Component; })() };

(function () {
  const phone = document.getElementById('phone');
  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  function look(ctx, path) {
    path = path.trim();
    if (path === 'true') return true; if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    let v = ctx;
    for (const k of path.split('.')) { if (v == null) return undefined; v = v[k]; }
    return v;
  }
  function interp(str, ctx) { return str.replace(HOLE, (_, p) => { const v = look(ctx, p); return v == null ? '' : String(v); }); }
  function whole(str) { const m = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/.exec(str); return m ? m[1] : null; }

  function proc(node, ctx) {
    if (node.nodeType === 3) { if (node.nodeValue.indexOf('{{') >= 0) node.nodeValue = interp(node.nodeValue, ctx); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'sc-if') {
      const ok = !!look(ctx, whole(node.getAttribute('value')) || 'false');
      const frag = document.createDocumentFragment();
      if (ok) { Array.from(node.childNodes).forEach(c => frag.appendChild(c)); Array.from(frag.childNodes).forEach(c => proc(c, ctx)); }
      node.replaceWith(frag); return;
    }
    if (tag === 'sc-for') {
      const list = look(ctx, whole(node.getAttribute('list')) || '') || [];
      const as = node.getAttribute('as') || 'item';
      const frag = document.createDocumentFragment();
      list.forEach((item, i) => {
        const c2 = Object.assign(Object.create(ctx), { [as]: item, $index: i });
        Array.from(node.childNodes).forEach(ch => { const cl = ch.cloneNode(true); frag.appendChild(cl); proc(cl, c2); });
      });
      node.replaceWith(frag); return;
    }
    for (const a of Array.from(node.attributes)) {
      if (a.name.startsWith('hint-')) { node.removeAttribute(a.name); continue; }
      if (a.name.startsWith('on')) {
        const p = whole(a.value); node.removeAttribute(a.name);
        const fn = p ? look(ctx, p) : null;
        if (typeof fn === 'function') node.addEventListener(a.name.slice(2), (e) => fn(e));
        continue;
      }
      if (a.value.indexOf('{{') >= 0) node.setAttribute(a.name, interp(a.value, ctx));
    }
    Array.from(node.childNodes).forEach(c => proc(c, ctx));
  }

  let cur = null, inst = null, role = 'elec';
  const ELEC = new Set(['Main','SideMenu','Notifications','Scan','ManualCode','ScanResult','ClaimSubmitted','ScanError','Rewards','Redeem','RedeemScan','RedeemConfirm','RedeemWaiting','RedeemDone','RedeemCancelled','RedeemPaused','RedeemDisputed','History','Profile','HomeCampaign','SignupDone']);
  const MAP = {
    dealer: { Main: 'DealerHome', SideMenu: 'DealerSideMenu', Notifications: 'DealerNotifications', Scan: 'DealerScan', Rewards: 'DealerRewards', Profile: 'DealerProfile', History: 'DealerHistory' },
    dist: { Main: 'DistHome', SideMenu: 'DistSideMenu', Notifications: 'DistNotifications', Scan: 'DistQR', Rewards: 'DistRewards', Profile: 'DistProfile', History: 'DistHistory' }
  };
  const AUTH = new Set(['Splash','Welcome','Login','ForgotPassword']);
  function roleOf(n) { if (AUTH.has(n) || n.startsWith('Signup') || n.startsWith('OTP')) return 'elec'; if (n.startsWith('Dealer') || n === 'SignupReview') return 'dealer'; if (n.startsWith('Dist')) return 'dist'; if (ELEC.has(n)) return 'elec'; return null; }
  function rolify() {
    // shared screens (products, offers, help, menu pages…) follow whoever is logged in
    if (role === 'elec' || roleOf(cur) !== null) return;
    const m = MAP[role];
    phone.querySelectorAll('a[href]').forEach((a) => {
      const k = /^([A-Za-z0-9_-]+)\.dc\.html$/.exec(a.getAttribute('href'));
      if (k && m[k[1]]) a.setAttribute('href', m[k[1]] + '.dc.html');
    });
    if (role === 'dist') phone.querySelectorAll('a[aria-label="Scan product"]').forEach((a) => {
      a.setAttribute('aria-label', 'Show my QR code');
      const sp = a.querySelectorAll('span'); if (sp.length) sp[sp.length - 1].textContent = 'My QR';
    });
  }
  function render() {
    const tpl = document.getElementById('tpl-' + cur);
    const vals = inst.renderVals ? inst.renderVals() : {};
    const keep = Array.from(phone.querySelectorAll('main')).map(m => m.scrollTop);
    const frag = tpl.content.cloneNode(true);
    Array.from(frag.childNodes).forEach(c => proc(c, vals));
    const ae = document.activeElement; const fid = ae && phone.contains(ae) && ae.id ? ae.id : null; let pos = null; try { pos = ae.selectionStart; } catch (e) {}
    phone.replaceChildren(frag);
    if (fid) { const el = document.getElementById(fid); if (el) { el.focus(); try { if (pos != null) el.setSelectionRange(pos, pos); } catch (e) {} } }
    rolify();
    // links -> plain tappable elements, so the browser never shows a URL preview / status bubble
    phone.querySelectorAll('a[href]').forEach((a) => {
      a.dataset.go = a.getAttribute('href'); a.removeAttribute('href');
      if (!a.hasAttribute('role')) a.setAttribute('role', 'link');
      a.setAttribute('tabindex', '0'); a.style.cursor = 'pointer';
    });
    Array.from(phone.querySelectorAll('main')).forEach((m, i) => { if (keep[i]) m.scrollTop = keep[i]; });
  }
  function show(name) {
    if (!SCREENS[name]) name = 'Splash';
    if (inst && inst.componentWillUnmount) inst.componentWillUnmount();
    cur = name;
    const rr = roleOf(name); if (rr) role = rr;
    const S = SCREENS[name];
    inst = new S.C(Object.assign({}, S.props)); inst.__render = render;
    render();
    Array.from(phone.querySelectorAll('main')).forEach(m => m.scrollTop = 0);
    if (inst.componentDidMount) inst.componentDidMount();
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('cur', a.dataset.nav === name));
  }
  function go(a) {
    const h = a.dataset.go || '';
    const m = /^\/?([A-Za-z0-9_-]+)\.dc\.html$/.exec(h);
    if (m) location.hash = m[1];
  }
  phone.addEventListener('click', (e) => {
    const a = e.target.closest('[data-go]');
    if (a) { e.preventDefault(); go(a); }
  });
  phone.addEventListener('keydown', (e) => {
    const a = e.target.closest('[data-go]');
    if (a && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(a); }
  });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  function fit() {
    const small = window.innerWidth <= 760;
    const s = small ? Math.min(window.innerWidth / 390, window.innerHeight / 844) : Math.min((window.innerWidth - 330) / 390, (window.innerHeight - 48) / 844, 1);
    phone.style.transform = 'scale(' + s + ')';
    phone.parentNode.style.paddingLeft = small ? '0' : '270px';
  }
  window.addEventListener('resize', fit); fit();
  show((location.hash || '#Splash').slice(1));
})();
