/**
 * Fonte do servidor local do editor (`dev/project-server.ts`). Rotas (contrato com o servidor):
 *
 *   GET    /__vnbobo/api/projects                     → DevProjectInfo[]
 *   POST   /__vnbobo/api/projects   {root, id}        → cria a pasta vazia (Novo projeto)
 *   POST   /__vnbobo/api/projects/copy {from, to}      → copia a pasta inteira (Salvar como)
 *   GET    /__vnbobo/<raiz>/<id>/<arquivo>.json       → project.json, chapters/…, data/…
 *   GET    /__vnbobo/<raiz>/<id>/image/<variantKey>   → imagem com operações de cor assadas (`?w=` = reduzida)
 *   GET    /__vnbobo/<raiz>/<id>/media/<assetId>      → arquivo original do asset
 *   GET    /__vnbobo/<raiz>/<id>/fonts.css            → @font-face das fontes livres do projeto
 *   GET    /__vnbobo/<raiz>/<id>/fs/<caminho>         → bytes; 204 = não existe (`?hash=1` → {sha256}; `?list=1` → caminhos)
 *   PUT    /__vnbobo/<raiz>/<id>/fs/<caminho>         → grava (validado no servidor)
 *   DELETE /__vnbobo/<raiz>/<id>/fs/<caminho>         → apaga
 *   POST   /__vnbobo/<raiz>/<id>/fs/<caminho>.tmp?op=move → troca o `.tmp` pelo destino
 *   POST   /__vnbobo/<raiz>/<id>/fs/?op=commit        → commit em duas fases inteiro no servidor (`commit-batch.ts`)
 *
 * `<raiz>` = `local` (`local/projects/`, grava) ou `fixture` (`packages/format/fixtures/`, SOMENTE
 * LEITURA — exemplo embutido: "Salvar como…"). Toda escrita leva o cabeçalho `X-VNbobo-Editor: 1`
 * (o servidor exige também mesma origem — `isTrustedWrite`).
 */
import { imageVariantKey, type ImageRef } from '@vnbobo/format';
import type { ProjectFs } from './fs.ts';
import { commitBodyBlob } from './commit-batch.ts';
import { assertSafePath } from './fs.ts';
import { familiesCssUrl, writerOf, type ProjectSource } from './source.ts';
import { switchable, type SwitchableSource } from './switchable.ts';
import { serverFetch } from '../app/host.ts';

export const DEV_API = '/__vnbobo';
/** Cabeçalho que só o editor manda (o servidor recusa escrita sem ele). */
export const EDITOR_WRITE_HEADER = 'X-VNbobo-Editor';

export type DevRoot = 'local' | 'fixture';

export interface DevProjectInfo {
  root: DevRoot;
  id: string;
  title: string;
  chapters: { id: string; title: string; slides: number }[];
  slides: number;
  /** Estado do `editor.json` (ausente = nunca gravado pelo editor). */
  editor?: 'migrating' | 'owned';
  /** Projeto importado (`Project.import`). */
  imported?: boolean;
  /** Projeto gerado do roteiro (`vnbobo roteiro`, F8.03c). */
  generated?: boolean;
}

/** Lista os projetos que o servidor local enxerga (vazio se não houver servidor). */
export async function listDevProjects(fetcher: typeof fetch = serverFetch): Promise<DevProjectInfo[]> {
  try {
    const r = await fetcher(`${DEV_API}/api/projects`);
    if (!r.ok) return [];
    return (await r.json()) as DevProjectInfo[];
  } catch {
    return [];
  }
}

/**
 * Pasta da pasta de projetos que TEM um projeto mas não entra na lista (W17, ROB-03 — `dev/project-server.ts`
 * `IgnoredFolder`): nome que não serve de ID, ou o projeto uma pasta abaixo (zip extraído com "Extrair Tudo").
 */
export interface IgnoredDevFolder {
  folder: string;
  /** `legacy` (W19): o projeto está em `Documentos\Novelo`, a pasta de quando o VNbobo se chamava Novelo. */
  reason: 'name' | 'nested' | 'legacy';
  inner?: string;
  suggestion: string;
  title?: string;
}

/** As pastas com projeto que a lista deixa de fora (vazio sem servidor, ou servidor antigo sem a rota). */
export async function listIgnoredDevFolders(fetcher: typeof fetch = serverFetch): Promise<IgnoredDevFolder[]> {
  try {
    const r = await fetcher(`${DEV_API}/api/projects/ignored`);
    if (!r.ok) return [];
    const list = (await r.json()) as unknown;
    return Array.isArray(list) ? (list as IgnoredDevFolder[]) : [];
  } catch {
    return [];
  }
}

/** O que fazer com uma pasta deixada de fora (pt-BR, para a tela Abrir). */
export function ignoredFolderAdvice(f: IgnoredDevFolder): string {
  const what = f.title ? `o projeto "${f.title}"` : 'um projeto';
  if (f.reason === 'legacy') {
    const name = f.suggestion === f.folder ? '' : ` com o nome "${f.suggestion}"`;
    return `A pasta "${f.folder}" tem ${what}, mas está em Documentos\\Novelo — a pasta dos jogos de quando o VNbobo se chamava Novelo. Agora os jogos ficam em Documentos\\VNbobo: mova a pasta "${f.folder}" para lá${name} e abra esta página de novo.`;
  }
  if (f.reason === 'nested') {
    const inner = f.inner ?? '';
    const move =
      f.suggestion === inner
        ? `Mova a pasta "${inner}" para fora`
        : `Mova a pasta "${inner}" para fora e renomeie-a para "${f.suggestion}"`;
    return `A pasta "${f.folder}" tem ${what} dentro de outra pasta ("${f.folder}\\${inner}") — o "Extrair Tudo" do Windows cria pasta dentro de pasta. ${move} (direto na pasta dos projetos do VNbobo) e abra esta página de novo.`;
  }
  return `A pasta "${f.folder}" tem ${what}, mas o nome da pasta não serve (só letras minúsculas sem acento, números e "-"). Renomeie a pasta para "${f.suggestion}" e abra esta página de novo.`;
}

async function failure(r: Response, what: string): Promise<Error> {
  let detail = '';
  try {
    detail = (await r.text()).slice(0, 300);
  } catch {
    // sem corpo
  }
  // W17 (ROB-04): a falha do DISCO (500) vai com o motivo do servidor — já em pt-BR — sem o código HTTP no meio; as
  // outras (recusas do protocolo: 403, 409…) como antes
  if (r.status === 500 && detail) return new Error(`${what}: ${detail}`);
  return new Error(`${what} (${r.status}${detail ? `: ${detail}` : ''})`);
}

/** Cria a pasta de um projeto novo no servidor (falha se já existir). */
export async function createDevProject(root: DevRoot, id: string, fetcher: typeof fetch = serverFetch): Promise<void> {
  const r = await fetcher(`${DEV_API}/api/projects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [EDITOR_WRITE_HEADER]: '1' },
    body: JSON.stringify({ root, id }),
  });
  if (!r.ok) throw await failure(r, `Não foi possível criar a pasta do projeto "${id}"`);
}

/** Copia a pasta de um projeto para `to` (Salvar como); o servidor recusa se `to` existir. */
export async function copyDevProject(
  from: { root: DevRoot; id: string },
  to: string,
  fetcher: typeof fetch = serverFetch,
): Promise<{ files: number; bytes: number }> {
  const r = await fetcher(`${DEV_API}/api/projects/copy`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [EDITOR_WRITE_HEADER]: '1' },
    body: JSON.stringify({ from, to }),
  });
  if (!r.ok) throw await failure(r, `Não foi possível copiar o projeto para "${to}"`);
  return (await r.json()) as { files: number; bytes: number };
}

/** `Server-Timing: a;dur=1.5, b;dur=2` → `{ a: 1.5, b: 2 }`. */
export function parseServerTiming(header: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of (header ?? '').split(',')) {
    const m = /^\s*([\w-]+)\s*;\s*dur=([\d.]+)/.exec(part);
    if (m) out[m[1] as string] = Number(m[2]);
  }
  return out;
}

/** `ProjectFs` sobre as rotas `fs/` do servidor. */
export function devFs(base: string, fetcher: typeof fetch = serverFetch): ProjectFs {
  const url = (path: string, q = ''): string => {
    assertSafePath(path);
    return `${base}/fs/${path.split('/').map(encodeURIComponent).join('/')}${q}`;
  };
  const write = { [EDITOR_WRITE_HEADER]: '1' };
  return {
    // o servidor valida cada arquivo (`dev/project-write.ts` `contentIssue`) e faz o commit inteiro
    validates: true,
    async commit(files, remove) {
      const r = await fetcher(`${base}/fs/?op=commit`, {
        method: 'POST',
        headers: { ...write, 'content-type': 'application/octet-stream' },
        body: commitBodyBlob(files, remove),
      });
      if (!r.ok) throw await failure(r, 'Não foi possível gravar');
      return { serverMs: parseServerTiming(r.headers.get('server-timing')) };
    },
    // gravação em dois pedidos: o servidor confere/valida/grava os `.tmp` enquanto o editor confere a
    // integridade; depois o commit (`finish`) ou o desfazer (`abort`)
    async prepare(files, remove, expect) {
      const r = await fetcher(`${base}/fs/?op=prepare`, {
        method: 'POST',
        headers: { ...write, 'content-type': 'application/octet-stream' },
        body: commitBodyBlob(files, remove, expect),
      });
      if (r.status === 409 && (r.headers.get('content-type') ?? '').startsWith('application/json'))
        return { conflicts: ((await r.json()) as { conflicts: string[] }).conflicts };
      if (!r.ok) throw await failure(r, 'Não foi possível gravar');
      const { token } = (await r.json()) as { token: string };
      return { token, serverMs: parseServerTiming(r.headers.get('server-timing')) };
    },
    async finish(token) {
      const r = await fetcher(`${base}/fs/?op=finish&token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: write,
      });
      if (!r.ok) throw await failure(r, 'Não foi possível concluir a gravação');
      return { serverMs: parseServerTiming(r.headers.get('server-timing')) };
    },
    async abort(token) {
      const r = await fetcher(`${base}/fs/?op=abort&token=${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: write,
      });
      if (!r.ok && r.status !== 409) throw await failure(r, 'Não foi possível desfazer a gravação');
    },
    async read(path) {
      const r = await fetcher(url(path), { cache: 'no-store' });
      // 204 = o arquivo não existe (o servidor não responde 404 a leituras opcionais)
      if (r.status === 204 || r.status === 404) return null;
      if (!r.ok) throw await failure(r, `Não foi possível ler ${path}`);
      return new Uint8Array(await r.arrayBuffer());
    },
    async write(path, data) {
      const r = await fetcher(url(path), {
        method: 'PUT',
        headers: { ...write, 'content-type': 'application/octet-stream' },
        // `Blob`: o `fetch` não copia os bytes na página (ver `commitBodyBlob`)
        body: new Blob([data as BlobPart]),
      });
      if (!r.ok) throw await failure(r, `Não foi possível gravar ${path}`);
    },
    async move(from, to) {
      const r = await fetcher(url(from, `?op=move&to=${encodeURIComponent(to)}`), { method: 'POST', headers: write });
      if (!r.ok) throw await failure(r, `Não foi possível trocar ${to}`);
    },
    async remove(path) {
      const r = await fetcher(url(path), { method: 'DELETE', headers: write });
      if (!r.ok && r.status !== 404) throw await failure(r, `Não foi possível apagar ${path}`);
    },
    async list(dir) {
      const r = await fetcher(`${base}/fs/${dir ? `${dir.split('/').map(encodeURIComponent).join('/')}` : ''}?list=1`, {
        cache: 'no-store',
      });
      if (!r.ok) throw await failure(r, `Não foi possível listar ${dir || 'a pasta'}`);
      return (await r.json()) as string[];
    },
    async hash(path) {
      const r = await fetcher(url(path, '?hash=1'), { cache: 'no-store' });
      if (!r.ok) throw await failure(r, `Não foi possível conferir ${path}`);
      return ((await r.json()) as { sha256: string | null }).sha256;
    },
  };
}

/** Faixas de largura das miniaturas (poucas variantes no cache do servidor). */
const THUMB_WIDTHS = [96, 160, 240, 320, 480, 640];
const thumbWidth = (px: number): number => THUMB_WIDTHS.find((w) => w >= px) ?? THUMB_WIDTHS.at(-1)!;

/** A fonte crua do servidor (sem o embrulho trocável). */
export function createRawDevSource(
  root: DevRoot,
  id: string,
  fetcher: typeof fetch = serverFetch,
): ProjectSource & { root: DevRoot; id: string } {
  const base = `${DEV_API}/${root}/${encodeURIComponent(id)}`;
  const fs = root === 'fixture' ? null : devFs(base, fetcher);
  // F6 (L01): as LEITURAS pelas rotas `fs/` valem também no exemplo embutido (só a escrita é recusada lá)
  const reader = fs ?? devFs(base, fetcher);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  return {
    kind: 'dev',
    root,
    id,
    key: `dev:${root}/${id}`,
    label: root === 'fixture' ? `${id} (exemplo)` : `${id} (local)`,
    async readJson(path) {
      const r = await fetcher(`${base}/${path.split('/').map(encodeURIComponent).join('/')}`);
      if (!r.ok) throw new Error(`Não foi possível ler ${path} (${r.status}).`);
      return (await r.json()) as unknown;
    },
    async readText(path) {
      const data = await reader.read(path);
      return data ? decoder.decode(data) : null;
    },
    listFiles: (dir) => (reader.list as NonNullable<ProjectFs['list']>)(dir),
    imageUrl(ref: ImageRef, _displayPt, opts) {
      const w = opts?.maxWidthPx ? `?w=${thumbWidth(opts.maxWidthPx)}` : '';
      return `${base}/image/${encodeURIComponent(imageVariantKey(ref))}${w}`;
    },
    mediaUrl(asset) {
      return `${base}/media/${encodeURIComponent(asset)}`;
    },
    fontCssUrl() {
      return `${base}/fonts.css`;
    },
    fontCssUrlFor: (families) => familiesCssUrl(`${DEV_API}/api/fonts.css`, families),
    fs,
    ...(fs
      ? {}
      : { readOnlyReason: 'Este é um exemplo embutido, somente leitura: use Salvar como… para criar uma cópia sua.' }),
    writer: writerOf(fs),
  };
}

// --- entrega de uma fonte à janela (contorno: ver `switchable.ts`) ------------------------------------

const handoffs = new Map<string, ProjectSource>();
let handoffSeq = 0;
const HANDOFF_PREFIX = '~vnbobo-handoff-';

/**
 * Registra uma fonte qualquer (pasta do computador, projeto novo) para a janela abrir pelo caminho
 * de sempre (`onOpen({ root, id })` da tela inicial → `createDevSource`). Devolve o `id` a passar.
 */
export function handoffSource(source: ProjectSource): string {
  const id = `${HANDOFF_PREFIX}${++handoffSeq}`;
  handoffs.set(id, source);
  return id;
}

/**
 * Fonte para a janela: a do servidor local (`<raiz>/<id>`) ou uma entregue por `handoffSource` —
 * sempre TROCÁVEL (o E02 abre outra pasta sem a janela precisar mudar de objeto).
 */
export function createDevSource(root: DevRoot, id: string, fetcher: typeof fetch = serverFetch): SwitchableSource {
  const handed = handoffs.get(id);
  if (handed) {
    handoffs.delete(id);
    return switchable(handed);
  }
  return switchable(createRawDevSource(root, id, fetcher));
}

/** A fonte crua por trás de uma trocável do servidor (`null` se não é do servidor). */
export function devLocation(source: ProjectSource | null | undefined): { root: DevRoot; id: string } | null {
  const raw = (source as Partial<SwitchableSource> | null | undefined)?.target ?? source;
  const r = raw as Partial<{ root: DevRoot; id: string; kind: string }> | null | undefined;
  return r && r.kind === 'dev' && r.root && r.id ? { root: r.root, id: r.id } : null;
}
