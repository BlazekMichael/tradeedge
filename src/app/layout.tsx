import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource/press-start-2p/400.css';
import '@fontsource/vt323/400.css';
import './globals.css';
import FieldBackground from '@/components/FieldBackground';
import PrefsProvider from '@/components/PrefsProvider';

export const metadata: Metadata = {
  title: 'TradeEdge',
  description: 'Find buy-low and sell-high fantasy football trade targets from your Sleeper leagues.',
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'TradeEdge', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = { themeColor: '#1d2b53' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <PrefsProvider>
          <FieldBackground />
          {children}
        </PrefsProvider>
      </body>
    </html>
  );
}
