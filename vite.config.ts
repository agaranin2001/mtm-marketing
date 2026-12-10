import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { TanStackRouterVite } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'
import { VOICE_FILL_PATH, voiceFillMiddleware } from './server/voice-fill.js'

// Serves the athlete form's voice-fill endpoint in dev, as server.js does in
// production. OPENAI_API_KEY (and optional OPENAI_MODEL) can come from .env.local.
function voiceFillDev(): Plugin {
  return {
    name: 'athlete-form-voice-fill',
    configureServer(server) {
      server.middlewares.use(VOICE_FILL_PATH, (req, res) => void voiceFillMiddleware(req, res))
    },
  }
}

export default defineConfig(({ mode }) => {
  // Server-only settings: copied into process.env for the dev endpoint, never
  // exposed to the browser bundle (no VITE_ prefix).
  const env = loadEnv(mode, process.cwd(), '')
  for (const name of ['OPENAI_API_KEY', 'OPENAI_MODEL', 'OPENAI_TRANSCRIBE_MODEL']) {
    if (env[name] && !process.env[name])
      process.env[name] = env[name]
  }

  return {
    plugins: [
      voiceFillDev(),
      TanStackRouterVite({ target: 'react', autoCodeSplitting: true }),
      react(),
      tailwindcss(),
    ],
    resolve: {
      alias: { '@': path.resolve(__dirname, 'src') },
    },
    server: {
      host: '0.0.0.0',
      // VitePress docs run separately (`npm run dev:hub`, base /docs/) during dev.
      proxy: {
        '/docs': { target: 'http://localhost:5174', changeOrigin: true, ws: true },
      },
    },
  }
})
