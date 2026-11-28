/**
 * ZONAS DE MÚSICA na faixa de miniaturas (dono: V06 — docs/PLANO_F5.md, V06; docs/EDITOR.md §11.6 e §12.3), pela
 * CAMADA da faixa (`thumbnails/ext.ts`): uma VISÃO dos `Slide.bgm` (nenhum dado novo; trechos em
 * `doc/commands/music-zones.ts`).
 *
 * - **Calha** de 12 px à esquerda dos números: uma BARRA por zona de música (cor da faixa, do 1º ao último slide da
 *   zona, atravessando cabeçalhos de seção do mesmo capítulo) e por silêncio (tracejada); slides sem música própria
 *   ("continua") ficam sem barra. Dica: a faixa e os slides; clique: seleciona os slides da zona (a Música do Slide
 *   passa a valer para ela); botão direito: o menu da miniatura para o slide naquela altura (Parar Música Aqui, Nova
 *   Zona…, Estender…).
 * - **Bordas arrastáveis** (`data-strip-interactive`: o arrastar de slides da faixa não começa nelas): arrastar estende
 *   ou encolhe a zona — prévia com a contagem, rolagem automática perto das bordas da faixa, Esc cancela; soltar = UM
 *   comando (`zoneEdge`) que grava `bgm` só nos slides que entram/saem. Borda entre duas zonas = a fronteira entre
 *   elas (uma cresce, a outra encolhe).
 * - **Selos** no canto da moldura do 1º slide de cada zona ("♪ Tema", "Silêncio") — na faixa E na Classificação de
 *   Slides (lá só os selos valem: as barras na grade são pedido ao arquiteto do editor).
 *
 * Desempenho (critério: p95 ≤ 20 ms por quadro rolando 1.071 slides): as contas que dependem do documento e das linhas
 * (`musicMap`, `zoneLayout`) são memoizadas e NÃO mudam ao rolar; por quadro só a busca binária da janela e as poucas
 * barras/bordas visíveis.
 */
import { makeStyles, tokens } from '@fluentui/react-components';
import type { Project, SlideId, TrackId } from '@vnbobo/format';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import {
  describeRun,
  musicMap,
  runLength,
  runSlides,
  trackTitle,
  zoneEdge,
  type MusicRun,
} from '../../doc/commands/music-zones.ts';
import { autoScrollStep } from '../../thumbnails/drag.ts';
import { slidesOfRow, type StripBadge, type StripLayerDef, type StripLayerProps } from '../../thumbnails/ext.ts';
import { rowAt } from '../../thumbnails/virtual.ts';
import {
  boundaryAt,
  boundaryY,
  clampEdge,
  visibleHandles,
  visibleSpans,
  zoneLayout,
  type ZoneHandle,
  type ZoneLayout,
} from './geometry.ts';

/** ID da camada (`StripLayerDef.id`). */
export const MUSIC_ZONES_LAYER = 'music.zones';
/** Largura da calha (px). */
export const ZONE_GUTTER = 12;

/** Cores das faixas (pela posição em `project.tracks`): longe do laranja da seleção das miniaturas. */
export const ZONE_COLORS = ['#0F6CBD', '#8764B8', '#107C10', '#CA5010', '#038387', '#C239B3', '#986F0B', '#4F6BED'];

export function trackColor(project: Pick<Project, 'tracks'>, track: TrackId): string {
  const i = project.tracks.findIndex((t) => t.id === track);
  return ZONE_COLORS[(i < 0 ? 0 : i) % ZONE_COLORS.length] as string;
}

const useStyles = makeStyles({
  bar: {
    position: 'absolute',
    boxSizing: 'border-box',
    borderRadius: '3px',
    pointerEvents: 'auto',
    cursor: 'pointer',
    ':hover': { boxShadow: `0 0 0 2px ${tokens.colorNeutralStroke1}` },
  },
  silence: {
    position: 'absolute',
    boxSizing: 'border-box',
    pointerEvents: 'auto',
    cursor: 'pointer',
    // linha tracejada no meio da calha
    backgroundImage: `linear-gradient(to bottom, ${tokens.colorNeutralForeground3} 50%, transparent 50%)`,
    backgroundSize: '2px 6px',
    backgroundRepeat: 'repeat-y',
    backgroundPosition: 'center top',
  },
  stop: {
    position: 'absolute',
    width: '6px',
    height: '6px',
    marginLeft: '-3px',
    backgroundColor: tokens.colorNeutralForeground3,
    pointerEvents: 'none',
  },
  handle: {
    position: 'absolute',
    height: '10px',
    marginTop: '-5px',
    pointerEvents: 'auto',
    cursor: 'ns-resize',
    touchAction: 'none',
    zIndex: 2,
    '&:hover > span': { opacity: 1 },
  },
  grip: {
    position: 'absolute',
    left: 0,
    top: '4px',
    height: '2px',
    borderRadius: '1px',
    backgroundColor: tokens.colorBrandBackground,
    opacity: 0,
    pointerEvents: 'none',
  },
  ghost: {
    position: 'absolute',
    boxSizing: 'border-box',
    borderRadius: '3px',
    border: `2px dashed ${tokens.colorBrandStroke1}`,
    backgroundColor: 'rgba(15, 108, 189, 0.12)',
    pointerEvents: 'none',
    zIndex: 3,
  },
  line: {
    position: 'absolute',
    height: '3px',
    marginTop: '-1px',
    borderRadius: '2px',
    backgroundColor: tokens.colorBrandBackground,
    pointerEvents: 'none',
    zIndex: 3,
  },
  label: {
    position: 'absolute',
    padding: '1px 6px',
    borderRadius: '8px',
    fontSize: tokens.fontSizeBase200,
    whiteSpace: 'nowrap',
    color: tokens.colorNeutralForegroundOnBrand,
    backgroundColor: tokens.colorBrandBackground,
    boxShadow: tokens.shadow4,
    pointerEvents: 'none',
    zIndex: 4,
  },
});

/** Arrastar uma borda: o novo 1º (`start`)/último (`end`) slide (índice no capítulo) e o Y da prévia. */
interface ZoneDrag {
  handle: ZoneHandle;
  index: number;
  y: number;
  clientX: number;
  clientY: number;
}

const startOrEnd = (h: ZoneHandle): number => (h.edge === 'end' ? h.run.end : h.run.start);
const newLength = (h: ZoneHandle, index: number): number =>
  h.edge === 'end' ? index - h.run.start + 1 : h.run.end - index + 1;

function runName(project: Pick<Project, 'tracks'>, run: MusicRun): string {
  return run.kind === 'track' ? `a música "${trackTitle(project, run.track as TrackId)}"` : 'o silêncio';
}

function handleTip(project: Pick<Project, 'tracks'>, h: ZoneHandle): string {
  const what = runName(project, h.run);
  const other = h.other ? ` e ${runName(project, h.other)} começa` : '';
  return h.edge === 'end'
    ? `Arraste para mudar onde ${what} termina${other} (grava a música de cada slide que entra ou sai; Esc cancela).`
    : `Arraste para mudar onde ${what} começa (grava a música de cada slide que entra ou sai; Esc cancela).`;
}

function ZonesLayer(p: StripLayerProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const map = musicMap(p.doc);
  const layout = useMemo(() => zoneLayout(map, p.rows, p.offsets), [map, p.rows, p.offsets]);
  const [drag, setDragState] = useState<ZoneDrag | null>(null);
  const dragRef = useRef<ZoneDrag | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef<{ p: StripLayerProps; layout: ZoneLayout }>({ p, layout });
  latest.current = { p, layout };
  const setDrag = (d: ZoneDrag | null): void => {
    dragRef.current = d;
    setDragState(d);
  };

  /** A lista que rola (a faixa). */
  const pane = (): HTMLElement | null => root.current?.closest<HTMLElement>('[data-testid="thumbnails"]') ?? null;
  /** Y do ponteiro em px do conteúdo da faixa. */
  const contentY = (clientY: number): number => {
    const el = pane();
    return clientY - (el?.getBoundingClientRect().top ?? 0) + (el?.scrollTop ?? 0);
  };
  const targetFor = (clientY: number, h: ZoneHandle): { index: number; y: number } | null => {
    const { p: now, layout: lay } = latest.current;
    const hit = boundaryAt(lay, now.rows, now.offsets, h.music, contentY(clientY));
    if (!hit) return null;
    const index = clampEdge(h.run, h.edge, hit.boundary, h.music.ids.length);
    const y = boundaryY(lay, now.rows, now.offsets, h.music, h.edge === 'end' ? index + 1 : index);
    return { index, y: y ?? hit.y };
  };

  const finish = (commit: boolean): void => {
    const d = dragRef.current;
    setDrag(null);
    if (!commit || !d) return;
    const h = d.handle;
    if (d.index === startOrEnd(h)) return;
    const st = env.store.getState();
    const ok = st.dispatch(zoneEdge, {
      slide: h.music.ids[h.run.start] as SlideId,
      edge: h.edge,
      to: h.music.ids[d.index] as SlideId,
    });
    if (ok && st.doc) {
      const what =
        h.run.kind === 'track' ? `Música "${trackTitle(st.doc.project, h.run.track as TrackId)}"` : 'Silêncio';
      st.notify('info', `${what}: ${runLength(h.run)} → ${newLength(h, d.index)} slides (Ctrl+Z desfaz).`);
    }
  };

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    let raf = 0;
    const update = (clientX: number, clientY: number): void => {
      const d = dragRef.current;
      if (!d) return;
      const t = targetFor(clientY, d.handle);
      setDrag({ ...d, ...(t ?? {}), clientX, clientY });
    };
    const move = (e: PointerEvent): void => update(e.clientX, e.clientY);
    const up = (e: PointerEvent): void => {
      update(e.clientX, e.clientY);
      finish(true);
    };
    const cancel = (): void => finish(false);
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };
    // rolagem automática perto das bordas da faixa (10 slides não cabem na tela)
    const tick = (): void => {
      const el = pane();
      const d = dragRef.current;
      if (el && d) {
        const r = el.getBoundingClientRect();
        const dy = autoScrollStep(d.clientY, r.top, r.bottom);
        if (dy) {
          const before = el.scrollTop;
          el.scrollTop = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, before + dy));
          if (el.scrollTop !== before) update(d.clientX, d.clientY);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, { capture: true });
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, { capture: true });
      cancelAnimationFrame(raf);
    };
    // `targetFor`/`finish` leem refs: o efeito vale pelo arrastar inteiro
  }, [dragging]);

  const gutter = p.gutter;
  if (!gutter) return <div ref={root} />;
  const project = p.doc.project;
  const winTop = p.offsets[p.from] ?? 0;
  const last = p.to - 1;
  const winBottom = last >= p.from ? (p.offsets[last] ?? 0) + (p.rows[last]?.height ?? 0) : winTop;
  const spans = visibleSpans(layout.spans, winTop, winBottom);
  const handles = visibleHandles(layout.handles, winTop - 8, winBottom + 8);
  const barX = gutter.x + 3;
  const barW = Math.max(2, gutter.width - 6);
  // a borda pega a calha e a coluna dos números (até a moldura)
  const handleW = Math.max(gutter.width, p.frame.x - gutter.x - 4);

  const selectZone = (ids: readonly SlideId[]): void => {
    if (!ids.length) return;
    const st = env.store.getState();
    st.setView({ focus: 'slides' });
    st.select({ slide: ids[0] as SlideId, slides: [...ids] });
  };
  /** Botão direito na barra: o menu da miniatura vale para o slide naquela altura. */
  const onBarMenu = (e: ReactMouseEvent<HTMLElement>): void => {
    const r = rowAt(p.offsets, p.rows, contentY(e.clientY));
    const row = p.rows[r];
    const id = row ? slidesOfRow(row)[0] : undefined;
    if (!id) return;
    // o menu de contexto da janela (que roda DEPOIS, no mesmo evento) acha o slide pelo `data-slide`; tirado logo
    // depois para nenhuma busca por `[data-slide]` na faixa confundir a barra com a miniatura
    const el = e.currentTarget;
    el.setAttribute('data-slide', id);
    setTimeout(() => el.removeAttribute('data-slide'), 0);
    const st = env.store.getState();
    st.setView({ focus: 'slides' });
    if (st.selection.slide !== id) st.select({ slide: id, slides: [id] });
  };
  const onHandleDown = (e: ReactPointerEvent, h: ZoneHandle): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setDrag({ handle: h, index: startOrEnd(h), y: h.y, clientX: e.clientX, clientY: e.clientY });
  };

  let ghost = null;
  if (drag) {
    const h = drag.handle;
    const fixed = boundaryY(layout, p.rows, p.offsets, h.music, h.edge === 'end' ? h.run.start : h.run.end + 1) ?? h.y;
    const top = Math.min(fixed, drag.y);
    const n0 = runLength(h.run);
    const n1 = newLength(h, drag.index);
    const diff = n1 - n0;
    ghost = (
      <>
        <div
          className={styles.ghost}
          style={{ left: gutter.x, width: gutter.width, top, height: Math.max(2, Math.abs(drag.y - fixed)) }}
          data-testid="zone-ghost"
        />
        <div className={styles.line} style={{ left: gutter.x, width: p.width - gutter.x - 8, top: drag.y }} />
        <div
          className={styles.label}
          style={{ left: gutter.x + gutter.width + 4, top: drag.y + (drag.y > fixed ? 4 : -22) }}
          data-testid="zone-drag-label"
        >
          {n1} {n1 === 1 ? 'slide' : 'slides'}
          {diff ? ` (${diff > 0 ? '+' : '−'}${Math.abs(diff)})` : ''}
        </div>
      </>
    );
  }

  return (
    <div ref={root} aria-hidden="true" data-testid="music-zones">
      {spans.map((s) => {
        const common = {
          'data-music-zone': s.run.kind,
          'data-zone-chapter': s.music.chapter,
          'data-zone-first': s.music.ids[s.run.start],
          'data-zone-last': s.music.ids[s.run.end],
          'data-zone-count': runLength(s.run),
          'data-menu': 'thumbnails',
          'data-strip-interactive': '',
          title: `${describeRun(project, s.run)} — clique: seleciona os slides da zona`,
          onClick: () => selectZone(runSlides(s.music, s.run)),
          onContextMenu: onBarMenu,
        };
        const height = Math.max(4, s.bottom - s.top);
        if (s.run.kind === 'silence') {
          return (
            <div
              key={s.key}
              {...common}
              className={styles.silence}
              style={{ left: gutter.x, width: gutter.width, top: s.top, height }}
            >
              <span className={styles.stop} style={{ left: gutter.width / 2, top: 0 }} />
            </div>
          );
        }
        return (
          <div
            key={s.key}
            {...common}
            data-zone-track={s.run.track ?? ''}
            className={styles.bar}
            style={{
              left: barX,
              width: barW,
              top: s.top,
              height,
              backgroundColor: trackColor(project, s.run.track as TrackId),
            }}
          />
        );
      })}
      {handles.map((h) => (
        <div
          key={h.key}
          className={styles.handle}
          style={{ left: gutter.x, width: handleW, top: h.y }}
          data-zone-edge={h.edge}
          data-zone-first={h.music.ids[h.run.start]}
          data-zone-last={h.music.ids[h.run.end]}
          data-strip-interactive=""
          title={handleTip(project, h)}
          onPointerDown={(e) => onHandleDown(e, h)}
        >
          <span className={styles.grip} style={{ width: gutter.width }} />
        </div>
      ))}
      {ghost}
    </div>
  );
}

const shortTitle = (t: string): string => (t.length > 22 ? `${t.slice(0, 21)}…` : t);

/** Selos no 1º slide de cada zona ("♪ Tema") e de cada silêncio — faixa e Classificação de Slides. */
/** O projeto aberto tem alguma faixa de música (a calha das zonas vale). */
function useHasTracks(): boolean {
  return useEditor((s) => (s.doc?.project.tracks.length ?? 0) > 0);
}

function useZoneBadges(): ((slide: SlideId) => StripBadge | null) | null {
  const doc = useEditor((s) => s.doc);
  const map = doc ? musicMap(doc) : null;
  const tracks = doc?.project.tracks ?? null;
  return useMemo(() => {
    if (!map || !tracks) return null;
    const project = { tracks };
    const out = new Map<SlideId, StripBadge>();
    for (const m of map.chapters) {
      for (const run of m.runs) {
        const id = m.ids[run.start] as SlideId;
        if (run.kind === 'track') {
          out.set(id, {
            label: `♪ ${shortTitle(trackTitle(project, run.track as TrackId))}`,
            tip: describeRun(project, run),
          });
        } else if (run.kind === 'silence') {
          out.set(id, { label: 'Silêncio', tip: describeRun(project, run) });
        }
      }
    }
    return out.size ? (id: SlideId) => out.get(id) ?? null : null;
  }, [map, tracks]);
}

export const STRIP_LAYERS: readonly StripLayerDef[] = [
  {
    id: MUSIC_ZONES_LAYER,
    order: 10,
    gutter: { side: 'start', width: ZONE_GUTTER },
    // a calha só existe com música no projeto (W9, pedido 1 da V06: o Salve e o JANTAR não têm faixa nenhuma)
    useGutter: useHasTracks,
    component: ZonesLayer,
    placement: 'above',
    useBadges: useZoneBadges,
  },
];
