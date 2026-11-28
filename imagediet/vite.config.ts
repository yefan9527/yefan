import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Production-only Content-Security-Policy. It forbids any network connection
 * to another origin, so the "nothing is uploaded" promise is enforced by the
 * browser, not just by our code. (Dev mode needs inline scripts for HMR.)
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "img-src 'self' blob: data:",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function csp(): Plugin {
  return {
    name: 'imagediet-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

// `base: './'` makes every asset URL relative, so the same build works at
// https://yefan9527.github.io/yefan/imagediet/ or any other sub-path.
export default defineConfig({
  base: './',
  plugins: [react(), csp()],
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    // Codecs load their own .wasm; pre-bundling would break their asset URLs.
    exclude: ['@jsquash/jpeg', '@jsquash/webp', '@jsquash/oxipng'],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
