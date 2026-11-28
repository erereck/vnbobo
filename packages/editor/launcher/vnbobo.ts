/**
 * Lançador NO REPOSITÓRIO (Erick): `node packages/editor/launcher/vnbobo.ts [--rebuild] [--no-open]
 * [--port 5177] [--projects <pasta>] [--cache <pasta>] [--abrir <id> [--medir] [--json]]` — constrói o editor de
 * PRODUÇÃO quando não há build, quando o build é mais velho que o código (W7) ou com `--rebuild`, sobe o servidor do
 * lançador com `local/projects` (sem as fixtures de teste) e abre o Edge em modo aplicativo. O "Jogar no Celular" usa
 * o player EM DIA (o mesmo do `vnbobo build`: `resolvePlayerDist`, W7). Para desenvolver o editor, continua valendo
 * `npm run dev -w @vnbobo/editor`.
 *
 * F8.02 (PE13): com `--cache <pasta>` (a pasta de cache do usuário — de quem abre um projeto de FORA do repositório),
 * o build velho NÃO é refeito no repositório: o editor é montado em `<cache>/editor` (e o player do celular em
 * `<cache>/player`), e o `dist` do repositório é só lido. `--abrir <id> --medir` imprime o relatório de abertura e
 * sai (`main.ts`); nesse modo o player do celular não é montado (a medida não o usa). Com `--dist`, nada é montado.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { editorSources, isBuildStale, newestMtime } from './freshness.ts';
import { runLauncher, splitOpenArgs } from './main.ts';

const EDITOR_DIR = resolve(import.meta.dirname, '..');
const REPO_ROOT = resolve(EDITOR_DIR, '..', '..');
const DIST = join(EDITOR_DIR, 'dist');

const argv = process.argv.slice(2);
const rebuild = argv.includes('--rebuild');
const rest = argv.filter((a) => a !== '--rebuild');
/** Valor de uma opção `--x <valor>` (a validação completa é do `parseLauncherArgs`). */
const valueOf = (name: string): string | undefined => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
};
const userCache = valueOf('--cache');
const measuring = splitOpenArgs(rest).request?.measure === true;

async function buildEditor(outDir: string): Promise<void> {
  console.log(`Construindo o editor (produção) em ${outDir}…`);
  const t0 = performance.now();
  const { build } = await import('vite');
  const { editorConfig } = await import('../vite.config.ts');
  await build({ ...editorConfig({ outDir }), configFile: false, root: EDITOR_DIR, logLevel: 'warn' });
  console.log(`Editor construído em ${Math.round(performance.now() - t0)} ms.`);
}

/** O build a servir: o do repositório em dia; senão o do cache do usuário (com `--cache`) ou o repositório refeito. */
async function editorDist(): Promise<string> {
  const sources = editorSources(REPO_ROOT);
  if (!rebuild && !isBuildStale(join(DIST, 'index.html'), sources)) return DIST;
  if (!userCache) {
    await buildEditor(DIST);
    return DIST;
  }
  const cached = join(resolve(userCache), 'editor');
  if (rebuild || isBuildStale(join(cached, 'index.html'), sources)) await buildEditor(cached);
  else if (!measuring) console.log(`Usando o editor montado no cache: ${cached}`);
  return cached;
}
const dist = valueOf('--dist') ?? (await editorDist());
if (!existsSync(join(dist, 'index.html'))) throw new Error(`Build do editor não encontrado em ${dist}`);

/** O código do SERVIDOR do lançador (o editor em si entra pelo `index.html` do build). */
function serverSources(): string[] {
  const packages = join(REPO_ROOT, 'packages');
  return [
    join(EDITOR_DIR, 'dev'),
    join(EDITOR_DIR, 'launcher'),
    ...readdirSync(packages, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => join(packages, e.name, 'src')),
  ];
}

/** Player em dia para o celular (o Publicar do repositório já escolhe o dele pela CLI); sem player = o padrão. */
async function freshPlayerDist(): Promise<string | undefined> {
  try {
    const { vnboboPaths, resolvePlayerDist } = await import('@vnbobo/cli/site');
    // F8.02 (PE13): com `--cache`, o bundle do player (quando o `dist` dele está velho) vai para o cache do usuário
    const paths = { ...vnboboPaths(REPO_ROOT), ...(userCache ? { cache: resolve(userCache) } : {}) };
    const player = await resolvePlayerDist(paths, (m) => console.log(m.trim()));
    if (player.note) console.log(`Aviso: ${player.note}`);
    return player.dir;
  } catch (e) {
    console.log(`Aviso: sem o jogo (player) montado — o "Jogar no Celular" não abre (${(e as Error).message}).`);
    return undefined;
  }
}
const playerDist = measuring ? undefined : await freshPlayerDist();

const running = await runLauncher(
  {
    dist,
    projectsDir: join(REPO_ROOT, 'local', 'projects'),
    // sem "Exemplos": as fixtures do formato são material de TESTE ("Projeto mínimo (fixture)") — a
    // tela inicial do Erick mostra só os projetos dele (`--examples <pasta>` liga uma pasta de exemplos)
    repoRoot: REPO_ROOT,
    ...(playerDist ? { playerDist } : {}),
    routeFiles: true,
    // W18 (VER-03): o build do repositório é reconstruído NA MESMA pasta com o VNbobo antigo aberto — só reaproveita
    // o que diz ser este mesmo build E o mesmo código do servidor (mudou só o servidor também é outra versão)
    strictReuse: true,
    stampExtra: String(newestMtime(serverSources())),
  },
  rest,
);
if (running.measured) process.exit(process.exitCode ?? 0);
if (!running.reused) {
  const stop = (): void => void running.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
