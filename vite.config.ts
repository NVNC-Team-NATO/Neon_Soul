import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: './',
  plugins: [
    react(), tailwindcss(),
    {
      name: 'build-orbita',
      buildStart() {
        execFileSync(process.execPath, ['Orbita-02/build.cjs', '--app'], { windowsHide: true })
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:3001',
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three-vendor'
          if (id.includes('/node_modules/@react-three/')) return 'r3f-vendor'
        },
      },
    },
  },
})
