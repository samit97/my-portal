import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages build: VITE_EDITION=pages VITE_BASE=/my-portal/ npm run build
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const pages = env.VITE_EDITION === 'pages';
  return {
    base: pages ? env.VITE_BASE || '/' : '/',
    plugins: [react(), {
      name: 'pages-csp',
      transformIndexHtml(html: string) {
        if (!pages) return html;
        // No server to send headers, so the security policy goes in the page itself.
        const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; form-action 'none'";
        return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />\n    <meta name="referrer" content="no-referrer" />`);
      },
    }],
    server: { port: 5173, proxy: { '/api': 'http://localhost:3000' }, fs: { allow: ['..'] } },
    build: { outDir: 'dist', sourcemap: false },
  };
});
