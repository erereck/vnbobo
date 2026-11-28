/**
 * Rota de IMPORTAR DO POWERPOINT do servidor local do editor (F7, I2 — PLANO_F7 I2, F7_DESENHO §11 e §18). A
 * conversão roda no NAVEGADOR (Worker do núcleo puro da I1); aqui só se GRAVA, e com cuidado:
 *
 * - toda importação escreve numa pasta TEMPORÁRIA irmã do projeto (`<id>.importando-<token>`: o `.` a deixa fora da
 *   lista de projetos) e só no fim vira o projeto — importação NOVA = um `rename`; REIMPORTAÇÃO = a pasta nova recebe
 *   (por link físico, sem copiar) o que a pasta antiga tinha e a importação não regrava — `editor.json`, `patches/`,
 *   os `assets/` que já existiam, `scripts/`… — e as duas trocam de lugar (`<id>` → `<id>.antigo-<token>`, a nova →
 *   `<id>`, a antiga apagada). Falha em qualquer passo = o projeto antigo inteiro (ou nenhum), nunca pela metade; uma
 *   queda no meio da troca é desfeita no próximo pedido (`recover`);
 * - só caminhos de projeto (`isImportPath`); ≤ 512 MiB por arquivo; asset = o nome É o SHA-256 dos bytes (conferido
 *   em fluxo, sem guardar o arquivo na memória); JSON validado pelo destino (`project.json`, seções, `editor.json`);
 * - originais SOMENTE LEITURA (CLAUDE.md #1): a pasta de projetos e a pasta reimportada são recusadas se parecem a
 *   pasta de um jogo (`.ppt*`/`.pps*` ou uma `Data/` com arquivos do jogo); o servidor nunca recebe caminho de
 *   original (os arquivos do jogo são lidos pelo navegador, só leitura);
 * - escrita só com `ctx.trusted` (`isTrustedWrite`); só a raiz `local` (os exemplos são somente leitura);
 * - o perfil "do projeto" (reimportação) é resolvido AQUI — `import/profile.json` gravado na importação, o catálogo
 *   `local/games.json` (repositório) ou o embutido pelo nome —, nunca embutido no bundle do editor.
 *
 * Protocolo: `src/import/protocol.ts`. Montada pelo despachante (`dev/project-server.ts`) — o gancho na lista de
 * rotas e no pacote portátil é PEDIDO (editor/CONTRACT.md, seção I2); até lá, os testes e os roteiros passam a rota
 * por `ProjectServerOptions.routes`.
 *
 * Dono: I2 (F7).
 */
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { copyFile, link, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  assertValidProfile,
  ENGINE_ACCEPT,
  uniqueSlug,
  validatePatchFile,
  validateProject,
  validateSectionFile,
  type MacroRuleProfile,
  type PatchFile,
  type Project,
} from '@vnbobo/format';
import type { EditorRoute, RouteContext } from './project-server.ts';
import { renameRetry } from './project-write.ts';
import {
  ASSET_PATH_RE,
  DENIED_ASSET_EXT_RE,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_TEXT_BYTES,
  PRESENTATION_FILE_RE,
  PROJECT_ID_RE,
  TOKEN_RE,
  isImportPath,
  oldDirName,
  parseWorkDir,
  tempDirName,
  type BeginResponse,
  type FinishResponse,
  type ImportMode,
  type ImportRefusal,
  type ProjectImportInfo,
  type RefusalCode,
  type ResolvedProfile,
} from '../src/import/protocol.ts';

const JSON_TYPE = 'application/json; charset=utf-8';

/** Operações de disco que a troca usa (os testes injetam falhas em cada uma). */
export interface ImportFsOps {
  mkdir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  rm(path: string): Promise<void>;
  /** Link físico (ou cópia, se o disco não aceitar). */
  link(from: string, to: string): Promise<'link' | 'copy'>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
}

export interface ImportRouteDeps {
  /** Token novo (hex de 20). */
  newToken?: () => string;
  now?: () => number;
  /** Operações de disco (falha injetada nos testes). */
  ops?: Partial<ImportFsOps>;
  /** Perfis EMBUTIDOS (padrão: os do `@vnbobo/importer`, carregados só quando alguém pede). */
  builtinProfiles?: () => Promise<Readonly<Record<string, unknown>>>;
  /** Catálogo dos jogos (padrão `<repo>/local/games.json`; `null` = nenhum). */
  catalogPath?: string | null;
  /** Pasta temporária sem dono mais velha que isto é resto (padrão 1 h). */
  staleMs?: number;
  /**
   * Importação sem pedido nenhum há mais que isto foi abandonada (a aba fechou no meio): o próximo `begin` do mesmo
   * projeto a descarta em vez de responder "já está sendo importado" para sempre (padrão 10 min).
   */
  idleMs?: number;
  /** Limites por arquivo (testes); padrão 512 MiB (mídia) e 64 MiB (texto). */
  maxFileBytes?: number;
  maxTextBytes?: number;
}

const removeTree = (dir: string): Promise<void> =>
  rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

const DEFAULT_OPS: ImportFsOps = {
  mkdir: async (p) => void (await mkdir(p, { recursive: true })),
  rename: (a, b) => renameRetry(a, b),
  rm: removeTree,
  async link(from, to) {
    await mkdir(dirname(to), { recursive: true });
    try {
      await link(from, to);
      return 'link';
    } catch {
      await copyFile(from, to);
      return 'copy';
    }
  },
  async writeFile(path, data) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  },
};

/** Uma importação em andamento. */
interface Job {
  token: string;
  id: string;
  mode: ImportMode;
  root: string;
  temp: string;
  final: string;
  files: Set<string>;
  bytes: number;
  startedAt: number;
  /** Último pedido desta importação (abandonada = parada há mais de `idleMs`). */
  lastActivity: number;
  /** Fim em andamento (um `finish` por vez). */
  finishing: boolean;
}

class Refusal extends Error {
  readonly status: number;
  readonly refusal: ImportRefusal;
  constructor(status: number, code: RefusalCode, message: string, suggestion?: string) {
    super(message);
    this.status = status;
    this.refusal = { code, message, ...(suggestion ? { suggestion } : {}) };
  }
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** `path` dentro de `base` (ou `null`). */
function inside(base: string, rel: string): string | null {
  const root = resolve(base);
  const full = resolve(root, ...rel.split('/'));
  const r = relative(root, full);
  return r && !r.startsWith('..') && !isAbsolute(r) ? full : null;
}

/** Arquivos (relativos, com `/`) sob `dir`, recursivo. */
async function listTree(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (abs: string, prefix: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(join(abs, e.name), rel);
      else if (e.isFile()) out.push(rel);
    }
  };
  await walk(dir, '');
  return out.sort();
}

/**
 * A pasta parece a de um JOGO ORIGINAL? (`.ppt*`/`.pps*` nela ou numa subpasta próxima, ou uma `Data/` com arquivos que
 * não são as tabelas JSON de um projeto.) Devolve o motivo em pt-BR, ou `null`. A guarda dos originais do lado do
 * servidor — ele nunca sabe onde os originais estão (o navegador os lê), então recusa a pasta que se parece com eles.
 */
export async function unsafeDestination(dir: string, depth = 2): Promise<string | null> {
  const walk = async (abs: string, level: number): Promise<string | null> => {
    let entries;
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const e of entries) {
      if (e.isFile() && PRESENTATION_FILE_RE.test(e.name))
        return `a pasta tem uma apresentação do PowerPoint (${e.name}) — os originais nunca recebem gravação`;
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const sub = join(abs, e.name);
      if (e.name.toLowerCase() === 'data') {
        const files = await listTree(sub);
        const foreign = files.find((f) => !f.toLowerCase().endsWith('.json'));
        if (foreign) return 'a pasta parece a de um jogo original (tem uma pasta Data com arquivos do jogo)';
      } else if (level < depth && !e.name.startsWith('.') && e.name !== 'assets' && e.name !== 'chapters') {
        const why = await walk(sub, level + 1);
        if (why) return why;
      }
    }
    return null;
  };
  return walk(dir, 0);
}

/** Estado do `editor.json` de uma pasta (`owned` também quando ilegível — na dúvida, não sobrescrever). */
async function editorMetaOf(dir: string): Promise<{ state: 'migrating' | 'owned'; uid?: string } | null> {
  const file = join(dir, 'editor.json');
  if (!existsSync(file)) return null;
  try {
    const m = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    const uid = typeof m['uid'] === 'string' ? m['uid'] : undefined;
    return { state: m['state'] === 'migrating' ? 'migrating' : 'owned', ...(uid ? { uid } : {}) };
  } catch {
    return { state: 'owned' };
  }
}

/** `patches/*.json` na ordem do nome, validados (a mesma regra do `loadPatchDir` da CLI). */
async function loadPatches(dir: string): Promise<{ files: string[]; patches: PatchFile[]; error?: string }> {
  const pdir = join(dir, 'patches');
  let names: string[];
  try {
    names = (await readdir(pdir)).filter((n) => n.endsWith('.json')).sort();
  } catch {
    return { files: [], patches: [] };
  }
  const patches: PatchFile[] = [];
  const seen = new Map<string, string>();
  for (const name of names) {
    let json: unknown;
    try {
      json = JSON.parse(await readFile(join(pdir, name), 'utf8'));
    } catch (e) {
      return { files: names, patches: [], error: `patches/${name}: JSON inválido (${(e as Error).message})` };
    }
    const v = validatePatchFile(json);
    if (!v.ok) {
      const first = v.errors[0];
      return { files: names, patches: [], error: `patches/${name}: ${first ? `${first.path}: ${first.message}` : ''}` };
    }
    for (const p of v.value.patches) {
      const other = seen.get(p.id);
      if (other) return { files: names, patches: [], error: `patch "${p.id}" repetido em ${other} e ${name}` };
      seen.set(p.id, name);
    }
    patches.push(v.value);
  }
  return { files: names, patches };
}

/** Lê o corpo inteiro (texto) com limite. */
async function readBodyLimited(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new Refusal(413, 'invalid', 'arquivo grande demais para uma importação');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

/** Problema de conteúdo de um arquivo de TEXTO da importação (`null` = ok). */
export function textIssue(rel: string, data: Uint8Array, mode: ImportMode): string | null {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return 'não é texto UTF-8';
  }
  if (!rel.endsWith('.json')) return null; // relatório HTML, VBA de referência
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return 'não é JSON válido';
  }
  const first = (r: { ok: boolean; errors?: { path: string; message: string }[] }): string | null =>
    r.ok
      ? null
      : (r.errors ?? [])
          .slice(0, 2)
          .map((e) => `${e.path}: ${e.message}`)
          .join('; ');
  // a mesma guarda de quem edita (PLANO_F6 §1.1; a constante ÚNICA — `f6-guard-sweep`)
  if (rel === 'project.json') return first(validateProject(json, ENGINE_ACCEPT) as never);
  if (rel.startsWith('chapters/')) return first(validateSectionFile(json, ENGINE_ACCEPT) as never);
  if (rel === 'editor.json') {
    return mode === 'new' &&
      isObj(json) &&
      json['editedBy'] === 'novelo-editor' &&
      typeof json['uid'] === 'string' &&
      json['state'] === 'migrating'
      ? null
      : 'editor.json de uma importação nova precisa ser "migrating" com uid';
  }
  if (rel === 'import/profile.json') {
    try {
      assertValidProfile(json);
      return null;
    } catch (e) {
      return `perfil inválido: ${(e as Error).message.slice(0, 200)}`;
    }
  }
  return null; // data/**, relatório JSON: JSON basta
}

/** Links físicos ao mesmo tempo na troca da reimportação. */
const LINK_CONCURRENCY = 16;

/**
 * `fn` sobre cada item, no máximo `limit` ao mesmo tempo. Na 1ª falha não começa mais nenhum, ESPERA os que já
 * estavam em andamento (nada grava depois de quem chamou desistir) e lança essa falha.
 */
export async function eachLimited<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<unknown>,
): Promise<void> {
  let next = 0;
  let failure: { error: unknown } | null = null;
  const lane = async (): Promise<void> => {
    while (!failure && next < items.length) {
      const item = items[next++] as T;
      try {
        await fn(item);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
  if (failure) throw (failure as { error: unknown }).error;
}

/** Arquivos da pasta antiga que a REIMPORTAÇÃO não leva (regravados ou restos de gravação). */
function regenerated(rel: string): boolean {
  return (
    rel === 'project.json' ||
    rel.startsWith('chapters/') ||
    rel.startsWith('import/') ||
    rel === '.novelo-save.json' ||
    rel.endsWith('.tmp') ||
    rel.endsWith('.part') ||
    /\.~[0-9a-f]+$/.test(rel)
  );
}

export function createImportRoute(deps: ImportRouteDeps = {}): EditorRoute {
  const ops: ImportFsOps = { ...DEFAULT_OPS, ...deps.ops };
  const newToken = deps.newToken ?? ((): string => randomBytes(10).toString('hex'));
  const now = deps.now ?? Date.now;
  const staleMs = deps.staleMs ?? 60 * 60 * 1000;
  const idleMs = deps.idleMs ?? 10 * 60 * 1000;
  const maxFile = deps.maxFileBytes ?? MAX_IMPORT_FILE_BYTES;
  const maxText = deps.maxTextBytes ?? MAX_IMPORT_TEXT_BYTES;
  const jobs = new Map<string, Job>();
  const busy = new Set<string>();

  async function builtins(): Promise<Readonly<Record<string, unknown>>> {
    if (deps.builtinProfiles) return deps.builtinProfiles();
    const mod = await import('@vnbobo/importer');
    return mod.BUILTIN_PROFILES as Readonly<Record<string, unknown>>;
  }

  async function builtinProfile(name: string): Promise<MacroRuleProfile | null> {
    const all = await builtins();
    if (!Object.hasOwn(all, name)) return null;
    return assertValidProfile(structuredClone(all[name]));
  }

  /**
   * Restos de uma importação que caiu: pasta temporária sem dono há mais de `staleMs` sai; pasta ANTIGA de uma troca
   * interrompida volta para o lugar (se o projeto sumiu) ou sai (se a troca terminou).
   */
  async function recover(root: string, log: (m: string) => void): Promise<void> {
    let names: string[];
    try {
      names = await readdir(root);
    } catch {
      return;
    }
    const active = new Set([...jobs.values()].map((j) => j.token));
    for (const name of names) {
      const w = parseWorkDir(name);
      if (!w || active.has(w.token)) continue;
      const abs = join(root, name);
      try {
        if (w.kind === 'old') {
          if (existsSync(join(root, w.id))) await ops.rm(abs);
          else {
            await ops.rename(abs, join(root, w.id));
            log(`importar: troca interrompida de ${w.id} desfeita (o projeto anterior voltou)`);
          }
        } else {
          const st = await stat(abs);
          if (now() - st.mtimeMs > staleMs) await ops.rm(abs);
        }
      } catch (e) {
        log(`importar: não foi possível limpar ${name}: ${(e as Error).message}`);
      }
    }
  }

  async function freeId(root: string, id: string): Promise<string> {
    let names: string[] = [];
    try {
      names = await readdir(root);
    } catch {
      // pasta de projetos ainda não existe
    }
    return uniqueSlug(id, new Set(names.map((n) => n.toLowerCase())));
  }

  async function begin(req: IncomingMessage, ctx: RouteContext): Promise<BeginResponse> {
    let body: unknown;
    try {
      body = JSON.parse((await readBodyLimited(req, 4096)).toString('utf8'));
    } catch (e) {
      if (e instanceof Refusal) throw e;
      throw new Refusal(400, 'invalid', 'pedido inválido');
    }
    const id = isObj(body) ? body['id'] : undefined;
    const mode = isObj(body) ? body['mode'] : undefined;
    if (typeof id !== 'string' || !PROJECT_ID_RE.test(id) || id.length > 64)
      throw new Refusal(400, 'invalid', 'nome de projeto inválido (letras minúsculas, números, - e _)');
    if (mode !== 'new' && mode !== 'reimport') throw new Refusal(400, 'invalid', 'modo inválido');
    const root = resolve(ctx.roots.local);
    await ops.mkdir(root);
    await recover(root, ctx.log);
    const unsafeRoot = await unsafeDestination(root, 0);
    if (unsafeRoot)
      throw new Refusal(409, 'unsafe', `A pasta de projetos não pode receber a importação: ${unsafeRoot}.`);
    for (const j of [...jobs.values()])
      if (j.id === id && !j.finishing && now() - j.lastActivity > idleMs) {
        ctx.log(`importar: importação abandonada de ${id} descartada`);
        await abort(j).catch(() => undefined);
      }
    if (busy.has(id)) throw new Refusal(409, 'busy', `"${id}" já está sendo importado.`);
    const final = join(root, id);
    const have: Record<string, number> = {};
    if (mode === 'new') {
      if (existsSync(final)) throw new Refusal(409, 'exists', `Já existe um projeto "${id}".`, await freeId(root, id));
    } else {
      if (!existsSync(join(final, 'project.json'))) throw new Refusal(409, 'missing', `O projeto "${id}" não existe.`);
      const meta = await editorMetaOf(final);
      if (meta?.state === 'owned')
        throw new Refusal(
          409,
          'owned',
          'A migração deste projeto foi concluída: ele é do editor agora e reimportar apagaria o que foi feito nele. Use "Importar como cópia".',
          await freeId(root, `${id}-copia`),
        );
      const project = await ctx.loadProject(final);
      if (!project?.import)
        throw new Refusal(409, 'notImported', 'Este projeto não veio de uma importação do PowerPoint.');
      const unsafe = await unsafeDestination(final);
      if (unsafe) throw new Refusal(409, 'unsafe', `O projeto não pode receber a reimportação: ${unsafe}.`);
      for (const rel of await listTree(join(final, 'assets'))) {
        if (rel.includes('/')) continue;
        const st = await stat(join(final, 'assets', rel)).catch(() => null);
        if (st?.isFile()) have[rel] = st.size;
      }
    }
    const token = newToken();
    if (!TOKEN_RE.test(token)) throw new Error('token inválido');
    const temp = join(root, tempDirName(id, token));
    await ops.mkdir(temp);
    jobs.set(token, {
      token,
      id,
      mode,
      root,
      temp,
      final,
      files: new Set(),
      bytes: 0,
      startedAt: now(),
      lastActivity: now(),
      finishing: false,
    });
    busy.add(id);
    return { token, id, mode, have };
  }

  function jobOf(token: string | undefined): Job {
    const job = token ? jobs.get(token) : undefined;
    if (!job) throw new Refusal(404, 'invalid', 'importação desconhecida ou já encerrada');
    job.lastActivity = now();
    return job;
  }

  async function putFile(req: IncomingMessage, job: Job, rel: string): Promise<void> {
    if (job.finishing) throw new Refusal(409, 'busy', 'a importação já está terminando');
    if (!isImportPath(rel, job.mode)) throw new Refusal(403, 'invalid', `a importação não grava ${rel}`);
    const abs = inside(job.temp, rel);
    if (!abs) throw new Refusal(400, 'invalid', 'caminho inválido');
    // sem o atraso de Nagle (no Windows, PUT seguido + ACK atrasado custava ~80 ms por pedido — medido pela I1)
    req.socket.setNoDelay(true);
    const asset = ASSET_PATH_RE.exec(rel);
    if (asset) {
      if (DENIED_ASSET_EXT_RE.test(asset[2] as string))
        throw new Refusal(403, 'invalid', `extensão não aceita como asset: .${asset[2]}`);
      const hash = createHash('sha256');
      let size = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _enc, done) {
          size += chunk.length;
          if (size > maxFile) return done(new Refusal(413, 'invalid', 'arquivo maior que 512 MiB numa importação'));
          hash.update(chunk);
          done(null, chunk);
        },
      });
      const part = `${abs}.part`;
      await mkdir(dirname(abs), { recursive: true });
      try {
        await pipeline(req, counter, createWriteStream(part));
      } catch (e) {
        await rm(part, { force: true });
        throw e instanceof Refusal ? e : new Refusal(400, 'invalid', `envio interrompido: ${(e as Error).message}`);
      }
      if (!hash.digest('hex').startsWith(asset[1] as string)) {
        await rm(part, { force: true });
        throw new Refusal(422, 'invalid', `${rel}: o nome do asset não é o SHA-256 dos bytes`);
      }
      await ops.rename(part, abs);
      job.bytes += size;
    } else {
      const data = await readBodyLimited(req, maxText);
      const issue = textIssue(rel, data, job.mode);
      if (issue) throw new Refusal(422, 'invalid', `${rel}: ${issue}`);
      await ops.writeFile(abs, data);
      job.bytes += data.length;
    }
    job.files.add(rel);
    job.lastActivity = now();
  }

  /** O que falta para a pasta temporária ser um projeto inteiro (`null` = completo). */
  async function missingOf(job: Job): Promise<string | null> {
    const pj = join(job.temp, 'project.json');
    if (!existsSync(pj)) return 'project.json';
    const project = JSON.parse(await readFile(pj, 'utf8')) as Project;
    for (const c of project.chapters)
      for (const s of c.sections) {
        const p = inside(job.temp, s.file);
        if (!p || !existsSync(p)) return s.file;
      }
    for (const entry of Object.values(project.assets)) {
      const p = inside(job.temp, entry.file);
      if (p && existsSync(p)) continue;
      const old = job.mode === 'reimport' ? inside(job.final, entry.file) : null;
      if (old && existsSync(old)) continue;
      return entry.file;
    }
    return null;
  }

  async function finish(job: Job): Promise<FinishResponse> {
    if (job.finishing) throw new Refusal(409, 'busy', 'a importação já está terminando');
    job.finishing = true;
    const t0 = performance.now();
    try {
      const missing = await missingOf(job);
      if (missing)
        throw new Refusal(409, 'incomplete', `A importação não terminou de gravar (${missing}); nada foi trocado.`);
      let kept = 0;
      if (job.mode === 'new') {
        if (existsSync(job.final)) throw new Refusal(409, 'exists', `Já existe um projeto "${job.id}".`);
        await ops.rename(job.temp, job.final);
      } else {
        if ((await editorMetaOf(job.final))?.state === 'owned')
          throw new Refusal(409, 'owned', 'A migração deste projeto foi concluída enquanto a importação rodava.');
        // a pasta nova recebe o que a antiga tinha e a importação não regrava (links físicos: sem copiar mídia).
        // `LINK_CONCURRENCY` ao mesmo tempo: no Windows cada link é uma ida ao disco — 800 em fila 3,0–6,5 s × 16 juntos
        // 0,5–0,6 s (medido, 18/10). A pasta antiga não muda até a troca: falhar aqui = descartar a nova.
        const pending: { from: string; to: string }[] = [];
        for (const rel of await listTree(job.final)) {
          if (regenerated(rel)) continue;
          const to = inside(job.temp, rel);
          if (!to || existsSync(to)) continue; // o que a importação gravou de novo vale (tabelas de `data/`)
          pending.push({ from: join(job.final, ...rel.split('/')), to });
        }
        await eachLimited(pending, LINK_CONCURRENCY, (p) => ops.link(p.from, p.to));
        kept = pending.length;
        const old = join(job.root, oldDirName(job.id, job.token));
        await ops.rename(job.final, old);
        try {
          await ops.rename(job.temp, job.final);
        } catch (e) {
          // a nova não entrou: a antiga volta (nada pela metade)
          await ops.rename(old, job.final);
          throw e;
        }
        try {
          await ops.rm(old);
        } catch {
          // fica para o `recover` do próximo pedido (o projeto novo já está no lugar)
        }
      }
      jobs.delete(job.token);
      busy.delete(job.id);
      return {
        id: job.id,
        mode: job.mode,
        files: job.files.size,
        bytes: job.bytes,
        kept,
        ms: Math.round(performance.now() - t0),
      };
    } finally {
      job.finishing = false;
    }
  }

  async function abort(job: Job): Promise<void> {
    jobs.delete(job.token);
    busy.delete(job.id);
    await ops.rm(job.temp);
  }

  /** Perfil "do projeto": `import/profile.json` → catálogo (repositório) → embutido pelo nome. */
  async function resolveProfile(
    dir: string,
    id: string,
    project: Project,
    ctx: RouteContext,
  ): Promise<{ profile?: ResolvedProfile; error?: string }> {
    const wanted = project.import?.profile;
    if (!wanted) return { error: 'o projeto não diz qual perfil usou' };
    const own = join(dir, 'import', 'profile.json');
    if (existsSync(own)) {
      try {
        const p = assertValidProfile(JSON.parse(await readFile(own, 'utf8')));
        if (p.id === wanted) return { profile: { from: 'project', id: p.id, profile: p } };
      } catch (e) {
        return { error: `import/profile.json inválido: ${(e as Error).message.slice(0, 200)}` };
      }
    }
    const catalogPath = deps.catalogPath === undefined ? join(ctx.repoRoot, 'local', 'games.json') : deps.catalogPath;
    if (catalogPath && existsSync(catalogPath)) {
      try {
        const catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as Record<string, unknown>;
        const game = catalog[id];
        const ref = isObj(game) && typeof game['profile'] === 'string' ? game['profile'] : undefined;
        if (ref) {
          const builtin = await builtinProfile(ref);
          if (builtin) return { profile: { from: 'catalog', id: builtin.id, profile: builtin } };
          const file = isAbsolute(ref) ? ref : resolve(dirname(catalogPath), ref);
          const p = assertValidProfile(JSON.parse(await readFile(file, 'utf8')));
          return { profile: { from: 'catalog', id: p.id, profile: p } };
        }
      } catch (e) {
        return { error: `perfil do catálogo: ${(e as Error).message.slice(0, 200)}` };
      }
    }
    const builtin = await builtinProfile(wanted);
    if (builtin) return { profile: { from: 'builtin', id: builtin.id, profile: builtin } };
    return { error: `perfil "${wanted}" não encontrado neste computador` };
  }

  async function info(ctx: RouteContext, id: string): Promise<ProjectImportInfo> {
    const dir = ctx.projectDir('local', id);
    const project = dir ? await ctx.loadProject(dir) : null;
    if (!dir || !project) return { id, exists: false, state: null, patches: [], patchFiles: [] };
    const meta = await editorMetaOf(dir);
    const resolved = await resolveProfile(dir, id, project, ctx);
    const patches = await loadPatches(dir);
    return {
      id,
      exists: true,
      state: meta?.state ?? null,
      ...(meta?.uid ? { uid: meta.uid } : {}),
      title: project.title,
      ...(project.import ? { import: project.import } : {}),
      chapters: project.chapters.map((c) => ({ id: c.id, title: c.title })),
      ...(resolved.profile ? { profile: resolved.profile } : {}),
      ...(resolved.error ? { profileError: resolved.error } : {}),
      patches: patches.patches,
      patchFiles: patches.files,
      ...(patches.error ? { patchError: patches.error } : {}),
    };
  }

  async function handle(req: IncomingMessage, res: ServerResponse, ctx: RouteContext): Promise<void> {
    const method = req.method ?? 'GET';
    const reading = method === 'GET' || method === 'HEAD';
    const json = (status: number, body: unknown): void => ctx.send(status, JSON.stringify(body), JSON_TYPE);
    const [area, a, b, ...rest] = ctx.parts;
    try {
      if (area === 'profile' && a && b === undefined) {
        if (!reading) return ctx.send(405, 'somente leitura');
        const p = await builtinProfile(a);
        return p ? json(200, p) : ctx.send(404, 'perfil desconhecido');
      }
      if (area !== 'local') return ctx.send(404, 'rota desconhecida');
      if (reading) {
        if (a && PROJECT_ID_RE.test(a) && b === 'info' && !rest.length) return json(200, await info(ctx, a));
        if (a && PROJECT_ID_RE.test(a) && (b === 'report' || b === 'report.html') && !rest.length) {
          const dir = ctx.projectDir('local', a);
          const html = b === 'report.html';
          const file = dir ? join(dir, 'import', html ? 'report.html' : 'report.json') : null;
          if (!file || !existsSync(file)) return ctx.send(404, 'relatório não encontrado');
          res.statusCode = 200;
          res.setHeader('Content-Type', html ? 'text/html; charset=utf-8' : JSON_TYPE);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'no-store');
          // o relatório cita nomes e textos do PowerPoint: página ESTÁTICA, sem script nenhum
          if (html)
            res.setHeader(
              'Content-Security-Policy',
              "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'",
            );
          if (method === 'HEAD') return void res.end();
          return void createReadStream(file).pipe(res);
        }
        return ctx.send(405, 'use POST');
      }
      if (!ctx.trusted) return ctx.send(403, 'só o editor aberto neste computador pode importar');
      if (a === 'begin' && b === undefined && method === 'POST') return json(200, await begin(req, ctx));
      if (a && TOKEN_RE.test(a)) {
        const job = jobOf(a);
        if (b === 'file' && method === 'PUT' && rest.length) {
          await putFile(req, job, rest.join('/'));
          return ctx.send(204, '');
        }
        if (b === 'finish' && method === 'POST' && !rest.length) return json(200, await finish(job));
        if (b === 'abort' && method === 'POST' && !rest.length) {
          await abort(job);
          return ctx.send(204, '');
        }
      }
      return ctx.send(404, 'ação desconhecida');
    } catch (e) {
      if (e instanceof Refusal) return json(e.status, e.refusal);
      ctx.log(`importar: ${(e as Error).message}`);
      return json(500, { code: 'invalid', message: `A gravação da importação falhou: ${(e as Error).message}` });
    }
  }

  return { prefix: 'import', handle };
}

/** A rota montada pelo despachante (quando o gancho estiver aplicado — editor/CONTRACT.md, seção I2). */
export const ROUTE: EditorRoute = createImportRoute();

/** (Testes) pastas de trabalho de importação numa pasta de projetos. */
export async function workDirsIn(root: string): Promise<string[]> {
  try {
    return (await readdir(root)).filter((n) => parseWorkDir(n) !== null);
  } catch {
    return [];
  }
}
