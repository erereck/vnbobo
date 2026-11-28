/**
 * A TELA do Mapa do Jogo (F6, L09 — F6_DESENHO §D5.5), bloco PREGUIÇOSO (`map.view.tsx` só a carrega na 1ª abertura):
 *
 * - o grafo (`buildMapGraph`, L03) e o layout em camadas (`layout.ts`) vêm do Worker do mapa (`run.ts`/`runner.ts`);
 *   os achados, do Worker do Verificar que já existe (E13) — o mapa conta os do PAINEL no bloco do slide citado;
 * - `@xyflow/react` com `onlyRenderVisibleElements`, nós sem arrastar/ligar (o mapa é só visão — pergunta 11);
 *   arestas com o rótulo (botão, resultado de minigame) a partir de 60 % de zoom ou nas ligações do bloco
 *   selecionado; condicionais tracejadas; pausa/HUD/regras do capítulo só com o filtro;
 * - clicar = seleciona o bloco E faz do 1º slide dele o slide ativo (a faixa e o palco seguem, por baixo); duplo
 *   clique (ou Espaço) = abre o bloco (os slides dele em fila, embaixo); "Ir ao slide" (ou Enter) = volta ao Normal
 *   nesse slide; Esc = volta ao Normal;
 * - teclado: Tab entra no mapa (um ponto de parada só), setas andam entre blocos LIGADOS (`neighborInDirection`),
 *   o leitor de tela ouve "Bloco: Parque, 12 slides, 3 saídas" (`aria-activedescendant` + região viva);
 * - filtros: capítulo, seção (refazem o layout), só com achado, mostrar pausa/HUD/regras.
 */
import {
  Button,
  Checkbox,
  makeStyles,
  mergeClasses,
  Select,
  Spinner,
  type CheckboxOnChangeData,
} from '@fluentui/react-components';
import type { ChapterId, SectionId, SlideId } from '@vnbobo/format';
import type { MapEdge, MapNode } from '@vnbobo/verify';
import {
  Background,
  BackgroundVariant,
  MarkerType,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useReactFlow,
  ViewportPortal,
  type Edge,
  type NodeHandle,
  type NodeMouseHandler,
  type Viewport,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MutableRefObject,
} from 'react';
import { useEditor, useEditorEnv, useUiRegistries } from '../app/env.tsx';
import type { ViewModeProps } from '../app/view-modes.ts';
import { isInteractiveTarget, isTypingTarget, shortcutOf } from '../commands-ui/shortcuts.ts';
import { findSection, placeOf, type EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { slideCaption, slideLabel } from '../thumbnails/names.ts';
import { SlideThumb } from '../thumbnails/SlideThumb.tsx';
import { FINDING_TEXT, type FindingCode } from '../verify/findings.ts';
import { goToFinding } from '../verify/navigate.ts';
import { verifyView, type VerifyView } from '../verify/state.ts';
import { BLOCK_H, BLOCK_W, HANDLE, MapBlockNode, type MapBlockData, type MapBlockNodeType } from './MapBlockNode.tsx';
import type { MapLayout } from './layout.ts';
import {
  BADGE_TEXT,
  edgeLabelText,
  entriesOf,
  exitsOf,
  findingsByNode,
  KIND_TEXT,
  linkedTo,
  mapKeyVerdict,
  neighborInDirection,
  nodeDescription,
  nodeDomId,
  SIDE_TEXT,
  type ArrowKey,
  type FindingsByNode,
  type MapFilter,
  type MapFinding,
  type MapResult,
} from './model.ts';
import { MAP_PRELOAD, revivableSlidePreloader, slideImageUrls, visibleBlocks } from './preload.ts';
import { ensureFindings, runMap } from './run.ts';
import { mapView, patchMap } from './state.ts';

/** Zoom a partir do qual os rótulos das ligações aparecem (abaixo, só nas do bloco selecionado). */
const LABEL_ZOOM = 0.6;
/** Zoom de leitura ao abrir um mapa grande (centrado no bloco do slide ativo). */
const READ_ZOOM = 0.8;
/** Abaixo deste zoom de "caber tudo", abre centrado no bloco em vez de mostrar o jogo inteiro. */
const FIT_MIN = 0.55;
/** O ID do modo de exibição do mapa (`map.view.tsx`). */
const MAP_MODE = 'map';
/**
 * VISTA DE LONGE (critério (b) com o jogo inteiro à vista — achado do verificador: com "Ajustar à janela" o SUB punha
 * 313 blocos e 849 ligações do `@xyflow/react` no DOM e cada quadro de arrastar/rodinha passava de 40 ms): abaixo de
 * `FAR_IN` de zoom (o título de 13 px teria menos de 4 px na tela) o bloco vira a caixa colorida (`MapBlockNode`
 * `far`) e as ligações saem do `@xyflow/react` — um desenho só (`FarEdges`, 3 caminhos SVG, nada a refazer por
 * quadro); volta ao normal acima de `FAR_OUT` (a folga evita piscar na fronteira).
 */
const FAR_IN = 0.28;
const FAR_OUT = 0.34;
/** Mouse parado sobre um bloco por este tempo (ms) = a miniatura do 1º slide dele (F6_DESENHO §D5.5). */
const HOVER_MS = 450;
/** Sem quadro de movimento por este tempo (ms) = parado, mesmo sem o `end` do gesto. */
const MOVE_IDLE_MS = 250;

const NODE_TYPES = { block: MapBlockNode };
/** Os 4 pontos de ligação do bloco (`MapBlockNode` — `HANDLE`), já conhecidos antes de o bloco ser medido. */
const HANDLES: NodeHandle[] = [
  { id: HANDLE.inTop, type: 'target', position: Position.Top, x: BLOCK_W / 2 - 0.5, y: 0, width: 1, height: 1 },
  { id: HANDLE.outTop, type: 'source', position: Position.Top, x: BLOCK_W / 2 - 0.5, y: 0, width: 1, height: 1 },
  {
    id: HANDLE.outBottom,
    type: 'source',
    position: Position.Bottom,
    x: BLOCK_W / 2 - 0.5,
    y: BLOCK_H - 1,
    width: 1,
    height: 1,
  },
  {
    id: HANDLE.inBottom,
    type: 'target',
    position: Position.Bottom,
    x: BLOCK_W / 2 - 0.5,
    y: BLOCK_H - 1,
    width: 1,
    height: 1,
  },
];

/** Por onde a ligação sai e entra: desce = de baixo para cima; volta = de cima para baixo; mesma camada = por baixo. */
function handlesFor(from: number | undefined, to: number | undefined): { sourceHandle: string; targetHandle: string } {
  if (from === undefined || to === undefined || to > from)
    return { sourceHandle: HANDLE.outBottom, targetHandle: HANDLE.inTop };
  if (to < from) return { sourceHandle: HANDLE.outTop, targetHandle: HANDLE.inBottom };
  return { sourceHandle: HANDLE.outBottom, targetHandle: HANDLE.inBottom };
}
const EDGE_COLOR = '#8A8886';
const EDGE_SELECTED = '#C43E1C';
const SIDE_COLOR = '#B3B0AD';
const MARKER = { type: MarkerType.ArrowClosed, color: EDGE_COLOR, width: 14, height: 14 } as const;
const MARKER_SELECTED = { type: MarkerType.ArrowClosed, color: EDGE_SELECTED, width: 14, height: 14 } as const;
const SOLID = { stroke: EDGE_COLOR, strokeWidth: 1.5 };
const DASHED = { stroke: EDGE_COLOR, strokeWidth: 1.5, strokeDasharray: '6 4' };
const SIDE = { stroke: SIDE_COLOR, strokeWidth: 1.2, strokeDasharray: '2 4' };

/** Os rótulos de acessibilidade do `@xyflow/react` em pt-BR (o padrão é inglês). */
const ARIA_PT = {
  'node.a11yDescription.default':
    'Setas: andar entre blocos ligados. Enter: ir ao slide. Espaço: abrir o bloco. Esc: voltar ao modo Normal.',
  'node.a11yDescription.keyboardDisabled':
    'Setas: andar entre blocos ligados. Enter: ir ao slide. Espaço: abrir o bloco. Esc: voltar ao modo Normal.',
  'node.a11yDescription.ariaLiveMessage': ({ x, y }: { direction: string; x: number; y: number }) =>
    `Bloco em ${Math.round(x)}, ${Math.round(y)}`,
  'edge.a11yDescription.default': 'Ligação entre dois blocos do jogo.',
  'controls.ariaLabel': 'Controles do mapa',
  'controls.zoomIn.ariaLabel': 'Ampliar',
  'controls.zoomOut.ariaLabel': 'Reduzir',
  'controls.fitView.ariaLabel': 'Ajustar à janela',
  'controls.interactive.ariaLabel': 'Travar o mapa',
  'minimap.ariaLabel': 'Miniatura do mapa',
  'handle.ariaLabel': 'Ponto de ligação',
};

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', minHeight: 0 },
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '6px 12px',
    padding: '6px 12px',
    backgroundColor: '#F9F9F9',
    borderBottom: '1px solid #E1E1E1',
    fontSize: '12px',
  },
  field: { display: 'flex', alignItems: 'center', gap: '6px' },
  select: { minWidth: '150px', maxWidth: '240px' },
  /** Toque (`pointer: coarse`): alvos de 44 px, a regra do editor (o `<select>` com borda: 46 por fora). */
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
  coarseSelect: { '@media (pointer: coarse)': { minHeight: '46px' } },
  sep: { width: '1px', alignSelf: 'stretch', backgroundColor: '#E1E1E1' },
  status: { color: '#605E5C', flexGrow: 1, minWidth: '160px' },
  body: { display: 'flex', flexGrow: 1, minHeight: 0 },
  flow: {
    flexGrow: 1,
    minWidth: 0,
    position: 'relative',
    backgroundColor: '#F3F2F1',
    // arrastando/rodinha: blocos e ligações fora do teste do ponteiro (centenas de alvos a cada movimento do mouse)
    '&[data-moving] .react-flow__node': { pointerEvents: 'none' },
    '&[data-moving] .react-flow__edge': { pointerEvents: 'none' },
  },
  panel: {
    width: '300px',
    flexShrink: 0,
    overflowY: 'auto',
    backgroundColor: '#FFFFFF',
    borderLeft: '1px solid #E1E1E1',
    padding: '10px 12px',
    fontSize: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  panelTitle: { fontSize: '15px', fontWeight: 600, margin: 0, wordBreak: 'break-word' },
  muted: { color: '#605E5C' },
  h3: { fontSize: '12px', fontWeight: 600, margin: '0 0 4px 0' },
  list: { listStyleType: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '2px' },
  linkBtn: {
    display: 'block',
    width: '100%',
    textAlign: 'left',
    background: 'none',
    border: 'none',
    padding: '4px 6px',
    minHeight: '28px',
    '@media (pointer: coarse)': { minHeight: '44px' },
    borderRadius: '4px',
    cursor: 'pointer',
    fontSize: '12px',
    color: '#201F1E',
    ':hover': { backgroundColor: '#F3F2F1' },
  },
  buttons: { display: 'flex', gap: '6px', flexWrap: 'wrap' },
  chip: {
    display: 'inline-block',
    fontSize: '11px',
    padding: '1px 6px',
    borderRadius: '8px',
    backgroundColor: '#EDEBE9',
    marginRight: '4px',
    marginBottom: '2px',
  },
  strip: {
    height: '150px',
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    borderTop: '1px solid #E1E1E1',
    backgroundColor: '#FFFFFF',
  },
  stripHead: { display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 12px', fontSize: '12px' },
  stripList: {
    display: 'flex',
    gap: '8px',
    overflowX: 'auto',
    overflowY: 'hidden',
    padding: '4px 12px 8px',
    listStyleType: 'none',
    margin: 0,
  },
  stripItem: {
    flexShrink: 0,
    width: '132px',
    background: 'none',
    border: '2px solid transparent',
    borderRadius: '4px',
    padding: '2px',
    cursor: 'pointer',
    textAlign: 'left',
    fontSize: '11px',
  },
  stripActive: { border: '2px solid #C43E1C' },
  thumbBox: { position: 'relative', width: '124px', height: '70px', overflow: 'hidden', backgroundColor: '#EDEBE9' },
  center: { margin: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' },
  waiting: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(243,242,241,0.85)',
    zIndex: 10,
  },
  legend: {
    display: 'flex',
    gap: '10px',
    flexWrap: 'wrap',
    fontSize: '11px',
    color: '#323130',
    backgroundColor: 'rgba(255,255,255,0.92)',
    padding: '4px 8px',
    borderRadius: '4px',
    border: '1px solid #E1E1E1',
  },
  swatch: { display: 'inline-block', width: '10px', height: '10px', borderRadius: '2px', marginRight: '4px' },
  line: { display: 'inline-block', width: '22px', height: 0, marginRight: '4px', verticalAlign: 'middle' },
  hover: {
    position: 'absolute',
    zIndex: 9,
    pointerEvents: 'none',
    backgroundColor: '#FFFFFF',
    border: '1px solid #C8C6C4',
    borderRadius: '6px',
    boxShadow: '0 4px 12px rgba(0,0,0,0.18)',
    padding: '4px',
  },
  hoverImg: { position: 'relative', overflow: 'hidden', backgroundColor: '#EDEBE9' },
  hoverCaption: {
    width: '200px',
    padding: '4px 2px 0',
    fontSize: '11px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  hiddenText: {
    position: 'absolute',
    width: '1px',
    height: '1px',
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    whiteSpace: 'nowrap',
  },
});

/** Título, número e capítulo de cada bloco (os NOMES do editor: `slideLabel`, como a faixa e o Verificar). */
interface BlockNames {
  readonly title: string;
  readonly number: number;
  readonly chapter: string;
}

function namesOf(doc: EditorDoc, result: MapResult): Map<SlideId, BlockNames> {
  const out = new Map<SlideId, BlockNames>();
  for (const n of result.graph.nodes) {
    const place = placeOf(doc.project, n.id);
    const chapter = doc.project.chapters.find((c) => c.id === n.chapter)?.title ?? '';
    out.set(n.id, {
      title: viewSlide(doc, n.id) ? slideLabel(doc, n.id, 60) : n.title,
      number: place?.number ?? 0,
      chapter,
    });
  }
  return out;
}

/** Os achados do PAINEL (Verificar) como o mapa conta: os do verificador + os links relativos fora das falas. */
function panelFindings(v: VerifyView): MapFinding[] {
  const out: MapFinding[] = v.findings.map((f) => ({
    code: f.code,
    level: f.level,
    ...(f.slide ? { slide: f.slide } : {}),
  }));
  for (const l of v.loose) out.push({ code: 'links.relative', level: 'info', slide: l.slide });
  return out;
}

const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

function findingsTip(byCode: Readonly<Record<string, number>>): string {
  return Object.entries(byCode)
    .map(([code, n]) => `${FINDING_TEXT[code as FindingCode]?.title ?? code}: ${n}`)
    .join('\n');
}

export default function MapView(props: ViewModeProps) {
  return (
    <ReactFlowProvider>
      <MapScreen {...props} />
    </ReactFlowProvider>
  );
}

function MapScreen(_props: ViewModeProps) {
  const env = useEditorEnv();
  const store = env.store;
  const s = useStyles();
  const map = useEditor(mapView);
  const doc = useEditor((st) => st.doc);
  const verify = useEditor(verifyView);
  const rf = useReactFlow();
  const result = map.result;
  const filter = map.filter;
  const [rfReady, setRfReady] = useState(false);
  const [ready, setReady] = useState(false);
  const [labels, setLabels] = useState(false);
  const labelsRef = useRef(false);
  const [far, setFar] = useState(false);
  const farRef = useRef(false);
  const [live, setLive] = useState('');
  const helpId = useId();
  const flowRef = useRef<HTMLDivElement>(null);
  const commands = useUiRegistries()?.commands ?? null;

  // --- pré-carga (W16): as imagens do 1º slide dos blocos que o próximo clique/tecla pode abrir ficam prontas antes —
  // o palco (buffer duplo) mostra o slide sem esperar baixar/decodificar (`preload.ts`). `revivable`: o StrictMode
  // do desenvolvimento desmonta e remonta com este MESMO objeto (W16, fechamento)
  const preloader = useMemo(
    () =>
      revivableSlidePreloader({
        urlsOf: (id) => {
          const assets = env.assets;
          const slide = assets ? viewSlide(store.getState().doc, id) : null;
          return slide && assets ? slideImageUrls(slide, assets) : [];
        },
      }),
    [store, env.assets],
  );
  useEffect(() => () => preloader.dispose(), [preloader]);

  // --- o mapa é só VISÃO: nada do modo Normal age por baixo dele (achado do verificador da L09) ---------------
  // 1) o teclado não fica "no palco" escondido (Tab selecionaria um objeto dele; digitar trocaria o texto de uma
  //    forma) nem com objetos selecionados (Delete apagaria): ao abrir e enquanto o mapa está na tela
  useEffect(() => {
    const calm = (): void => {
      const st = store.getState();
      if (st.view.mode !== MAP_MODE) return;
      if (st.view.focus !== 'slides' || st.view.editingText !== null)
        st.setView({ focus: 'slides', editingText: null });
      if (st.selection.objects.length) st.select({ objects: [] });
    };
    calm();
    return store.subscribe(calm);
  }, [store]);
  // 2) os atalhos do app que mexem no documento (Delete, Ctrl+X/D/M, setas, F2…) não chegam a ele: o ouvinte de
  //    CAPTURA da janela vem antes dos atalhos (bolha, `App.tsx`) e deixa passar só a tecla da própria tela, a de um
  //    controle e os comandos globais (`MAP_APP_COMMANDS` — Ctrl+Z, Ctrl+S, F5…), qualquer que seja o alvo (o foco
  //    pode estar no `body`, fora do mapa)
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.defaultPrevented) return;
      const st = store.getState();
      if (st.view.mode !== MAP_MODE || st.view.modals.length > 0 || st.view.preview !== null) return;
      const shortcut = shortcutOf(e);
      const target = e.target as Element | null;
      const verdict = mapKeyVerdict(
        {
          key: e.key,
          shortcut,
          ctrl: e.ctrlKey,
          alt: e.altKey,
          meta: e.metaKey,
          onFlow: typeof target?.matches === 'function' && target.matches('[data-testid="map-flow"]'),
          typing: isTypingTarget(target),
          interactive: isInteractiveTarget(target),
        },
        shortcut && commands ? commands.forKey(shortcut).map((c) => c.id) : [],
      );
      if (verdict === 'pass') return;
      e.stopPropagation();
      if (verdict === 'block') e.preventDefault();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [store, commands]);

  // --- montar o mapa (Worker) quando falta, quando o documento muda ou quando o capítulo/seção mudam ---------
  const filterKey = `${filter.chapter ?? ''}\u0000${filter.section ?? ''}`;
  const attempt = useRef<{ doc: EditorDoc | null; key: string }>({ doc: null, key: '' });
  useEffect(() => {
    if (!doc) return;
    const m = mapView(store.getState());
    if (m.status === 'running' || m.status === 'loading') return;
    const stale =
      !m.result || m.doc !== doc || m.result.chapter !== m.filter.chapter || m.result.section !== m.filter.section;
    if (!stale) return;
    if (attempt.current.doc === doc && attempt.current.key === filterKey && m.status === 'failed') return;
    // edição com o mapa aberto (Ctrl+Z): espera a rajada acabar; a 1ª abertura vai na hora
    const delay = m.result && m.doc !== doc ? 250 : 0;
    const t = setTimeout(() => {
      attempt.current = { doc, key: filterKey };
      void runMap(env);
    }, delay);
    return () => clearTimeout(t);
  }, [doc, filterKey, map.status, map.doc, map.result, env, store]);

  // --- bloco selecionado: o do slide ativo (ou o 1º desenhado) -----------------------------------------
  useEffect(() => {
    if (!result) return;
    const m = mapView(store.getState());
    const drawn = new Set(result.ids);
    const cur = m.selected ? result.graph.nodeOf[m.selected] : undefined;
    if (cur !== undefined && drawn.has(cur)) {
      if (cur !== m.selected) patchMap(store, { selected: cur, ...(m.opened ? { opened: cur } : {}) });
      return;
    }
    const active = store.getState().selection.slide;
    const fromActive = active ? result.graph.nodeOf[active] : undefined;
    patchMap(store, {
      selected: fromActive !== undefined && drawn.has(fromActive) ? fromActive : (result.ids[0] ?? null),
    });
  }, [result, store]);

  // --- nomes, achados, nós e ligações ---------------------------------------------------------------------
  const names = useMemo(() => (doc && result ? namesOf(doc, result) : new Map<SlideId, BlockNames>()), [doc, result]);
  const nodeById = useMemo(() => new Map<SlideId, MapNode>(result?.graph.nodes.map((n) => [n.id, n]) ?? []), [result]);
  const findings = useMemo(() => (verify.status === 'done' ? panelFindings(verify) : null), [verify]);
  const counts: FindingsByNode | null = useMemo(
    () => (result && findings ? findingsByNode(result.graph.nodeOf, findings) : null),
    [result, findings],
  );
  const titleOf = useCallback((id: SlideId) => names.get(id)?.title ?? id, [names]);
  const multiChapter = (doc?.project.chapters.length ?? 0) > 1 && filter.chapter === null;

  const exitsBy = useMemo(() => {
    const out = new Map<SlideId, { exits: number; end: boolean; dynamic: boolean; loop: boolean }>();
    for (const e of result?.graph.edges ?? []) {
      const x = out.get(e.from) ?? { exits: 0, end: false, dynamic: false, loop: false };
      x.exits++;
      if (e.to === 'endShow') x.end = true;
      else if (e.to === 'dynamic') x.dynamic = true;
      else if (e.to === e.from) x.loop = true;
      out.set(e.from, x);
    }
    return out;
  }, [result]);

  const describe = useCallback(
    (id: SlideId): string => {
      const n = nodeById.get(id);
      return n ? nodeDescription(n, titleOf(id), exitsBy.get(id)?.exits ?? 0) : '';
    },
    [nodeById, titleOf, exitsBy],
  );

  const visibleIds = useMemo(() => {
    if (!result) return [] as SlideId[];
    if (!filter.onlyFindings || !counts) return [...result.ids];
    return result.ids.filter((id) => counts.byNode.has(id));
  }, [result, filter.onlyFindings, counts]);

  const baseNodes = useMemo((): MapBlockNodeType[] => {
    if (!result) return [];
    return visibleIds.map((id) => {
      const n = nodeById.get(id) as MapNode;
      const nm = names.get(id);
      const ex = exitsBy.get(id);
      const f = counts?.byNode.get(id) ?? null;
      const badges: { key: string; short: string; help: string }[] = n.badges.map((b) => ({
        key: b,
        ...BADGE_TEXT[b],
      }));
      if (ex?.end)
        badges.push({ key: 'end', short: 'Fim do jogo', help: 'Daqui o jogo termina (volta à tela de título).' });
      if (ex?.dynamic)
        badges.push({
          key: 'dynamic',
          short: 'Volta',
          help: 'Uma saída depende do histórico (voltar ao último visto).',
        });
      if (ex?.loop) badges.push({ key: 'loop', short: '↻', help: 'O bloco tem um caminho que volta para ele mesmo.' });
      const chapterPrefix = multiChapter && nm?.chapter ? `${nm.chapter.slice(0, 16)} · ` : '';
      const data: MapBlockData = {
        title: nm?.title ?? n.title,
        meta: `${chapterPrefix}Slide ${nm?.number ?? '?'} · ${plural(n.slides.length, 'slide', 'slides')} · ${KIND_TEXT[n.kind]}`,
        kind: n.kind,
        badges,
        findings: counts ? (f ?? { errors: 0, warnings: 0, infos: 0 }) : null,
        findingsTip: f ? findingsTip(f.byCode) : '',
        findingCodes: counts ? JSON.stringify(f?.byCode ?? {}) : '',
        describe: describe(id),
        domId: nodeDomId(id),
        far,
      };
      return {
        id,
        type: 'block',
        position: result.layout.pos[id] ?? { x: 0, y: 0 },
        width: BLOCK_W,
        height: BLOCK_H,
        // já "medido": o tamanho é fixo (o do layout). Com `onlyRenderVisibleElements` os blocos fora da tela nunca
        // são medidos e o `fitView` do `@xyflow/react` esperaria por eles para sempre ("Ajustar à janela" parado)
        measured: { width: BLOCK_W, height: BLOCK_H },
        draggable: false,
        connectable: false,
        selectable: false,
        focusable: false,
        deletable: false,
        handles: HANDLES,
        data,
      };
    });
  }, [result, visibleIds, nodeById, names, exitsBy, counts, multiChapter, describe, far]);

  const selected = map.selected;
  const nodes = useMemo(
    () => baseNodes.map((n) => (n.id === selected ? { ...n, selected: true } : n)),
    [baseNodes, selected],
  );

  const baseEdges = useMemo((): Edge[] => {
    if (!result) return [];
    const ids = new Set(visibleIds);
    const layer = result.layout.layer;
    const out: Edge[] = [];
    for (const e of result.graph.edges) {
      if (e.to === 'endShow' || e.to === 'dynamic' || e.from === e.to) continue;
      if (!ids.has(e.from) || !ids.has(e.to)) continue;
      const text = edgeLabelText(e.label);
      out.push({
        id: `${e.from}>${e.to}`,
        source: e.from,
        target: e.to,
        ...handlesFor(layer[e.from], layer[e.to]),
        data: { text },
        style: e.conditional ? DASHED : SOLID,
        markerEnd: MARKER,
        ariaLabel: `Ligação de ${titleOf(e.from)} para ${titleOf(e.to)}${text ? ` (${text})` : ''}${
          e.conditional ? ', condicional' : ''
        }`,
        focusable: false,
        selectable: false,
        deletable: false,
        interactionWidth: 0,
      });
    }
    if (filter.side)
      for (const e of result.graph.sideEdges) {
        if (e.to === 'endShow' || e.to === 'dynamic' || e.from === e.to) continue;
        if (!ids.has(e.from) || !ids.has(e.to)) continue;
        out.push({
          id: `side:${e.side}:${e.from}>${e.to}`,
          source: e.from,
          target: e.to,
          ...handlesFor(layer[e.from], layer[e.to]),
          data: { text: '', side: true },
          style: SIDE,
          ariaLabel: `Ligação de ${titleOf(e.from)} para ${titleOf(e.to)} ${SIDE_TEXT[e.side]}`,
          focusable: false,
          selectable: false,
          deletable: false,
          interactionWidth: 0,
          zIndex: -1,
        });
      }
    return out;
  }, [result, visibleIds, filter.side, titleOf]);

  const edges = useMemo(
    () =>
      baseEdges.map((e) => {
        const side = (e.data as { side?: boolean }).side === true;
        const touch = selected !== null && (e.source === selected || e.target === selected);
        const text = (e.data as { text: string }).text;
        const label = !side && text && (labels || touch) ? text : undefined;
        if (!touch && !label) return e;
        return {
          ...e,
          ...(label ? { label, labelStyle: LABEL_STYLE, labelBgStyle: LABEL_BG, labelBgPadding: LABEL_PAD } : {}),
          // a ligação do bloco selecionado fica na camada das ligações, ABAIXO dos blocos (por cima, cobria o texto
          // de um bloco por onde passava — achado do verificador)
          ...(touch && !side
            ? { style: { ...(e.style ?? {}), stroke: EDGE_SELECTED, strokeWidth: 2.5 }, markerEnd: MARKER_SELECTED }
            : {}),
        };
      }),
    [baseEdges, labels, selected],
  );

  // --- ações ------------------------------------------------------------------------------------------
  const center = useCallback(
    (id: SlideId, zoom?: number) => {
      const p = result?.layout.pos[id];
      if (!p) return;
      void rf.setCenter(p.x + BLOCK_W / 2, p.y + BLOCK_H / 2, { zoom: zoom ?? rf.getZoom(), duration: 0 });
    },
    [result, rf],
  );

  const selectNode = useCallback(
    (id: SlideId, opts: { center?: boolean; announce?: boolean } = {}) => {
      const m = mapView(store.getState());
      patchMap(store, { selected: id, ...(m.opened ? { opened: id } : {}) });
      // o palco tem a vez: a pré-carga larga o que não é deste slide e espera (W16)
      preloader.focus(id);
      // o 1º slide do bloco vira o slide ativo (a faixa e o palco, por baixo do mapa, seguem)
      store.getState().select({ slide: id, slides: [id], objects: [] });
      if (opts.center) center(id);
      if (opts.announce) setLive(describe(id));
    },
    [store, center, describe, preloader],
  );

  const goTo = useCallback((slide: SlideId) => void goToFinding(env, slide), [env]);
  const toNormal = useCallback(() => store.getState().setView({ mode: 'normal', focus: 'slides' }), [store]);
  const toggleOpen = useCallback(
    (id: SlideId | null) => {
      const m = mapView(store.getState());
      patchMap(store, { opened: id === null || m.opened === id ? null : id });
    },
    [store],
  );

  // miniatura do 1º slide do bloco com o mouse parado sobre ele (só com mouse: `hover: hover`; nunca no movimento)
  const hoverRef = useRef<((h: HoverAt | null) => void) | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // depois do clique, o bloco clicado não mostra a miniatura até o mouse sair dele: o clique liga e desliga o
  // `data-moving` (o gesto do `@xyflow/react` começa no botão apertado) e o navegador "reentra" no bloco parado — a
  // miniatura vinha 450 ms depois de cada clique e o desenho dela atrasava o clique seguinte (~300 ms no SUB)
  const hoverMuted = useRef<SlideId | null>(null);
  // o clique esconde a miniatura (como a dica do PowerPoint) e a que estava para aparecer não aparece mais
  const hideHover = useCallback(() => {
    clearTimeout(hoverTimer.current);
    hoverRef.current?.(null);
  }, []);
  const onNodeClick: NodeMouseHandler<MapBlockNodeType> = useCallback(
    (_e, n) => {
      hideHover();
      hoverMuted.current = n.id;
      selectNode(n.id);
    },
    [selectNode, hideHover],
  );
  const onNodeDoubleClick: NodeMouseHandler<MapBlockNodeType> = useCallback(
    (_e, n) => {
      hideHover();
      hoverMuted.current = n.id;
      selectNode(n.id);
      patchMap(store, { opened: n.id });
    },
    [selectNode, store, hideHover],
  );
  const onNodeMouseLeave = useCallback(() => {
    hideHover();
    if (!flowRef.current?.hasAttribute('data-moving')) hoverMuted.current = null;
  }, [hideHover]);
  const onNodeMouseEnter: NodeMouseHandler<MapBlockNodeType> = useCallback(
    (e, n) => {
      // o clique costuma vir logo depois de o ponteiro entrar: as imagens do slide do bloco começam já (W16)
      preloader.want('hover', [n.id]);
      clearTimeout(hoverTimer.current);
      const el = flowRef.current;
      if (hoverMuted.current === n.id) return;
      hoverMuted.current = null;
      if (!el || e.buttons !== 0 || !canHover()) return;
      const box = el.getBoundingClientRect();
      const at: HoverAt = { id: n.id, x: e.clientX - box.left, y: e.clientY - box.top, w: box.width, h: box.height };
      // arrastando/rodinha quando o tempo vence: nada (a miniatura não acompanha o movimento)
      hoverTimer.current = setTimeout(() => {
        if (!el.hasAttribute('data-moving')) hoverRef.current?.(at);
      }, HOVER_MS);
    },
    [preloader],
  );
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey || !result) return;
      const cur = mapView(store.getState()).selected;
      const take = (): void => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        take();
        if (!cur) return;
        const drawn = new Set(visibleIds);
        const next = neighborInDirection(cur, e.key as ArrowKey, result.layout, linkedTo(result.graph, cur, drawn));
        if (next && drawn.has(next)) selectNode(next, { center: true, announce: true });
        else setLive(`${describe(cur)} — nenhum bloco ligado nessa direção`);
      } else if (e.key === 'Enter') {
        take();
        if (cur) goTo(cur);
      } else if (e.key === ' ') {
        take();
        if (cur) toggleOpen(cur);
      } else if (e.key === 'Escape') {
        take();
        if (mapView(store.getState()).opened) toggleOpen(null);
        else toNormal();
      } else if (e.key === '+' || e.key === '=') {
        take();
        void rf.zoomIn({ duration: 0 });
      } else if (e.key === '-') {
        take();
        void rf.zoomOut({ duration: 0 });
      } else if (e.key === '0') {
        take();
        void rf.fitView({ padding: 0.08, duration: 0, minZoom: 0.02 });
      }
    },
    [result, store, visibleIds, selectNode, describe, goTo, toggleOpen, toNormal, rf],
  );

  const onFocus = useCallback(() => {
    const cur = mapView(store.getState()).selected;
    if (cur) setLive(describe(cur));
  }, [store, describe]);

  // --- nível de detalhe pelo zoom e durante o movimento (critério (b) com o jogo inteiro à vista) -------------
  // `far` (estado: troca uma vez na fronteira, com folga) = a vista de longe (`FAR_IN`); `data-moving` no contêiner
  // (sem refazer a árvore do React) = arrastando/rodinha: os blocos e ligações não disputam o teste do ponteiro
  // a troca de nível redesenha os blocos à vista: em TRANSIÇÃO (o React fatia o trabalho e o quadro do gesto não espera
  // por ela — a rodinha cruzando a fronteira custava 3 quadros > 20 ms no SUB)
  const applyZoomLevel = useCallback((z: number) => {
    if (!Number.isFinite(z)) return;
    const want = z >= LABEL_ZOOM;
    if (want !== labelsRef.current) {
      labelsRef.current = want;
      startTransition(() => setLabels(want));
    }
    const nextFar = farRef.current ? z < FAR_OUT : z < FAR_IN;
    if (nextFar !== farRef.current) {
      farRef.current = nextFar;
      startTransition(() => setFar(nextFar));
    }
  }, []);
  // o fim do movimento também por tempo: um `end` que não vier (gesto interrompido) não deixa o mapa "em movimento"
  const moveIdle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stopMoving = useCallback(() => {
    clearTimeout(moveIdle.current);
    flowRef.current?.removeAttribute('data-moving');
  }, []);
  const onMove = useCallback(
    (_e: unknown, vp: Viewport) => {
      applyZoomLevel(vp.zoom);
      if (flowRef.current?.hasAttribute('data-moving')) {
        clearTimeout(moveIdle.current);
        moveIdle.current = setTimeout(stopMoving, MOVE_IDLE_MS);
      }
    },
    [applyZoomLevel, stopMoving],
  );
  const onMoveStart = useCallback(() => {
    flowRef.current?.setAttribute('data-moving', '');
    clearTimeout(moveIdle.current);
    moveIdle.current = setTimeout(stopMoving, MOVE_IDLE_MS);
    hideHover();
  }, [stopMoving, hideHover]);
  useEffect(() => () => clearTimeout(moveIdle.current), []);

  // --- pré-carga (W16): os blocos LIGADOS ao selecionado e, com o mapa parado, os à vista (do centro para fora) ---
  useEffect(() => {
    if (!ready || !result || !selected) return;
    const linked = linkedTo(result.graph, selected, new Set(visibleIds));
    preloader.want('neighbors', [...linked].slice(0, MAP_PRELOAD.neighbors));
  }, [ready, result, selected, visibleIds, preloader]);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const preloadVisible = useCallback(() => {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      const el = flowRef.current;
      // de longe (o jogo inteiro à vista) não: centenas de blocos — o `hover` cobre o clique
      if (!result || !el || farRef.current) return;
      const vp = rf.getViewport();
      const view = { ...vp, width: el.clientWidth, height: el.clientHeight };
      const size = { w: BLOCK_W, h: BLOCK_H };
      preloader.want('visible', visibleBlocks(visibleIds, result.layout.pos, size, view, MAP_PRELOAD.visible));
    }, MAP_PRELOAD.settleMs);
  }, [result, rf, visibleIds, preloader]);
  useEffect(() => () => clearTimeout(settleTimer.current), []);
  useEffect(() => {
    if (ready) preloadVisible();
  }, [ready, preloadVisible]);
  const onMoveEnd = useCallback(() => {
    stopMoving();
    preloadVisible();
  }, [stopMoving, preloadVisible]);

  // --- 1ª posição da vista (por capítulo/seção) e "pronto" ------------------------------------------------
  // Dois efeitos: o da POSIÇÃO roda uma vez por capítulo/seção; o do "pronto" (2 quadros depois) só depende da
  // posição feita — antes, os dois num efeito só: na 2ª abertura do mapa (o resultado já pronto na hora) qualquer
  // mudança nos 2 quadros seguintes (o `useReactFlow` inicializando, o resultado novo do Worker) cancelava o quadro
  // e a posição já marcada não deixava reagendar — `data-map-ready` e o Verificar nunca vinham (achado do verificador)
  const placedFor = useRef<string | null>(null);
  const [placed, setPlaced] = useState<string | null>(null);
  const viewKey = result ? `${result.chapter ?? ''}\u0000${result.section ?? ''}` : null;
  useEffect(() => {
    if (!result || !rfReady || viewKey === null || placedFor.current === viewKey) return;
    if (!nodes.length && result.ids.length) return;
    placedFor.current = viewKey;
    const el = flowRef.current;
    const w = el?.clientWidth ?? 800;
    const h = el?.clientHeight ?? 600;
    const fit = Math.min(w / (result.layout.width + 80), h / (result.layout.height + 80));
    const sel = mapView(store.getState()).selected;
    if (fit >= FIT_MIN || !sel) void rf.fitView({ padding: 0.08, maxZoom: 1, minZoom: 0.02, duration: 0 });
    else center(sel, READ_ZOOM);
    const z = fit >= FIT_MIN || !sel ? Math.min(1, fit) : READ_ZOOM;
    applyZoomLevel(z);
    setPlaced(viewKey);
  }, [result, rfReady, viewKey, nodes.length, rf, center, store, applyZoomLevel]);
  useEffect(() => {
    if (placed === null || ready) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        setReady(true);
        const m = mapView(store.getState());
        if (m.openedAt !== null && m.firstDrawMs === null)
          patchMap(store, { firstDrawMs: performance.now() - m.openedAt, openedAt: null });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [placed, ready, store]);

  // achados: os do Verificar (rodado SEM abrir o painel) depois do 1º desenho, se não forem do documento atual — e
  // só quando o MAPA já é do documento atual (uma rajada de Ctrl+Z com o mapa aberto = 1 mapa e 1 Verificar no fim,
  // não um por passo: o mapa espera a rajada acabar)
  const askedFor = useRef<EditorDoc | null>(null);
  useEffect(() => {
    if (!ready || !doc || map.doc !== doc || map.status !== 'done' || askedFor.current === doc) return;
    askedFor.current = doc;
    ensureFindings(env);
  }, [ready, doc, map.doc, map.status, env]);

  // Exibir › Zoom e a barra de status com o mapa aberto: o zoom é do modo de exibição ATUAL (como no PowerPoint) —
  // contorno da L09 (o roteamento é da L01, Pedido 3): a mudança do zoom do palco escondido volta atrás na hora e vira
  // o mesmo gesto no mapa (Ajustar à Janela = ajustar o mapa; maior = Ampliar; menor = Reduzir)
  useEffect(() => {
    let reverting = false;
    return store.subscribe((s, p) => {
      if (reverting || s.view.zoom === p.view.zoom || s.view.mode !== MAP_MODE || p.view.mode !== MAP_MODE) return;
      const next = s.view.zoom;
      const prev = p.view.zoom;
      reverting = true;
      try {
        store.getState().setView({ zoom: prev });
      } finally {
        reverting = false;
      }
      const base = prev === 'fit' ? p.view.effectiveZoom : prev;
      if (next === 'fit') void rf.fitView({ padding: 0.08, minZoom: 0.02, duration: 150 });
      else if (next > base) void rf.zoomIn({ duration: 150 });
      else if (next < base) void rf.zoomOut({ duration: 150 });
    });
  }, [store, rf]);

  // --- filtros ------------------------------------------------------------------------------------------
  const setFilter = useCallback(
    (patch: Partial<MapFilter>) => {
      const m = mapView(store.getState());
      patchMap(store, { filter: { ...m.filter, ...patch } });
    },
    [store],
  );
  const chapters = doc?.project.chapters ?? [];
  const sectionsOfChapter =
    filter.chapter !== null
      ? (chapters.find((c) => c.id === filter.chapter)?.sections ?? [])
      : chapters.length === 1
        ? (chapters[0]?.sections ?? [])
        : [];
  const onChapter = (e: ChangeEvent<HTMLSelectElement>): void => {
    const v = e.target.value;
    setFilter({ chapter: v ? (v as ChapterId) : null, section: null });
  };
  const onSection = (e: ChangeEvent<HTMLSelectElement>): void => {
    const v = e.target.value;
    const chapter = filter.chapter ?? (chapters.length === 1 ? (chapters[0]?.id ?? null) : null);
    setFilter({ chapter, section: v ? (v as SectionId) : null });
  };

  // --- tela -----------------------------------------------------------------------------------------------
  const sel = selected && nodeById.has(selected) ? selected : null;
  const busy = map.status === 'running' || map.status === 'loading';
  const statusText = result
    ? `${plural(visibleIds.length, 'bloco', 'blocos')} · ${plural(
        baseEdges.filter((e) => !(e.data as { side?: boolean }).side).length,
        'ligação',
        'ligações',
      )} · ${plural(result.slides, 'slide', 'slides')}`
    : '';
  const verifyText =
    verify.status === 'running' || verify.status === 'loading'
      ? 'Verificando o jogo… (os achados aparecem nos blocos)'
      : verify.status === 'done'
        ? // as MESMAS contas do resumo do painel Verificar (os links relativos são um grupo à parte lá também)
          `Achados do Verificar: ${plural(verify.counts.errors, 'erro', 'erros')}, ${plural(
            verify.counts.warnings,
            'aviso',
            'avisos',
          )}, ${plural(verify.counts.infos, 'informação', 'informações')}${
            verify.loose.length ? ` e ${plural(verify.loose.length, 'link relativo', 'links relativos')}` : ''
          }${
            counts && Object.keys(counts.unplaced).length
              ? ` (${plural(
                  Object.values(counts.unplaced).reduce((a, b) => a + b, 0),
                  'do projeto, sem slide',
                  'do projeto, sem slide',
                )})`
              : ''
          }${verify.doc !== doc ? ' — o jogo mudou desde a verificação' : ''}`
        : verify.status === 'failed'
          ? `O Verificar não respondeu: ${verify.message ?? ''}`
          : '';

  return (
    <div className={s.root} data-testid="map-view" data-map-ready={ready ? '1' : undefined}>
      <div className={s.toolbar} role="toolbar" aria-label="Mapa do Jogo">
        {chapters.length > 1 ? (
          <label className={s.field}>
            Capítulo
            <Select
              className={s.select}
              select={{ className: s.coarseSelect }}
              size="small"
              value={filter.chapter ?? ''}
              onChange={onChapter}
              aria-label="Capítulo"
            >
              <option value="">Todos os capítulos</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        {sectionsOfChapter.length > 1 ? (
          <label className={s.field}>
            Seção
            <Select
              className={s.select}
              select={{ className: s.coarseSelect }}
              size="small"
              value={filter.section ?? ''}
              onChange={onSection}
              aria-label="Seção"
            >
              <option value="">Todas as seções</option>
              {sectionsOfChapter.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.title || sec.id}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        <Checkbox
          className={s.coarse}
          label="Só com achados"
          checked={filter.onlyFindings}
          disabled={!counts}
          onChange={(_e, d: CheckboxOnChangeData) => setFilter({ onlyFindings: d.checked === true })}
        />
        <Checkbox
          className={s.coarse}
          label="Mostrar pausa, HUD e regras"
          checked={filter.side}
          disabled={!result?.graph.sideEdges.length}
          onChange={(_e, d: CheckboxOnChangeData) => setFilter({ side: d.checked === true })}
        />
        <span className={s.sep} aria-hidden="true" />
        <Button
          size="small"
          className={s.coarse}
          onClick={() => void rf.fitView({ padding: 0.08, minZoom: 0.02, duration: 150 })}
        >
          Ajustar à janela
        </Button>
        <Button size="small" className={s.coarse} onClick={() => void rf.zoomIn({ duration: 150 })}>
          Ampliar
        </Button>
        <Button size="small" className={s.coarse} onClick={() => void rf.zoomOut({ duration: 150 })}>
          Reduzir
        </Button>
        <span className={s.status} aria-live="polite">
          {statusText}
          {statusText && verifyText ? ' — ' : ''}
          {verifyText}
        </span>
        <Button size="small" appearance="primary" className={s.coarse} onClick={toNormal}>
          Voltar ao Normal
        </Button>
      </div>
      <div className={s.body}>
        <div className={s.flow} ref={flowRef}>
          {map.status === 'failed' && !result ? (
            <div className={s.center} role="alert">
              <span>Não deu para montar o mapa: {map.message}</span>
              <Button
                className={s.coarse}
                onClick={() => {
                  attempt.current = { doc: null, key: '' };
                  void runMap(env);
                }}
              >
                Tentar de novo
              </Button>
            </div>
          ) : (
            <ReactFlow<MapBlockNodeType>
              nodes={nodes}
              edges={far ? NO_EDGES : edges}
              nodeTypes={NODE_TYPES}
              onlyRenderVisibleElements
              nodesDraggable={false}
              nodesConnectable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              elementsSelectable={false}
              disableKeyboardA11y
              deleteKeyCode={null}
              selectionKeyCode={null}
              multiSelectionKeyCode={null}
              panActivationKeyCode={null}
              zoomActivationKeyCode={null}
              zoomOnDoubleClick={false}
              minZoom={0.02}
              maxZoom={2}
              onInit={() => setRfReady(true)}
              onMove={onMove}
              onMoveStart={onMoveStart}
              onMoveEnd={onMoveEnd}
              onNodeClick={onNodeClick}
              onNodeDoubleClick={onNodeDoubleClick}
              onNodeMouseEnter={onNodeMouseEnter}
              onNodeMouseLeave={onNodeMouseLeave}
              ariaLabelConfig={ARIA_PT}
              attributionPosition="top-right"
              // o `@xyflow/react` dá ao contêiner o papel `application` (vale com o `aria-activedescendant`)
              tabIndex={0}
              aria-label={`Mapa do Jogo: ${statusText}. Setas andam entre blocos ligados; Enter vai ao slide.`}
              aria-describedby={helpId}
              aria-activedescendant={sel ? nodeDomId(sel) : undefined}
              onKeyDown={onKeyDown}
              onFocus={onFocus}
              data-testid="map-flow"
            >
              <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="#D2D0CE" />
              {far && result ? (
                <ViewportPortal>
                  <FarEdges edges={baseEdges} pos={result.layout.pos} selected={selected} />
                </ViewportPortal>
              ) : null}
              <MiniMap pannable zoomable nodeColor={miniColor} nodeStrokeWidth={0} ariaLabel="Miniatura do mapa" />
              {/* embaixo: em cima ficam os blocos do começo do jogo (o "Ajustar à janela" os põe rente à borda) */}
              <Panel position="bottom-left">
                <Legend />
              </Panel>
            </ReactFlow>
          )}
          {!result && map.status !== 'failed' ? (
            // o mapa (`ReactFlow`) já monta vazio enquanto o Worker trabalha: a 1ª posição sai assim que o grafo chega
            <div className={s.waiting}>
              <Spinner size="small" label={map.status === 'loading' ? 'Carregando o projeto…' : 'Montando o mapa…'} />
            </div>
          ) : null}
          {busy && result ? (
            <div style={{ position: 'absolute', right: 12, top: 12 }}>
              <Spinner size="tiny" label="Atualizando o mapa…" />
            </div>
          ) : null}
          <div id={helpId} className={s.hiddenText}>
            Setas: andar entre blocos ligados. Enter: ir ao slide. Espaço: abrir o bloco. Esc: voltar ao modo Normal.
            Mais e menos: ampliar e reduzir. Zero: ajustar à janela.
          </div>
          <div className={s.hiddenText} aria-live="polite" data-testid="map-live">
            {live}
          </div>
          {doc && result ? <HoverThumb control={hoverRef} doc={doc} titleOf={titleOf} /> : null}
        </div>
        {result && sel && doc ? (
          <BlockPanel
            doc={doc}
            result={result}
            node={nodeById.get(sel) as MapNode}
            names={names}
            describe={describe(sel)}
            verify={verify}
            opened={map.opened === sel}
            onSelect={(id) => selectNode(id, { center: true })}
            onGo={goTo}
            onToggleOpen={() => toggleOpen(sel)}
          />
        ) : null}
      </div>
      {result && doc && map.opened && nodeById.has(map.opened) ? (
        <BlockStrip
          doc={doc}
          node={nodeById.get(map.opened) as MapNode}
          title={titleOf(map.opened)}
          onGo={goTo}
          onClose={() => toggleOpen(null)}
        />
      ) : null}
    </div>
  );
}

/** Onde o mouse parou sobre um bloco (px do contêiner do mapa) e o tamanho do contêiner. */
interface HoverAt {
  readonly id: SlideId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** O aparelho tem "passar o mouse por cima" (no toque, não: a miniatura apareceria no toque e ficaria). */
function canHover(): boolean {
  return typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover)').matches;
}

const HOVER_W = 200;

/**
 * A miniatura do 1º slide do bloco com o mouse parado sobre ele (F6_DESENHO §D5.5). Estado PRÓPRIO (o mapa não
 * se redesenha por ela): a tela dá o `control` (mostrar/esconder) e ela some ao arrastar ou ao sair do bloco.
 */
const HoverThumb = memo(function HoverThumb({
  control,
  doc,
  titleOf,
}: {
  control: MutableRefObject<((h: HoverAt | null) => void) | null>;
  doc: EditorDoc;
  titleOf(id: SlideId): string;
}) {
  const s = useStyles();
  const [at, setAt] = useState<HoverAt | null>(null);
  useEffect(() => {
    control.current = setAt;
    return () => {
      control.current = null;
    };
  }, [control]);
  const slide = at ? viewSlide(doc, at.id) : undefined;
  if (!at || !slide) return null;
  const stage = doc.project.stage;
  const imgH = Math.round((HOVER_W * stage.h) / stage.w);
  const boxH = imgH + 28;
  const left = Math.max(4, Math.min(at.x + 16, at.w - HOVER_W - 16));
  const top = at.y + 20 + boxH <= at.h ? at.y + 20 : Math.max(4, at.y - boxH - 12);
  return (
    <div className={s.hover} style={{ left, top }} aria-hidden="true" data-testid="map-hover-thumb" data-slide={at.id}>
      <div className={s.hoverImg} style={{ width: HOVER_W, height: imgH }}>
        <SlideThumb slide={slide} stage={stage} fonts={doc.project.fonts} width={HOVER_W} />
      </div>
      <div className={s.hoverCaption}>{titleOf(at.id)}</div>
    </div>
  );
});

/** Sem ligações no `@xyflow/react` (a vista de longe desenha as dela). */
const NO_EDGES: Edge[] = [];

/** Ponto de um bloco onde a ligação sai/entra (o meio da borda de cima ou de baixo — os `HANDLES`). */
function spotOf(
  p: { x: number; y: number },
  handle: string | null | undefined,
): { x: number; y: number; at: Position } {
  const top = handle === HANDLE.inTop || handle === HANDLE.outTop;
  return { x: p.x + BLOCK_W / 2, y: top ? p.y : p.y + BLOCK_H, at: top ? Position.Top : Position.Bottom };
}

/**
 * As ligações na VISTA DE LONGE: os MESMOS caminhos das do `@xyflow/react` (`getBezierPath`, dos mesmos pontos), juntos
 * em 3 caminhos SVG (sempre, com condição, pausa/HUD/regras) + as do bloco selecionado — nada por ligação, nada refeito
 * a cada quadro (o contêiner da vista só muda de `transform`). Traço de largura fixa na TELA (`non-scaling-stroke`):
 * a 3 % de zoom a linha de 1,5 px do mapa sumiria.
 */
const FarEdges = memo(function FarEdges({
  edges,
  pos,
  selected,
}: {
  edges: readonly Edge[];
  pos: MapLayout['pos'];
  selected: SlideId | null;
}) {
  const paths = useMemo(() => {
    const out = { solid: '', dashed: '', side: '' };
    for (const e of edges) {
      const a = pos[e.source];
      const b = pos[e.target];
      if (!a || !b) continue;
      const s = spotOf(a, e.sourceHandle);
      const t = spotOf(b, e.targetHandle);
      const [d] = getBezierPath({
        sourceX: s.x,
        sourceY: s.y,
        sourcePosition: s.at,
        targetX: t.x,
        targetY: t.y,
        targetPosition: t.at,
      });
      const side = (e.data as { side?: boolean } | undefined)?.side === true;
      const key = side ? 'side' : e.style === DASHED ? 'dashed' : 'solid';
      out[key] += d;
    }
    return out;
  }, [edges, pos]);
  const touch = useMemo(() => {
    if (selected === null) return '';
    let d = '';
    for (const e of edges) {
      if ((e.source !== selected && e.target !== selected) || (e.data as { side?: boolean } | undefined)?.side)
        continue;
      const a = pos[e.source];
      const b = pos[e.target];
      if (!a || !b) continue;
      const s = spotOf(a, e.sourceHandle);
      const t = spotOf(b, e.targetHandle);
      d += getBezierPath({
        sourceX: s.x,
        sourceY: s.y,
        sourcePosition: s.at,
        targetX: t.x,
        targetY: t.y,
        targetPosition: t.at,
      })[0];
    }
    return d;
  }, [edges, pos, selected]);
  return (
    <svg
      // abaixo dos blocos (z negativo na pilha da vista); não pega o ponteiro
      style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', zIndex: -1, pointerEvents: 'none' }}
      width={1}
      height={1}
      aria-hidden="true"
      data-testid="map-far-edges"
      data-count={edges.length}
    >
      {paths.side ? (
        <path
          d={paths.side}
          fill="none"
          stroke={SIDE_COLOR}
          strokeWidth={1}
          strokeDasharray="2 3"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      <path d={paths.solid} fill="none" stroke={EDGE_COLOR} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {paths.dashed ? (
        <path
          d={paths.dashed}
          fill="none"
          stroke={EDGE_COLOR}
          strokeWidth={1}
          strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {touch ? (
        <path d={touch} fill="none" stroke={EDGE_SELECTED} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      ) : null}
    </svg>
  );
});

const LABEL_STYLE = { fontSize: 11, fill: '#323130' };
const LABEL_BG = { fill: '#FFFFFF', fillOpacity: 0.9 };
const LABEL_PAD: [number, number] = [4, 2];

function miniColor(n: { data: unknown }): string {
  const kind = (n.data as MapBlockData).kind;
  return kind === 'menu'
    ? '#8764B8'
    : kind === 'minigame'
      ? '#107C10'
      : kind === 'end'
        ? '#A4262C'
        : kind === 'hidden'
          ? '#C8C6C4'
          : '#2B88D8';
}

const Legend = memo(function Legend() {
  const s = useStyles();
  const kinds: [string, string][] = [
    ['#2B88D8', 'fala'],
    ['#8764B8', 'menu'],
    ['#107C10', 'minigame'],
    ['#A4262C', 'fim'],
    ['#8A8886', 'oculto'],
  ];
  return (
    <div className={s.legend} aria-label="Legenda do mapa" role="note">
      {kinds.map(([c, t]) => (
        <span key={t}>
          <span className={s.swatch} style={{ backgroundColor: c }} aria-hidden="true" />
          {t}
        </span>
      ))}
      <span>
        <span className={s.line} style={{ borderTop: `2px solid ${EDGE_COLOR}` }} aria-hidden="true" />
        sempre
      </span>
      <span>
        <span className={s.line} style={{ borderTop: `2px dashed ${EDGE_COLOR}` }} aria-hidden="true" />
        com condição
      </span>
    </div>
  );
});

interface BlockPanelProps {
  doc: EditorDoc;
  result: MapResult;
  node: MapNode;
  names: ReadonlyMap<SlideId, BlockNames>;
  describe: string;
  verify: VerifyView;
  opened: boolean;
  onSelect(id: SlideId): void;
  onGo(slide: SlideId): void;
  onToggleOpen(): void;
}

function destText(e: MapEdge, names: ReadonlyMap<SlideId, BlockNames>): string {
  if (e.to === 'endShow') return 'Fim do jogo';
  if (e.to === 'dynamic') return 'Volta (depende do histórico)';
  const n = names.get(e.to);
  return n ? `${n.title} (Slide ${n.number})` : e.to;
}

const BlockPanel = memo(function BlockPanel({
  doc,
  result,
  node,
  names,
  describe,
  verify,
  opened,
  onSelect,
  onGo,
  onToggleOpen,
}: BlockPanelProps) {
  const s = useStyles();
  const nm = names.get(node.id);
  const section = findSection(doc.project, node.chapter, node.section)?.title ?? '';
  const chapter = nm?.chapter ?? '';
  const exits = exitsOf(result.graph, node.id);
  const entries = entriesOf(result.graph, node.id);
  const inBlock = new Set(node.slides);
  const findings =
    verify.status === 'done'
      ? [
          ...verify.findings.filter((f) => f.slide !== undefined && inBlock.has(f.slide)),
          ...verify.loose
            .filter((l) => inBlock.has(l.slide))
            .map((l, i) => ({
              id: `loose#${i}`,
              code: 'links.relative' as FindingCode,
              level: 'info' as const,
              message: 'Link relativo ("Próximo"/"Anterior") fora de uma fala.',
              slide: l.slide,
            })),
        ]
      : [];
  const byCode = new Map<string, typeof findings>();
  for (const f of findings) byCode.set(f.code, [...(byCode.get(f.code) ?? []), f]);
  return (
    <aside className={s.panel} aria-label="Bloco selecionado" data-testid="map-panel">
      <div>
        <h2 className={s.panelTitle}>{nm?.title ?? node.title}</h2>
        <div className={s.muted}>
          {describe}
          <br />
          {[chapter, section].filter(Boolean).join(' › ')}
        </div>
      </div>
      <div className={s.buttons}>
        <Button size="small" appearance="primary" className={s.coarse} onClick={() => onGo(node.id)}>
          Ir ao slide
        </Button>
        <Button size="small" className={s.coarse} onClick={onToggleOpen} aria-expanded={opened}>
          {opened ? 'Fechar bloco' : `Abrir bloco (${plural(node.slides.length, 'slide', 'slides')})`}
        </Button>
      </div>
      {node.badges.length ? (
        <div>
          {node.badges.map((b) => (
            <span key={b} className={s.chip} title={BADGE_TEXT[b].help}>
              {BADGE_TEXT[b].short}
            </span>
          ))}
        </div>
      ) : null}
      <section aria-label="Saídas">
        <h3 className={s.h3}>Saídas ({exits.length})</h3>
        <ul className={s.list}>
          {exits.map((e) => (
            <li key={`${e.to}`}>
              <button
                type="button"
                className={s.linkBtn}
                disabled={e.to === 'endShow' || e.to === 'dynamic'}
                onClick={() => (e.to !== 'endShow' && e.to !== 'dynamic' ? onSelect(e.to) : undefined)}
              >
                {e.label ? `"${edgeLabelText(e.label)}" → ` : '→ '}
                {destText(e, names)}
                {e.conditional ? ' (com condição)' : ''}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Entradas">
        <h3 className={s.h3}>Entradas ({entries.length})</h3>
        <ul className={s.list}>
          {entries.slice(0, 30).map((e) => (
            <li key={e.from}>
              <button type="button" className={s.linkBtn} onClick={() => onSelect(e.from)}>
                ← {names.get(e.from)?.title ?? e.from} (Slide {names.get(e.from)?.number ?? '?'})
              </button>
            </li>
          ))}
        </ul>
        {entries.length > 30 ? <div className={s.muted}>e mais {entries.length - 30}</div> : null}
      </section>
      <section aria-label="Achados do Verificar">
        <h3 className={s.h3}>Achados do Verificar{verify.status === 'done' ? ` (${findings.length})` : ''}</h3>
        {verify.status !== 'done' ? (
          <div className={s.muted}>{verify.status === 'failed' ? 'O Verificar não respondeu.' : 'Verificando…'}</div>
        ) : findings.length === 0 ? (
          <div className={s.muted}>Nenhum achado neste bloco.</div>
        ) : (
          [...byCode].map(([code, list]) => (
            <div key={code} data-map-finding-group={code}>
              <div>
                <strong>{FINDING_TEXT[code as FindingCode]?.title ?? code}</strong> ({list.length})
              </div>
              <ul className={s.list}>
                {list.slice(0, 6).map((f) => (
                  <li key={f.id}>
                    <button
                      type="button"
                      className={s.linkBtn}
                      onClick={() => (f.slide ? onGo(f.slide) : undefined)}
                      title={f.slide ? slideCaption(doc, f.slide, 40) : undefined}
                    >
                      {f.message}
                    </button>
                  </li>
                ))}
              </ul>
              {list.length > 6 ? <div className={s.muted}>e mais {list.length - 6}</div> : null}
            </div>
          ))
        )}
      </section>
    </aside>
  );
});

interface BlockStripProps {
  doc: EditorDoc;
  node: MapNode;
  title: string;
  onGo(slide: SlideId): void;
  onClose(): void;
}

/** Até quantos slides de um bloco aberto aparecem em fila (o resto: "e mais N" — "Ir ao slide" chega lá). */
const STRIP_MAX = 80;

const BlockStrip = memo(function BlockStrip({ doc, node, title, onGo, onClose }: BlockStripProps) {
  const s = useStyles();
  const env = useEditorEnv();
  const active = useEditor((st) => st.selection.slide);
  const shown = node.slides.slice(0, STRIP_MAX);
  return (
    <section className={s.strip} aria-label={`Slides do bloco ${title}`} data-testid="map-strip">
      <div className={s.stripHead}>
        <strong>{title}</strong>
        <span className={s.muted}>
          {plural(node.slides.length, 'slide', 'slides')} em fila — clique escolhe, clique duplo (ou Enter) abre no modo
          Normal
        </span>
        <span style={{ flexGrow: 1 }} />
        <Button size="small" className={s.coarse} onClick={onClose}>
          Fechar bloco
        </Button>
      </div>
      <ul className={s.stripList}>
        {shown.map((id) => {
          const slide = viewSlide(doc, id);
          const caption = slideCaption(doc, id, 28);
          return (
            <li key={id}>
              <button
                type="button"
                className={mergeClasses(s.stripItem, active === id && s.stripActive)}
                aria-label={caption}
                aria-current={active === id ? 'true' : undefined}
                data-map-strip-slide={id}
                onClick={() => env.store.getState().select({ slide: id, slides: [id], objects: [] })}
                onDoubleClick={() => onGo(id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    onGo(id);
                  }
                }}
              >
                <div className={s.thumbBox}>
                  {slide ? (
                    <SlideThumb slide={slide} stage={doc.project.stage} fonts={doc.project.fonts} width={124} />
                  ) : null}
                </div>
                <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{caption}</div>
              </button>
            </li>
          );
        })}
        {node.slides.length > shown.length ? (
          <li className={s.muted} style={{ alignSelf: 'center' }}>
            e mais {node.slides.length - shown.length}
          </li>
        ) : null}
      </ul>
    </section>
  );
});
