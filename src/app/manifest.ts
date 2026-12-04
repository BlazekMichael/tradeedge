import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'TradeEdge',
    short_name: 'TradeEdge',
    description: 'Fantasy football trade finder for your Sleeper leagues.',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#1d2b53',
    theme_color: '#1d2b53',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
