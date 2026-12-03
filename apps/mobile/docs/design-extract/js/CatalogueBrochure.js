SCREENS["CatalogueBrochure"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { open: false, q: '', cur: 0 }; }
  jump() { setTimeout(() => { const el = document.querySelector('[data-hit="cur"]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 30); }
  renderVals() {
    const D = {"title": "Product Catalogue", "feats": ["Switches, sockets, MCBs, wires, fans", "Codes, ratings and pack sizes", "All 6 categories in one PDF"], "rows": [{"a": "Modular Switch 1-Way", "b": "6 A", "c": "PAN-MS06"}, {"a": "Modular Switch 1-Way", "b": "16 A", "c": "PAN-MS16"}, {"a": "3-Pin Socket", "b": "6 A", "c": "PAN-SK06"}, {"a": "3-Pin Socket", "b": "16 A", "c": "PAN-SK16"}, {"a": "MCB SP · C Curve", "b": "16 A", "c": "PAN-MC16"}, {"a": "MCB SP · C Curve", "b": "32 A", "c": "PAN-MC32"}, {"a": "FR Wire", "b": "1.0 sq mm", "c": "PAN-FR10"}, {"a": "FR Wire", "b": "1.5 sq mm", "c": "PAN-FR15"}, {"a": "Ceiling Fan", "b": "1200 mm", "c": "PAN-CF12"}, {"a": "BLDC Ceiling Fan", "b": "1200 mm", "c": "PAN-BF12"}, {"a": "Cover Plate", "b": "4 Module", "c": "PAN-CP04"}, {"a": "Fan Regulator", "b": "Step type", "c": "PAN-FR02"}]};
    const q = this.state.q.trim().toLowerCase();
    let n = 0;
    const cur = this.state.cur;
    const seg = (text) => {
      if (!q) return [{ t: text, st: '', h: 'no' }];
      const out = []; const low = text.toLowerCase(); let i = 0;
      while (true) {
        const j = low.indexOf(q, i);
        if (j < 0) { if (i < text.length) out.push({ t: text.slice(i), st: '', h: 'no' }); break; }
        if (j > i) out.push({ t: text.slice(i, j), st: '', h: 'no' });
        const isCur = n === cur;
        out.push({ t: text.slice(j, j + q.length), h: isCur ? 'cur' : 'yes',
          st: isCur ? 'background: #F59E0B; color: #1C1B1A; border-radius: 3px; box-shadow: 0 0 0 2px #F59E0B' : 'background: #FDE68A; border-radius: 3px' });
        n += 1; i = j + q.length;
      }
      return out;
    };
    const title = seg(D.title);
    const feats = D.feats.map((f) => ({ segs: seg(f) }));
    const rows = D.rows.map((r) => ({ a: seg(r.a), b: seg(r.b), c: seg(r.c) }));
    const total = n;
    const go = (d) => { if (!total) return; this.setState({ cur: (this.state.cur + d + total) % total }); this.jump(); };
    return {
      open: this.state.open, closed: !this.state.open, q: this.state.q, title, feats, rows,
      count: !q ? '' : (total ? (Math.min(cur, total - 1) + 1) + ' of ' + total : 'No results'),
      countStyle: 'flex-shrink: 0; font-size: 13px; font-weight: 700; white-space: nowrap; color: ' + (q && !total ? '#FCA5A5' : '#CFC8C0'),
      openSearch: () => { this.setState({ open: true }); setTimeout(() => { const el = document.getElementById('pdf-q'); if (el) el.focus(); }, 30); },
      closeSearch: () => this.setState({ open: false, q: '', cur: 0 }),
      onQ: (e) => { this.setState({ q: e.target.value, cur: 0 }); this.jump(); },
      onKey: (e) => { if (e.key === 'Enter') go(e.shiftKey ? -1 : 1); },
      next: () => go(1), prev: () => go(-1)
    };
  }
}
return Component; })() };
