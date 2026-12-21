import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function fontStylesheetPlugin(rawUrl: string | undefined): Plugin {
  let fontUrl = '';
  let preconnectOrigin = '';
  const trimmed = rawUrl?.trim() ?? '';
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' && parsed.hostname) {
        fontUrl = parsed.toString();
        preconnectOrigin = parsed.origin;
      }
    } catch {
      // Ignore malformed optional font URLs and fall back to system fonts.
    }
  }

  return {
    name: 'optional-font-stylesheet',
    transformIndexHtml(): HtmlTagDescriptor[] {
      if (!fontUrl) return [];
      return [
        {
          tag: 'link',
          attrs: {
            rel: 'preconnect',
            href: preconnectOrigin,
            crossorigin: '',
          },
          injectTo: 'head',
        },
        {
          tag: 'link',
          attrs: {
            rel: 'stylesheet',
            href: fontUrl,
          },
          injectTo: 'head',
        },
      ];
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [react(), fontStylesheetPlugin(env.VITE_FONT_CSS_URL)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  };
});
