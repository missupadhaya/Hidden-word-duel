import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Hidden Word Duel',
  description: 'Real-time multiplayer word guessing game',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
