import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import './hq.css';
import './marketing.css';

export const metadata: Metadata = {
  title: 'AgentHQ — Mission control for the AI workforce',
  description:
    'Connect specialized AI agents, coordinate their work, monitor execution, and understand their impact. AgentHQ is the management layer for an AI workforce.',
  openGraph: {
    title: 'AgentHQ',
    description: 'Mission control for the AI workforce.',
    type: 'website',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
