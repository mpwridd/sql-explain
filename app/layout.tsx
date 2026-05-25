import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'SQL Explain — Query Plan Analyzer',
  description: 'Visual SQL query plan analyzer with terminal aesthetics. Parse, visualize, and optimize your SQL queries.',
  keywords: ['SQL', 'EXPLAIN', 'query plan', 'database', 'optimizer', 'PostgreSQL', 'MySQL'],
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-mono bg-terminal-bg text-terminal-green min-h-screen antialiased">
        <div className="scanline-overlay" />
        {children}
      </body>
    </html>
  )
}
