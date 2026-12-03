SCREENS["DealerQR"] = { props: {"taking": true}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { on: props.taking ?? true }; }
  renderVals() {
    const on = this.state.on;
    return {
      on, off: !on, onStr: on ? 'true' : 'false',
      stLabel: on ? 'Customers can scan and redeem now' : 'Paused. Scans will be turned away',
      toggle: () => this.setState({ on: !this.state.on }),
      track: 'flex-shrink: 0; width: 56px; height: 32px; border-radius: 999px; border: none; padding: 3px; cursor: pointer; display: flex; transition: background .2s; background: ' + (on ? '#15803D' : '#CFC8C0') + '; justify-content: ' + (on ? 'flex-end' : 'flex-start'),
      qrStyle: 'display: flex; padding: 12px; border-radius: 20px; border: 1.5px solid #E8E4DF; transition: opacity .2s; opacity: ' + (on ? '1' : '.25')
    };
  }
}
return Component; })() };
