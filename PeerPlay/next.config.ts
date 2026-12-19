import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: '/',
        destination: '/collaboration_explorer',
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/collaboration_explorer',
        destination: '/collaboration_explorer.html',
      },
      {
        source: '/explorer',
        destination: '/collaboration_explorer.html',
      },
      {
        source: '/bi',
        destination: '/fluvia_radar_bi.html',
      },
      {
        source: '/validation',
        destination: '/b2b_validation_suite.html',
      },
      {
        source: '/validation-dashboard',
        destination: '/validation_dashboard.html',
      },
    ];
  },
  experimental: {
    serverActions: {
      allowedOrigins: [
        '*.trycloudflare.com',
        'trycloudflare.com',
        'loca.lt',
        '*.loca.lt',
        'localhost:3000',
        'localhost:3001',
        '192.168.0.112:3000',
        '192.168.0.237:3000',
        '192.168.0.237:3001',
      ],
    },
  },
};

export default nextConfig;
