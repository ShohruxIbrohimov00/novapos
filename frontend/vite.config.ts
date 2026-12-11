import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/**
 * index.html oxiriga build'dagi HAMMA fayllar ro'yxati (izoh ichida) yoziladi. Service Worker shu
 * ro'yxatdan hamma bo'laklarni oldindan keshlaydi — alohida yuklanadigan sahifalar ham internetsiz ochiladi.
 */
function precacheList(): Plugin {
  return {
    name: 'nova-precache-list',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const files = Object.keys(ctx.bundle ?? {}).filter((f) => f.startsWith('assets/')).sort();
        return html.replace('</body>', `<!-- precache: ${files.map((f) => '/static/app/' + f).join(' ')} -->\n</body>`);
      },
    },
  };
}

// Build natijasi FastAPI'ning statik papkasiga yoziladi va repoga qo'shiladi —
// serverda Node.js shart emas. Ilova /app/... manzilida, fayllar /static/app/ dan.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/static/app/' : '/',
  plugins: [react(), precacheList()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: '../webapp/static/app',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2020',
  },
  server: {
    port: 5173,
    // Ishlab chiqishda API va eski statik fayllar FastAPI (8000) dan olinadi
    proxy: {
      '/api': 'http://localhost:8000',
      '/static': 'http://localhost:8000',
      '/ws': { target: 'ws://localhost:8000', ws: true },
    },
  },
}));
