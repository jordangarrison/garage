import * as Str from 'effect/String'
import { defineConfig } from 'vite'

import { plannerBasePath } from './src/base-path.js'

// @effect-diagnostics-next-line processEnv:off -- Vite config reads the build-time base path at startup.
const base = plannerBasePath(process.env.PLANNER_BASE_PATH ?? '/planner/')
const stripBase = Str.slice(base.length - 1)
const baseWithoutTrailingSlash = base === '/' ? '' : Str.slice(0, -1)(base)
const plannerServer = { target: 'http://127.0.0.1:3001', ws: true, rewrite: stripBase }

const redirectSlashlessBase = () => ({
  name: 'redirect-slashless-base',
  configureServer(server: {
    middlewares: {
      use: (
        fn: (
          req: { url?: string },
          res: { statusCode: number; setHeader: (k: string, v: string) => void; end: () => void },
          next: () => void
        ) => void
      ) => void
    }
  }) {
    if (baseWithoutTrailingSlash === '') {
      return
    }
    server.middlewares.use((req, res, next) => {
      const url = req.url ?? ''
      if (url === baseWithoutTrailingSlash || Str.startsWith(`${baseWithoutTrailingSlash}?`)(url)) {
        const query = Str.slice(baseWithoutTrailingSlash.length)(url)
        res.statusCode = 302
        res.setHeader('Location', `${base}${query}`)
        res.end()
        return
      }
      next()
    })
  },
})

export default defineConfig({
  base,
  plugins: [redirectSlashlessBase()],
  optimizeDeps: { rolldownOptions: { output: { strictExecutionOrder: true } } },
  server: {
    port: 5174,
    allowedHosts: true,
    proxy: {
      [`${base}api`]: plannerServer,
      [`${base}rpc`]: plannerServer,
    },
  },
})
