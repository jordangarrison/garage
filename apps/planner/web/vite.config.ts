import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: { rolldownOptions: { output: { strictExecutionOrder: true } } },
  server: {
    allowedHosts: true,
    proxy: {
      '/api': 'http://127.0.0.1:3001',
      '/rpc': { target: 'http://127.0.0.1:3001', ws: true },
    },
  },
})
