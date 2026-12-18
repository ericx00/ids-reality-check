import type { Metadata, Viewport } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { DATASETS_URL, REPO_URL, SITE_NAME } from '@/lib/site'
import { Nav } from './nav'
import './globals.css'

export const metadata: Metadata = {
  title: { default: `${SITE_NAME}: a 99% intrusion detector on a network it has never seen`, template: `%s | ${SITE_NAME}` },
  description:
    'Network intrusion detectors trained on public datasets often report 99% accuracy. This project repeats that result, then tests it honestly: repeated flows removed, IP addresses removed, and a second network the model never saw.',
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#faf8f5' },
    { media: '(prefers-color-scheme: dark)', color: '#1a1714' },
  ],
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading headers makes every page render per request, which the CSP nonce requires.
  await headers()
  return (
    <html lang="en-KE">
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        <header className="site-header">
          <div className="wrap">
            <Link className="brand" href="/">
              <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
                <rect width="32" height="32" rx="4" fill="var(--accent)" />
                {/* Shield outline */}
                <path
                  d="M16 6 24 9v6.5c0 5-3.4 8.7-8 10.5-4.6-1.8-8-5.5-8-10.5V9z"
                  fill="none"
                  stroke="var(--accent-text)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                {/* Crack running through the shield */}
                <path
                  d="M16 8 14.5 13 17 15 14 19 16.5 24"
                  fill="none"
                  stroke="var(--accent-text)"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.9"
                />
              </svg>
              {SITE_NAME}
            </Link>
            <Nav />
          </div>
        </header>
        <main id="main" className="wrap" tabIndex={-1}>
          {children}
        </main>
        <footer className="site-footer">
          <div className="wrap">
            <div>
              <p>
                <strong>Data:</strong> the{' '}
                <a href={DATASETS_URL} rel="noopener noreferrer">
                  NetFlow v2 datasets
                </a>{' '}
                from the University of Queensland (Sarhan, Layeghy and Portmann), used for research and education
                with citation. See <Link href="/method">How it works</Link> for sources.
              </p>
              <p>Built by Erick Muteti. Code MIT licensed.</p>
            </div>
            <ul className="footer-links" aria-label="Project links">
              <li>
                <a href={REPO_URL} rel="noopener noreferrer">
                  Source code
                </a>
              </li>
              <li>
                <Link href="/method">How it works</Link>
              </li>
              <li>
                <a href={`${REPO_URL}/actions`} rel="noopener noreferrer">
                  Training and test runs
                </a>
              </li>
            </ul>
          </div>
        </footer>
      </body>
    </html>
  )
}
