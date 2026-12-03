SCREENS["Login"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { r: 0 }; }
  renderVals() {
    const r = this.state.r;
    const next = ['Main.dc.html', 'DealerHome.dc.html', 'DistHome.dc.html'];
    const uid = ['nabil', 'abc.electricals', 'pqr.distributors'];
    const out = { next: next[r], uid: uid[r] };
    [0, 1, 2].forEach((n) => { out['r' + n] = { pressed: n === r ? 'true' : 'false', pick: () => this.setState({ r: n }), style: n === r ? 'height: 40px; border-radius: 10px; border: none; background: #ffffff; color: #C8102E; font-size: 14px; font-weight: 800; box-shadow: 0 1px 3px rgba(0,0,0,.12); cursor: pointer' : 'height: 40px; border-radius: 10px; border: none; background: transparent; color: #5E5A55; font-size: 14px; font-weight: 700; cursor: pointer' }; });
    return out;
  }
}
return Component; })() };
