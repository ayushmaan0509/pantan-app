SCREENS["Offers"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { f: 'all' }; }
  renderVals() {
    const f = this.state.f;
    const on = 'flex-shrink: 0; height: 38px; padding: 0 16px; border-radius: 999px; border: none; background: #C8102E; color: #ffffff; font-family: inherit; font-size: 14px; font-weight: 800; cursor: pointer; white-space: nowrap';
    const off = 'flex-shrink: 0; height: 38px; padding: 0 16px; border-radius: 999px; border: 1px solid #E2DCD5; background: #ffffff; color: #1C1B1A; font-family: inherit; font-size: 14px; font-weight: 700; cursor: pointer; white-space: nowrap';
    const chip = (k, label) => ({ label, pressed: f === k ? 'true' : 'false', style: f === k ? on : off, pick: () => this.setState({ f: k }) });
    return {
      chips: [chip('all', 'All'), chip('offers', 'Offers'), chip('products', 'New Products'), chip('updates', 'Updates')],
      showHero: f === 'all' || f === 'offers', showOffers: f === 'all' || f === 'offers',
      showProducts: f === 'all' || f === 'products', showUpdates: f === 'all' || f === 'updates',
      goOffers: () => this.setState({ f: 'offers' }), goProducts: () => this.setState({ f: 'products' })
    };
  }
}
return Component; })() };
