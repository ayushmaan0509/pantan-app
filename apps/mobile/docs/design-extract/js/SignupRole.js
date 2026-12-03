SCREENS["SignupRole"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { role: 'electrician' }; }
  renderVals() {
    const next = { electrician: 'SignupDetails.dc.html', dealer: 'SignupDetailsDealer.dc.html', distributor: 'SignupDetailsDistributor.dc.html' };
    return {
      next: next[this.state.role],
      pick_electrician: () => this.setState({ role: 'electrician' }),
      pick_dealer: () => this.setState({ role: 'dealer' }),
      pick_distributor: () => this.setState({ role: 'distributor' })
    };
  }
}
return Component; })() };
