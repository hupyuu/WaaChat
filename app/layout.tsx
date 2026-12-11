import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'WaaChat · 开源多租户实时客服中心',
  description: 'Open-source multi-tenant LiveChat & omnichannel IM support hub',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
