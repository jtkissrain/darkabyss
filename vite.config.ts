import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, PluginOption } from 'vite';

export default defineConfig(async ({ command }) => {
  const plugins: PluginOption[] = [];

  // Conditionally load the local-only Workshop persistence plugin when src/editor/ exists.
  // Dynamic path avoids static bundler resolution so cloning from GitHub without src/editor/ works cleanly!
  if (command === 'serve') {
    const editorDir = 'editor';
    const editorPluginPath = path.resolve(__dirname, 'src', editorDir, 'vite-editor-plugin.ts');
    if (fs.existsSync(editorPluginPath)) {
      const dynamicImportPath = `./src/${editorDir}/vite-editor-plugin`;
      const mod = await import(/* @vite-ignore */ dynamicImportPath);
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
