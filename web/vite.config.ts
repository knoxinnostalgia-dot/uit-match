import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  ...(mode === 'uitpreview' ? {
    publicDir: false,
    resolve: { alias: { './heartSource': '/src/entrance/previewHeart.ts' } },
    build: { outDir: 'dist-preview', copyPublicDir: false },
  } : {}),
  plugins: [react()],
  optimizeDeps: {
    include: [
      'three',
      '@react-three/fiber',
      'three/examples/jsm/loaders/GLTFLoader.js',
    ],
  },
  server: {
    // Bind IPv4 explicitly: on Windows "localhost" can resolve to ::1 only,
    // which some tools and older browsers fail to reach.
    host: '127.0.0.1',
    port: 5173,
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem,key,db,sqlite,db-wal,db-shm}', '**/.git/**', '**/server/**'],
    },
    headers: {
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
    },
    watch: {
      ignored: ['**/public/entrance/hand3d/**', '**/*.fbx'],
    },
    proxy: {
      '/api': 'http://127.0.0.1:4000',
      '/uploads': 'http://127.0.0.1:4000',
    },
  },
}));
