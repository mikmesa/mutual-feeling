import { AntdRegistry } from '@ant-design/nextjs-registry';
import { ConfigProvider } from 'antd';
import ReadyMarker from '../components/ReadyMarker';
import './globals.css';

export const metadata = {
  title: { default: 'Mutual Feeling', template: '%s' },
  description:
    'A weekly plain-language report on five mutual funds: returns against the benchmark and similar funds, and whether a move was the market or the fund.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#f7f6f2',
};

const theme = {
  token: {
    colorPrimary: '#2f5d62',
    colorLink: '#111111',
    colorLinkHover: '#2f5d62',
    colorText: '#111111',
    colorTextSecondary: '#4d4d48',
    colorTextTertiary: '#4d4d48',
    colorTextDescription: '#4d4d48',
    colorTextPlaceholder: '#6b6b64',
    colorTextHeading: '#111111',
    colorBgLayout: '#f7f6f2',
    colorBorder: '#8a8a82',
    colorBorderSecondary: '#cfcfc8',
    colorError: '#a8503a',
    colorWarning: '#d4a84b',
    colorInfo: '#2f5d62',
    borderRadius: 2,
    borderRadiusSM: 2,
    borderRadiusLG: 2,
    boxShadow: 'none',
    boxShadowSecondary: 'none',
    fontFamily: "'Helvetica Neue', Helvetica, Arial, system-ui, -apple-system, sans-serif",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en-IN">
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        <AntdRegistry>
          <ConfigProvider theme={theme}>{children}</ConfigProvider>
        </AntdRegistry>
        <footer className="site-footer">
          <div className="dot-strip" aria-hidden="true" />
          <p data-testid="footer-disclaimer">
            This is a plain-language summary of public data, not investment advice.
          </p>
        </footer>
        <ReadyMarker />
      </body>
    </html>
  );
}
