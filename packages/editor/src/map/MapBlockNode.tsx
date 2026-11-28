/**
 * Um BLOCO do Mapa do Jogo (F6, L09) — o nó do `@xyflow/react`: título, "Slide N · M slides · tipo", selos (início,
 * pausa, HUD, regra do capítulo, fim do jogo, volta) e as contagens dos achados do Verificar por nível (a dica lista
 * os títulos do painel com a contagem de cada código). Leve de propósito (centenas na tela): só `div`s com as
 * classes do Griffel, nenhum componente do Fluent nem `<Handle>`; as dicas são o `title` nativo. Longe (`data-far`
 * no mapa — zoom < 20 %) vira só a caixa colorida (as regras são do `MapView`).
 */
import { makeStyles, mergeClasses } from '@fluentui/react-components';
import type { MapNodeKind } from '@vnbobo/verify';
import type { Node, NodeProps } from '@xyflow/react';
import { memo, type ComponentType } from 'react';
import { DEFAULT_LAYOUT } from './layout.ts';
import { ChatRegular } from '@fluentui/react-icons/svg/chat';
import { EyeOffRegular } from '@fluentui/react-icons/svg/eye-off';
import { FlagRegular } from '@fluentui/react-icons/svg/flag';
import { GamesRegular } from '@fluentui/react-icons/svg/games';
import { ListRegular } from '@fluentui/react-icons/svg/list';

export interface MapBlockData extends Record<string, unknown> {
  readonly title: string;
  /** "Slide 12 · 5 slides · menu" (e o capítulo, com vários). */
  readonly meta: string;
  readonly kind: MapNodeKind;
  /** Selos: texto curto + explicação. */
  readonly badges: readonly { readonly key: string; readonly short: string; readonly help: string }[];
  /** Achados por nível (`null` = o Verificar ainda não respondeu). */
  readonly findings: { readonly errors: number; readonly warnings: number; readonly infos: number } | null;
  /** Dica dos achados ("Botões pequenos para o dedo: 2"). */
  readonly findingsTip: string;
  /** JSON das contagens por código (para conferência — roteiro no Edge). */
  readonly findingCodes: string;
  /** "Bloco: Parque, 12 slides, 3 saídas" (leitor de tela). */
  readonly describe: string;
  readonly domId: string;
  /**
   * Vista de LONGE (zoom baixo — `MapView` `FAR_IN`): só a caixa colorida (a cor do tipo na faixa da esquerda, o
   * fundo pelo achado mais grave, o selecionado cheio) — o texto teria menos de 4 px e centenas de blocos com texto
   * custavam cada quadro de arrastar. As marcas de conferência (`data-*`, `id`, `aria-label`) continuam.
   */
  readonly far?: boolean;
}

export type MapBlockNodeType = Node<MapBlockData, 'block'>;

/**
 * Pontos de ligação do bloco (invisíveis — o mapa não liga nada): a ligação que DESCE sai de baixo e entra por cima;
 * a que VOLTA (para uma camada acima — "voltar ao hub") sai de cima e entra por baixo, curta, em vez de dar a volta
 * no bloco; a da mesma camada sai e entra por baixo. O bloco NÃO usa o `<Handle>` do `@xyflow/react` (4 componentes por
 * bloco assinando o estado dele — 1.252 no SUB, todos reavaliados a cada quadro de arrastar): desenha 4 `span`s com
 * as MESMAS marcas que o `@xyflow/react` mede no DOM (classe `source`/`target`, `data-handleid`, `data-handlepos`) —
 * as posições batem com `node.handles` (`MapView` `HANDLES`), usadas antes da medida.
 */
export const HANDLE = { inTop: 'in-top', outTop: 'out-top', outBottom: 'out-bottom', inBottom: 'in-bottom' } as const;

/** Os 4 pontos no DOM (o `@xyflow/react` acha por `.source`/`.target`): no meio da borda de cima e da de baixo. */
const SPOTS = [
  { id: HANDLE.inTop, type: 'target', pos: 'top' },
  { id: HANDLE.outTop, type: 'source', pos: 'top' },
  { id: HANDLE.outBottom, type: 'source', pos: 'bottom' },
  { id: HANDLE.inBottom, type: 'target', pos: 'bottom' },
] as const;

/** Caixa do bloco (px do mapa) — a MESMA do layout (`layout.ts` `DEFAULT_LAYOUT`: 0 sobreposição pelas caixas). */
export const BLOCK_W = DEFAULT_LAYOUT.nodeW;
export const BLOCK_H = DEFAULT_LAYOUT.nodeH;

type Icon = ComponentType<{ className?: string; fontSize?: number | string }>;

const KIND_COLOR: Readonly<Record<MapNodeKind, { readonly bar: string; readonly bg: string; readonly icon: Icon }>> = {
  dialogue: { bar: '#2B88D8', bg: '#FFFFFF', icon: ChatRegular },
  menu: { bar: '#8764B8', bg: '#FFFFFF', icon: ListRegular },
  minigame: { bar: '#107C10', bg: '#FFFFFF', icon: GamesRegular },
  end: { bar: '#A4262C', bg: '#FFFFFF', icon: FlagRegular },
  hidden: { bar: '#8A8886', bg: '#F3F2F1', icon: EyeOffRegular },
};

const useStyles = makeStyles({
  box: {
    boxSizing: 'border-box',
    width: `${BLOCK_W}px`,
    height: `${BLOCK_H}px`,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    padding: '6px 8px 6px 12px',
    borderRadius: '6px',
    border: '1px solid #C8C6C4',
    boxShadow: '0 1px 2px rgba(0,0,0,0.12)',
    position: 'relative',
    overflow: 'hidden',
    fontFamily: '"Segoe UI", system-ui, sans-serif',
    color: '#201F1E',
    cursor: 'pointer',
  },
  hidden: {
    borderTopStyle: 'dashed',
    borderRightStyle: 'dashed',
    borderBottomStyle: 'dashed',
    borderLeftStyle: 'dashed',
  },
  selected: { border: '2px solid #C43E1C', boxShadow: '0 0 0 3px rgba(196,62,28,0.25)' },
  far: { boxShadow: 'none', padding: 0 },
  farBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '36px' },
  farError: { backgroundColor: '#F4B6BC' },
  farWarning: { backgroundColor: '#FFE38A' },
  farSelected: { backgroundColor: '#C43E1C', border: '2px solid #C43E1C' },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '5px' },
  head: { display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0 },
  icon: { flexShrink: 0, color: '#605E5C' },
  title: {
    flexGrow: 1,
    minWidth: 0,
    fontSize: '13px',
    lineHeight: '17px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  meta: {
    fontSize: '11px',
    lineHeight: '14px',
    color: '#605E5C',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  row: { display: 'flex', gap: '3px', flexWrap: 'nowrap', overflow: 'hidden', minHeight: '18px', alignItems: 'center' },
  chip: {
    flexShrink: 0,
    fontSize: '10px',
    lineHeight: '14px',
    padding: '1px 5px',
    borderRadius: '8px',
    backgroundColor: '#EDEBE9',
    color: '#323130',
    whiteSpace: 'nowrap',
  },
  error: { backgroundColor: '#FDE7E9', color: '#A4262C', fontWeight: 600 },
  warning: { backgroundColor: '#FFF4CE', color: '#8A5A00', fontWeight: 600 },
  info: { backgroundColor: '#DEECF9', color: '#004E8C' },
  findings: { display: 'flex', gap: '3px', flexShrink: 0 },
  /** Ponto de ligação: invisível, mas MEDIDO (`visibility`, não `display` — longe, `data-far` também só esconde). */
  spot: {
    position: 'absolute',
    left: 'calc(50% - 0.5px)',
    width: '1px',
    height: '1px',
    pointerEvents: 'none',
    visibility: 'hidden',
  },
  spotTop: { top: '-1px' },
  spotBottom: { bottom: '-1px' },
});

function MapBlockNodeImpl({ data, selected }: NodeProps<MapBlockNodeType>) {
  const s = useStyles();
  const color = KIND_COLOR[data.kind];
  const Icon = color.icon;
  const f = data.findings;
  const spots = SPOTS.map((h) => (
    <span
      key={h.id}
      className={`${h.type} ${s.spot} ${h.pos === 'top' ? s.spotTop : s.spotBottom}`}
      data-handleid={h.id}
      data-handlepos={h.pos}
      aria-hidden="true"
    />
  ));
  if (data.far)
    return (
      <div
        id={data.domId}
        role="button"
        aria-label={data.describe}
        aria-current={selected ? 'true' : undefined}
        className={mergeClasses(
          s.box,
          s.far,
          data.kind === 'hidden' && s.hidden,
          f?.errors ? s.farError : f?.warnings ? s.farWarning : undefined,
          selected && s.farSelected,
        )}
        style={selected || f?.errors || f?.warnings ? undefined : { backgroundColor: color.bg }}
        data-map-node=""
        data-far=""
        // o que a cor do fundo diz (o achado mais grave) — para conferir longe, onde os selos não cabem
        data-far-level={f?.errors ? 'error' : f?.warnings ? 'warning' : 'none'}
        data-kind={data.kind}
        data-finding-codes={data.findingCodes}
        title={data.describe}
      >
        {spots}
        <span className={s.farBar} style={{ backgroundColor: color.bar }} aria-hidden="true" />
      </div>
    );
  return (
    <div
      id={data.domId}
      role="button"
      aria-label={data.describe}
      aria-current={selected ? 'true' : undefined}
      className={mergeClasses(s.box, data.kind === 'hidden' && s.hidden, selected && s.selected)}
      style={{ backgroundColor: color.bg }}
      data-map-node=""
      data-kind={data.kind}
      data-finding-codes={data.findingCodes}
      title={data.describe}
    >
      {spots}
      <span className={s.bar} style={{ backgroundColor: color.bar }} aria-hidden="true" />
      <div className={s.head}>
        <Icon className={s.icon} fontSize={14} />
        <span className={s.title}>{data.title}</span>
        {f && f.errors + f.warnings + f.infos > 0 ? (
          <span className={s.findings} title={data.findingsTip}>
            {f.errors ? <span className={mergeClasses(s.chip, s.error)}>✖ {f.errors}</span> : null}
            {f.warnings ? <span className={mergeClasses(s.chip, s.warning)}>▲ {f.warnings}</span> : null}
            {f.infos ? <span className={mergeClasses(s.chip, s.info)}>ⓘ {f.infos}</span> : null}
          </span>
        ) : null}
      </div>
      <div className={s.meta}>{data.meta}</div>
      <div className={s.row}>
        {data.badges.map((b) => (
          <span key={b.key} className={s.chip} title={b.help} data-badge={b.key}>
            {b.short}
          </span>
        ))}
      </div>
    </div>
  );
}

export const MapBlockNode = memo(MapBlockNodeImpl);
