import { guidance } from './guidance.ts'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [guidance(), react(), tailwindcss()],
  build: {
    rolldownOptions: {
      input: { app: 'index.html', 'theme': 'theme.css' },
      output: {
        assetFileNames: asset => asset.names.includes('theme.css')
          ? 'theme.css'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
  resolve: {
    alias: [
      ...(mode === 'e2e' ? [{ find: './App.tsx', replacement: path.resolve(import.meta.dirname, 'src/test/E2EApp.tsx') }] : []),
      { find: '@', replacement: path.resolve(import.meta.dirname, './src') },
    ],
  },
  // Same routing as proxy/nginx.conf for `npm run dev` without Compose: the backend serves these paths
  // itself, so they are forwarded without a rewrite. /health is only proxied here, for local checks.
  // /auth/callback is bypassed and served by index.html so the SPA handles the OIDC PKCE redirect.
  server: {
    proxy: {
      '/docs/': 'http://localhost',
      '/api': process.env.VITE_API_PROXY_TARGET ?? 'http://localhost',
      '/health': process.env.VITE_API_PROXY_TARGET ?? 'http://localhost',
      // Authentik derives the issuer from Host when issuing tokens and validating logout.
      // Keep login and callback on the browser origin.
      '^/auth/application/o/(?:token|[^/]+/end-session)/(?:[?]|$)': {
        target: process.env.VITE_AUTH_PROXY_TARGET ?? process.env.VITE_API_PROXY_TARGET ?? 'http://localhost',
        changeOrigin: true,
      },
      '/auth': {
        target: process.env.VITE_AUTH_PROXY_TARGET ?? process.env.VITE_API_PROXY_TARGET ?? 'http://localhost',
        bypass(req) {
          if (req.url === '/auth/callback' || req.url?.startsWith('/auth/callback?')) {
            return '/index.html'
          }
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    exclude: [...configDefaults.exclude, 'e2e/**'],
    reporters: process.env.CI ? ['default', 'github-actions'] : ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/main.tsx',
        'src/test/**',
        'src/**/*.test.{ts,tsx}',
        'src/**/*.d.ts',
      ],
      thresholds: {
        lines: 70,
        functions: 70,
        branches: 70,
        statements: 70,
      },
    },
  },
}))
