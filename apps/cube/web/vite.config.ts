import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: { rolldownOptions: { output: { strictExecutionOrder: true } } },
  server: {
    port: 5175,
    allowedHosts: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true },
    },
  },
})
