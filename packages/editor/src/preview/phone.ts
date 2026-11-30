/**
 * "Jogar no Celular" no NAVEGADOR (E12): conversa com a rota `dev/preview-route.ts` do servidor
 * local (contrato em `phone-protocol.ts`) e monta o que vai para o celular — o que difere do que está
 * GRAVADO (`changedSince`): o `project.json` em memória, se mudou, e as seções alteradas. Nada é
 * gravado no projeto (importado "em migração" também testa no celular).
 */
import type { SectionFile, SlideId } from '@vnbobo/format';
import { changedSince, sectionFileOf, sectionKey, type EditorDoc } from '../doc/model.ts';
import { EDITOR_WRITE_HEADER } from '../io/dev-source.ts';
import { PHONE_API, type PhonePush, type PhoneStart, type PhoneStatus } from './phone-protocol.ts';
import { serverFetch } from '../app/host.ts';

/** Diferença do documento para o gravado (o que o celular precisa ver por cima dos arquivos). */
export function phonePayload(doc: EditorDoc, saved: EditorDoc | null): Omit<PhonePush, 'session' | 'slide'> {
  if (!saved) return { project: doc.project, sections: allSections(doc) };
  const ch = changedSince(saved, doc);
  const changed = new Set(ch.sections);
  const sections: SectionFile[] = [];
  for (const c of doc.project.chapters)
    for (const s of c.sections) {
      if (!changed.has(sectionKey(c.id, s.id))) continue;
      const f = sectionFileOf(doc, c.id, s.id);
      if (f) sections.push(f);
    }
  return { project: ch.project ? doc.project : null, sections };
}

function allSections(doc: EditorDoc): SectionFile[] {
  const out: SectionFile[] = [];
  for (const c of doc.project.chapters)
    for (const s of c.sections) {
      const f = sectionFileOf(doc, c.id, s.id);
      if (f) out.push(f);
    }
  return out;
}

async function failure(r: Response, what: string): Promise<Error> {
  let detail = '';
  try {
    detail = (await r.text()).slice(0, 300);
  } catch {
    // sem corpo
  }
  return new Error(detail ? `${what}: ${detail}` : `${what} (${r.status})`);
}

const HEADERS = { 'content-type': 'application/json', [EDITOR_WRITE_HEADER]: '1' } as const;

export interface PhoneClient {
  start(root: string, id: string): Promise<PhoneStart>;
  push(push: PhonePush): Promise<PhoneStatus>;
  status(session: string): Promise<PhoneStatus>;
  stop(session: string): Promise<void>;
}

/** Cliente das rotas `/__vnbobo/preview/*` (o `fetch` é injetável nos testes). */
export function phoneClient(fetcher: typeof fetch = serverFetch): PhoneClient {
  return {
    async start(root, id) {
      const r = await fetcher(`${PHONE_API}/start`, {
        method: 'POST',
        headers: HEADERS,
        body: JSON.stringify({ root, id }),
      });
      if (!r.ok) throw await failure(r, 'Não foi possível abrir a prévia na rede');
      return (await r.json()) as PhoneStart;
    },
    async push(push) {
      const r = await fetcher(`${PHONE_API}/push`, {
        method: 'POST',
        headers: HEADERS,
        // sem indentação: as seções do SUB indentadas passam de 2 MB cada
        body: JSON.stringify(push),
      });
      if (!r.ok) throw await failure(r, 'Não foi possível mandar as alterações ao celular');
      return (await r.json()) as PhoneStatus;
    },
    async status(session) {
      const r = await fetcher(`${PHONE_API}/status?session=${encodeURIComponent(session)}`, {
        headers: { [EDITOR_WRITE_HEADER]: '1' },
        cache: 'no-store',
      });
      if (!r.ok) throw await failure(r, 'A prévia na rede não responde');
      return (await r.json()) as PhoneStatus;
    },
    async stop(session) {
      await fetcher(`${PHONE_API}/stop`, {
        method: 'POST',
        headers: HEADERS,
        body: JSON.stringify({ session }),
        keepalive: true,
      }).catch(() => undefined);
    },
  };
}

/**
 * Duas diferenças iguais (mesmo `project.json` e as mesmas seções com os mesmos slides — por
 * REFERÊNCIA, barato graças ao documento imutável)? A hidratação das seções em segundo plano troca o
 * documento sem mudar o que o celular vê: sem isto, cada seção lida recarregaria o celular.
 */
export function samePayload(
  a: Pick<PhonePush, 'project' | 'sections' | 'scripts'> | null,
  b: Pick<PhonePush, 'project' | 'sections' | 'scripts'>,
): boolean {
  if (!a || a.project !== b.project || a.sections.length !== b.sections.length) return false;
  if (!sameScripts(a.scripts, b.scripts)) return false;
  return a.sections.every((s, i) => {
    const t = b.sections[i];
    return (
      !!t &&
      s.chapter === t.chapter &&
      s.section === t.section &&
      s.slides.length === t.slides.length &&
      s.slides.every((x, k) => x === t.slides[k])
    );
  });
}

/**
 * Envio completo (com o slide atual do editor). `scripts` (F6, L11) = os scripts do autor quando o projeto tem a
 * confiança do navegador — quem chama decide (`code/trust.ts`); sem ele, o celular joga sem os scripts.
 */
export function phonePush(
  session: string,
  doc: EditorDoc,
  saved: EditorDoc | null,
  slide: SlideId | null,
  scripts?: Record<string, string> | null,
): PhonePush {
  return { session, slide, ...phonePayload(doc, saved), ...(scripts ? { scripts } : {}) };
}

/** Os mesmos scripts (mesmos caminhos e textos; `null`/ausente = nenhum)? */
function sameScripts(
  a: Readonly<Record<string, string>> | null | undefined,
  b: Readonly<Record<string, string>> | null | undefined,
): boolean {
  if (!a || !b) return !a === !b;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k]);
}
