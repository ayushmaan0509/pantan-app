SCREENS["DealerSideMenu"] = { props: {"autoplay": false}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { i: 0 }; }
  componentDidMount() {
    if (this.props.autoplay ?? true) this.timer = setInterval(() => this.setState({ i: (this.state.i + 1) % 3 }), 4500);
  }
  componentWillUnmount() { clearInterval(this.timer); }
  renderVals() {
    const i = this.state.i;
    const dots = [0, 1, 2].map((n) => ({
      label: 'Show banner ' + (n + 1),
      pick: () => this.setState({ i: n }),
      dot: n === i
        ? 'display: block; width: 22px; height: 8px; border-radius: 99px; background: #C8102E'
        : 'display: block; width: 8px; height: 8px; border-radius: 99px; background: #CFC8C0'
    }));
    return { b0: i === 0, b1: i === 1, b2: i === 2, dots };
  }
}
return Component; })() };
