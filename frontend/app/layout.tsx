import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/manrope/index.css';
import './globals.css';
import './experience.css';

export const metadata: Metadata = {
  icons:{icon:'/cyclone.svg'},
  title: 'CYCLONE-X — Tropical Cyclone Intelligence',
  description:
    'Observe the Earth. Understand the atmosphere. Anticipate the storm. An interactive 3D Earth and AI-assisted tropical cyclone analysis laboratory.',
};

export const viewport: Viewport = {
  themeColor: '#030712',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-ink-950 font-sans text-slate-100 antialiased">{children}</body>
    </html>
  );
}
