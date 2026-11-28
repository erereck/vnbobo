/**
 * Servidor do editor num PROCESSO PRÓPRIO para o cenário `e2e/E02-save-recover.ts` (parte A): o
 * BUILD DE PRODUÇÃO (`--dist`) + o servidor de projetos (`dev/project-server.ts`) — como o lançador
 * (`launcher/server.ts`) e o `npm run dev` rodam de verdade, cada um no seu processo.
 *
 * Por quê: no `startEditor({ build: true })` o `vite preview` roda DENTRO do processo do Playwright
 * (e do pipeline de imagens); com a máquina disputada, o mesmo trabalho de validar a seção de 4,4 MB
 * que leva ~50 ms num processo próprio levou 600–800 ms ali (medido no cenário) — a medida do Salvar
 * virava a medida da disputa. Uso: `node e2e/E02-server.ts --dist <pasta> --options <JSON de
 * ProjectServerOptions>`; imprime `VNBOBO_READY <url>` e roda até o processo pai encerrá-lo.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createProjectMiddleware, type ProjectServerOptions } from '../dev/project-server.ts';
import { staticHandler } from '../launcher/server.ts';

const args = process.argv.slice(2);
const arg = (name: string): string => {
  const i = args.indexOf(name);
  const v = i >= 0 ? args[i + 1] : undefined;
  if (!v) throw new Error(`falta ${name}`);
  return v;
};
const options = JSON.parse(arg('--options')) as ProjectServerOptions;
const middleware = createProjectMiddleware({ ...options, noRouteFiles: true, log: (m) => console.error(m) });
const serveStatic = staticHandler(arg('--dist'));
const server = createServer((req, res) => middleware(req, res, () => serveStatic(req, res)));
server.listen(0, '127.0.0.1', () => {
  console.log(`VNBOBO_READY http://localhost:${(server.address() as AddressInfo).port}/`);
});
const stop = (): void => {
  server.closeAllConnections();
  server.close(() => process.exit(0));
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.stdin.on('end', stop);
process.stdin.resume();
