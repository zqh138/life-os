import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // 本机 Node 服务：Agent 工具循环 + SQLite 主库
      '/api': {
        target: process.env.LIFE_OS_API_TARGET || 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
      // 生肖闪卡静态页也由本机 Node 服务托管，同源 iframe 嵌入
      '/cards': {
        target: process.env.LIFE_OS_API_TARGET || 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
})
