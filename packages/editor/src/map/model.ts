/**
 * Mapa do Jogo (F6, L09) — o que a TELA usa, PURO (sem DOM nem React; testado no Node): filtros, achados por bloco,
 * textos pt-BR dos blocos e das ligações, e o andar pelo teclado entre blocos ligados.
 *
 * O grafo é o `buildMapGraph` do `@vnbobo/verify` (L03 — o editor não reescreve a condensação) e o layout é o de
 * `layout.ts`, os dois montados no Worker do mapa (`map.worker.ts`). Os achados são os do Worker do Verificar que
 * JÁ existe (E13): o mapa não roda o verificador de novo — conta os achados do painel no bloco do slide citado,
 * pela MESMA regra do `buildMapGraph` (`slideId`; os de "aparece também em" não contam), para os selos baterem com
 * as contagens do painel código a código.
 */
import type { ChapterId, SectionId, SlideId } from '@vnbobo/format';
import type { MapBadge, MapEdge, MapGraph, MapNode, MapNodeKind, MapSideEdge } from '@vnbobo/verify';
import type { MapLayout } from './layout.ts';

/** Filtros do mapa (capítulo/seção mudam o layout; os outros só escondem/acrescentam). */
export interface MapFilter {
  /** `null` = todos os capítulos. */
  readonly chapter: ChapterId | null;
  /** `null` = todas as seções (do capítulo escolhido). */
  readonly section: SectionId | null;
  /** Só os blocos com algum achado do Verificar. */
  readonly onlyFindings: boolean;
  /** Mostrar as ligações da pausa, do HUD e das Regras do Capítulo (tracejadas, cinza). */
  readonly side: boolean;
}

export const DEFAULT_FILTER: MapFilter = { chapter: null, section: null, onlyFindings: false, side: false };

/** Resultado do Worker do mapa para um par (capítulo, seção). */
export interface MapResult {
  readonly graph: MapGraph;
  /** Blocos desenhados (os do capítulo/seção do filtro), na ordem do projeto. */
  readonly ids: readonly SlideId[];
  readonly layout: MapLayout;
  /** O filtro de layout com que foi montado. */
  readonly chapter: ChapterId | null;
  readonly section: SectionId | null;
  /** Slides no grafo e os que faltaram (seção que não abriu). */
  readonly slides: number;
  readonly missing: number;
  /** Tempo DENTRO do Worker (ms): montar as seções, o grafo e o layout (0 = veio do cache). */
  readonly ms: { readonly sections: number; readonly graph: number; readonly layout: number };
}

/** O mínimo de um achado do painel Verificar (`Finding` de `verify/findings.ts`). */
export interface MapFinding {
  readonly code: string;
  readonly level: 'error' | 'warning' | 'info';
  readonly slide?: SlideId;
}

export interface NodeFindings {
  /** Por código (o MESMO código do painel). */
  readonly byCode: Readonly<Record<string, number>>;
  readonly errors: number;
  readonly warnings: number;
  readonly infos: number;
}

export interface FindingsByNode {
  readonly byNode: ReadonlyMap<SlideId, NodeFindings>;
  /** Achados sem slide (do projeto) ou de slide fora do mapa, por código — o resto da conta do painel. */
  readonly unplaced: Readonly<Record<string, number>>;
}

/**
 * Achados do painel por bloco (a regra do `buildMapGraph`: o `slide` do achado → o bloco dele; sem slide = do
 * projeto). Soma por código de `byNode` + `unplaced` = as contagens do painel.
 */
export function findingsByNode(
  nodeOf: Readonly<Record<SlideId, SlideId>>,
  findings: readonly MapFinding[],
): FindingsByNode {
  const acc = new Map<SlideId, { byCode: Record<string, number>; errors: number; warnings: number; infos: number }>();
  const unplaced: Record<string, number> = {};
  for (const f of findings) {
    const node = f.slide === undefined ? undefined : nodeOf[f.slide];
    if (node === undefined) {
      unplaced[f.code] = (unplaced[f.code] ?? 0) + 1;
      continue;
    }
    let c = acc.get(node);
    if (!c) acc.set(node, (c = { byCode: {}, errors: 0, warnings: 0, infos: 0 }));
    c.byCode[f.code] = (c.byCode[f.code] ?? 0) + 1;
    if (f.level === 'error') c.errors++;
    else if (f.level === 'warning') c.warnings++;
    else c.infos++;
  }
  return { byNode: acc, unplaced };
}

/** Nome do tipo do bloco na interface. */
export const KIND_TEXT: Readonly<Record<MapNodeKind, string>> = {
  dialogue: 'fala',
  menu: 'menu',
  minigame: 'minigame',
  end: 'fim',
  hidden: 'oculto',
};

/** Selos do bloco (o `MapBadge` do verificador) — texto curto e a explicação. */
export const BADGE_TEXT: Readonly<Record<MapBadge, { readonly short: string; readonly help: string }>> = {
  entry: { short: 'Início', help: 'O jogo ou um capítulo começa aqui.' },
  overlay: { short: 'Pausa/HUD', help: 'Este bloco é a tela de pausa ou o HUD do capítulo.' },
  pause: { short: 'Abre a pausa', help: 'Daqui o jogador pode abrir a tela de pausa do capítulo.' },
  hud: { short: 'HUD', help: 'O HUD do capítulo aparece aqui e tem botões que levam a outro lugar.' },
  chapterRule: { short: 'Regra do capítulo', help: 'Uma Regra do Capítulo vale aqui e pode levar a outro slide.' },
};

/** Rótulo de resultado de minigame/desafio na interface (`win` → "vencer"…); texto de botão fica como está. */
export function edgeLabelText(label: string | undefined): string {
  if (!label) return '';
  return label
    .split(' / ')
    .map((part) => (part === 'win' ? 'vencer' : part === 'lose' ? 'perder' : part === 'skip' ? 'pular' : part))
    .join(' / ');
}

/** Blocos do capítulo/seção do filtro, na ordem do grafo (= ordem do projeto). */
export function idsForFilter(
  graph: Pick<MapGraph, 'nodes'>,
  chapter: ChapterId | null,
  section: SectionId | null,
): SlideId[] {
  return graph.nodes
    .filter((n) => (chapter === null || n.chapter === chapter) && (section === null || n.section === section))
    .map((n) => n.id);
}

/** Saídas de um bloco: as ligações do desenho a partir dele (inclusive fim do jogo / depende do histórico). */
export function exitsOf(graph: Pick<MapGraph, 'edges'>, node: SlideId): MapEdge[] {
  return graph.edges.filter((e) => e.from === node);
}

/** Entradas de um bloco (ligações do desenho que chegam nele, sem contar ele mesmo). */
export function entriesOf(graph: Pick<MapGraph, 'edges'>, node: SlideId): MapEdge[] {
  return graph.edges.filter((e) => e.to === node && e.from !== node);
}

const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

/** "Bloco: Parque, 12 slides, 3 saídas" (leitor de tela e dica). */
export function nodeDescription(node: Pick<MapNode, 'slides' | 'kind'>, title: string, exits: number): string {
  return `Bloco: ${title}, ${plural(node.slides.length, 'slide', 'slides')}, ${plural(exits, 'saída', 'saídas')} (${
    KIND_TEXT[node.kind]
  })`;
}

/** Arestas laterais de um tipo (pausa, HUD, regra, passiva) com texto. */
export const SIDE_TEXT: Readonly<Record<MapSideEdge['side'], string>> = {
  pause: 'pela pausa',
  hud: 'pelo HUD',
  rule: 'por uma Regra do Capítulo',
  passive: 'volta (tentar de novo / último visto)',
};

export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/**
 * Teclado: o bloco ligado (entrada ou saída, no desenho) mais perto na DIREÇÃO da seta, a partir do canto do atual
 * (todos têm o mesmo tamanho). ↑ e ↓: qualquer ligado acima/abaixo (o mais alinhado e mais perto vence — um filho
 * longe para o lado continua alcançável); ← e →: só os ligados num cone de 45° para o lado, senão o vizinho da MESMA
 * camada (é assim que se passa de um irmão para o outro). Empate = a ordem do ID. `null` = fica onde está.
 */
export function neighborInDirection(
  from: SlideId,
  key: ArrowKey,
  layout: Pick<MapLayout, 'pos' | 'layer' | 'layers'>,
  linked: ReadonlySet<SlideId>,
): SlideId | null {
  const p = layout.pos[from];
  if (!p) return null;
  const dir =
    key === 'ArrowUp'
      ? { x: 0, y: -1 }
      : key === 'ArrowDown'
        ? { x: 0, y: 1 }
        : key === 'ArrowLeft'
          ? { x: -1, y: 0 }
          : { x: 1, y: 0 };
  let best: SlideId | null = null;
  let bestScore = Infinity;
  for (const id of linked) {
    if (id === from) continue;
    const q = layout.pos[id];
    if (!q) continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const along = dx * dir.x + dy * dir.y;
    if (along <= 0) continue;
    const across = Math.abs(dx * dir.y - dy * dir.x);
    // ← →: só num cone de 45° (senão a seta para o lado subiria/desceria de camada); mais perto e alinhado vence
    if (dir.x !== 0 && across > along) continue;
    const score = along + 2 * across;
    if (score < bestScore || (score === bestScore && best !== null && id < best)) {
      best = id;
      bestScore = score;
    }
  }
  if (best !== null || key === 'ArrowUp' || key === 'ArrowDown') return best;
  const row = layout.layers[layout.layer[from] ?? -1];
  if (!row) return null;
  const i = row.indexOf(from);
  const j = key === 'ArrowLeft' ? i - 1 : i + 1;
  return row[j] ?? null;
}

/** Blocos ligados a um bloco no desenho (entradas e saídas para blocos desenhados). */
export function linkedTo(graph: Pick<MapGraph, 'edges'>, node: SlideId, drawn: ReadonlySet<SlideId>): Set<SlideId> {
  const out = new Set<SlideId>();
  for (const e of graph.edges) {
    if (e.from === node && e.to !== 'endShow' && e.to !== 'dynamic' && drawn.has(e.to)) out.add(e.to);
    if (e.to === node && drawn.has(e.from)) out.add(e.from);
  }
  out.delete(node);
  return out;
}

/** ID de elemento DOM de um bloco (o `aria-activedescendant` do mapa aponta para ele). */
export function nodeDomId(id: SlideId): string {
  return `map-node-${id.replace(/[^\w-]/g, '_')}`;
}

/** Caixas que se sobrepõem (pares), para os testes e o roteiro no Edge. */
export function overlaps(
  boxes: readonly {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  }[],
): [string, string][] {
  const sorted = [...boxes].sort((a, b) => a.x - b.x);
  const out: [string, string][] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i] as (typeof sorted)[number];
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j] as (typeof sorted)[number];
      if (b.x >= a.x + a.w) break;
      if (b.y < a.y + a.h && a.y < b.y + b.h) out.push([a.id, b.id]);
    }
  }
  return out;
}

/**
 * Comandos do app cujas TECLAS valem com o mapa aberto (achado do verificador da L09: o mapa é só visão, mas os atalhos
 * de EDIÇÃO do modo Normal continuavam valendo por baixo dele — Delete excluía o slide escondido, Tab selecionava um
 * objeto do palco escondido, Ctrl+D/Ctrl+M/Ctrl+X mudavam o documento sem o usuário ver). Passam só os GLOBAIS do
 * documento e da janela: desfazer/refazer (o mapa se refaz), salvar/abrir, Localizar/Substituir (janela), apresentar,
 * Pesquisar comandos, recolher a faixa, Ctrl+= / Ctrl+− (o mapa amplia/reduz — `MapView`) e a janela de scripts.
 */
export const MAP_APP_COMMANDS: ReadonlySet<string> = new Set([
  'edit.undo',
  'edit.redo',
  'file.save',
  'file.saveAs',
  'file.open',
  'find.find',
  'find.replace',
  'show.fromStart',
  'show.fromCurrent',
  'app.search',
  'view.ribbonToggle',
  'view.zoomIn',
  'view.zoomOut',
  'dev.scripts',
]);

/** Teclas da PRÓPRIA tela do mapa (no `map-flow`, sem Ctrl/Alt — `MapView` `onKeyDown`). */
export const MAP_OWN_KEYS: ReadonlySet<string> = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Enter',
  ' ',
  'Escape',
  '+',
  '=',
  '-',
  '0',
]);

/** Uma tecla apertada com o mapa aberto, como `mapKeyVerdict` precisa. */
export interface MapKeyInput {
  /** `KeyboardEvent.key`. */
  readonly key: string;
  /** O atalho canônico (`shortcutOf`) — `null` = tecla modificadora sozinha. */
  readonly shortcut: string | null;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly meta: boolean;
  /** O alvo é o mapa (`map-flow`). */
  readonly onFlow: boolean;
  /** O alvo é um campo de digitar (`isTypingTarget`) ou um controle (`isInteractiveTarget`: botão, caixa…). */
  readonly typing: boolean;
  readonly interactive: boolean;
}

/**
 * O que fazer com uma tecla com o mapa aberto (o ouvinte de CAPTURA da janela no `MapView`, antes dos atalhos do app):
 * - `pass`: segue o caminho de sempre — qualquer tecla num campo de digitar, a tecla da tela do mapa, a sem
 *   modificador de um controle (botão, caixa: o app também a deixa), a que não é atalho de ninguém, a de um comando de
 *   `MAP_APP_COMMANDS`;
 * - `stop`: não chega aos atalhos do app, mas o navegador faz o dele (Tab/Shift+Tab andam o foco — `object.selectNext`
 *   do palco escondido não roda);
 * - `block`: não chega a ninguém (nem ao navegador: Ctrl+X não recorta, Ctrl+D não vira favorito).
 *
 * `commands` = os IDs dos comandos com essa tecla no registro do app (`registry.forKey`).
 */
export function mapKeyVerdict(k: MapKeyInput, commands: readonly string[]): 'pass' | 'stop' | 'block' {
  if (!k.shortcut) return 'pass';
  // num campo de digitar (a caixa da Pesquisar comandos, um `<select>` do mapa) o app já só roda os globais e os do
  // texto em edição (que o mapa fechou) — Ctrl+C/V/X/A são do campo
  if (k.typing) return 'pass';
  const noMods = !k.ctrl && !k.alt && !k.meta;
  if (k.onFlow && noMods && MAP_OWN_KEYS.has(k.key)) return 'pass';
  const plain = noMods && !/^F\d+$/.test(k.key);
  if (plain && k.interactive) return 'pass';
  if (!commands.length || commands.some((id) => MAP_APP_COMMANDS.has(id))) return 'pass';
  return k.shortcut === 'Tab' || k.shortcut === 'Shift+Tab' ? 'stop' : 'block';
}
