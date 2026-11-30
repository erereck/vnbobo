/**
 * Cliente da rota de PUBLICAR do servidor local (E13; `dev/publish-route.ts`, conversa em
 * `protocol.ts`). Os POST levam o cabeçalho do editor (`X-VNbobo-Editor: 1` — `isTrustedWrite`). O
 * build chega em NDJSON: cada linha vira um evento na hora (progresso em fluxo).
 */
import { DEV_API, EDITOR_WRITE_HEADER, type DevRoot } from '../io/dev-source.ts';
import type { PublishEvent, PublishStatus, SavesResponse, ZipResult } from './protocol.ts';
import { serverFetch } from '../app/host.ts';

export interface PublishTarget {
  readonly root: DevRoot;
  readonly id: string;
}

export interface PublishClient {
  status(t: PublishTarget): Promise<PublishStatus>;
  saves(t: PublishTarget): Promise<SavesResponse>;
  /** Roda o build; cada evento chega por `onEvent`. Resolve com o último (`done`/`refused`). */
  build(t: PublishTarget, onEvent: (e: PublishEvent) => void): Promise<PublishEvent>;
  zip(t: PublishTarget): Promise<ZipResult>;
  /** URL para BAIXAR o .zip exportado (link do navegador). */
  zipUrl(t: PublishTarget): string;
  open(t: PublishTarget, what: 'site' | 'zip' | 'itch'): Promise<void>;
  serve(t: PublishTarget): Promise<string>;
}

const base = (t: PublishTarget): string => `${DEV_API}/publish/${t.root}/${encodeURIComponent(t.id)}`;

/** Lê um corpo NDJSON aos pedaços, chamando `onLine` a cada linha completa. */
export async function readNdjson(body: ReadableStream<Uint8Array>, onLine: (value: unknown) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const flush = (final: boolean): void => {
    let nl = buf.indexOf('\n');
    while (nl >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onLine(JSON.parse(line) as unknown);
      nl = buf.indexOf('\n');
    }
    if (final && buf.trim()) {
      onLine(JSON.parse(buf) as unknown);
      buf = '';
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    flush(false);
  }
  buf += decoder.decode();
  flush(true);
}

async function failText(r: Response): Promise<string> {
  const text = await r.text().catch(() => '');
  if (r.status === 404 && !text) return 'O servidor do VNbobo não tem a publicação (versão antiga?).';
  return text || `erro ${r.status}`;
}

export function createPublishClient(fetcher: typeof fetch = serverFetch): PublishClient {
  const post = (url: string, body?: unknown): Promise<Response> =>
    fetcher(url, {
      method: 'POST',
      headers: { [EDITOR_WRITE_HEADER]: '1', 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  const getJson = async <T>(url: string): Promise<T> => {
    const r = await fetcher(url);
    if (!r.ok) throw new Error(await failText(r));
    return (await r.json()) as T;
  };
  return {
    status: (t) => getJson<PublishStatus>(`${base(t)}/status`),
    saves: (t) => getJson<SavesResponse>(`${base(t)}/saves`),
    async build(t, onEvent) {
      const r = await post(`${base(t)}/build`);
      if (!r.ok || !r.body) throw new Error(await failText(r));
      let last: PublishEvent | null = null;
      await readNdjson(r.body, (v) => {
        const e = v as PublishEvent;
        // um `done` vale: o site foi gerado (nada que chegue depois o desfaz — servidor antigo mandava
        // uma recusa da LIMPEZA depois do `done`)
        if (e.t === 'done' || (e.t === 'refused' && last?.t !== 'done')) last = e;
        onEvent(e);
      });
      if (!last) throw new Error('A publicação parou sem terminar (o servidor do VNbobo foi fechado?).');
      return last;
    },
    async zip(t) {
      const r = await post(`${base(t)}/zip`);
      if (!r.ok) throw new Error(await failText(r));
      return (await r.json()) as ZipResult;
    },
    zipUrl: (t) => `${base(t)}/zip`,
    async open(t, what) {
      const r = await post(`${base(t)}/open`, { what });
      if (!r.ok) throw new Error(await failText(r));
    },
    async serve(t) {
      const r = await post(`${base(t)}/serve`);
      if (!r.ok) throw new Error(await failText(r));
      return ((await r.json()) as { url: string }).url;
    },
  };
}
