// Vigil website. A static export (out/) with the real reports baked in, so judges can open it
// with nothing installed (GitHub Pages: set NEXT_PUBLIC_BASE_PATH=/<repo> when building).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = process.env.NEXT_PUBLIC_BASE_PATH || '';

/** @type {import('next').NextConfig} */
export default {
  output: 'export',
  trailingSlash: true,
  basePath: base,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  // The contract page checks contracts with the CLI's own parser (runner/lib/contract.mjs).
  experimental: { externalDir: true },
  webpack(config, { webpack, isServer }) {
    if (!isServer) {
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^node:path$/, (r) => {
        r.request = path.join(here, 'lib', 'path-shim.js');
      }));
    }
    return config;
  },
};
