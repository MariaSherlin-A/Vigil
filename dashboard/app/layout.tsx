import type { Metadata } from 'next';
import { Inter_Tight, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const sans = Inter_Tight({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--f-sans' });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--f-mono' });
const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3217'),
  title: 'Vigil · Find where your robot breaks, before it does',
  description: 'Write down what your QNX system must never do. Vigil attacks it until it finds where that breaks, '
    + 'with evidence in QNX\'s own formats. SIMULATION: the systems tested here drive no hardware.',
  icons: { icon: `${base}/favicon.svg` },
  openGraph: { title: 'Vigil · Find where your robot breaks, before it does', images: [`${base}/share.png`] },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${sans.variable} ${mono.variable}`}><body>
    <a className="skip" href="#main">Skip to content</a>{children}</body></html>;
}
