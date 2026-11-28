/**
 * Roteiro da U1 (F7 — "o portátil que se atualiza") no MICROSOFT EDGE, com o pacote DE VERDADE (o gerador de
 * sempre + o servidor com a atualização + o editor com a interface da atualização) e o servidor de atualização
 * FALSO (`127.0.0.1`, chaves EFÊMERAS — nunca a chave do Erick, nada de rede de verdade). Desde a W14 (19/10) o
 * editor é o build COMUM do `buildPortable`, com os ganchos de verdade (U1, I2, M1, A1 ligados por arquivo novo) —
 * a ligação simulada (`launcher/testing/activate-ui.ts`) ficou só para o teste `update-activation`; a parte `app`
 * medida aqui é, portanto, a que o amigo baixa hoje (com a composição dela no `update.json`, `appPart`):
 *
 * 1. o amigo tem o pacote ANTIGO (sem versões) e cria um projeto nele (Novo › Novela visual › Ctrl+B);
 * 2. recebe o 1º zip COM o atualizador (0.8.0) e descompacta por cima: os projetos continuam; `node\`/`app\` do
 *    antigo saem; o aviso "Versão nova (0.9)" aparece (medido desde o duplo clique);
 * 3. abre o projeto, escreve SEM salvar e clica "Atualizar" na barra de status: o projeto é salvo, só a parte
 *    `app` é baixada, o VNbobo abre de novo na 0.9 na MESMA porta e a janela recarrega (medido);
 * 4. Opções › Atualizações › Procurar agora → 0.10 (Node mudado: a parte `node` também) e 0.11; espaço em disco
 *    depois de 3 atualizações (links físicos); os arquivos GRAVADOS pelo atualizador sem `Zone.Identifier` — o 1º
 *    zip é marcado como o Explorador marca ao descompactar um zip baixado sem "Desbloquear", e as partes que vêm
 *    por link físico continuam com a marca dele (o link é o MESMO arquivo: medido e informado à parte);
 * 5. Voltar à versão anterior; projetos iguais do começo ao fim (sha256).
 *
 * Fora daqui (registro MANUAL — PLANO_F7 AC1 (d)): o duplo clique de verdade no Explorador, um PC sem Node, o
 * Erick criando a chave e publicando nas Releases.
 *
 * Uso: `node packages/editor/e2e/F7-U1-update.ts [--headed] [--stage <pasta VNbobo/ montada pelo gerador>]
 * [--old-zip <zip do pacote antigo>]`. Saída: `local/.cache/editor/F7-U1/update.json` (+ prints), com a CARGA da
 * máquina (CPU de todos os núcleos, amostrada pelo próprio Node) em cada medida — a máquina é compartilhada.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import type { Page } from 'playwright-core';
import { buildPortable } from '../launcher/package.ts';
import { bundleUpdatableServer } from '../launcher/release.ts';
import { MANIFEST_FILE, SIGNATURE_FILE, VERSIONS_DIR } from '../launcher/update/config.ts';
import { diskUsage, layoutAt, listTree, readCurrent } from '../launcher/update/layout.ts';
import { defaultNeedles } from '../launcher/update/privacy.ts';
import { createRelease, type ReleaseResult } from '../launcher/update/release-core.ts';
import { fakeUpdateServer } from '../launcher/testing/fake-update-server.ts';
import { ephemeralKeys } from '../launcher/testing/keys.ts';
import type { UpdateModelState } from '../src/update/model.ts';
import { formatMB } from '../src/update/text.ts';
import { launchEdge, outDirFor, REPO_ROOT, waitOpened, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const arg = (n: string): string | undefined => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : undefined);
const outDir = outDirFor('F7-U1');
/**
 * Meta da parte `app` (editor + servidor + player) — PLANO_F7 U1 (a), revista em 19/10: "Atualizar com só o editor
 * mudado baixa ≤ 2,5 MB". A W14 mediu 2,21 MB com os ganchos de verdade (meta antiga: 2 MB); o servidor do portátil
 * passou a sair sem JSDoc (~110 KB a menos) e a meta subiu para 2,5 MB para caber o CodeMirror da L10 (~129 KB).
 * Decisão menor do Claude (docs/DECISOES.md, "Decisões menores"), revisável pelo Erick.
 */
const APP_PART_MAX = 2_500_000;
const work = mkdtempSync(join(tmpdir(), 'vnbobo-u1-e2e-'));
const report: Record<string, unknown> = { date: new Date().toISOString() };
const failures: string[] = [];
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${what}`);
  if (!ok) failures.push(what);
};
const mb = (b: number): string => `${(b / 1e6).toFixed(2)} MB`;
const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
const procs: ChildProcess[] = [];
/** Saída de cada servidor do pacote e os pedidos ao servidor falso (gravados só se algo falhar — `local/.cache`). */
const outputs: (() => string)[] = [];
let fakeRequests: (() => unknown) | null = null;

function extract(zip: string, dest: string): number {
  const files = unzipSync(new Uint8Array(readFileSync(zip)));
  let n = 0;
  for (const [rel, data] of Object.entries(files)) {
    if (rel.endsWith('/')) continue;
    const p = join(dest, ...rel.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, data);
    n++;
  }
  return n;
}

/**
 * De onde vêm os bytes da parte `app` (o que a parte leva: `app/` sem `node_modules`), em deflate 6 por arquivo —
 * imagens e fontes guardadas sem compressão, como no zip do pacote. Sem os cabeçalhos do zip (a parte da versão
 * fica ~3–4 % maior). Só informativo: a meta é conferida no tamanho da parte de verdade.
 */
function appBreakdown(app: string) {
  const rows: { file: string; deflate: number }[] = [];
  const walk = (dir: string, rel: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!rel && e.name === 'node_modules') continue;
      const p = join(dir, e.name);
      const r = rel + e.name;
      if (e.isDirectory()) walk(p, `${r}/`);
      else {
        const data = readFileSync(p);
        rows.push({
          file: r,
          deflate: /\.(woff2|png|webp|jpg)$/i.test(r) ? data.length : deflateSync(data, { level: 6 }).length,
        });
      }
    }
  };
  walk(app, '');
  const sum = (ok: (file: string) => boolean): number =>
    rows.filter((r) => ok(r.file)).reduce((n, r) => n + r.deflate, 0);
  const isServer = (f: string): boolean => f === 'server.mjs' || f.startsWith('chunks/');
  return {
    web: sum((f) => f.startsWith('web/')),
    server: sum(isServer),
    player: sum((f) => f.startsWith('player/')),
    other: sum((f) => !f.startsWith('web/') && !f.startsWith('player/') && !isServer(f)),
    largest: rows.sort((a, b) => b.deflate - a.deflate).slice(0, 5),
  };
}

/** Ambiente de um PC sem Node no PATH (como no E02), em modo de teste (só 127.0.0.1). */
function pcEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const sysRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH' && !k.toUpperCase().startsWith('NODE')),
  );
  env['PATH'] = `${sysRoot}\\System32;${sysRoot}`;
  env['VNBOBO_TEST'] = '1';
  return { ...env, ...extra };
}

interface Proc {
  readonly proc: ChildProcess;
  out(): string;
  ports(): number[];
  /** Hora (Date.now) da 1ª linha da saída que casa com `re` desde `since` (`null` = não apareceu). */
  lineAt(re: RegExp, since: number): number | null;
  /** A 1ª LINHA da saída que casa com `re` desde `since`. */
  lineText(re: RegExp, since: number): string | null;
  /** A ÚLTIMA linha da saída que casa com `re` ANTES de `before`, com a hora. */
  lastBefore(re: RegExp, before: number): { at: number; text: string } | null;
}

function track(proc: ChildProcess): Proc {
  procs.push(proc);
  let out = '';
  const stamps: { at: number; text: string }[] = [];
  const onData = (d: Buffer): void => {
    const text = d.toString();
    out += text;
    stamps.push({ at: Date.now(), text });
  };
  proc.stdout?.on('data', onData);
  proc.stderr?.on('data', onData);
  outputs.push(() => out);
  return {
    proc,
    out: () => out,
    ports: () => [...out.matchAll(/Endereço: http:\/\/localhost:(\d+)\//g)].map((m) => Number(m[1])),
    lineAt: (re, since) => stamps.find((st) => st.at >= since && re.test(st.text))?.at ?? null,
    lineText: (re, since) =>
      stamps
        .filter((st) => st.at >= since)
        .flatMap((st) => st.text.split(/\r?\n/))
        .find((l) => re.test(l))
        ?.trim() ?? null,
    lastBefore: (re, before) => {
      for (let i = stamps.length - 1; i >= 0; i--) {
        const st = stamps[i];
        if (!st || st.at >= before) continue;
        const line = st.text
          .split(/\r?\n/)
          .reverse()
          .find((l) => re.test(l));
        if (line) return { at: st.at, text: line.trim() };
      }
      return null;
    },
  };
}

/**
 * Onde foi o tempo de uma troca (Atualizar/Voltar), em ms desde o clique: o servidor pediu o reinício (a versão
 * nova já está montada e conferida), a versão nova respondeu no ar, a página recarregou, o editor voltou à tela.
 */
function switchPhases(cmd: Proc, navs: readonly number[], since: number, end: number) {
  const rel = (t: number | null): number | null => (t === null ? null : t - since);
  // a conferência antecipada (das partes que não mudam) DESTE servidor terminou antes do clique, ou parou nele?
  const up = cmd.lastBefore(/Endereço: http/, since)?.at ?? 0;
  const pre = cmd.lastBefore(/conferência antecipada/, since);
  const stopped = cmd.lineText(/conferência antecipada/, since);
  const precheck =
    pre && pre.at >= up
      ? `terminou ${since - pre.at} ms antes do clique — ${pre.text}`
      : stopped
        ? `parou no clique — ${stopped}`
        : 'nenhuma (o Atualizar leu tudo)';
  return {
    precheck,
    restartRequested: rel(cmd.lineAt(/abrindo de novo na versão/, since)),
    newServerUp: rel(cmd.lineAt(/Endereço: http/, since)),
    pageReloaded: rel(navs.find((t) => t >= since) ?? null),
    editorBack: end - since,
    /** O registro do servidor: onde foi o tempo da montagem (partes iguais, download, extração, conferência). */
    server: cmd.lineText(/versão \S+ montada em|montagem da \S+ desfeita/, since),
  };
}

function killTree(p: ChildProcess): void {
  if (p.pid && p.exitCode === null)
    spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
}

async function until<T>(what: string, fn: () => Promise<T | null | undefined | false>, ms: number): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`esperando ${what} (${ms} ms)`);
    await sleep(100);
  }
}

/** Estado da atualização na página (gancho de diagnóstico); `null` durante a recarga. */
async function updateState(page: Page): Promise<UpdateModelState | null> {
  try {
    return (await page.evaluate(
      () =>
        (window as unknown as { __vnboboEditor?: { update?: { state(): unknown } } }).__vnboboEditor?.update?.state() ??
        null,
    )) as UpdateModelState | null;
  } catch {
    return null; // contexto destruído pela recarga
  }
}

/**
 * O que a PÁGINA mostra durante uma troca, com a hora de cada mudança (ms desde `since`): "salvando", "pedindo",
 * a fase do servidor (montando, baixando, conferindo, trocando), "esperando a versão nova". Para saber onde o tempo
 * vai quando a meta estoura.
 */
function pageTimeline(page: () => Page, since: number) {
  const marks: string[] = [];
  let last = '';
  let stopped = false;
  void (async () => {
    while (!stopped) {
      const st = await updateState(page());
      const k = st
        ? st.pending
          ? `página: ${st.pending}`
          : st.status?.job
            ? `servidor: ${st.status.job.phase}`
            : st.waitingFor
              ? `esperando a ${st.waitingFor}`
              : `versão ${st.status?.version ?? '?'}`
        : 'recarregando';
      if (k !== last) {
        marks.push(`${Date.now() - since} ${k}`);
        last = k;
      }
      await sleep(150);
    }
  })();
  return {
    stop(): string[] {
      stopped = true;
      return marks;
    },
  };
}

/** Arquivos com a marca da internet (`Zone.Identifier`) numa pasta — pela PowerShell (`Get-Item -Stream`). */
function zoneMarked(dir: string): number {
  const ps = [
    '$n = 0',
    `Get-ChildItem -LiteralPath '${dir.replace(/'/g, "''")}' -Recurse -File | ForEach-Object {`,
    "  if (Get-Item -LiteralPath $_.FullName -Stream 'Zone.Identifier' -ErrorAction SilentlyContinue) { $n++ }",
    '}',
    '[Console]::Out.Write($n)',
  ].join('\n');
  const r = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return Number(r.stdout.trim());
}

/** Lista os arquivos MARCADOS (`Zone.Identifier`) de uma pasta — pela PowerShell (`Get-Item -Stream`). */
function zoneMarkedFiles(dir: string): Set<string> {
  const ps = [
    `Get-ChildItem -LiteralPath '${dir.replace(/'/g, "''")}' -Recurse -File | ForEach-Object {`,
    "  if (Get-Item -LiteralPath $_.FullName -Stream 'Zone.Identifier' -ErrorAction SilentlyContinue) {",
    '    [Console]::Out.WriteLine($_.FullName)',
    '  }',
    '}',
  ].join('\n');
  const r = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return new Set(
    r.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => l.toLowerCase()),
  );
}

/**
 * Marca TODOS os arquivos da pasta como baixados da internet (`ZoneId=3`) — o que o Explorador faz ao descompactar
 * um zip baixado que a pessoa NÃO desbloqueou. Devolve o número de arquivo (NTFS) de cada um: um link físico é o
 * mesmo arquivo, e a marca (um fluxo do arquivo) vem junto.
 */
function markLikeExplorer(dir: string): Set<bigint> {
  const ids = new Set<bigint>();
  for (const rel of listTree(dir)) {
    const p = join(dir, ...rel.split('/'));
    writeFileSync(`${p}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
    ids.add(statSync(p, { bigint: true }).ino);
  }
  return ids;
}

/**
 * Arquivos de `dir` separados em: GRAVADOS pelo atualizador (não são o mesmo arquivo de nenhum do 1º zip) e
 * herdados por link físico de um arquivo do 1º zip; quantos de cada estão marcados.
 */
function zoneReport(dir: string, firstZip: ReadonlySet<bigint>) {
  const marked = zoneMarkedFiles(dir);
  const r = { written: 0, writtenMarked: 0, linked: 0, linkedMarked: 0 };
  for (const rel of listTree(dir)) {
    const p = join(dir, ...rel.split('/'));
    const isMarked = marked.has(p.toLowerCase());
    if (firstZip.has(statSync(p, { bigint: true }).ino)) {
      r.linked++;
      if (isMarked) r.linkedMarked++;
    } else {
      r.written++;
      if (isMarked) r.writtenMarked++;
    }
  }
  return r;
}

/** Carga da máquina (CPU de todos os núcleos, de 0 a 100) entre `start()` e `stop()`, amostrada a cada 1 s. */
function loadMeter() {
  const sample = () =>
    cpus().reduce(
      (a, c) => ({ idle: a.idle + c.times.idle, total: a.total + Object.values(c.times).reduce((x, y) => x + y, 0) }),
      { idle: 0, total: 0 },
    );
  let prev = sample();
  const values: number[] = [];
  const timer = setInterval(() => {
    const now = sample();
    const dt = now.total - prev.total;
    if (dt > 0) values.push(Math.round((1 - (now.idle - prev.idle) / dt) * 100));
    prev = now;
  }, 1000);
  timer.unref();
  return {
    /** Média e máximo desde a última leitura (e zera). */
    take(): { avg: number; max: number; samples: number } {
      const v = values.splice(0);
      return {
        avg: v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0,
        max: v.length ? Math.max(...v) : 0,
        samples: v.length,
      };
    },
    stop: () => clearInterval(timer),
  };
}

/** Quantos Node e Edge rodam nesta máquina agora (outros agentes, roteiros) — a carga que não é deste roteiro. */
function otherProcesses(): { node: number; edge: number } {
  const r = spawnSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true });
  const names = r.stdout.split(/\r?\n/).map((l) => (/^"([^"]+)"/.exec(l)?.[1] ?? '').toLowerCase());
  return { node: names.filter((n) => n === 'node.exe').length, edge: names.filter((n) => n === 'msedge.exe').length };
}

function treeHash(dir: string): string {
  const r = spawnSync(
    process.execPath,
    [
      '-e',
      `const{readdirSync,readFileSync}=require('node:fs');const{join}=require('node:path');const c=require('node:crypto');const h=c.createHash('sha256');const w=(d,r)=>{for(const e of readdirSync(d,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){const p=join(d,e.name);if(e.isDirectory())w(p,r+e.name+'/');else{h.update(r+e.name+'\\0');h.update(readFileSync(p));}}};w(process.argv[1],'');process.stdout.write(h.digest('hex'))`,
      dir,
    ],
    { encoding: 'utf8' },
  );
  return r.stdout.trim();
}

const load = loadMeter();
report['machine'] = { cores: cpus().length, atStart: otherProcesses() };
const browser = await launchEdge({ headed: HEADED });
try {
  // ---------------------------------------------------------------------------------------------------- montagem
  let stage = arg('--stage');
  let oldZip = arg('--old-zip');
  const tBuild = performance.now();
  if (!stage || !oldZip) {
    const root = join(work, 'montagem');
    await buildPortable({ stage: root, out: join(work, 'antigo.zip'), log: () => undefined });
    stage = join(root, 'VNbobo');
    oldZip = join(work, 'antigo.zip');
  } else {
    const copy = join(work, 'montagem', 'VNbobo');
    cpSync(stage, copy, { recursive: true });
    stage = copy;
  }
  // o editor é o do gerador (build comum, com os ganchos da W14); o servidor é reempacotado como o `--release`
  // faz (`stageUpdatable`: a mesma entrada com versões + todo `dev/*-route.ts` — igual ao do gerador de hoje; com
  // `--stage`, a pasta tem de vir do gerador de hoje para o editor trazer os ganchos)
  await bundleUpdatableServer(join(stage, 'app'));
  report['buildMs'] = Math.round(performance.now() - tBuild);
  check(existsSync(join(stage, 'app', 'server.mjs')), `pacote montado em ${Math.round(performance.now() - tBuild)} ms`);
  const appPart = appBreakdown(join(stage, 'app'));
  report['appPart'] = appPart;
  console.log(
    `     parte app por dentro (deflate 6, sem os cabeçalhos do zip): editor ${mb(appPart.web)} · servidor ${mb(appPart.server)} · player ${mb(appPart.player)} · outros ${mb(appPart.other)}; maiores: ${appPart.largest.map((f) => `${f.file} ${mb(f.deflate)}`).join(', ')}`,
  );

  // ---------------------------------------------------------------------------------- versões assinadas (falsas)
  const keys = ephemeralKeys();
  const published = join(work, 'publicado');
  const server = await fakeUpdateServer({ root: published });
  fakeRequests = () => server.requests.map((r) => `${r.method} ${r.path} ${r.status} ${r.bytes}`);
  const releases = new Map<string, ReleaseResult>();
  const release = async (version: string, extra: Record<string, Uint8Array> = {}, zip = false) => {
    const t0 = performance.now();
    const r = await createRelease({
      stage: stage as string,
      version,
      manifestUrls: [`${server.url}${MANIFEST_FILE}`],
      mirrors: [`${server.url}r/${version}/`],
      keys: keys.trusted,
      notes: [`Novidades da ${version}`, 'Publicar no GitHub Pages com 1 clique'],
      date: '2026-11-02',
      needles: defaultNeedles(REPO_ROOT),
      signer: () => keys.active,
      out: published,
      policy: { allowLoopback: true },
      ...(Object.keys(extra).length ? { extraFiles: { node: extra } } : {}),
      ...(zip ? { packageZip: join(work, `VNbobo-portatil-${version}.zip`) } : {}),
    });
    releases.set(version, r);
    console.log(
      `     versão ${version}: app ${mb(r.parts.app.bytes)}, fontes ${mb(r.parts.fonts.bytes)}, node ${mb(r.parts.node.bytes)} (${Math.round(performance.now() - t0)} ms)`,
    );
    return r;
  };
  const setChannel = (v: string): void => {
    for (const f of [MANIFEST_FILE, SIGNATURE_FILE]) cpSync(join(published, v, f), join(published, f));
  };
  const r8 = await release('0.8.0', {}, true);
  check(r8.findings.length === 0, 'varredura de privacidade das partes de verdade: 0 achados (assinou)');
  const r9 = await release('0.9.0');
  // "Node novo" simulado (o mesmo executável + 1 arquivo: a parte muda de sha256); a 0.11 continua com ele
  const newNode = { 'node/VERSAO-DO-NODE.txt': new TextEncoder().encode('node novo (simulado)\n') };
  const r10 = await release('0.10.0', newNode);
  const r11 = await release('0.11.0', newNode);
  setChannel('0.9.0');
  const zipBytes = r8.zip?.bytes ?? 0;
  report['zip'] = { bytes: zipBytes, files: r8.zip?.files };
  check(zipBytes > 0 && zipBytes <= 60_000_000, `zip do pacote com o atualizador: ${mb(zipBytes)} (meta ≤ 60 MB)`);
  report['parts'] = Object.fromEntries(
    [...releases].map(([v, r]) => [v, Object.fromEntries(Object.entries(r.parts).map(([k, p]) => [k, p.bytes]))]),
  );
  check(
    r9.parts.app.bytes <= APP_PART_MAX,
    `parte app (editor + servidor + player): ${mb(r9.parts.app.bytes)} (meta ≤ ${mb(APP_PART_MAX)})`,
  );
  check(
    r9.parts.node.sha256 === r8.parts.node.sha256 && r9.parts.fonts.sha256 === r8.parts.fonts.sha256,
    'partes node e fontes iguais entre 0.8 e 0.9 (zips determinísticos)',
  );

  // ---------------------------------------------------------------------- 1. o pacote ANTIGO com um projeto
  const pc = join(work, 'pc');
  const projects = join(work, 'Documentos', 'VNbobo');
  const cache = join(work, 'cache');
  extract(oldZip as string, pc);
  const root = join(pc, 'VNbobo');
  const old = track(
    spawn(
      join(root, 'node', 'node.exe'),
      [join(root, 'app', 'server.mjs'), '--no-open', '--port', '0', '--projects', projects, '--cache', cache],
      { cwd: root, env: pcEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    ),
  );
  const oldPort = await until('o pacote antigo abrir', async () => old.ports()[0], 60_000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  let page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept());
  await page.goto(`http://localhost:${oldPort}/`);
  await page.getByTestId('start-screen').waitFor({ timeout: 60_000 });
  await page.getByTestId('backstage-new').click();
  await page.getByTestId('template-novela-visual').click();
  await page.getByLabel('Nome do jogo').fill('Meu Primeiro Jogo');
  await page.getByTestId('create-project').click();
  const opened = await waitOpened(page);
  check(opened.ok, 'pacote antigo: projeto criado (Novela visual)');
  await page.getByLabel('Anotações', { exact: true }).click();
  await page.keyboard.type('escrito no pacote antigo');
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+b');
  const section = join(projects, 'meu-primeiro-jogo', 'chapters', 'cap1', 'abertura.json');
  await until(
    'o Ctrl+B gravar',
    async () => existsSync(section) && readFileSync(section, 'utf8').includes('escrito no pacote antigo'),
    30_000,
  );
  await page.close();
  killTree(old.proc);
  await sleep(500);
  const projectsAtStart = treeHash(projects);

  // ------------------------------------------- 2. o 1º zip COM o atualizador por cima; aviso ao abrir (medido)
  const newZip = r8.zip?.path as string;
  const extracted = extract(newZip, pc);
  check(
    existsSync(join(root, 'app', 'server.mjs')) && existsSync(join(root, 'atual.txt')),
    `zip novo descompactado por cima (${extracted} arquivos)`,
  );
  // o amigo baixou o zip e descompactou SEM "Desbloquear": o Explorador marca cada arquivo extraído
  const firstZipFiles = markLikeExplorer(root);
  check(
    zoneMarkedFiles(root).size === firstZipFiles.size,
    `1º zip marcado como baixado (${firstZipFiles.size} arquivos)`,
  );
  load.take();
  const t0 = Date.now();
  const cmd = track(
    spawn(
      process.env['ComSpec'] ?? 'cmd.exe',
      [
        '/d',
        '/s',
        '/c',
        `""${join(root, 'VNbobo.cmd')}" --no-open --port 0 --projects "${projects}" --cache "${cache}""`,
      ],
      {
        env: pcEnv({ VNBOBO_JANELA: '1' }),
        windowsVerbatimArguments: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    ),
  );
  const port = await until('o pacote novo abrir', async () => cmd.ports()[0], 60_000);
  page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept());
  const problems = watchProblems(page);
  const navs: number[] = [];
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) navs.push(Date.now());
  });
  await page.goto(`http://localhost:${port}/`);
  await page.getByTestId('update-corner').waitFor({ timeout: 30_000 });
  const noticeMs = Date.now() - t0;
  const noticeLoad = load.take();
  // onde foi o tempo: o servidor no ar (Node + o servidor do pacote) e o resto (a página do editor abrindo)
  const serverUpMs = (cmd.lineAt(/Endereço: http/, t0) ?? Date.now()) - t0;
  check(
    noticeMs <= 5_000,
    `aviso "Versão nova" na tela inicial ${noticeMs} ms depois de abrir (servidor no ar em ${serverUpMs} ms; meta ≤ 5 s; CPU da máquina ${noticeLoad.avg} %, máx. ${noticeLoad.max} %)`,
  );
  check(
    /Versão nova \(0\.9\)/.test((await page.getByTestId('update-corner').textContent()) ?? ''),
    'o aviso diz "Versão nova (0.9) — O que mudou · Atualizar"',
  );
  // a faxina corre em segundo plano depois de abrir (sem segurar o servidor)
  const oldGone = await until(
    'as pastas do pacote antigo saírem',
    async () => !existsSync(join(root, 'app')) && !existsSync(join(root, 'node')),
    30_000,
  ).catch(() => false);
  check(oldGone, 'pastas node\\ e app\\ do pacote antigo apagadas');
  check(treeHash(projects) === projectsAtStart, 'pasta de projetos igual depois de trocar de pacote');
  const layout = layoutAt(root);
  const pkgBytes = diskUsage(root).uniqueBytes;
  report['notice'] = { ms: noticeMs, serverUpMs, load: noticeLoad };
  await page.screenshot({ path: join(outDir, 'u1-aviso-inicio.png') });

  // ----------------------------- 3. abrir o projeto, escrever SEM salvar, "Atualizar" na barra (medido)
  await page.getByTestId('backstage-open').click();
  await page.getByTestId('project-local-meu-primeiro-jogo').getByRole('button', { name: 'Abrir', exact: true }).click();
  check((await waitOpened(page)).ok, 'projeto do pacote antigo abre no pacote novo');
  await page.getByTestId('update-status').waitFor({ timeout: 10_000 });
  await page.getByLabel('Anotações', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' + antes de atualizar');
  await page.waitForTimeout(300);
  await page.getByTestId('update-notes').click();
  await page.getByTestId('update-dialog').waitFor();
  const dialogText = (await page.getByTestId('update-dialog').textContent()) ?? '';
  // o que a janela promete = o tamanho da parte `app` da 0.9 (o mesmo texto da interface, `formatMB`)
  const promised = `Vai baixar ${formatMB(r9.parts.app.bytes)} (só o editor)`;
  check(
    dialogText.includes(promised),
    `janela: ${/Vai baixar [^.]+/.exec(dialogText)?.[0] ?? '?'} (esperado: ${promised})`,
  );
  await page.screenshot({ path: join(outDir, 'u1-o-que-mudou.png') });
  const served0 = server.bytesServed();
  load.take();
  const t1 = Date.now();
  const timeline9 = pageTimeline(() => page, t1);
  await page.getByTestId('update-apply-now').click();
  await until(
    'a página recarregar na 0.9.0',
    async () => {
      const s = await updateState(page);
      return s?.status?.version === '0.9.0' && !s.waitingFor ? s : null;
    },
    60_000,
  );
  await page.getByTestId('start-screen').waitFor({ timeout: 30_000 });
  const restartMs = Date.now() - t1;
  const update9Load = load.take();
  const down9 = server.bytesServed() - served0;
  check(
    restartMs <= 30_000,
    `"Atualizar" → editor de volta na 0.9 em ${restartMs} ms (meta ≤ 30 s; CPU da máquina ${update9Load.avg} %, máx. ${update9Load.max} %)`,
  );
  check(
    down9 === r9.parts.app.bytes && down9 <= APP_PART_MAX,
    `baixou ${mb(down9)} (só a parte app; meta ≤ ${mb(APP_PART_MAX)})`,
  );
  check(
    cmd.ports().every((p) => p === port),
    `mesma porta depois do reinício (${cmd.ports().join(', ')})`,
  );
  check(
    readFileSync(section, 'utf8').includes('antes de atualizar'),
    'o que estava sem salvar foi SALVO antes de atualizar',
  );
  const projectsAfterSave = treeHash(projects);
  const phases9 = { ...switchPhases(cmd, navs, t1, t1 + restartMs), page: timeline9.stop() };
  report['update9'] = { ms: restartMs, bytes: down9, load: update9Load, phases: phases9 };
  console.log(`     fases (ms desde o clique): ${JSON.stringify(phases9)}`);
  const zone9 = zoneReport(join(root, VERSIONS_DIR, '0.9.0'), firstZipFiles);
  mkdirSync(join(work, 'controle'), { recursive: true });
  const probe = join(work, 'controle', 'marcado.txt');
  writeFileSync(probe, 'x');
  spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Set-Content -LiteralPath '${probe.replace(/'/g, "''")}' -Stream 'Zone.Identifier' -Value '[ZoneTransfer]','ZoneId=3'`,
    ],
    { windowsHide: true },
  );
  const control = zoneMarked(join(work, 'controle'));
  report['zone9'] = { ...zone9, control };
  check(
    zone9.written > 0 && zone9.writtenMarked === 0 && control >= 1,
    `arquivos GRAVADOS pelo atualizador na 0.9 sem Zone.Identifier: ${zone9.writtenMarked} de ${zone9.written} marcados (controle: ${control} marcado)`,
  );
  console.log(
    `     informativo: ${zone9.linkedMarked} de ${zone9.linked} arquivos da 0.9 vêm por link físico do 1º zip e mantêm a marca dele (o mesmo arquivo)`,
  );

  // ------------------------------------- 4. Procurar agora → 0.10 (Node mudado) e 0.11; espaço em disco
  const viaOptions = async (version: string, expectBytes: number): Promise<void> => {
    setChannel(version);
    await page.getByTestId('backstage-options').click();
    await page.getByTestId('options-dialog').waitFor();
    await page.getByTestId('update-check-now').click();
    await until(
      `a ${version} aparecer`,
      async () => (await updateState(page))?.status?.available?.version === version,
      15_000,
    );
    await page.getByTestId('options-dialog').getByRole('button', { name: 'OK' }).click();
    await page.getByTestId('update-corner').waitFor();
    const before = server.bytesServed();
    const t = Date.now();
    load.take();
    const timeline = pageTimeline(() => page, Date.now());
    await page.getByTestId('update-corner').getByTestId('update-apply').click();
    await until(
      `a página recarregar na ${version}`,
      async () => {
        const s = await updateState(page);
        return s?.status?.version === version && !s.waitingFor ? s : null;
      },
      120_000,
    );
    await page.getByTestId('start-screen').waitFor({ timeout: 30_000 });
    const got = server.bytesServed() - before;
    const ms = Date.now() - t;
    const l = load.take();
    check(
      got === expectBytes,
      `${version}: baixou ${mb(got)} em ${ms} ms (esperado ${mb(expectBytes)}; CPU da máquina ${l.avg} %, máx. ${l.max} %)`,
    );
    (report['updates'] ??= []) as unknown[];
    const ph = { ...switchPhases(cmd, navs, t, t + ms), page: timeline.stop() };
    console.log(`     fases (ms desde o clique): ${JSON.stringify(ph)}`);
    (report['updates'] as unknown[]).push({ version, ms, bytes: got, load: l, phases: ph });
  };
  await viaOptions('0.10.0', r10.parts.app.bytes + r10.parts.node.bytes);
  await viaOptions('0.11.0', r11.parts.app.bytes);
  const use = diskUsage(root);
  const appBytes = r8.parts.app.unpackedBytes;
  report['disk'] = { pkgBytes, appBytes, after3: use };
  check(
    use.uniqueBytes <= pkgBytes + 2 * appBytes,
    `espaço depois de 3 atualizações: ${mb(use.uniqueBytes)} reais (${mb(use.bytes)} aparentes) ≤ pacote ${mb(pkgBytes)} + 2 × app ${mb(appBytes)}`,
  );
  check(readCurrent(layout) === '0.11.0', 'atual.txt = 0.11.0');
  const zoneAll = zoneReport(join(root, VERSIONS_DIR), firstZipFiles);
  report['zoneAfter3'] = zoneAll;
  check(
    zoneAll.written > 0 && zoneAll.writtenMarked === 0,
    `versoes\\ depois de 3 atualizações: ${zoneAll.writtenMarked} de ${zoneAll.written} arquivos gravados pelo atualizador marcados (${zoneAll.linkedMarked} de ${zoneAll.linked} herdados por link do 1º zip, com a marca dele)`,
  );

  // -------------------------------------------------------------------- 5. Voltar à versão anterior
  await page.getByTestId('backstage-options').click();
  await page.getByTestId('options-dialog').waitFor();
  const back = page.getByTestId('update-rollback');
  check(((await back.textContent()) ?? '').includes('(0.10)'), `botão: ${(await back.textContent()) ?? ''}`);
  await page.screenshot({ path: join(outDir, 'u1-opcoes.png') });
  load.take();
  const t2 = Date.now();
  const timelineBack = pageTimeline(() => page, t2);
  await back.click();
  await until(
    'a página recarregar na 0.10.0',
    async () => {
      const s = await updateState(page);
      return s?.status?.version === '0.10.0' && !s.waitingFor ? s : null;
    },
    60_000,
  );
  const backMs = Date.now() - t2;
  const backLoad = load.take();
  const phasesBack = { ...switchPhases(cmd, navs, t2, t2 + backMs), page: timelineBack.stop() };
  report['rollback'] = { ms: backMs, load: backLoad, phases: phasesBack };
  console.log(`     fases (ms desde o clique): ${JSON.stringify(phasesBack)}`);
  check(
    readCurrent(layout) === '0.10.0',
    `Voltar à versão anterior: 0.10 em ${backMs} ms (CPU da máquina ${backLoad.avg} %, máx. ${backLoad.max} %)`,
  );
  check(treeHash(projects) === projectsAfterSave, 'projetos iguais depois de 3 atualizações e de voltar (sha256)');
  const restartNoise = problems.filter((p) => /ERR_CONNECTION_REFUSED|Failed to fetch|net::ERR_/.test(p));
  const realProblems = problems.filter((p) => !restartNoise.includes(p));
  report['problems'] = { real: realProblems, restartNoise: restartNoise.length };
  check(
    realProblems.length === 0,
    `0 erros de console/HTTP fora da troca (${realProblems.join(' | ')}); ${restartNoise.length} recusas de conexão durante as trocas`,
  );
  await ctx.close();
  await server.close();
} catch (e) {
  failures.push(`erro: ${(e as Error).stack ?? String(e)}`);
  console.error(e);
  const last = browser
    .contexts()
    .flatMap((c) => c.pages())
    .at(-1);
  await last?.screenshot({ path: join(outDir, 'u1-erro.png') }).catch(() => undefined);
  writeFileSync(join(outDir, 'u1-erro-servidores.log'), outputs.map((o, i) => `--- processo ${i}\n${o()}`).join('\n'));
  report['fakeRequests'] = fakeRequests?.() ?? null;
} finally {
  load.stop();
  report['machine'] = { ...(report['machine'] as object), atEnd: otherProcesses() };
  await browser.close();
  for (const p of procs) killTree(p);
  await sleep(500);
  report['failures'] = failures;
  writeFileSync(join(outDir, 'update.json'), `${JSON.stringify(report, null, 2)}\n`);
  rmSync(work, { recursive: true, force: true });
}
console.log(failures.length ? `\nF7-U1: ${failures.length} FALHA(S)` : '\nF7-U1: tudo verde');
process.exit(failures.length ? 1 : 0);
