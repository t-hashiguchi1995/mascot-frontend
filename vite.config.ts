import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Capacitor (Android WebView) loads the app from a file:// URL.
  // Use a relative base so built asset URLs resolve correctly.
  base: './',
})
