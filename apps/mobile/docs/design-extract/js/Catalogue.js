SCREENS["Catalogue"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { q: '' }; }
  renderVals() {
    const K = {"Switches": "switch switches modular 1-way 2-way bell", "Sockets": "socket sockets plug usb 3-pin universal", "MCBs": "mcb mcbs breaker circuit rccb db", "Wires": "wire wires cable fr frls copper", "Fans": "fan fans ceiling bldc exhaust wall", "Accessories": "accessories plate regulator box indicator"};
    const q = this.state.q.trim().toLowerCase();
    const out = { q: this.state.q, hasQ: q.length > 0 };
    let n = 0;
    Object.keys(K).forEach((name, i) => {
      const ok = !q || name.toLowerCase().indexOf(q) >= 0 || K[name].split(' ').some((w) => w.indexOf(q) === 0);
      out['c' + i] = ok; if (ok) n += 1;
    });
    out.none = n === 0;
    out.noneText = 'No category matches "' + this.state.q.trim() + '"';
    out.countText = q ? (n + (n === 1 ? ' category' : ' categories')) : '';
    out.onQ = (e) => this.setState({ q: e.target.value });
    out.clear = () => { this.setState({ q: '' }); setTimeout(() => { const el = document.getElementById('cat-q'); if (el) el.focus(); }, 30); };
    return out;
  }
}
return Component; })() };
