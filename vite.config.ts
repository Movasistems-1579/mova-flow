import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Base relativa: funciona local, no preview e no GitHub Pages em subcaminho
// (https://movasistems-1579.github.io/mova-flow/) sem quebrar assets.
// React em arquivo próprio e editor de fotos sob demanda: publicação menor
// por arquivo e abertura inicial mais leve no celular.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    rollupOptions: {
      output: {
        manualChunks: { react: ['react', 'react-dom'] },
      },
    },
  },
})
