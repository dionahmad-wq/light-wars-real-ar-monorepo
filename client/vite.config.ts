import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    // Tunnel-Domains für den Handy-Test
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app', '.ngrok.io'],
    // Socket.IO läuft durch denselben Tunnel: ein einziger HTTPS-Link genügt.
    proxy: { '/socket.io': { target: 'http://localhost:3001', ws: true } },
  },
  // TensorFlow.js ist groß, wird aber erst beim Betreten eines Raums nachgeladen.
  build: { chunkSizeWarningLimit: 2_200 },
});
