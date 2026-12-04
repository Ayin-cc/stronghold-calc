import { cpSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import sirv from 'sirv'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { projectRoot, resolveEngine } from './scripts/engine-paths.mjs'

const { engineAliases, engineRoot } = resolveEngine()

function gameAssets(): Plugin {
  const source = join(engineRoot, 'public/assets')
  return {
    name: 'stronghold-game-assets',
    configureServer(server) {
      if (existsSync(source)) server.middlewares.use('/assets', sirv(source, { dev: true }))
    },
    writeBundle({ dir }) {
      if (dir && existsSync(source)) {
        cpSync(source, resolve(dir, 'assets'), { recursive: true })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwind(), gameAssets()],
  resolve: { alias: engineAliases },
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    fs: { allow: [projectRoot, engineRoot] },
  },
  worker: { format: 'es' },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
