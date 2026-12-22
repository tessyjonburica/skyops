import type { Metadata } from 'next';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/spline-sans-mono';
import { Suspense } from 'react';
import { TourPanel } from '@/components/tour/tour-panel';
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
