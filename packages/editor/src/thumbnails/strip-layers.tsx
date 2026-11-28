/**
 * CAMADAS da faixa de miniaturas (F5 — contrato em `ext.ts`; arquiteto do editor): o registro
 * (`src/**\/*.strip.tsx` → `STRIP_LAYERS`) e as peças que a faixa (`ThumbnailPane.tsx`) e a Classificação
 * (`SlideSorter.tsx`) usam para chamar as camadas — os ganchos em ordem fixa, os selos e as camadas
 * desenhadas por cima/por baixo das linhas.
 */
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import type { SlideId } from '@vnbobo/format';
import { useMemo } from 'react';
import {
  collectStripLayers,
  type StripBadge,
  type StripLayerDef,
  type StripLayerProps,
  type StripRowsContext,
} from './ext.ts';
import type { ThumbRow } from './virtual.ts';

/** As camadas recolhidas (V06: `music/zones/*.strip.tsx`; V09: `thumbnails/blocks/*.strip.tsx`). */
export const STRIP_LAYER_DEFS: readonly StripLayerDef[] = collectStripLayers(
  import.meta.glob('../**/*.strip.tsx', { eager: true }),
);

const NO_BADGES: readonly StripBadge[] = Object.freeze([]);

/**
 * Chama o `useBadges` de cada camada (sempre na mesma ordem — `defs` é fixa) e junta: os selos de um
 * slide, na ordem das camadas; `null` = nenhuma camada tem selos agora.
 */
export function useStripBadges(defs: readonly StripLayerDef[]): ((slide: SlideId) => readonly StripBadge[]) | null {
  const fns: ((slide: SlideId) => StripBadge | null)[] = [];
  for (const d of defs) {
    if (!d.useBadges) continue;
    const fn = d.useBadges();
    if (fn) fns.push(fn);
  }
  if (!fns.length) return null;
  return (slide) => {
    let out: StripBadge[] | null = null;
    for (const fn of fns) {
      const b = fn(slide);
      if (b) (out ??= []).push(b);
    }
    return out ?? NO_BADGES;
  };
}

/**
 * Chama o `useGutter` de cada camada (mesma ordem sempre) e devolve as camadas cuja calha NÃO vale agora (a
 * mesma referência enquanto não mudar — a geometria das calhas é memoizada por ela).
 */
export function useStripGutterOff(defs: readonly StripLayerDef[]): ReadonlySet<string> {
  const off: string[] = [];
  for (const d of defs) if (d.useGutter && !d.useGutter()) off.push(d.id);
  const key = off.join('|');
  // a chave é o conteúdo da lista (outra lista igual = a mesma referência)
  return useMemo(() => new Set(key ? key.split('|') : []), [key]);
}

/** Chama o `useRows` de cada camada em cadeia (mesma ordem sempre). */
export function useStripRows(
  defs: readonly StripLayerDef[],
  rows: readonly ThumbRow[],
  ctx: StripRowsContext | null,
): readonly ThumbRow[] {
  let out = rows;
  for (const d of defs) if (d.useRows) out = d.useRows(out, ctx);
  return out;
}

const useStyles = makeStyles({
  badges: {
    position: 'absolute',
    top: '3px',
    right: '3px',
    zIndex: 1,
    display: 'flex',
    gap: '2px',
    maxWidth: 'calc(100% - 6px)',
    pointerEvents: 'none',
  },
  badge: {
    padding: '0 5px',
    height: '16px',
    lineHeight: '16px',
    borderRadius: '8px',
    fontSize: tokens.fontSizeBase100,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    backgroundColor: 'rgba(32, 31, 30, 0.78)',
    color: '#FFFFFF',
    boxShadow: tokens.shadow2,
  },
  brand: { backgroundColor: tokens.colorBrandBackground, color: tokens.colorNeutralForegroundOnBrand },
  warning: { backgroundColor: tokens.colorStatusWarningBackground3, color: tokens.colorNeutralForegroundOnBrand },
  layer: { position: 'absolute', left: 0, top: 0, right: 0, pointerEvents: 'none' },
});

/** Selos no canto da moldura (dentro do elemento `position: relative` da moldura). */
export function StripBadges({ badges }: { badges: readonly StripBadge[] }) {
  const styles = useStyles();
  if (!badges.length) return null;
  return (
    <div className={styles.badges} data-testid="strip-badges">
      {badges.map((b, i) => (
        <span
          key={`${i}:${b.label}`}
          className={mergeClasses(
            styles.badge,
            b.tone === 'brand' && styles.brand,
            b.tone === 'warning' && styles.warning,
          )}
          title={b.tip}
        >
          {b.label}
        </span>
      ))}
    </div>
  );
}

/**
 * As camadas `component` de um lugar (`below` antes das linhas, `above` depois): cada uma numa `div`
 * do tamanho do conteúdo que não recebe o mouse (o elemento que quiser põe `pointer-events: auto` e
 * `data-strip-interactive`).
 */
export function StripLayers({
  defs,
  placement,
  props,
  gutterOf,
}: {
  defs: readonly StripLayerDef[];
  placement: 'above' | 'below';
  props: Omit<StripLayerProps, 'gutter'>;
  gutterOf: (id: string) => StripLayerProps['gutter'];
}) {
  const styles = useStyles();
  return (
    <>
      {defs.map((d) => {
        const C = d.component;
        if (!C || (d.placement ?? 'above') !== placement) return null;
        return (
          <div key={d.id} className={styles.layer} style={{ height: props.total }} data-strip-layer={d.id}>
            <C {...props} gutter={gutterOf(d.id)} />
          </div>
        );
      })}
    </>
  );
}
