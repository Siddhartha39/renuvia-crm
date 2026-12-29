import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'validate-firebase-config',
      apply: 'build',
      config(_, { mode }) {
        const env = loadEnv(mode, process.cwd(), 'VITE_FIREBASE_');
        const missing = ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID']
          .map(key => 'VITE_FIREBASE_' + key).filter(key => !env[key]);
        if (missing.length) throw new Error('Missing CRM configuration: ' + missing.join(', '));
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    host: true,
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'firebase-vendor': ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/analytics'],
          'chart-vendor': ['recharts'],
        },
      },
    },
  },
});
