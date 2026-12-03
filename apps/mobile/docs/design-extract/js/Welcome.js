SCREENS["Welcome"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { i: 0 }; }
  componentDidMount() { this.t = setInterval(() => this.setState({ i: (this.state.i + 1) % 3 }), 3500); }
  componentWillUnmount() { clearInterval(this.t); }
  renderVals() {
    const i = this.state.i;
    return {
      s0: i === 0, s1: i === 1, s2: i === 2,
      dots: [0, 1, 2].map((n) => ({ label: 'Show slide ' + (n + 1), pick: () => this.setState({ i: n }),
        dot: n === i ? 'display: block; width: 22px; height: 6px; border-radius: 99px; background: #ffffff' : 'display: block; width: 6px; height: 6px; border-radius: 99px; background: rgba(255,255,255,.45)' }))
    };
  }
}
return Component; })() };
