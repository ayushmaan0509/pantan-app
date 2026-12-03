SCREENS["DistHistory"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { f: 'all' }; }
  renderVals() {
    const chips = {
      credited: ['#E4F4E9', '#166534', 'Credited'],
      paid: ['#E4F4E9', '#166534', 'Paid'],
      requested: ['#FFF4DF', '#8A5A0E', 'Requested'],
      pending: ['#FFF4DF', '#8A5A0E', 'Pending'],
      rejected: ['#FBE9E9', '#9B1C1C', 'Rejected'],
      cancelled: ['#F0EDE9', '#5E5A55', 'Cancelled']
    };
    const all = [
      { m: 'September 2026', pts: '−8,500 Points', type: 'redeem', title: 'Claim to Pantan', sub: 'CL-0937 · Under review', date: '24 Sep', st: 'pending' },
      { m: 'September 2026', pts: '+2,000 Points', type: 'earn', title: 'From ABC Electricals', sub: 'Gave ₹2,000 cash', date: '24 Sep', st: 'credited' },
      { m: 'September 2026', pts: '+1,500 Points', type: 'earn', title: 'From Sen Lighting', sub: 'Gave ₹1,500 cash', date: '23 Sep', st: 'credited' },
      { m: 'September 2026', pts: '+2,500 Points', type: 'earn', title: 'From Kumar Electric House', sub: 'Gave ₹2,500 cash', date: '22 Sep', st: 'credited' },
      { m: 'September 2026', pts: '−10,000 Points', type: 'redeem', title: 'Claim to Pantan', sub: 'CL-0912 · Paid to bank', date: '10 Sep', st: 'paid' }
    ];
    const f = this.state.f;
    const list = all.filter((x) => f === 'all' || x.type === f);
    let last = '';
    const items = list.map((x) => {
      const c = chips[x.st];
      const showMonth = x.m !== last; last = x.m;
      return Object.assign({}, x, {
        showMonth,
        earn: x.type === 'earn',
        redeemed: x.type === 'redeem',
        chipStyle: 'display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border-radius: 999px; font-size: 13px; font-weight: 700; white-space: nowrap; background: ' + c[0] + '; color: ' + c[1],
        chipLabel: c[2],
        ptsStyle: 'font-size: 18px; font-weight: 800; white-space: nowrap; color: ' + (x.st === 'rejected' || x.st === 'cancelled' ? '#8A847D; text-decoration: line-through' : (x.type === 'earn' ? '#15803D' : '#1C1B1A'))
      });
    });
    const tab = (k, label) => ({
      label, pressed: f === k ? 'true' : 'false',
      pick: () => this.setState({ f: k }),
      style: f === k
        ? 'height: 44px; padding: 0 18px; border-radius: 999px; border: none; background: #1C1B1A; color: #ffffff; font-size: 15px; font-weight: 700; cursor: pointer'
        : 'height: 44px; padding: 0 18px; border-radius: 999px; border: 1px solid #D6D0C9; background: #ffffff; color: #1C1B1A; font-size: 15px; font-weight: 700; cursor: pointer'
    });
    return { items, tabs: [tab('all', 'All'), tab('earn', 'Earned'), tab('redeem', 'Redeemed')] };
  }
}
return Component; })() };
