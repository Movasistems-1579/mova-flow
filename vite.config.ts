import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Base relativa: funciona local, no preview e no GitHub Pages em subcaminho
// (https://movasistems-1579.github.io/mova-flow/) sem quebrar assets.
export default defineConfig({ plugins: [react()], base: './' })
