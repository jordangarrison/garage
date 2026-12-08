import * as Str from 'effect/String'
import { defineConfig } from 'vite'

import { plannerBasePath } from './src/base-path.js'

// @effect-diagnostics-next-line processEnv:off -- Vite config reads the build-time base path at startup.
const base = plannerBasePath(process.env.PLANNER_BASE_PATH ?? '/planner/')
const stripBase = Str.slice(base.length - 1)
const plannerServer = { target: 'http://127.0.0.1:3001', ws: true, rewrite: stripBase }

export default defineConfig({
  base,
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
