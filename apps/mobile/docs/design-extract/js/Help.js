SCREENS["Help"] = { props: {}, C: (function(){
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { open: 0 }; }
  renderVals() {
    const faqs = [
      ['How do I earn points?', 'Buy an eligible Pantan product and scan the QR code on it. Points are added to your account instantly.'],
      ['Do I need anyone to approve my points?', 'No. Points are added as soon as the scan is accepted. There is no dealer or distributor approval.'],
      ['Why was my scan not accepted?', 'Common reasons: the QR code was already used, or the product is not part of the rewards program.'],
      ['When can I redeem my points?', 'When you have at least 100 points. 1 point = ₹1.'],
      ['How do I get my reward money?', 'Tap Redeem, choose the amount and scan the QR code at the dealer counter. The points move to the dealer instantly and the dealer gives you cash.'],
      ['What if the dealer has no cash?', 'Your points stay on hold until you tap I Got the Cash. No cash? Tap Cancel and the points come back within 24 hours. Dealers can also pause redemptions, so you know before you scan.'],
      ['Am I linked to one dealer?', 'No. You can buy from and redeem at any dealer who is part of Pantan Rewards.'],
      ['How do I reset my password?', 'On the Login screen, tap Forgot password? and we will email you a reset link.'],
      ['The QR code will not scan', 'Clean the label, turn on the flashlight, or tap Enter Code Manually on the scan screen.']
    ];
    const open = this.state.open;
    return {
      faqs: faqs.map((f, n) => ({
        q: f[0], a: f[1], isOpen: n === open, expanded: n === open ? 'true' : 'false',
        toggle: () => this.setState({ open: open === n ? -1 : n }),
        chev: n === open ? 'display: flex; transform: rotate(180deg)' : 'display: flex'
      }))
    };
  }
}
return Component; })() };
