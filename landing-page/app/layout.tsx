import type { Metadata, Viewport } from 'next';
import { DM_Sans, Manrope } from 'next/font/google';

import './globals.css';

const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans', display: 'swap' });
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap' });

const title = 'CoachFolio — Coaching, without the chaos';
const description =
  'Workout and diet plans, daily check-ins, progress and fees in one app for online fitness coaches, with a second app that shows clients what to do today.';

const siteUrl = 'https://coachfolio.in';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title,
  description,
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/favicon.png', type: 'image/png', sizes: '48x48' },
    ],
  },
  openGraph: {
    title,
    description,
    type: 'website',
    url: siteUrl,
    siteName: 'CoachFolio',
    images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'CoachFolio' }],
  },
  twitter: { card: 'summary_large_image', title, description, images: ['/og-image.png'] },
};

export const viewport: Viewport = {
  themeColor: '#183B32',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${dmSans.variable} ${manrope.variable}`}>
      <body>{children}</body>
    </html>
  );
}
