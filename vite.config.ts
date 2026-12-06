import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5178,
    // a API roda em server/ (npm run dev sobe os dois)
    proxy: { '/api': 'http://localhost:8787' },
  },
});
