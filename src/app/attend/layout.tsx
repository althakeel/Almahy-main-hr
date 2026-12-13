import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Almahy Attendance',
  description: 'Check in and out from phone or browser',
  manifest: '/manifest-attend.webmanifest',
  icons: {
    icon: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/icon-192.png',
  },
  appleWebApp: {
    capable: true,
    title: 'Almahy Attendance',
    statusBarStyle: 'default',
  },
};

export const viewport: Viewport = {
  themeColor: '#e65747',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function AttendLayout({ children }: { children: React.ReactNode }) {
  return children;
}
