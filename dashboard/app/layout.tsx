import type { Metadata } from 'next';
import { Inter_Tight, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const sans = Inter_Tight({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--f-sans' });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--f-mono' });

export const metadata: Metadata = {
  title: 'Vigil · Physical AI, proven safe on QNX',
  description: 'Vigil attacks a robot arm’s safety loop with its own AI on QNX 8.0 and records what really happened. '
    + 'SIMULATION: the arm and the AI are simulated and drive no hardware.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${sans.variable} ${mono.variable}`}><body>
    <a className="skip" href="#main">Skip to content</a>{children}</body></html>;
}
