SCREENS["DealerNotifications"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { read: false }; }
  renderVals() {
    const read = this.state.read;
    return { unread: !read, allRead: read, markLabel: read ? 'All read' : 'Mark all read', markRead: () => this.setState({ read: true }) };
  }
}
return Component; })() };
