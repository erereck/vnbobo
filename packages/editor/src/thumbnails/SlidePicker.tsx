/**
 * SELETOR DE SLIDE reutilizável (docs/EDITOR.md §3.3, §11.1): lista virtualizada com MINIATURA,
 * NÚMERO e NOME de cada slide (sem nome: seção + 1º texto), por capítulo e seção, e uma caixa de
 * busca que acha pelo TEXTO do slide (índice do Localizar), pelo nome e pelo número ("12",
 * "ep2 705", "ep2 #705" = posição no .pptm). Opcionalmente, no topo, os destinos RELATIVOS
 * ("Primeiro slide", "Próximo slide"…), como o "Colocar neste Documento" do PowerPoint.
 *
 * Usado por: Excluir e Redirecionar… (E04), janela Link e Configurações de Ação (E11), Reproduzir
 * em Segundo Plano "até o slide…" (E08). Controlado (`value`/`onChange`); clique duplo ou Enter =
 * `onPick` (confirmar).
 */
import { Input, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import type { ChapterId, SlideId } from '@vnbobo/format';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useEditor } from '../app/env.tsx';
import { viewSlide } from '../doc/slide-view.ts';
import { originNote, slideLabel } from './names.ts';
import {
  PICKER_ROW_HEIGHT,
  pickerRows,
  RELATIVE_LABELS,
  type PickerRow,
  type PickTarget,
  type RelativeKind,
} from './picker-rows.ts';
import { SlideThumb } from './SlideThumb.tsx';
import { rowOffsets, visibleRange } from './virtual.ts';

// tipos e rótulos do seletor (quem usa — E11, E08 — importa daqui ou de `picker-rows.ts`)
export { pickerRows, RELATIVE_LABELS, type PickTarget, type RelativeKind } from './picker-rows.ts';

export interface SlidePickerProps {
  value: PickTarget | null;
  onChange(target: PickTarget): void;
  /** Clique duplo / Enter: escolher e confirmar. */
  onPick?(target: PickTarget): void;
  /** Destinos relativos mostrados no topo (padrão: nenhum). */
  relative?: readonly RelativeKind[];
  /** Slides que não podem ser escolhidos (ex.: os que vão ser excluídos). */
  exclude?: readonly SlideId[];
  /** Só um capítulo (padrão: todos). */
  chapter?: ChapterId;
  /** Altura da lista (px). Padrão 360. */
  height?: number;
  autoFocus?: boolean;
  /** Rótulo acessível da lista. */
  label?: string;
}

const SLIDE_H = PICKER_ROW_HEIGHT.slide;
const THUMB_W = 80;

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 },
  list: {
    position: 'relative',
    overflowY: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    outline: 'none',
    userSelect: 'none',
    ':focus-visible': { outline: `2px solid ${tokens.colorBrandStroke1}` },
  },
  row: {
    position: 'absolute',
    left: 0,
    right: 0,
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '0 8px',
    boxSizing: 'border-box',
    cursor: 'pointer',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  header: {
    position: 'absolute',
    left: 0,
    right: 0,
    padding: '4px 8px 0',
    fontSize: tokens.fontSizeBase100,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground3,
    textTransform: 'uppercase',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    boxSizing: 'border-box',
  },
  selected: {
    backgroundColor: tokens.colorBrandBackground2,
    ':hover': { backgroundColor: tokens.colorBrandBackground2Hover },
  },
  disabled: { opacity: 0.4, cursor: 'not-allowed' },
  thumb: {
    position: 'relative',
    overflow: 'hidden',
    flexShrink: 0,
    width: `${THUMB_W}px`,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: '#000',
  },
  text: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  number: { fontSize: tokens.fontSizeBase200, fontWeight: tokens.fontWeightSemibold },
  label: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  status: { fontSize: tokens.fontSizeBase100, color: tokens.colorNeutralForeground3, minHeight: '14px' },
});

const sameTarget = (a: PickTarget | null, b: PickTarget): boolean =>
  !!a && a.kind === b.kind && (a.kind !== 'slide' || (b.kind === 'slide' && a.slide === b.slide));

function targetOf(r: PickerRow): PickTarget | null {
  if (r.kind === 'relative') return { kind: r.rel };
  if (r.kind === 'slide') return { kind: 'slide', slide: r.slide };
  return null;
}

export function SlidePicker(props: SlidePickerProps) {
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const current = useEditor((s) => s.selection.slide);
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const height = props.height ?? 360;
  const exclude = useMemo(() => new Set(props.exclude ?? []), [props.exclude]);

  // busca com um pequeno atraso (digitar não refaz a lista a cada tecla)
  useEffect(() => {
    const t = setTimeout(() => setQuery(input), 120);
    return () => clearTimeout(t);
  }, [input]);

  // `ms` = tempo da busca (índice de texto) — vai num atributo do status (o cenário no Edge lê)
  const { rows, found, ms } = useMemo(() => {
    if (!doc) return { rows: [], found: null, ms: 0 };
    const t0 = performance.now();
    const r = pickerRows(doc, query, {
      ...(props.relative ? { relative: props.relative } : {}),
      ...(props.chapter ? { chapter: props.chapter } : {}),
      current,
    });
    return { ...r, ms: performance.now() - t0 };
  }, [doc, query, props.relative, props.chapter, current]);
  const { offsets, total } = useMemo(() => rowOffsets(rows), [rows]);
  const [from, to] = visibleRange(offsets, rows, scrollTop, height, 4);
  const selectable = useMemo(
    () => rows.flatMap((r, i) => (r.kind !== 'header' && !(r.kind === 'slide' && exclude.has(r.slide)) ? [i] : [])),
    [rows, exclude],
  );
  const selectedIndex = rows.findIndex((r) => {
    const t = targetOf(r);
    return !!t && sameTarget(props.value, t);
  });

  // a escolha atual fica visível (abrir com um valor; setas)
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || selectedIndex < 0) return;
    const top = offsets[selectedIndex] ?? 0;
    const bottom = top + (rows[selectedIndex]?.height ?? 0);
    if (top < el.scrollTop) el.scrollTop = top;
    else if (bottom > el.scrollTop + height) el.scrollTop = bottom - height;
    setScrollTop(el.scrollTop);
  }, [selectedIndex, offsets, rows, height]);

  if (!doc) return null;

  const choose = (i: number, confirm: boolean): void => {
    const r = rows[i];
    const t = r ? targetOf(r) : null;
    if (!t || (r?.kind === 'slide' && exclude.has(r.slide))) return;
    props.onChange(t);
    if (confirm) props.onPick?.(t);
  };

  const move = (dir: 1 | -1): void => {
    if (!selectable.length) return;
    const k = selectable.indexOf(selectedIndex);
    const next = k < 0 ? (dir > 0 ? 0 : selectable.length - 1) : Math.max(0, Math.min(selectable.length - 1, k + dir));
    choose(selectable[next] as number, false);
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault();
      const step = Math.max(1, Math.floor(height / SLIDE_H));
      for (let i = 0; i < step; i++) move(e.key === 'PageDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const i = selectedIndex >= 0 ? selectedIndex : selectable[0];
      if (i !== undefined) choose(i, true);
    }
  };

  const stage = doc.project.stage;
  const thumbH = Math.round((THUMB_W * stage.h) / stage.w);
  const renderRow = (r: PickerRow, top: number, i: number) => {
    if (r.kind === 'header') {
      return (
        <div key={r.key} className={styles.header} style={{ top, height: r.height }}>
          {r.text}
        </div>
      );
    }
    const selected = i === selectedIndex;
    if (r.kind === 'relative') {
      return (
        <div
          key={r.key}
          className={mergeClasses(styles.row, selected && styles.selected)}
          style={{ top, height: r.height }}
          role="option"
          aria-selected={selected}
          onClick={() => choose(i, false)}
          onDoubleClick={() => choose(i, true)}
        >
          {RELATIVE_LABELS[r.rel]}
        </div>
      );
    }
    const slide = viewSlide(doc, r.slide);
    const disabled = exclude.has(r.slide);
    const multi = doc.project.chapters.length > 1;
    const note = r.note ?? originNote(doc, r.slide);
    const chapterTitle = multi ? doc.project.chapters.find((c) => c.id === r.chapter)?.id : null;
    return (
      <div
        key={r.key}
        className={mergeClasses(styles.row, selected && styles.selected, disabled && styles.disabled)}
        style={{ top, height: r.height }}
        role="option"
        aria-selected={selected}
        aria-disabled={disabled}
        data-slide={r.slide}
        title={note ? `(${note})` : undefined}
        onClick={() => choose(i, false)}
        onDoubleClick={() => choose(i, true)}
      >
        <div className={styles.thumb} style={{ height: thumbH }}>
          {slide ? <SlideThumb slide={slide} stage={stage} fonts={doc.project.fonts} width={THUMB_W} /> : null}
        </div>
        <div className={styles.text}>
          <span className={styles.number}>
            {chapterTitle ? `${chapterTitle} · ` : ''}Slide {r.number}
            {slide?.hidden ? ' (oculto)' : ''}
          </span>
          <span className={styles.label}>{slideLabel(doc, r.slide, 60)}</span>
        </div>
      </div>
    );
  };

  return (
    <div className={styles.root}>
      <Input
        value={input}
        autoFocus={props.autoFocus}
        placeholder="Procurar por texto, nome ou número (ex.: ep2 #705)"
        aria-label="Procurar slide"
        onChange={(_, d) => setInput(d.value)}
        onKeyDown={onKeyDown}
      />
      <div
        className={styles.status}
        aria-live="polite"
        data-testid="slide-picker-status"
        data-ms={found === null ? undefined : ms.toFixed(1)}
      >
        {found === null
          ? ''
          : found
            ? `${found} ${found === 1 ? 'slide encontrado' : 'slides encontrados'}`
            : 'Nada encontrado'}
      </div>
      <div
        ref={list}
        className={styles.list}
        style={{ height }}
        role="listbox"
        aria-label={props.label ?? 'Slides'}
        tabIndex={0}
        data-testid="slide-picker"
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        onKeyDown={onKeyDown}
      >
        <div style={{ position: 'relative', height: total }}>
          {rows.slice(from, to).map((r, k) => renderRow(r, offsets[from + k] ?? 0, from + k))}
        </div>
      </div>
    </div>
  );
}
