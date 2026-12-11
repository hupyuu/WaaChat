import type { NextConfig } from 'next';

/**
 * 子路径部署：设 `NEXT_PUBLIC_BASE_PATH=/kf` 即挂在 https://<域名>/kf/ 下。
 * 留空则按根路径部署（独立域名 / 独立端口场景）。
 */
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  images: { unoptimized: true },
  ...(basePath ? { basePath } : {}),
  async headers() {
    // ⚠️ 这里的 source 不写 basePath —— Next 会自动加前缀。
    return [
      {
        source: '/chat/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'ALLOWALL' },
          { key: 'Content-Security-Policy', value: "frame-ancestors *" },
        ],
      },
      {
        source: '/widget.js',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'public, max-age=300' },
        ],
      },
    ];
  },
};

export default nextConfig;
