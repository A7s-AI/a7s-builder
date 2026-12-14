import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

// Pages use the content-addressed script in public/. Keep the Vite client entry
// for the two-environment build, and omit only that entry's redundant chunk.
const client = fileURLToPath(new URL('./client.js', import.meta.url))
const omitDuplicate = {
  name: 'builder:omit-duplicate-client',
  apply: 'build',
  generateBundle(_, files) {
    for (const [name,file] of Object.entries(files)) {
      if (file.type === 'chunk' && file.isEntry && file.facadeModuleId === client) delete files[name]
    }
  },
}

export default defineConfig({
  plugins: [cloudflare({ viteEnvironment: { name: 'ssr' } }), omitDuplicate],
  build: { rolldownOptions: { input: client } },
})
