import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Staff & Visa Desk · Al Mahy Legal Service',
  description: 'HR staff register, visas, leave and attendance',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/icon-192.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#fff8f0',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" style={{ colorScheme: 'light only' }}>
      <head>
        <meta name="color-scheme" content="light only" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Syne:wght@500;600;700;800&family=Figtree:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){function setManifest(){var href='/manifest.webmanifest';if(location.pathname.indexOf('/attend')===0)href='/manifest-attend.webmanifest';else if(location.hash==='#portal')href='/manifest-portal.webmanifest';var links=document.querySelectorAll('link[rel="manifest"]');if(!links.length){var l=document.createElement('link');l.rel='manifest';l.href=href;document.head.appendChild(l);}else{for(var i=0;i<links.length;i++)links[i].href=href;}}setManifest();window.addEventListener('hashchange',setManifest);window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__almahyInstall=e;});if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js');})();`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
