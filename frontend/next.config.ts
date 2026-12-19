import { existsSync } from 'node:fs'
import type { NextConfig } from 'next';

// The public service serves the exported pages and /api/py under one HTTPS origin.
const exporting = process.env.CYCLONEX_EXPORT === '1'
const nextConfig: NextConfig = exporting ? {
  output:'export',
  trailingSlash:true,
} : {
  async rewrites() {
    const backend = process.env.BACKEND_URL || 'http://127.0.0.1:8000'
    return [{ source:'/api/py/:path*', destination:backend+'/:path*' }]
  },
}
nextConfig.env = { NEXT_PUBLIC_EXTRA_SAMPLES: !exporting && existsSync('public/samples/ir_nrl_talas_20220924.png') && existsSync('public/samples/ir_himawari_wp_20261110.png') ? '1':'0' }
export default nextConfig
