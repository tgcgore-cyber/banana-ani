import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// URL padrão do manifesto de atualizações (latest.json). Definir
// BANANAANI_UPDATE_URL ao gerar o build embute o endereço no processo principal;
// em tempo de execução, a variável de ambiente continua tendo prioridade.
const buildUpdateUrl = (process.env.BANANAANI_UPDATE_URL ?? '').trim();
// AppId gravado pelo instalador no marcador bananaani-install.json; permite gerar
// builds de QA com AppId alternativo sem alterar a detecção de cópia instalada.
const buildInstallerAppId = (process.env.BANANAANI_INSTALLER_APP_ID ?? '').trim() || 'com.bananaani.pc';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    define: {
      __BANANAANI_BUILD_UPDATE_URL__: JSON.stringify(buildUpdateUrl),
      __BANANAANI_BUILD_INSTALLER_APP_ID__: JSON.stringify(buildInstallerAppId),
    },
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
      },
    },
    build: {
      outDir: 'out/main',
      rollupOptions: {
        input: { index: resolve('src/main/index.ts') },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
      },
    },
    build: {
      outDir: 'out/preload',
      rollupOptions: {
        input: { index: resolve('src/preload/index.ts') },
      },
    },
  },
  renderer: {
    root: 'src/renderer',
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared'),
      },
    },
    plugins: [react()],
    build: {
      outDir: 'out/renderer',
      rollupOptions: {
        input: { index: resolve('src/renderer/index.html') },
      },
    },
  },
});
