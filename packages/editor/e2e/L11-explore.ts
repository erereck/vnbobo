/**
 * L11 — servidor de EXPLORAÇÃO (desenvolvimento dos roteiros): sobe o editor (servidor de desenvolvimento ou
 * `--build`) com o projeto sintético do amigo (`makeFriendProject`) numa pasta temporária e fica no ar até ser
 * encerrado. Não é um critério: serve para achar os rótulos visíveis antes de escrever o roteiro.
 *
 * Uso: `node packages/editor/e2e/L11-explore.ts [--build]` — imprime o endereço.
 */
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeFriendProject } from './L11-lib.ts';
import { startEditor } from './support.ts';

const root = mkdtempSync(join(tmpdir(), 'vnbobo-l11-explore-'));
const projects = join(root, 'local', 'projects');
mkdirSync(projects, { recursive: true });
makeFriendProject(projects, 'l11jogo');
makeFriendProject(projects, 'l11base');
const editor = await startEditor({ build: process.argv.includes('--build'), server: { roots: { local: projects } } });
console.log(`EDITOR ${editor.base}?project=local/l11jogo (${editor.mode}) — pasta ${root}`);
setInterval(() => undefined, 60_000);
