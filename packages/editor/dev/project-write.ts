/**
 * GRAVAÇÃO no servidor local do editor (E02; docs/EDITOR.md §8.3 e §8.8). Operações mínimas sobre a
 * pasta de um projeto — o commit em DUAS FASES e a recuperação são os de `src/io/commit.ts` (os
 * mesmos da pasta do computador):
 *
 *   GET    fs/<caminho>            bytes (204 se não existe); `?hash=1` → `{ sha256 }`; `?list=1` → caminhos
 *   PUT    fs/<caminho>            grava (arquivo temporário + `rename`: atômico por arquivo)
 *   DELETE fs/<caminho>            apaga
 *   POST   fs/<x>.tmp?op=move&to=<x>  troca o `.tmp` pelo destino
 *   POST   fs/?op=commit           o commit em duas fases INTEIRO aqui (`commitFiles` sobre o disco) —
 *                                  um pedido em vez de ~6; corpo de `src/io/commit-batch.ts`
 *   POST   fs/?op=prepare          1ª metade: confere o hash esperado, valida, manifesto `writing` + `.tmp`
 *                                  → `{ token }` (409 `{ conflicts }`); o editor confere a integridade
 *                                  do projeto enquanto isso
 *   POST   fs/?op=finish&token=…   2ª metade: o commit (manifesto `committed`, trocas, apagados)
 *   POST   fs/?op=abort&token=…    desfaz a gravação preparada (apaga os `.tmp`)
 *
 * Guardas (além das de leitura — só o próprio PC, `Host` local):
 * - escrita só com `isTrustedWrite` (mesma origem + `X-VNbobo-Editor: 1`) e nunca na raiz `fixture`;
 * - só estes caminhos (e o `.tmp` de cada um): `project.json`, `editor.json`, `.novelo-save.json`,
 *   `chapters/**.json`, `data/**.json`, `patches/editor.json` (os outros patches são do autor),
 *   `assets/<16 hex>.<ext>` e (F6, L01) `scripts/**.{ts,js,mjs}`; sempre dentro da pasta (`resolveInside`);
 * - VALIDAÇÃO do conteúdo pelo destino: `project.json` (`validateProject`), seções
 *   (`validateSectionFile`), `patches/editor.json` (`validatePatchFile`), `editor.json` e manifesto
 *   (forma), `data/` (JSON), asset (o nome É o SHA-256 dos bytes e o tipo é de mídia — `sniff`), script (TEXTO
 *   UTF-8 até 1 MB, fim de linha LF — guardado como chegou, NUNCA executado: empacotar é da rota dos scripts, com
 *   confiança — PLANO_F6 regra 3).
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, join, relative, sep } from 'node:path';
import { ENGINE_ACCEPT, validatePatchFile, validateProject, validateSectionFile } from '@vnbobo/format';
import { decodeCommitBody, type CommitBatch } from '../src/io/commit-batch.ts';
import {
  commitFiles,
  finishCommit,
  prepareCommit,
  readSaveManifest,
  recoverPendingSave,
  SAVE_MANIFEST,
} from '../src/io/commit.ts';
import { lockedFileText } from '../src/io/errors.ts';
import type { ProjectFs } from '../src/io/fs.ts';

/**
 * O erro do disco em pt-BR para a barra do editor (W17, ROB-04): arquivo preso por outro programa (EPERM/EBUSY/
 * EACCES no Windows: antivírus, OneDrive, um editor de texto) vira "outro programa está usando <arquivo do
 * projeto>"; o resto vai com os caminhos RELATIVOS à pasta do projeto (nada do caminho da máquina).
 */
export function diskErrorText(e: unknown, dir: string): string {
  const raw = e instanceof Error ? e.message : String(e);
  const rel = raw
    .split(dir + sep)
    .join('')
    .split(dir)
    .join('');
  return lockedFileText(rel) ?? rel;
}

/** Maior corpo aceito numa escrita (a maior seção do SUB tem 5,4 MB; imagens grandes ~30 MB). */
export const MAX_WRITE_BYTES = 200 * 1024 * 1024;

const TMP = '.tmp';
const ASSET_FILE_RE = /^assets\/([0-9a-f]{16})\.([a-z0-9]{1,5})$/;
/** F6 (L01): scripts do projeto (`ModuleDecl.entry = "scripts/…"`) — o mesmo critério de `isScriptPath` do editor. */
const SCRIPT_FILE_RE = /^scripts\/(?:[^/]+\/)*[^/]+\.(?:ts|js|mjs)$/;
/** Nome reservado de dispositivo no Windows (com ou sem extensão: `con`, `nul.ts`, `com1`, `lpt9.js`…). */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

/**
 * Segmento de caminho que o disco guarda EXATAMENTE como pedido: não vazio, sem `.`/`..`, sem caractere proibido no
 * Windows (barra invertida, `:`, `*`, `?`, aspas, `<`, `>`, `|`, `#`, controle), sem PONTO ou ESPAÇO no fim (o Windows
 * os corta: `....` vira uma pasta que o Explorador não abre nem apaga) e sem nome reservado de dispositivo. O mesmo
 * critério do `isScriptPath` do editor; `resolveInside` (`project-server.ts`) exige isto de TODO segmento.
 */
export function isPortableSegment(seg: string): boolean {
  return (
    seg !== '' &&
    seg !== '.' &&
    seg !== '..' &&
    !/[\\:*?"<>|#\x00-\x1f]/.test(seg) &&
    !/[. ]$/.test(seg) &&
    !WINDOWS_RESERVED.test(seg)
  );
}

/** Script do projeto: o padrão acima, cada segmento portátil (o `isScriptPath` do editor). */
function isScriptFile(p: string): boolean {
  return SCRIPT_FILE_RE.test(p) && p.split('/').every(isPortableSegment);
}
/** Maior script aceito (o mesmo `MAX_SCRIPT_BYTES` do editor). */
export const MAX_SCRIPT_BYTES = 1024 * 1024;

/** Caminho que o editor pode GRAVAR (sem o `.tmp`). */
export function isWritablePath(rel: string): boolean {
  const p = rel.endsWith(TMP) ? rel.slice(0, -TMP.length) : rel;
  return (
    p === 'project.json' ||
    p === 'editor.json' ||
    p === 'patches/editor.json' ||
    (p === '.novelo-save.json' && !rel.endsWith(TMP)) ||
    /^(chapters|data)\/[^/]+(\/[^/]+)*\.json$/.test(p) ||
    ASSET_FILE_RE.test(p) ||
    isScriptFile(p)
  );
}

/** Caminho que o editor pode LER pelas rotas `fs/` (o que grava + os arquivos do projeto). */
export function isReadablePath(rel: string): boolean {
  return isWritablePath(rel) || /^patches\/[^/]+\.json$/.test(rel);
}

export function sha256File(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** SHA-256 por (caminho, data, tamanho): a conferência antes de gravar não relê a seção de 5 MB inteira. */
const hashCache = new Map<string, { mtimeMs: number; size: number; sha256: string }>();

async function cachedHash(abs: string): Promise<string | null> {
  let st;
  try {
    st = await stat(abs);
  } catch {
    hashCache.delete(abs);
    return null;
  }
  const hit = hashCache.get(abs);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.sha256;
  const sha256 = sha256File(await readFile(abs));
  rememberHash(abs, st, sha256);
  return sha256;
}

function rememberHash(abs: string, st: { mtimeMs: number; size: number }, sha256: string): void {
  if (hashCache.size > 2000) hashCache.clear();
  hashCache.set(abs, { mtimeMs: st.mtimeMs, size: st.size, sha256 });
}

/** Problema de conteúdo para o destino `rel` (sem `.tmp`), ou `null`. */
export async function contentIssue(rel: string, data: Uint8Array): Promise<string | null> {
  const p = rel.endsWith(TMP) ? rel.slice(0, -TMP.length) : rel;
  const asset = ASSET_FILE_RE.exec(p);
  if (asset) {
    if (sha256File(data).slice(0, 16) !== asset[1]) return 'o nome do asset não é o SHA-256 dos bytes';
    const { sniff } = await import('@vnbobo/assets/sniff');
    const s = sniff(data);
    if (!s || (s.kind !== 'image' && s.kind !== 'audio' && s.kind !== 'video' && s.kind !== 'font'))
      return `tipo de arquivo não aceito como asset (${s?.mime ?? 'desconhecido'})`;
    return null;
  }
  if (isScriptFile(p)) {
    if (data.byteLength > MAX_SCRIPT_BYTES) return 'script grande demais (máximo 1 MB)';
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    } catch {
      return 'o script não é texto UTF-8';
    }
    if (text.includes('\r')) return 'o script precisa ter fim de linha LF (o editor normaliza)';
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
  } catch {
    return 'não é JSON válido em UTF-8';
  }
  const first = (r: { ok: boolean; errors?: { path: string; message: string }[] }): string | null =>
    r.ok
      ? null
      : (r.errors ?? [])
          .slice(0, 2)
          .map((e) => `${e.path}: ${e.message}`)
          .join('; ');
  // F5 (V02)/F6 (L01): o editor grava o CRU e resolve para mostrar — aceita o que a engine joga (`ENGINE_ACCEPT`),
  // como a abertura e a gravação do lado do navegador (`io/open.ts`, `io/save.ts`); a recusa de GRAVAR a lógica
  // nova antes da hora é do editor (`io/save.ts` `F6_ON_DISK`), não do destino
  if (p === 'project.json') return first(validateProject(json, ENGINE_ACCEPT) as never);
  if (p.startsWith('chapters/')) return first(validateSectionFile(json, ENGINE_ACCEPT) as never);
  if (p === 'patches/editor.json') return first(validatePatchFile(json) as never);
  if (p === 'editor.json') {
    const m = json as Record<string, unknown>;
    return m &&
      m['editedBy'] === 'novelo-editor' &&
      typeof m['uid'] === 'string' &&
      (m['state'] === 'migrating' || m['state'] === 'owned')
      ? null
      : 'editor.json sem editedBy/uid/state';
  }
  if (p === '.novelo-save.json') {
    const m = json as Record<string, unknown>;
    return m && m['format'] === 'novelo-save/1' && Array.isArray(m['files']) ? null : 'manifesto de gravação inválido';
  }
  return null; // data/**: JSON basta
}

async function readBody(req: IncomingMessage, limit = MAX_WRITE_BYTES): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('arquivo grande demais'), { status: 413 });
    chunks.push(chunk);
  }
  // o `Buffer` já é um `Uint8Array` (copiar de novo custava ~2–4 ms em 4,4 MB)
  return Buffer.concat(chunks, size);
}

/** `rename` com novas tentativas (no Windows, antivírus/indexador seguram o arquivo por instantes). */
export async function renameRetry(from: string, to: string, tries = 8): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await rename(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= tries || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw e;
      await new Promise((done) => setTimeout(done, 25 * (i + 1)));
    }
  }
}

/** Grava atômico: arquivo temporário na mesma pasta + `rename`. */
export async function writeAtomic(path: string, data: Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.~${randomBytes(4).toString('hex')}`;
  await writeFile(tmp, data);
  try {
    await renameRetry(tmp, path);
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
}

/** Arquivos (relativos, com `/`) sob `dir` dentro de `root`. */
export async function listFiles(root: string, dir = ''): Promise<string[]> {
  const out: string[] = [];
  const walk = async (abs: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(abs, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) out.push(relative(root, p).split(sep).join('/'));
    }
  };
  await walk(dir ? join(root, ...dir.split('/')) : root);
  return out.sort();
}

export interface FsRouteContext {
  /** Pasta do projeto. */
  dir: string;
  /** Raiz `fixture` (exemplos): somente leitura. */
  readOnly: boolean;
  /** `isTrustedWrite(req)`. */
  trusted: boolean;
  /** Caminho absoluto dentro da pasta, ou `null` se tentar sair. */
  inside(rel: string): string | null;
  send(status: number, body: string, type?: string): void;
  /** Avisa que a pasta mudou (cache do `project.json` do servidor). */
  changed(): void;
}

/** Atende `fs/<rel>` (ver o topo). */
export async function handleFsRoute(
  req: IncomingMessage,
  res: ServerResponse,
  rel: string,
  url: URL,
  ctx: FsRouteContext,
): Promise<void> {
  const method = req.method ?? 'GET';
  if (url.searchParams.get('list') === '1' && (method === 'GET' || method === 'HEAD')) {
    if (rel && !ctx.inside(rel)) return ctx.send(400, 'caminho inválido');
    const files = (await listFiles(ctx.dir, rel)).filter((f) => isReadablePath(f));
    return ctx.send(200, JSON.stringify(files), 'application/json; charset=utf-8');
  }
  if (method === 'POST' && rel === '') {
    const op = url.searchParams.get('op');
    if (op === 'commit') return handleCommit(req, res, ctx);
    if (op === 'prepare') return handlePrepare(req, res, ctx);
    if (op === 'finish' || op === 'abort')
      return handleFinish(res, ctx, url.searchParams.get('token') ?? '', op === 'abort');
  }
  const abs = ctx.inside(rel);
  if (!abs) return ctx.send(400, 'caminho inválido');
  if (method === 'GET' || method === 'HEAD') {
    if (!isReadablePath(rel)) return ctx.send(404, 'arquivo não servido');
    if (url.searchParams.get('hash') === '1') {
      return ctx.send(200, JSON.stringify({ sha256: await cachedHash(abs) }), 'application/json; charset=utf-8');
    }
    // arquivo que (ainda) não existe: 204, não 404 — o editor procura arquivos opcionais
    // (`editor.json`, patch, manifesto) e o navegador registraria cada 404 como erro no console
    if (!existsSync(abs)) return ctx.send(204, '');
    const before = await stat(abs).catch(() => null);
    const data = await readFile(abs);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.end(method === 'HEAD' ? undefined : data);
    // o editor leu este arquivo para editar: o SHA-256 dele entra no cache DEPOIS de responder — o 1º
    // Salvar confere a concorrência sem reler a seção (4,4 MB no ep3; medido: 0,5 s com a máquina
    // disputada). Data e tamanho de ANTES da leitura: se mudou no meio, o cache não bate e relê.
    if (before && before.size === data.byteLength && isWritablePath(rel))
      setImmediate(() => rememberHash(abs, before, sha256File(data)));
    return;
  }
  // --- escrita ---------------------------------------------------------------------------------
  if (!ctx.trusted) return ctx.send(403, 'gravação recusada: só o editor aberto neste computador pode gravar');
  if (ctx.readOnly) return ctx.send(403, 'este projeto é um exemplo somente leitura');
  if (!isWritablePath(rel)) return ctx.send(403, `o editor não grava ${rel}`);
  if (method === 'PUT') {
    let data: Uint8Array;
    try {
      data = await readBody(req);
    } catch (e) {
      return ctx.send((e as { status?: number }).status ?? 400, (e as Error).message);
    }
    const issue = await contentIssue(rel, data);
    if (issue) return ctx.send(422, `${rel}: ${issue}`);
    await writeAtomic(abs, data);
    ctx.changed();
    return ctx.send(204, '');
  }
  if (method === 'DELETE') {
    await rm(abs, { force: true });
    ctx.changed();
    return ctx.send(204, '');
  }
  if (method === 'POST' && url.searchParams.get('op') === 'move') {
    const to = url.searchParams.get('to') ?? '';
    const toAbs = ctx.inside(to);
    if (!toAbs || !isWritablePath(to) || rel !== `${to}${TMP}`)
      return ctx.send(400, 'troca só de <arquivo>.tmp para <arquivo>');
    if (!existsSync(abs)) return ctx.send(404, 'arquivo temporário não encontrado');
    await mkdir(dirname(toAbs), { recursive: true });
    await renameRetry(abs, toAbs);
    ctx.changed();
    return ctx.send(204, '');
  }
  return ctx.send(405, 'operação não suportada');
}

/** `ProjectFs` sobre a pasta de um projeto no DISCO (o commit em lote roda as mesmas fases aqui). */
export function diskProjectFs(dir: string, inside: (rel: string) => string | null): ProjectFs {
  const abs = (rel: string): string => {
    const p = inside(rel);
    if (!p) throw new Error(`caminho inválido: ${rel}`);
    return p;
  };
  return {
    async read(rel) {
      const p = abs(rel);
      return existsSync(p) ? new Uint8Array(await readFile(p)) : null;
    },
    // o `.tmp` já é o arquivo provisório do commit (o manifesto decide se ele vale): escrita direta;
    // o resto (o manifesto, o ponto de commit) por arquivo temporário + `rename`
    async write(rel, data) {
      if (!rel.endsWith(TMP)) return writeAtomic(abs(rel), data);
      const p = abs(rel);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, data);
    },
    async move(from, to) {
      const target = abs(to);
      await mkdir(dirname(target), { recursive: true });
      await renameRetry(abs(from), target);
    },
    remove: (rel) => rm(abs(rel), { force: true }),
    list: (d) => listFiles(dir, d),
  };
}

/**
 * Depois de uma troca feita POR NÓS: o hash de cada destino já é conhecido (o do manifesto) — a próxima
 * conferência de concorrência não relê a seção de 4,4 MB que acabou de ser gravada.
 */
async function rememberHashes(dir: string, files: readonly { path: string; sha256: string }[]): Promise<void> {
  for (const f of files) {
    const abs = join(dir, ...f.path.split('/'));
    try {
      const st = await stat(abs);
      hashCache.set(abs, { mtimeMs: st.mtimeMs, size: st.size, sha256: f.sha256 });
    } catch {
      hashCache.delete(abs);
    }
  }
}

/** Partes do tempo de um pedido de gravação (`Server-Timing`), em ms. */
type Timing = Record<string, number>;

function serverTiming(res: ServerResponse, timing: Timing): void {
  res.setHeader(
    'Server-Timing',
    Object.entries(timing)
      .map(([k, v]) => `${k};dur=${ms(v)}`)
      .join(', '),
  );
}

/** Lê e confere um lote (guardas, SHA-256 e VALIDAÇÃO de cada arquivo); `null` = já respondeu o erro. */
async function checkedBatch(
  req: IncomingMessage,
  ctx: FsRouteContext,
  timing: Timing = {},
): Promise<CommitBatch | null> {
  const t0 = performance.now();
  if (!ctx.trusted) {
    ctx.send(403, 'gravação recusada: só o editor aberto neste computador pode gravar');
    return null;
  }
  if (ctx.readOnly) {
    ctx.send(403, 'este projeto é um exemplo somente leitura');
    return null;
  }
  let batch: CommitBatch;
  try {
    batch = decodeCommitBody(await readBody(req));
  } catch (e) {
    ctx.send((e as { status?: number }).status ?? 400, `gravação inválida: ${(e as Error).message}`);
    return null;
  }
  const t1 = performance.now();
  timing['read'] = t1 - t0;
  const plain = (p: string): boolean => isWritablePath(p) && !p.endsWith(TMP) && p !== SAVE_MANIFEST;
  for (const r of [...batch.files.map((f) => f.path), ...batch.remove, ...Object.keys(batch.expect ?? {})])
    if (!plain(r) || !ctx.inside(r)) {
      ctx.send(403, `o editor não grava, apaga nem confere ${r}`);
      return null;
    }
  for (const f of batch.files) {
    if (sha256File(f.data) !== f.sha256) {
      ctx.send(422, `${f.path}: os bytes não conferem com o SHA-256`);
      return null;
    }
    const issue = await contentIssue(f.path, f.data);
    if (issue) {
      ctx.send(422, `${f.path}: ${issue}`);
      return null;
    }
  }
  timing['validate'] = performance.now() - t1;
  return batch;
}

const ms = (x: number): string => x.toFixed(1);

/**
 * `POST fs/?op=commit` — o commit em DUAS FASES inteiro aqui no servidor (um pedido em vez de ~6):
 * as guardas e a VALIDAÇÃO de cada arquivo de sempre, o SHA-256 conferido e o `commitFiles` do editor
 * (`src/io/commit.ts`) sobre o disco — o mesmo manifesto, a mesma recuperação de uma queda no meio.
 */
async function handleCommit(req: IncomingMessage, res: ServerResponse, ctx: FsRouteContext): Promise<void> {
  const timing: Timing = {};
  const batch = await checkedBatch(req, ctx, timing);
  if (!batch) return;
  const t1 = performance.now();
  try {
    const r = await commitFiles(diskProjectFs(ctx.dir, ctx.inside), batch.files, batch.remove);
    await rememberHashes(
      ctx.dir,
      batch.files.map((f) => ({ path: f.path, sha256: r.hashes.get(f.path) ?? f.sha256 })),
    );
  } catch (e) {
    // o manifesto ficou no disco: a próxima gravação/abertura conclui ou desfaz (`recoverPendingSave`)
    return ctx.send(500, `a gravação parou no meio: ${diskErrorText(e, ctx.dir)}`);
  } finally {
    ctx.changed();
  }
  timing['disk'] = performance.now() - t1;
  serverTiming(res, timing);
  return ctx.send(204, '');
}

/**
 * `POST fs/?op=prepare` — 1ª metade da gravação (`ProjectFs.prepare`): confere o SHA-256 que o editor
 * espera de cada arquivo (diverge = 409 `{ conflicts }`, nada escrito), valida e grava as fases 0–1
 * (manifesto `writing` com um `id` + `.tmp`). Responde `{ token }` (= o `id` do manifesto).
 * `Server-Timing`: `read` (corpo), `validate`, `recover`, `conflicts`, `write`.
 */
async function handlePrepare(req: IncomingMessage, res: ServerResponse, ctx: FsRouteContext): Promise<void> {
  const timing: Timing = {};
  const batch = await checkedBatch(req, ctx, timing);
  if (!batch) return;
  let t = performance.now();
  const lap = (name: string): void => {
    const now = performance.now();
    timing[name] = now - t;
    t = now;
  };
  const fs = diskProjectFs(ctx.dir, ctx.inside);
  // gravação anterior interrompida: conclui/desfaz antes (o manifesto é um só)
  await recoverPendingSave(fs);
  lap('recover');
  const conflicts: string[] = [];
  const expected = Object.entries(batch.expect ?? {});
  const current = await Promise.all(expected.map(([path]) => cachedHash(ctx.inside(path) as string)));
  expected.forEach(([path, want], i) => {
    if (current[i] !== want) conflicts.push(path);
  });
  lap('conflicts');
  if (conflicts.length) return ctx.send(409, JSON.stringify({ conflicts }), 'application/json; charset=utf-8');
  const token = randomBytes(12).toString('hex');
  try {
    await prepareCommit(fs, batch.files, batch.remove, undefined, token);
  } catch (e) {
    await recoverPendingSave(fs).catch(() => undefined);
    return ctx.send(500, `não foi possível preparar a gravação: ${diskErrorText(e, ctx.dir)}`);
  } finally {
    ctx.changed();
  }
  lap('write');
  serverTiming(res, timing);
  return ctx.send(200, JSON.stringify({ token }), 'application/json; charset=utf-8');
}

/** `POST fs/?op=finish&token=…` (o commit) e `?op=abort&token=…` (desfaz) da gravação preparada. */
async function handleFinish(res: ServerResponse, ctx: FsRouteContext, token: string, abort: boolean): Promise<void> {
  if (!ctx.trusted) return ctx.send(403, 'gravação recusada: só o editor aberto neste computador pode gravar');
  if (ctx.readOnly) return ctx.send(403, 'este projeto é um exemplo somente leitura');
  const t0 = performance.now();
  const fs = diskProjectFs(ctx.dir, ctx.inside);
  const manifest = await readSaveManifest(fs);
  if (!manifest || manifest.state !== 'writing' || manifest.id !== token)
    return ctx.send(409, 'não há gravação preparada com este identificador');
  try {
    if (abort) await recoverPendingSave(fs);
    else {
      await finishCommit(fs, manifest);
      await rememberHashes(ctx.dir, manifest.files);
    }
  } catch (e) {
    return ctx.send(500, `a gravação parou no meio: ${diskErrorText(e, ctx.dir)}`);
  } finally {
    ctx.changed();
  }
  serverTiming(res, { disk: performance.now() - t0 });
  return ctx.send(204, '');
}

/** Copia a pasta de um projeto (Salvar como): tudo menos `.tmp`, manifesto e `editor.json`. */
export async function copyProjectDir(
  fromDir: string,
  toDir: string,
  assetsFrom?: string,
): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  const skip = (rel: string): boolean =>
    rel.endsWith(TMP) || rel === '.novelo-save.json' || rel === 'editor.json' || /\.~[0-9a-f]+$/.test(rel);
  await mkdir(toDir, { recursive: false });
  for (const rel of await listFiles(fromDir)) {
    if (skip(rel)) continue;
    if (assetsFrom && rel.startsWith('assets/')) continue;
    const src = join(fromDir, ...rel.split('/'));
    const dst = join(toDir, ...rel.split('/'));
    await mkdir(dirname(dst), { recursive: true });
    await copyFile(src, dst);
    files++;
    bytes += (await stat(dst)).size;
  }
  if (assetsFrom && existsSync(join(assetsFrom, 'assets'))) {
    await cp(join(assetsFrom, 'assets'), join(toDir, 'assets'), { recursive: true });
    for (const rel of await listFiles(toDir, 'assets')) {
      files++;
      bytes += (await stat(join(toDir, ...rel.split('/')))).size;
    }
  }
  return { files, bytes };
}

export { readBody };
