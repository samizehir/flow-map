import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Relative base so the built bundle works from a domain root or a
  // subdirectory without any absolute or host-qualified URLs.
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        // Split the three large, independently-cacheable dependencies out of
        // the app bundle. Supabase in particular is only needed once a backend
        // is configured, and app changes should not invalidate Leaflet's chunk.
        manualChunks: {
          react: ['react', 'react-dom'],
          leaflet: ['leaflet', 'react-leaflet'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
})
