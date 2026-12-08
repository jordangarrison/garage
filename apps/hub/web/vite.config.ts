import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// @effect-diagnostics-next-line processEnv:off -- Vite config reads the dev proxy override at startup.
const plannerDevUrl = process.env.PLANNER_DEV_URL ?? 'http://127.0.0.1:5174'

export default defineConfig({
  plugins: [tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        // Service workers at the site root can control every Hub route.
        assetFileNames: ({ names }) =>
          names.includes('sw.js') ? '[name]-[hash][extname]' : 'assets/[name]-[hash][extname]',
      },
    },
  },
  optimizeDeps: {
    rolldownOptions: {
      output: {
        strictExecutionOrder: true,
      },
    },
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/rpc': { target: 'http://127.0.0.1:3000', ws: true },
      '^/planner(?:/|\\?|$)': { target: plannerDevUrl, ws: true },
    },
  },
})
