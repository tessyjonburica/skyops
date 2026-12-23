import type { Metadata } from 'next';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/spline-sans-mono';
import { Suspense } from 'react';
import { preconnect } from 'react-dom';
import { TourPanel } from '@/components/tour/tour-panel';
import { API_URL } from '@/lib/api';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'SkyOps · Airline operations platform',
    template: '%s · SkyOps',
  },
  description:
    'A working mini airline platform: reservations, crew legality, a live operations control centre and automatic disruption recovery.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  // Every page talks to the API, so open the connection while the page itself is loading.
  preconnect(new URL(API_URL).origin, { crossOrigin: 'anonymous' });
  return (
    <html lang="en" className="h-full">
      <body className="flex min-h-full flex-col">
        {children}
        <Suspense>
          <TourPanel />
        </Suspense>
      </body>
    </html>
  );
}
