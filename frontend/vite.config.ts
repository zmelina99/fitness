import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Built into dist/ and published as a claude.ai artifact (decision 007).
// Real data lives in the artifact's database, never in this bundle.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { port: 5173 },
})
