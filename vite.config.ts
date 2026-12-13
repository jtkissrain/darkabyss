import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig, PluginOption } from 'vite';

export default defineConfig(async ({ command }) => {
  const plugins: PluginOption[] = [];

  // Conditionally load the local-only Workshop persistence plugin when src/editor/ exists.
  // Uses pathToFileURL on a plain .mjs module so cloning from GitHub without src/editor/ never fails!
  if (command === 'serve') {
    const editorPluginPath = path.resolve(__dirname, 'src', 'editor', 'vite-editor-plugin.mjs');
    if (fs.existsSync(editorPluginPath)) {
      const mod = await import(/* @vite-ignore */ pathToFileURL(editorPluginPath).href);
      if (typeof mod.abyssWorkshopPlugin === 'function') {
        plugins.push(mod.abyssWorkshopPlugin());
      }
    }
  }

  return {
    base: './',
    plugins,
    server: {
      port: 5173,
      strictPort: false,
    },
  };
});
