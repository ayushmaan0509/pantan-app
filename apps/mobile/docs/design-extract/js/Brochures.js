SCREENS["Brochures"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { f: 'All' }; }
  renderVals() {
    const f = this.state.f, keys = ["All", "Switches", "MCBs", "Wires", "Fans", "Sockets"], groups = [ ["Switches"], ["MCBs"], ["Wires"], ["Fans"], ["Sockets"] ];
    const out = {};
    keys.forEach((k, n) => {
      out['c' + n] = { pressed: f === k ? 'true' : 'false', pick: () => this.setState({ f: k }),
        style: f === k ? 'flex-shrink: 0; height: 44px; padding: 0 16px; border-radius: 999px; font-size: 15px; font-weight: 700; border: none; background: #1C1B1A; color: #ffffff; cursor: pointer' : 'flex-shrink: 0; height: 44px; padding: 0 16px; border-radius: 999px; font-size: 15px; font-weight: 700; border: 1px solid #D6D0C9; background: #ffffff; color: #1C1B1A; cursor: pointer' };
    });
    groups.forEach((g, n) => { out['s' + n] = f === 'All' || g.indexOf(f) >= 0; });
    return out;
  }
}
return Component; })() };
