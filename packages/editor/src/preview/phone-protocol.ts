/**
 * "Jogar no Celular" (E12; docs/EDITOR.md §9): o CONTRATO entre o editor (navegador) e a rota do
 * servidor local que sobe a prévia na rede (`dev/preview-route.ts`). PURO (só `@vnbobo/format`): o
 * servidor (Node) e o editor importam daqui os nomes, os tipos e as contas dos pedaços — nada de
 * duas cópias do mesmo caminho.
 *
 * Rotas do EDITOR (servidor local: só o próprio PC + `isTrustedWrite`):
 *
 *   POST /__vnbobo/preview/start  {root, id}                       → PhoneStart (sobe a prévia na rede)
 *   POST /__vnbobo/preview/push   {session, project?, sections?, slide?} → PhoneStatus (sobreposição em memória)
 *   GET  /__vnbobo/preview/status?session=…                         → PhoneStatus (e mantém a prévia viva)
 *   POST /__vnbobo/preview/stop   {session}                         → 204 (a janela fechou)
 *
 * Rotas do CELULAR (outro servidor, na rede local, porta própria — NUNCA o servidor do editor):
 *
 *   /<token>/                       o player EMPACOTADO (`packages/player/dist`) + recarga por SSE, sob a CSP do site
 *   /<token>/__live.js?v=<versão>   o script de recarga (ARQUIVO: a CSP do site não deixa script embutido — L04-B)
 *   /<token>/__live                 SSE: `{type:'hello'|'reload', v}` (conexões = "Celular conectado ✓")
 *   /<token>/game/project.json      o projeto (o da sobreposição, se houver)
 *   /<token>/game/build.json        `BuildManifest` sintetizado (mesmo plano de imagens do build)
 *   /<token>/game/chapters/<cap>/<seção>.<n>.json   pedaços de `SECTION_CHUNK_SLIDES` slides
 *   /<token>/game/variant/<chave>   imagem (variante do pipeline), /game/asset/<id> áudio/vídeo (Range)
 *   /<token>/game/fonts.css, fonts/…, data/…
 *
 * Sem o token certo: 403. O servidor só vive enquanto a janela "Jogar no Celular" está aberta (e o
 * editor pergunta o estado a cada segundo; sem notícia por `PHONE_EXPIRE_MS`, ele se fecha sozinho).
 */
import {
  SECTION_CHUNK_SLIDES,
  type ChapterId,
  type Project,
  type SectionFile,
  type SectionId,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import type { PhoneNetwork } from './network.ts';

/** Prefixo das rotas do editor (`EditorRoute.prefix` = `preview`). */
export const PHONE_ROUTE_PREFIX = 'preview';
export const PHONE_API = `/__vnbobo/${PHONE_ROUTE_PREFIX}`;

/** Sem notícia do editor por este tempo, a prévia na rede fecha (janela fechada sem avisar, aba caída). */
export const PHONE_EXPIRE_MS = 30_000;
/** O editor pergunta o estado (conexões) a cada… */
export const PHONE_POLL_MS = 1_000;
/** Sem celular conectado depois deste tempo, a janela mostra o passo a passo (rede, firewall…). */
export const PHONE_HELP_AFTER_MS = 20_000;
/**
 * Sem celular conectado, o servidor consulta de novo a rede/firewall do Windows a cada… (o autor troca a
 * rede para Privada com a janela aberta e o aviso some sozinho). A consulta leva ~2 s (PowerShell).
 */
export const PHONE_NETWORK_RECHECK_MS = 10_000;
/** Comentário SSE para manter a conexão viva (e descobrir conexões mortas). */
export const PHONE_KEEPALIVE_MS = 15_000;
/** Corpo máximo de um envio (seções alteradas, sem indentação). */
export const PHONE_PUSH_LIMIT = 96 * 1024 * 1024;

/** Token = 32 dígitos hexadecimais (128 bits aleatórios). */
export const PHONE_TOKEN_RE = /^[0-9a-f]{32}$/;

/** Endereço do PC na rede (para o QR). */
export interface PhoneAddress {
  address: string;
  /** Nome do adaptador ("Wi-Fi", "Ethernet", "vEthernet (WSL)"). */
  name: string;
  /** O adaptador da rota padrão (gateway) — o do QR. */
  primary: boolean;
  /** Adaptador virtual (Hyper-V, WSL, VirtualBox, VMware, Docker…): o celular quase nunca alcança. */
  virtual: boolean;
}

export interface PhoneStart {
  /** O token (também identifica a sessão nas rotas do editor). */
  session: string;
  port: number;
  /** O primeiro é o do QR. */
  addresses: PhoneAddress[];
}

export interface PhoneStatus {
  /** Celulares com a página aberta agora (conexões SSE). */
  phones: number;
  /** Algum celular já abriu a prévia nesta sessão. */
  ever: boolean;
  /** Versão da sobreposição (cresce a cada envio). */
  version: number;
  /**
   * O que o Windows deixa o celular alcançar (categoria da rede do QR e regras do firewall para o
   * Node — `network.ts`). Ausente = ainda consultando, fora do Windows ou sem resposta.
   */
  network?: PhoneNetwork;
}

/** O que o editor envia: o que difere do que está GRAVADO (substitui o envio anterior inteiro). */
export interface PhonePush {
  session: string;
  /** `project.json` em memória (`null` = o gravado). */
  project: Project | null;
  /** Seções alteradas e não gravadas. */
  sections: SectionFile[];
  /** Slide selecionado no editor (o celular recém-aberto começa nele). */
  slide: SlideId | null;
  /**
   * F6 (L11): os scripts do AUTOR (`scripts/**` → texto, inclusive os não gravados) — SÓ com a confiança do navegador
   * (`code/trust.ts`); ausente/`null` = o celular joga sem eles (o cartão Vencer/Perder/Pular no lugar de cada
   * minigame de script). O servidor nunca lê `scripts/` do disco para o celular.
   */
  scripts?: Record<string, string> | null;
}

/** Parâmetros da URL do player na prévia: modo dev e os módulos em teste, como a prévia F5 do editor. */
export const PHONE_PLAYER_PARAMS = 'dev=1&modules=beta';

/** URL que o QR leva (`slide` = onde começar depois do "Toque para jogar"). */
export function phoneUrl(address: string, port: number, session: string, slide?: SlideId | null): string {
  const host = address.includes(':') ? `[${address}]` : address;
  const q = `${PHONE_PLAYER_PARAMS}${slide ? `&slide=${encodeURIComponent(slide)}` : ''}`;
  return `http://${host}:${port}/${session}/?${q}`;
}

/** Nome do pedaço k de uma seção publicada (o mesmo do `vnbobo build`). */
export function chunkName(chapter: ChapterId, section: SectionId, k: number): string {
  return `chapters/${chapter}/${section}.${k}.json`;
}

export interface ChunkRef {
  chapter: ChapterId;
  section: SectionId;
  /** `Section.file` (onde a seção está no disco). */
  file: string;
  k: number;
  /** `Section.slides` (a ordem publicada). */
  slides: readonly SlideId[];
}

/** Pedaços do projeto: nome → seção; e `BuildManifest.sections`. */
export function chunksOf(
  project: Pick<Project, 'chapters'>,
  chunkSlides = SECTION_CHUNK_SLIDES,
): { chunks: Map<string, ChunkRef>; sections: Record<string, string[]> } {
  const chunks = new Map<string, ChunkRef>();
  const sections: Record<string, string[]> = {};
  for (const c of project.chapters)
    for (const s of c.sections) {
      const names: string[] = [];
      const n = Math.max(1, Math.ceil(s.slides.length / chunkSlides));
      for (let k = 0; k < n; k++) {
        const name = chunkName(c.id, s.id, k);
        names.push(name);
        chunks.set(name, { chapter: c.id, section: s.id, file: s.file, k, slides: s.slides });
      }
      sections[`${c.id}/${s.id}`] = names;
    }
  return { chunks, sections };
}

/**
 * O pedaço publicado: um `SectionFile` com SÓ os slides de [k·n, (k+1)·n) na ordem de
 * `Section.slides` (slide que falta no arquivo = erro claro: o celular mostra "não carregou").
 */
export function chunkFile(
  ref: ChunkRef,
  file: Pick<SectionFile, 'format' | 'slides'>,
  chunkSlides = SECTION_CHUNK_SLIDES,
): SectionFile {
  const byId = new Map<SlideId, Slide>(file.slides.map((s) => [s.id, s]));
  const ids = ref.slides.slice(ref.k * chunkSlides, (ref.k + 1) * chunkSlides);
  const slides = ids.map((id) => {
    const s = byId.get(id);
    if (!s) throw new Error(`slide ${id} ausente de ${ref.file}`);
    return s;
  });
  return { format: file.format, chapter: ref.chapter, section: ref.section, slides };
}

/**
 * `JSON.stringify` do que vai para o celular: sem a ORIGEM dos objetos (o player, o render e o
 * runtime não leem `origin`; o build publicado também tira) — menos bytes pelo Wi-Fi.
 * W18 (fechamento; pedido 5 do grupo pipeline): sem as Anotações do slide (`Slide.notes` — "só você vê"): o
 * "Jogar no Celular" mandava o texto do autor em aberto para outro aparelho por um link. O mesmo teste do
 * `publishReplacer` da CLI (`PUBLISH_CONFIG.slideNotes`): `notes` de um SLIDE (`id` texto + `objects` lista); um
 * `notes` de outro lugar (o `params` livre de um módulo) fica.
 */
export function phoneJsonReplacer(this: unknown, key: string, value: unknown): unknown {
  if (key === 'origin' && this && typeof this === 'object' && 'kind' in this && 'x' in this && 'w' in this)
    return undefined;
  if (
    key === 'notes' &&
    this &&
    typeof this === 'object' &&
    typeof (this as { id?: unknown }).id === 'string' &&
    Array.isArray((this as { objects?: unknown }).objects)
  )
    return undefined;
  return value;
}

/** Arquivo do script de recarga no servidor do celular (`/<token>/__live.js`). */
export const LIVE_RELOAD_FILE = '__live.js';

/**
 * O script de recarga do celular (o CORPO do `__live.js`): abre o SSE e, a cada envio do editor,
 * recarrega a página no slide em que o celular está (ou no da URL). `v` = versão servida com a
 * página: se o editor enviou algo enquanto ela carregava, o "hello" já manda recarregar.
 * F6 (L04-B, Pedido 3 da L04-A): vai como ARQUIVO (`liveReloadTag`), não embutido — o celular joga sob
 * a MESMA CSP do site publicado (`script-src 'self'`: um `eval` num script falha na prévia como no ar).
 */
export function liveReloadScript(version: number): string {
  return `(function(){var v=${Number(version) || 0};function go(){var u=new URL(location.href);var n=window.__vnbobo;var s=n&&n.slide&&n.slide();if(s)u.searchParams.set('slide',s);location.replace(u.toString());}var es=new EventSource('./__live');es.onmessage=function(e){var d;try{d=JSON.parse(e.data)}catch(_){return}if(!d||typeof d.v!=='number'||d.v===v)return;if(d.type==='reload'||d.type==='hello'){es.close();go();}};})();`;
}

/** O `<script src>` do script de recarga que vai no `index.html` do player (com a versão servida). */
export function liveReloadTag(version: number): string {
  return `<script src="./${LIVE_RELOAD_FILE}?v=${Number(version) || 0}"></script>`;
}
