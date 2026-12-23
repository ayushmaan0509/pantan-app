/**
 * FAQs, About, Privacy, Terms, Social and Support content (build spec §9.6 #66–70, §13).
 * Text is verbatim from the HTML Help / About / Privacy / Terms / SocialMedia screens. A config
 * constant that is non-null replaces the sample text and clears `isSample`.
 */
import {
  ABOUT_COMPANY_TEXT,
  LEGAL_LAST_UPDATED,
  PRIVACY_TEXT,
  SOCIAL_LINKS,
  SUPPORT_HOURS,
  SUPPORT_PHONE,
  TERMS_TEXT,
} from '@/config/app';

import type { ContentBlock, ContentKey, Faq } from '../../types';
import type { ContentDoc } from '../db';

const FAQS: [string, string][] = [
  [
    'How do I earn points?',
    'Buy an eligible Pantan product and scan the QR code on it. Points are added to your account instantly.',
  ],
  [
    'Do I need anyone to approve my points?',
    'No. Points are added as soon as the scan is accepted. There is no dealer or distributor approval.',
  ],
  [
    'Why was my scan not accepted?',
    'Common reasons: the QR code was already used, or the product is not part of the rewards program.',
  ],
  ['When can I redeem my points?', 'When you have at least 100 points. 1 point = ₹1.'],
  [
    'How do I get my reward money?',
    'Tap Redeem, choose the amount and scan the QR code at the dealer counter. The points move to the dealer instantly and the dealer gives you cash.',
  ],
  [
    'What if the dealer has no cash?',
    'Your points stay on hold until you tap I Got the Cash. No cash? Tap Cancel and the points come back within 24 hours. Dealers can also pause redemptions, so you know before you scan.',
  ],
  [
    'Am I linked to one dealer?',
    'No. You can buy from and redeem at any dealer who is part of Pantan Rewards.',
  ],
  [
    'How do I reset my password?',
    'On the Login screen, tap Forgot password? and we will email you a reset link.',
  ],
  [
    'The QR code will not scan',
    'Clean the label, turn on the flashlight, or tap Enter Code Manually on the scan screen.',
  ],
];

export const buildFaqs = (): Faq[] => FAQS.map(([q, a], i) => ({ id: `faq-${i + 1}`, q, a }));

const PRIVACY_SECTIONS = [
  {
    heading: 'What we collect',
    body: 'Your name, mobile number, email, location, and the products you scan and redeem.',
  },
  {
    heading: 'How we use it',
    body: 'To add points to your account, process your reward requests and tell you about new offers.',
  },
  {
    heading: 'Who we share it with',
    body: 'The dealer or distributor you redeem with, only to process that redemption. We do not sell your data.',
  },
  {
    heading: 'Your choices',
    body: 'You can update your details in Edit Profile, change the app language, or contact support to close your account.',
  },
];

const TERMS_SECTIONS = [
  {
    heading: 'Who can join',
    body: 'Electricians, dealers and distributors who register with a verified mobile number.',
  },
  {
    heading: 'Earning points',
    body: 'Scan the QR code on an eligible Pantan product. Each code can be used only once. Points are added instantly.',
  },
  {
    heading: 'Redeeming points',
    body: 'You can redeem once you have 100 points. 1 point = ₹1. Scan the QR at any dealer counter. The dealer pays you in cash and the points move to the dealer.',
  },
  {
    heading: 'Cancelling a redemption',
    body: 'If you cancel, your points come back after 24 hours. If the dealer reports that cash was given, the points stay on hold until Pantan checks. Cancelling after taking cash is fraud and can get your account blocked.',
  },
  {
    heading: 'Fair use',
    body: 'Fake or repeated scans may lead to points being removed or the account being suspended.',
  },
  {
    heading: 'Changes',
    body: 'Pantan may update these terms or reward rates. We will notify you in the app.',
  },
];

function blocks(): Record<ContentKey, ContentBlock> {
  return {
    about: {
      key: 'about',
      title: 'About Us',
      isSample: ABOUT_COMPANY_TEXT === null,
      sections: [
        {
          heading: 'About Pantan',
          body:
            ABOUT_COMPANY_TEXT ??
            "[COMPANY DESCRIPTION — add Pantan's approved About text here.]",
        },
        {
          heading: 'About this app',
          body: 'Pantan Rewards thanks electricians for choosing Pantan products. Scan the QR code on eligible products, earn points instantly and redeem them for cash at any dealer.',
        },
      ],
    },
    privacy: {
      key: 'privacy',
      title: 'Privacy Policy',
      lastUpdated: LEGAL_LAST_UPDATED,
      isSample: PRIVACY_TEXT === null,
      sections: PRIVACY_TEXT === null ? PRIVACY_SECTIONS : [{ body: PRIVACY_TEXT }],
    },
    terms: {
      key: 'terms',
      title: 'Terms & Conditions',
      lastUpdated: LEGAL_LAST_UPDATED,
      isSample: TERMS_TEXT === null,
      sections: TERMS_TEXT === null ? TERMS_SECTIONS : [{ body: TERMS_TEXT }],
    },
    social: {
      key: 'social',
      title: 'Social Media',
      // SOCIAL_LINKS are placeholders until the client supplies official accounts (§13).
      isSample: true,
      sections: [
        { body: 'Follow Pantan for new products, offers and tips for electricians.' },
        { heading: 'YouTube', body: 'Product demos and how-to videos', url: SOCIAL_LINKS.youtube },
        { heading: 'Facebook', body: 'Offers, events and news', url: SOCIAL_LINKS.facebook },
        { heading: 'Instagram', body: 'New launches and site photos', url: SOCIAL_LINKS.instagram },
        {
          heading: 'WhatsApp Channel',
          body: 'Instant alerts for new schemes',
          url: SOCIAL_LINKS.whatsapp,
        },
      ],
    },
    support: {
      key: 'support',
      title: 'Help & Support',
      isSample: /X{3}/.test(SUPPORT_PHONE),
      // ADR-0019: what the Help screen reads. The admin edits it on the server.
      support: { phone: SUPPORT_PHONE, hours: `Mon–Sat, ${SUPPORT_HOURS}`, email: null, whatsapp: null },
      sections: [
        { heading: 'Call Support', body: `${SUPPORT_PHONE} · Toll free`, url: `tel:${SUPPORT_PHONE}` },
        { heading: 'Support hours', body: `Support hours: Mon–Sat, ${SUPPORT_HOURS}` },
      ],
    },
  };
}

export const buildContent = (): ContentDoc => ({ faqs: buildFaqs(), blocks: blocks() });
