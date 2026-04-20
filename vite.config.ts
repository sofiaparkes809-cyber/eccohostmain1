
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  
  const proxyConfig = {
    '/deepseek': {
      target: 'https://api.deepseek.com',
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/deepseek/, ''),
      secure: false,
    },
    '/api': {
      target: 'http://localhost:3001',
      changeOrigin: true,
      secure: false,
    },
    '/wp-relay': {
      target: 'http://localhost:3001',
      changeOrigin: true,
      secure: false,
    },
    '/track': {
      target: 'http://localhost:3001',
      changeOrigin: true,
      secure: false,
    },
    '/unsubscribe': {
      target: 'http://localhost:3001',
      changeOrigin: true,
      secure: false,
    },
  };

  return {
    plugins: [react()],
    define: {
      'process.env.API_KEY': JSON.stringify(env.API_KEY),
      'import.meta.env.VITE_ADMIN_SECRET': JSON.stringify(process.env.VITE_ADMIN_SECRET || ''),
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'index.html'),
          widget: resolve(__dirname, 'embed.html')
        },
        output: {
          // Force manual chunks to undefined to help merge, though React might still split.
          // We keep names simple. User MUST upload ALL files in dist/assets/
          entryFileNames: 'assets/[name].js',
          chunkFileNames: 'assets/[name].js',
          assetFileNames: 'assets/[name].[ext]'
        }
      }
    },
    server: {
      proxy: proxyConfig,
      host: '0.0.0.0',
      port: 5000,
      allowedHosts: true,
      watch: {
        ignored: ['**/.local/**', '**/node_modules/**'],
      },
    },
    preview: {
      proxy: proxyConfig,
      host: '0.0.0.0',
      port: 5000,
      allowedHosts: true,
    },
  }
})
