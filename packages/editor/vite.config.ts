/**
 * App do editor (Vite + React). `npm run dev -w @vnbobo/editor` abre em http://localhost:5175.
 *
 * O plugin `vnboboEditorServer` (só em `serve`/`preview`) expõe os projetos de `local/projects/`
 * e as fixtures do formato em `/__vnbobo/*` (somente leitura nesta fase; ver docs/EDITOR.md §8).
 * `base: './'` → o build estático funciona em subpasta (o editor "só navegador" da F7).
 *
 * `editorConfig(opts)` é a MESMA configuração com pastas trocáveis — o `e2e/support.ts` usa para
 * servir o BUILD de produção (`vite build` + `vite preview`, onde as metas de desempenho valem) e
 * uma CÓPIA dos projetos numa pasta temporária.
 */
import react from '@vitejs/plugin-react';
import { defineConfig, type UserConfig } from 'vite';
import { noticesPlugin } from '@vnbobo/assets/notices';
import { vnboboEditorServer, type ProjectServerOptions } from './dev/project-server.ts';

export interface EditorConfigOptions {
  /** Opções do servidor local de projetos (pastas das raízes, cache). */
  server?: ProjectServerOptions;
  /** Pasta do build (padrão `dist`). */
  outDir?: string;
  /**
   * W20: o build do SITE (GitHub Pages, `npm run build:site`) — `__VNBOBO_SITE__ = true` (`src/app/host.ts`), sem
   * mapas de fonte. O padrão (`false`) é o editor com o servidor do VNbobo: o código só do site sai pelo tree-shaking.
   */
  site?: boolean;
}

export function editorConfig(opts: EditorConfigOptions = {}): UserConfig {
  // W15 (AC1, achado de privacidade): `THIRD_PARTY.txt` no build — a licença de cada pacote de terceiros do bundle do
  // editor E dos Workers (React, Fluent UI, CodeMirror…); vai no pacote portátil (`app/web/`)
  const notices = noticesPlugin({
    fileName: 'THIRD_PARTY.txt',
    header: [
      'Licenças dos componentes de terceiros dentro do editor do VNbobo (esta pasta). O VNbobo é MIT (arquivo LICENSE).',
      'Gerado no build a partir dos pacotes que entraram no código do editor e dos Workers dele.',
    ],
  });
  return {
    base: './',
    // W20: o modo do editor fixado no build (`src/app/host.ts`)
    define: { __VNBOBO_SITE__: JSON.stringify(opts.site === true) },
    plugins: [react(), vnboboEditorServer(opts.server), notices.main],
    server: { port: 5175, host: 'localhost' },
    preview: { port: 5176, host: 'localhost' },
    build: {
      target: 'es2022',
      outDir: opts.outDir ?? 'dist',
      emptyOutDir: true,
      // W20: o site não publica mapas de fonte (caminhos locais, peso)
      sourcemap: opts.site !== true,
      chunkSizeWarningLimit: 4000,
    },
    // F7 (gancho G9 da I2, aplicado pela W13 onda 1): Workers no formato ES (todos os do editor são `{ type: 'module' }`)
    // — a correção pedida para o leitor de VBA (`cfb`, UMD) no Worker de importação de PRODUÇÃO; conferida por
    // `test/import-worker-bundle.test.ts` (o contorno `src/import/worker-env.ts` pode sair — pendência da I2)
    worker: { format: 'es', plugins: () => [notices.worker()] },
  };
}

export default defineConfig(editorConfig());
