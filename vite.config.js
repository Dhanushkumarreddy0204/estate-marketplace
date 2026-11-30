import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { marketplaceDev } from './server/vite-marketplace.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), marketplaceDev()],
})
