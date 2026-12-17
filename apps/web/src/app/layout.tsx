import type { Metadata } from 'next';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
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
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
