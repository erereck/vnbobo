/**
 * FAIXA COM BLOCOS DE FALAS (dono: V09 — docs/PLANO_F5.md, V09; docs/EDITOR.md §3.3: "as ~660 falas do ep1 viram
 * ~89 blocos") pela CAMADA da faixa de miniaturas (`thumbnails/ext.ts`). Nada é gravado: os blocos são uma VISÃO da
 * herança (`model.ts`); recolher/abrir é estado de visão lembrado por projeto (`state.ts`).
 *
 * - **Selos** "vinculada a N" (o slide de onde ela herda) e "base de N" (quantos herdam dela) no canto da moldura —
 *   na faixa E na Classificação de Slides (lá, por enquanto, só os selos: o ponto de extensão da grade é pedido).
 * - **Realce da família** (camada por BAIXO das linhas): com um slide da cena selecionado — a base inclusive —, as
 *   linhas da cena inteira ficam tingidas; a base (e o slide de onde o selecionado herda direto) com a tinta forte.
 * - **Blocos** (calha de 12 px à esquerda dos números, só em projeto com slide vinculado): um colchete por bloco (a
 *   cena: a base + o trecho contíguo dos dependentes; NVL/chat = a página) com ▾/▸ no topo — clique (no glifo ou
 *   no número do 1º slide, ao lado): recolhe/abre (o ▸ fica parado na tela, como o cabeçalho de uma seção); clique
 *   no colchete: seleciona o bloco. Bloco RECOLHIDO = UMA linha `custom` no lugar das linhas dele: a miniatura do 1º
 *   slide em pilha, "▸ 12 falas", os números do 1º e do último slide e a 1ª fala como título; clique seleciona o
 *   bloco (ativo = o ÚLTIMO slide: o Novo Slide e a Nova Fala nascem depois dele), clique duplo ou o ▸ abre,
 *   arrastar move o bloco inteiro (`startDrag` da faixa: 1 entrada — `moveSlides`, que re-encadeia páginas NVL/chat
 *   ou recusa explicando). Teclado: → abre / ← recolhe o bloco do slide ativo, ↓/↑ passam pelo bloco recolhido como
 *   UM item (`commands-ui/blocks.commands.ts`), Shift+F10 = os itens do menu (`blocks.menu.ts`); leitor de tela: a
 *   linha recolhida é um item "Bloco de 12 falas, recolhido…". Excluir um bloco recolhido inteiro diz na barra
 *   quantos slides saíram (eles não estavam à vista).
 *
 * Desempenho (critério: p95 ≤ 20 ms por quadro rolando a faixa, no ritmo da roda, A/B com e sem a camada): tudo o que
 * depende do documento e das linhas é memoizado (`blocksOf`, `blockSpans`, `collapsedKeys`) e não muda ao rolar; por
 * quadro, a busca binária da janela e os poucos colchetes/realces visíveis; o desenho da linha recolhida
 * (`BlockRowBody`) é memoizado e barato de pintar (sem sombra, a pilha num elemento, `contain: strict`); título,
 * contagem e números só nas linhas recolhidas montadas.
 */
import { makeStyles, mergeClasses, Spinner, tokens } from '@fluentui/react-components';
import type { Project, Slide, SlideId } from '@vnbobo/format';
import { Fragment, memo, useEffect, useMemo, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { useEditor, useEditorEnv, type EditorEnv } from '../../app/env.tsx';
import { OFFICE_COLORS } from '../../app/theme.ts';
import { orderedSlideIds, type EditorDoc } from '../../doc/model.ts';
import { viewSlide } from '../../doc/slide-view.ts';
import type { EditorStore } from '../../doc/store.ts';
import {
  slidesOfRow,
  type StripBadge,
  type StripCustomRowProps,
  type StripLayerDef,
  type StripLayerProps,
  type StripRowsContext,
} from '../ext.ts';

import { SlideThumb } from '../SlideThumb.tsx';
import type { ThumbRow } from '../virtual.ts';
import {
  BLOCKS_LAYER,
  blockChip,
  blockCount,
  blockNumbers,
  blocksOf,
  blockSpans,
  blockTitle,
  collapseRows,
  familyOf,
  hasLinkedSlides,
  isBlockCollapsed,
  linkBadge,
  visibleBlockSpans,
  type BlockSpan,
  type LineBlock,
} from './model.ts';
import { collapsedBlocks, selectBlock, setBlocksCollapsed } from './state.ts';

/** Camada do realce da família (por baixo das linhas). */
export const FAMILY_LAYER = 'blocks.family';
/** Largura da calha dos colchetes (px). */
export const BLOCKS_GUTTER = 12;

const useStyles = makeStyles({
  toggle: {
    position: 'absolute',
    height: '16px',
    lineHeight: '16px',
    textAlign: 'center',
    fontSize: '10px',
    borderRadius: '3px',
    color: tokens.colorNeutralForeground1,
    backgroundColor: tokens.colorNeutralBackground4,
    pointerEvents: 'auto',
    cursor: 'pointer',
    zIndex: 2,
    ':hover': { backgroundColor: tokens.colorBrandBackground, color: tokens.colorNeutralForegroundOnBrand },
  },
  // alvo de toque: 44 px de altura e, para a direita, até a moldura (o número do 1º slide do bloco)
  hit: { position: 'absolute', left: 0, top: '-14px', bottom: '-14px' },
  bracket: {
    position: 'absolute',
    width: '5px',
    boxSizing: 'border-box',
    borderLeft: `2px solid ${tokens.colorNeutralStroke1}`,
    borderBottom: `2px solid ${tokens.colorNeutralStroke1}`,
    borderBottomLeftRadius: '3px',
    pointerEvents: 'auto',
    cursor: 'pointer',
    ':hover': { borderLeftColor: tokens.colorBrandStroke1, borderBottomColor: tokens.colorBrandStroke1 },
  },
  family: { position: 'absolute', left: 0, right: 0, backgroundColor: 'rgba(196, 62, 28, 0.07)' },
  familyBase: {
    backgroundColor: 'rgba(196, 62, 28, 0.16)',
    boxShadow: `inset 3px 0 0 ${OFFICE_COLORS.thumbSelected}`,
  },
  // a linha inteira isola o próprio desenho (a caixa tem o tamanho da linha da faixa)
  blockRow: { position: 'absolute', inset: 0, cursor: 'pointer', contain: 'strict' },
  number: {
    position: 'absolute',
    top: '6px',
    width: '28px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    fontSize: tokens.fontSizeBase200,
    lineHeight: '15px',
    color: tokens.colorNeutralForeground2,
    whiteSpace: 'nowrap',
  },
  stack: { position: 'absolute' },
  // a PILHA num elemento só: o cartão de trás e (pelo `::before`) o do meio, com borda, sem sombra
  cards: {
    position: 'absolute',
    boxSizing: 'border-box',
    border: `1px solid ${OFFICE_COLORS.thumbBorder}`,
    backgroundColor: tokens.colorNeutralBackground3,
    '::before': {
      content: '""',
      position: 'absolute',
      left: '-3px',
      top: '3px',
      right: 0,
      bottom: '-3px',
      boxSizing: 'border-box',
      border: `1px solid ${OFFICE_COLORS.thumbBorder}`,
      backgroundColor: tokens.colorNeutralBackground3,
    },
  },
  frame: {
    position: 'absolute',
    left: 0,
    top: 0,
    overflow: 'hidden',
    boxSizing: 'border-box',
    border: `1px solid ${OFFICE_COLORS.thumbBorder}`,
    backgroundColor: '#000',
  },
  selected: { outline: `3px solid ${OFFICE_COLORS.thumbSelected}`, outlineOffset: '0px' },
  active: { outline: `3px solid ${OFFICE_COLORS.thumbSelected}`, outlineOffset: '1px' },
  loading: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  chip: {
    position: 'absolute',
    left: '4px',
    bottom: '4px',
    zIndex: 1,
    maxWidth: 'calc(100% - 8px)',
    boxSizing: 'border-box',
    padding: '0 6px',
    height: '18px',
    lineHeight: '18px',
    borderRadius: '9px',
    fontSize: tokens.fontSizeBase100,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    color: tokens.colorNeutralForegroundOnBrand,
    backgroundColor: tokens.colorBrandBackground,
    cursor: 'pointer',
    ':hover': { backgroundColor: tokens.colorBrandBackgroundHover },
  },
  caption: {
    position: 'absolute',
    height: '16px',
    lineHeight: '16px',
    fontSize: tokens.fontSizeBase100,
    color: tokens.colorNeutralForeground2,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  srOnly: {
    position: 'absolute',
    width: '1px',
    height: '1px',
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
  },
});

/** O documento aberto tem slide vinculado (a calha dos colchetes vale)? */
function useHasLinks(): boolean {
  return useEditor((s) => !!s.doc && hasLinkedSlides(s.doc));
}

/** Os slides dos blocos recolhidos do projeto aberto (referência estável). */
function useCollapsed(project: string | null): ReadonlySet<string> {
  return useEditor((s) => collapsedBlocks(s.view, project));
}

/** Clique na linha de um bloco recolhido: Ctrl alterna o bloco na seleção; Shift estende do ativo até o bloco. */
function clickBlock(env: EditorEnv, doc: EditorDoc, block: LineBlock, e: ReactMouseEvent): void {
  const st = env.store.getState();
  const first = block.slides[0] as SlideId;
  const last = block.slides[block.slides.length - 1] as SlideId;
  if (e.ctrlKey || e.metaKey) {
    const sel = st.selection.slides;
    const all = block.slides.every((id) => sel.includes(id));
    const next = all ? sel.filter((id) => !block.slides.includes(id)) : [...new Set([...sel, ...block.slides])];
    st.setView({ focus: 'slides' });
    st.select({
      slide: next.includes(st.selection.slide ?? '') ? st.selection.slide : (next[0] ?? first),
      slides: next.length ? next : [first],
    });
    return;
  }
  if (e.shiftKey && st.selection.slide) {
    const order = orderedSlideIds(doc.project);
    const a = order.indexOf(st.selection.slide);
    const b0 = order.indexOf(first);
    const b1 = order.indexOf(last);
    const lo = Math.min(a, b0);
    const hi = Math.max(a, b1);
    st.setView({ focus: 'slides' });
    st.select({ slide: last, slides: order.slice(lo, hi + 1) });
    return;
  }
  selectBlock(env, block, { collapsed: true });
}

/**
 * Recolhe/abre o bloco e deixa o ▸/▾ PARADO na tela (como o cabeçalho de seção da faixa): a faixa mantém o slide
 * ativo no lugar quando ele está à vista; um quadro depois, a rolagem volta a pôr o topo do bloco onde estava.
 */
function toggleBlock(
  env: EditorEnv,
  pane: HTMLElement | null,
  span: Pick<BlockSpan, 'block' | 'collapsed' | 'top'>,
  topAfter: () => number | null,
): void {
  const screenY = pane ? span.top - pane.scrollTop : null;
  if (!setBlocksCollapsed(env.store, [span.block], !span.collapsed)) return;
  if (!pane || screenY === null || typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => {
    const now = topAfter();
    if (now === null) return;
    const max = Math.max(0, pane.scrollHeight - pane.clientHeight);
    const top = Math.min(max, Math.max(0, now - screenY));
    if (Math.abs(pane.scrollTop - top) > 1) pane.scrollTop = top;
  });
}

const paneOf = (el: Element | null): HTMLElement | null =>
  el?.closest<HTMLElement>('[data-testid="thumbnails"]') ?? null;

type StoreState = ReturnType<EditorStore['getState']>;

/**
 * Excluir um bloco RECOLHIDO inteiro (Delete, menu, faixa — qualquer caminho) tira slides que não estavam à vista: a
 * barra diz quantos, na mensagem da MESMA entrada (`noteEntry`; Ctrl+Z desfaz e o bloco volta recolhido).
 */
export function noteDeletedBlocks(s: StoreState, prev: StoreState): string | null {
  const doc = s.doc;
  const before = prev.doc;
  if (!doc || !before || doc === before || doc.project.id !== before.project.id) return null;
  const entry = s.history.past.at(-1);
  const last = prev.history.past.at(-1);
  if (!entry || (last && entry.id <= last.id)) return null;
  const set = collapsedBlocks(prev.view, before.project.id);
  if (!set.size) return null;
  const gone = blocksOf(before).blocks.filter(
    (b) => isBlockCollapsed(b, set) && b.slides.every((id) => doc.slides[id] === undefined),
  );
  const head = gone[0];
  if (!head) return null;
  const n = gone.reduce((k, b) => k + b.slides.length, 0);
  const text =
    gone.length === 1
      ? `Excluído o bloco recolhido "${blockTitle(before, head)}": ${n} slides (Ctrl+Z desfaz).`
      : `Excluídos ${gone.length} blocos recolhidos: ${n} slides (Ctrl+Z desfaz).`;
  s.noteEntry(entry.id, 'info', text);
  return text;
}

/** Colchetes e ▾/▸ dos blocos na calha (por cima das linhas). */
function BlocksLayer(p: StripLayerProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const root = useRef<HTMLDivElement>(null);
  const index = blocksOf(p.doc);
  const spans = useMemo(() => blockSpans(p.rows, p.offsets, index), [p.rows, p.offsets, index]);
  const latest = useRef(spans);
  latest.current = spans;
  useEffect(() => env.store.subscribe((s, prev) => void noteDeletedBlocks(s, prev)), [env.store]);
  const gutter = p.gutter;
  if (!gutter || !spans.length) return <div ref={root} />;
  const winTop = p.offsets[p.from] ?? 0;
  const last = p.to - 1;
  const winBottom = last >= p.from ? (p.offsets[last] ?? 0) + (p.rows[last]?.height ?? 0) : winTop;
  const visible = visibleBlockSpans(spans, winTop, winBottom);
  const lineX = gutter.x + Math.floor(gutter.width / 2) - 1;
  // o alvo do ▾/▸ vai até a moldura: o número do 1º slide (ou do bloco recolhido) também recolhe/abre
  const reach = Math.max(0, p.frame.x - 4 - (gutter.x + gutter.width));
  return (
    <div ref={root} aria-hidden="true" data-testid="line-blocks">
      {visible.map((s) => {
        const count = blockCount(p.doc, s.block);
        const what = s.block.page ? `página de ${count}` : count;
        return (
          <Fragment key={s.block.key}>
            {!s.collapsed && s.bottom - s.top > 30 ? (
              <div
                className={styles.bracket}
                style={{ left: lineX, top: s.top + 22, height: s.bottom - s.top - 28 }}
                data-strip-interactive=""
                data-block-bracket={s.block.key}
                title={`Bloco de falas: ${what} (clique: seleciona o bloco)`}
                onClick={() => selectBlock(env, s.block)}
              />
            ) : null}
            <div
              className={styles.toggle}
              style={{ left: gutter.x, width: gutter.width, top: s.top + 4 }}
              data-strip-interactive=""
              data-block-toggle={s.block.key}
              data-block-collapsed={s.collapsed ? 'true' : 'false'}
              data-block-slides={s.block.slides.length}
              title={`${s.collapsed ? 'Abrir' : 'Recolher'} o bloco de falas: ${what} (teclado: ${s.collapsed ? '→' : '←'} com o foco nas miniaturas)`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                const key = s.block.key;
                toggleBlock(
                  env,
                  paneOf(root.current),
                  s,
                  () => latest.current.find((x) => x.block.key === key)?.top ?? null,
                );
              }}
            >
              <span className={styles.hit} style={{ right: -reach }} data-block-hit="" />
              {s.collapsed ? '▸' : '▾'}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

/** Realce da família do slide selecionado (por baixo das linhas). */
function FamilyLayer(p: StripLayerProps) {
  const styles = useStyles();
  const active = useEditor((s) => s.selection.slide);
  const slides = p.doc.slides;
  const doc = p.doc;
  // a família depende só dos slides crus e do ativo
  const family = useMemo(() => familyOf(doc, active), [slides, active]);
  if (!family || family.members.size < 2) return null;
  const strong = new Set<SlideId>([family.root, ...(family.base ? [family.base] : [])]);
  const out = [];
  for (let i = p.from; i < p.to; i++) {
    const r = p.rows[i] as ThumbRow | undefined;
    if (!r) continue;
    const ids = slidesOfRow(r);
    if (!ids.some((id) => family.members.has(id))) continue;
    out.push(
      <div
        key={r.key}
        className={mergeClasses(styles.family, ids.some((id) => strong.has(id)) && styles.familyBase)}
        style={{ top: p.offsets[i] ?? 0, height: r.height }}
        data-family-row={r.key}
      />,
    );
  }
  return (
    <div aria-hidden="true" data-testid="family-highlight" data-family-root={family.root}>
      {out}
    </div>
  );
}

interface BlockRowBodyProps {
  readonly block: LineBlock;
  readonly slide: Slide | null;
  readonly stage: Project['stage'];
  readonly fonts: Project['fonts'];
  readonly frameX: number;
  readonly frameW: number;
  readonly thumbH: number;
  readonly selected: boolean;
  readonly active: boolean;
  readonly title: string;
  readonly count: string;
  readonly chip: string;
  readonly first: number;
  readonly last: number;
}

/**
 * O DESENHO da linha recolhida (memoizado: rolar a faixa redesenha a faixa a cada quadro, e a linha só muda quando
 * o bloco, o slide, a seleção ou a largura mudam). Sem eventos: a linha de fora (`BlockRow`) trata o clique.
 */
const BlockRowBody = memo(function BlockRowBody(p: BlockRowBodyProps) {
  const styles = useStyles();
  const { block } = p;
  return (
    <>
      <span className={styles.srOnly}>
        {`${block.page ? 'Página' : 'Bloco'} de ${p.count}, recolhido: slides ${p.first} a ${p.last}. ${p.title}`}
      </span>
      <div aria-hidden="true" className={styles.number} style={{ left: p.frameX - 32 }}>
        <span>{p.first}</span>
        <span>–{p.last}</span>
      </div>
      <div
        aria-hidden="true"
        className={styles.stack}
        style={{ left: p.frameX, top: 6, width: p.frameW, height: p.thumbH }}
      >
        <div className={styles.cards} style={{ left: 6, top: -5, width: p.frameW - 6, height: p.thumbH }} />
        <div
          className={mergeClasses(styles.frame, p.selected && styles.selected, p.active && styles.active)}
          style={{ width: p.frameW, height: p.thumbH }}
        >
          {p.slide ? (
            <SlideThumb slide={p.slide} stage={p.stage} fonts={p.fonts} width={p.frameW} />
          ) : (
            <div className={styles.loading}>
              <Spinner size="tiny" />
            </div>
          )}
          <span className={styles.chip} data-block-expand={block.key} title={`Abrir o bloco: ${p.count}`}>
            ▸ {p.chip}
          </span>
        </div>
      </div>
      <div
        aria-hidden="true"
        className={styles.caption}
        style={{ left: p.frameX, width: p.frameW, top: 6 + p.thumbH + 3 }}
        data-testid="block-title"
      >
        {p.title}
      </div>
    </>
  );
});

/** Linha de um bloco RECOLHIDO (a faixa põe a caixa `role="option"` e o arrastar; aqui o clique e o desenho). */
function BlockRow({ row, doc, frame, metrics, selected, active, startDrag, consumeClick }: StripCustomRowProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const block = row.data as LineBlock;
  const head = block.slides[0] as SlideId;
  const slide = viewSlide(doc, head);
  const slides = doc.slides;
  const project = doc.project;
  // a 1ª fala (resolvida: nome mostrado e texto), a contagem e os números — só nas linhas montadas
  const title = useMemo(() => blockTitle(doc, block), [slides, project.characters, block]);
  const info = useMemo(
    () => ({ count: blockCount(doc, block), chip: blockChip(doc, block), ...blockNumbers(doc, block) }),
    [slides, project, block],
  );
  const thumbH = Math.max(10, metrics.slide - 14);
  const self = useRef<HTMLDivElement>(null);
  const expand = (): void => {
    // a linha do bloco é a caixa posicionada pela faixa (pai deste desenho); aberto, o 1º slide fica no MESMO
    // topo (nada acima muda)
    const box = self.current?.parentElement ?? null;
    const top = box?.offsetTop ?? 0;
    toggleBlock(env, paneOf(box), { block, collapsed: true, top }, () => top);
  };
  return (
    <div
      ref={self}
      className={styles.blockRow}
      data-block-row={block.key}
      data-block-slides={block.slides.length}
      title={`${block.page ? 'Página de falas' : 'Bloco de falas'}: ${info.count} — slides ${info.first} a ${info.last}\n${title}\n(clique: seleciona o bloco; clique duplo ou ▸: abre; arrastar: move o bloco inteiro)`}
      // arrastar começa em qualquer ponto da linha (o "▸ N falas" inclusive: clicar nele abre, arrastar move). Com
      // Ctrl/Shift é seleção (o clique), não arrasto; sem eles o bloco é selecionado JÁ com o ativo no ÚLTIMO slide
      // (a faixa só reseleciona — com o ativo no 1º — quando nem todos os slides do bloco estão na seleção)
      onPointerDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        const sel = env.store.getState().selection.slides;
        if (!block.slides.every((id) => sel.includes(id))) selectBlock(env, block, { collapsed: true });
        startDrag(e);
      }}
      onClick={(e) => {
        // o clique que vem com o soltar de um arrasto não abre nem seleciona
        if (consumeClick()) return;
        if ((e.target as Element | null)?.closest?.('[data-block-expand]')) expand();
        else clickBlock(env, doc, block, e);
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        expand();
      }}
    >
      <BlockRowBody
        block={block}
        slide={slide}
        stage={project.stage}
        fonts={project.fonts}
        frameX={frame.x}
        frameW={frame.width}
        thumbH={thumbH}
        selected={selected}
        active={active}
        title={title}
        count={info.count}
        chip={info.chip}
        first={info.first}
        last={info.last}
      />
    </div>
  );
}

/** Linhas com os blocos recolhidos trocados por uma linha `custom` cada. */
function useBlockRows(rows: readonly ThumbRow[], ctx: StripRowsContext | null): readonly ThumbRow[] {
  const project = ctx?.doc.project.id ?? null;
  const collapsed = useCollapsed(project);
  const index = ctx ? blocksOf(ctx.doc) : null;
  const metrics = ctx?.metrics ?? null;
  return useMemo(
    () => (index && metrics ? collapseRows(rows, index, collapsed, metrics) : rows),
    [rows, index, collapsed, metrics],
  );
}

/** Selos "vinculada a N"/"base de N" (faixa e Classificação de Slides). */
function useLinkBadges(): ((slide: SlideId) => StripBadge | null) | null {
  const doc = useEditor((s) => s.doc);
  const slides = doc?.slides ?? null;
  const project = doc?.project ?? null;
  const loaded = doc?.loaded ?? null;
  return useMemo(() => {
    if (!doc || !hasLinkedSlides(doc)) return null;
    const cache = new Map<SlideId, StripBadge | null>();
    return (id: SlideId) => {
      let b = cache.get(id);
      if (b === undefined) cache.set(id, (b = linkBadge(doc, id)));
      return b;
    };
    // o selo depende dos slides crus, da ordem/números (projeto) e do que já carregou
  }, [slides, project, loaded]);
}

export const STRIP_LAYERS: readonly StripLayerDef[] = [
  {
    id: FAMILY_LAYER,
    order: 19,
    component: FamilyLayer,
    placement: 'below',
  },
  {
    id: BLOCKS_LAYER,
    order: 20,
    gutter: { side: 'start', width: BLOCKS_GUTTER },
    // a calha só existe em projeto com slide vinculado (os 3 jogos importados, sem F5, não perdem largura)
    useGutter: useHasLinks,
    component: BlocksLayer,
    placement: 'above',
    useBadges: useLinkBadges,
    useRows: useBlockRows,
    row: BlockRow,
  },
];
