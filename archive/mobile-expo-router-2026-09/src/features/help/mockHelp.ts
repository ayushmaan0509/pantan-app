/**
 * MOCK help content — static copy from xyz-rewards-prototype.html #Help (XYZ -> Pantan) until
 * it is managed content.
 */

// PLACEHOLDERS shipped unfilled in the prototype — the client must supply real values before
// release (spec/ui/screens.yaml Help knownIssue).
export const SUPPORT_PHONE = '1800-XXX-XXXX';
export const SUPPORT_HOURS = '[SUPPORT HOURS]';

export type Faq = { id: string; question: string; answer: string };

export const mockFaqs: Faq[] = [
  {
    id: 'earn',
    question: 'How do I earn points?',
    answer:
      'Buy an eligible Pantan product, scan the QR code on it and submit the claim. Points are added after your dealer approves.',
  },
  {
    id: 'pending',
    question: 'Why is my claim pending?',
    answer:
      'Your dealer checks every claim before approving it. You will get a notification as soon as it is approved.',
  },
  {
    id: 'rejected',
    question: 'Why was my claim rejected?',
    answer:
      'Common reasons: the QR code was already used, the product is not eligible, or it was not bought from your dealer.',
  },
  {
    id: 'redeem',
    question: 'When can I redeem my points?',
    answer: 'When you have at least 500 points. 1 point = ₹1.',
  },
  {
    id: 'money',
    question: 'How do I get my reward money?',
    answer: 'After you request a redemption, your dealer pays you the reward amount.',
  },
  {
    id: 'scan',
    question: 'The QR code will not scan',
    answer: 'Clean the label, turn on the flashlight, or tap Enter Code Manually on the scan screen.',
  },
];
