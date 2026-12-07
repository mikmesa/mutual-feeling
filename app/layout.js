import { AntdRegistry } from '@ant-design/nextjs-registry';
import { ConfigProvider } from 'antd';
import Link from 'next/link';
import ReadyMarker from '../components/ReadyMarker';
import { Cinzel, Cormorant_Garamond, Inter } from 'next/font/google';
import './globals.css';

// Cinzel: Roman capitals for the wordmark (regal). Cormorant Garamond: headings. Inter: everything else.
const cinzel = Cinzel({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-regal' });
const cormorant = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
});
const inter = Inter({ subsets: ['latin'], variable: '--font-ui' });

export const metadata = {
  title: { default: 'Mutual Feeling', template: '%s' },
  description:
    'A weekly plain-language report on five mutual funds: returns against the benchmark and similar funds, and whether a move was the market or the fund.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0b1a2e',
};

const theme = {
  token: {
    colorPrimary: '#0b1a2e',
    colorLink: '#111111',
    colorLinkHover: '#8a6a1f',
    colorText: '#14202f',
    colorTextSecondary: '#4d4d48',
    colorTextTertiary: '#4d4d48',
    colorTextDescription: '#4d4d48',
    colorTextPlaceholder: '#6b6b64',
    colorTextHeading: '#0b1a2e',
    colorBgLayout: '#f6f4ee',
    colorBorder: '#c9c3b4',
    colorBorderSecondary: '#e4dfd3',
    colorError: '#8c2f2f',
    colorWarning: '#a8781a',
    colorInfo: '#0b1a2e',
    borderRadius: 6,
    borderRadiusSM: 4,
    borderRadiusLG: 8,
    boxShadow: 'none',
    boxShadowSecondary: 'none',
    fontFamily: "var(--font-ui), 'Helvetica Neue', Arial, system-ui, sans-serif",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en-IN" className={`${cinzel.variable} ${cormorant.variable} ${inter.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        <AntdRegistry>
          <ConfigProvider theme={theme}>{children}</ConfigProvider>
        </AntdRegistry>
        <footer className="site-footer">
          <div className="footer-rule" aria-hidden="true" />
          <p data-testid="footer-disclaimer">
            This is a plain-language summary of public data, not investment advice.
          </p>
          <p className="small">
            Anyone with the link can make changes.{' '}
            <Link href="/edits" data-testid="footer-edits">
              See the edit log
            </Link>
            .
          </p>
        </footer>
        <ReadyMarker />
      </body>
    </html>
  );
}
