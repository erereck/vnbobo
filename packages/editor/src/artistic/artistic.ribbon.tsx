/**
 * Controles da faixa da aba **Efeitos Artísticos** (docs/EFEITOS_ARTISTICOS.md §3.1) e o item de paridade com o
 * PowerPoint no Formato da Imagem › Ajustar:
 *
 * - `artistic.gallery` "Efeitos Artísticos ▾" — a galeria grande (categorias, miniaturas da imagem selecionada);
 * - `picture.artisticEffects` "Efeitos Artísticos ▾" — a MESMA galeria compacta + "Opções de Efeitos Artísticos…";
 * - `artistic.amount` "Transparência" 0–100 % (= 1 − `amount`, como o PowerPoint);
 * - `artistic.layers` "Camadas ▾" — até 3 empilhados: escolher a ativa, subir, descer, remover; "Empilhar";
 * - `artistic.compare` "Comparar com o Original" — SEGURAR mostra o original enquanto o botão está apertado; um CLIQUE
 *   liga/desliga (só o palco; nada no documento).
 *
 * Os controles do grupo "Filtro do Slide" (`slideFilter.*`) são da tarefa do filtro (`src/slide-filter/`).
 */
import { Button, makeStyles, tokens, Tooltip } from '@fluentui/react-components';
import { ArrowDownRegular } from '@fluentui/react-icons/svg/arrow-down';
import { ArrowUpRegular } from '@fluentui/react-icons/svg/arrow-up';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import { ImageSparkleRegular } from '@fluentui/react-icons/svg/image-sparkle';
import { ImageSplitRegular } from '@fluentui/react-icons/svg/image-split';
import { LayerDiagonalRegular } from '@fluentui/react-icons/svg/layer-diagonal';
import { useEffect, useRef, useState } from 'react';
import type { EditorEnv } from '../app/env.tsx';
import { DropButton, keepFocus, MenuOption, MenuSeparator, MenuTitle, PendingInput } from '../panes/format/ui.tsx';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { applyArtisticChange, setArtisticExt } from './apply.ts';
import { openArtisticOptions } from './commands.ts';
import { GalleryDropButton } from './drop.tsx';
import { ArtisticGallery, useArtisticState } from './gallery.tsx';
import { defOf, listLabel, moveLayer, removeLayer, setTransparency, transparencyOf, type ArtisticOp } from './model.ts';
import { endCompare, onStageMode, stageMode, startCompare } from './stage-preview.ts';

const useStyles = makeStyles({
  row: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: tokens.fontSizeBase200, height: '24px' },
  layer: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    minHeight: '32px',
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  layerName: { flex: 1, minWidth: '120px' },
  icon: { minWidth: '32px', '@media (pointer: coarse)': { minWidth: '44px', minHeight: '44px' } },
  large: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    height: '66px',
    minWidth: '48px',
    maxWidth: '84px',
    padding: '2px 4px',
    fontSize: tokens.fontSizeBase200,
    lineHeight: '14px',
    whiteSpace: 'normal',
    textAlign: 'center',
  },
  largeIcon: { fontSize: '28px' },
  small: {
    justifyContent: 'flex-start',
    height: '22px',
    minWidth: 'auto',
    padding: '0 6px',
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
  },
  iconOnly: { minWidth: '26px', width: '26px', height: '24px', padding: '0' },
  on: { backgroundColor: tokens.colorBrandBackground2 },
});

function GalleryControl({ env, size, iconOnly }: RibbonControlProps) {
  const state = useArtisticState(env);
  return (
    <GalleryDropButton
      id="artistic.gallery"
      label="Efeitos Artísticos"
      tip={`Efeitos artísticos da imagem (${listLabel(state.list)}): 22 como os do PowerPoint e muitos novos. Passe o mouse para ver no slide; clique para aplicar.`}
      icon={ImageSparkleRegular}
      size={size}
      iconOnly={iconOnly}
      content={(close) => <ArtisticGallery env={env} onPicked={close} />}
    />
  );
}

function PictureMenuControl({ env, size, iconOnly }: RibbonControlProps) {
  const state = useArtisticState(env);
  return (
    <GalleryDropButton
      id="picture.artisticEffects"
      label="Efeitos Artísticos"
      tip="Efeitos artísticos (como os do PowerPoint, e muitos novos)."
      icon={ImageSparkleRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!state.targets.length}
      content={(close) => (
        <div>
          <ArtisticGallery env={env} compact onPicked={close} />
          <MenuSeparator />
          <MenuOption
            testid="artistic-options"
            onClick={() => {
              close();
              openArtisticOptions(env);
            }}
          >
            Opções de Efeitos Artísticos…
          </MenuOption>
        </div>
      )}
    />
  );
}

function AmountControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { active, index } = useArtisticState(env);
  const label = defOf(active)?.label ?? 'Efeito';
  return (
    <Tooltip
      content="Transparência do efeito: mistura com a imagem sem ele (0% = efeito pleno)."
      relationship="description"
      withArrow
    >
      <span className={styles.row} data-control="artistic.amount">
        <span>Transparência:</span>
        <PendingInput
          env={env}
          label="Transparência do efeito artístico (%)"
          fieldKey="artistic.amount"
          shown={active ? `${Math.round(transparencyOf(active) * 100)}%` : ''}
          parse={(t) => {
            const m = /^\s*(\d+(?:[.,]\d+)?)\s*%?\s*$/.exec(t);
            return m ? Math.max(0, Math.min(100, Number((m[1] as string).replace(',', '.')))) : null;
          }}
          disabled={!active}
          width={56}
          onCommit={(v, coalesceKey) =>
            void applyArtisticChange(
              env,
              (list) => setTransparency(list, index, v / 100),
              `Transparência do Efeito: ${label}`,
              {
                coalesceKey,
              },
            )
          }
        />
      </span>
    </Tooltip>
  );
}

/** Lista de camadas (menu da faixa e painel). */
export function LayersList({ env, close }: { env: EditorEnv; close?: () => void }) {
  const styles = useStyles();
  const { list, index, ext, targets } = useArtisticState(env);
  const plain: ArtisticOp[] = list === 'mixed' ? [] : list;
  const change = (fn: (l: ArtisticOp[]) => ArtisticOp[], label: string): void =>
    void applyArtisticChange(env, (l) => fn(l), label);
  return (
    <div data-artistic-layers="">
      <MenuTitle>Camadas (de baixo para cima: a de cima é aplicada por último)</MenuTitle>
      {list === 'mixed' ? <div style={{ padding: '4px 8px' }}>A seleção tem efeitos diferentes.</div> : null}
      {list !== 'mixed' && !plain.length ? <div style={{ padding: '4px 8px' }}>Nenhum efeito.</div> : null}
      {plain.map((op, i) => (
        <div key={`${i}-${op.effect}`} className={styles.layer} data-layer={i}>
          <MenuOption
            checked={i === index}
            onClick={() => {
              setArtisticExt(env, { layer: i });
              close?.();
            }}
          >
            <span className={styles.layerName}>
              {i + 1}. {defOf(op)?.label ?? op.effect}
            </span>
          </MenuOption>
          <Button
            {...keepFocus}
            className={styles.icon}
            appearance="subtle"
            size="small"
            aria-label="Subir camada"
            icon={<ArrowUpRegular />}
            disabled={i >= plain.length - 1}
            onClick={() => {
              change((l) => moveLayer(l, i, 1), 'Subir Camada do Efeito');
              setArtisticExt(env, { layer: i + 1 });
            }}
          />
          <Button
            {...keepFocus}
            className={styles.icon}
            appearance="subtle"
            size="small"
            aria-label="Descer camada"
            icon={<ArrowDownRegular />}
            disabled={i === 0}
            onClick={() => {
              change((l) => moveLayer(l, i, -1), 'Descer Camada do Efeito');
              setArtisticExt(env, { layer: i - 1 });
            }}
          />
          <Button
            {...keepFocus}
            className={styles.icon}
            appearance="subtle"
            size="small"
            aria-label="Remover camada"
            icon={<DeleteRegular />}
            onClick={() => {
              change((l) => removeLayer(l, i), 'Remover Camada do Efeito');
              setArtisticExt(env, { layer: null });
            }}
          />
        </div>
      ))}
      <MenuSeparator />
      <MenuOption
        checked={ext.stack}
        disabled={!targets.length}
        testid="artistic-stack"
        onClick={() => setArtisticExt(env, { stack: !ext.stack })}
      >
        Empilhar o próximo efeito (até 3)
      </MenuOption>
    </div>
  );
}

function LayersControl({ env, size, iconOnly }: RibbonControlProps) {
  const { list, targets } = useArtisticState(env);
  const n = list === 'mixed' ? 0 : list.length;
  return (
    <DropButton
      id="artistic.layers"
      label={n > 1 ? `Camadas (${n})` : 'Camadas'}
      tip="Até 3 efeitos empilhados (ex.: Pixel Art + Tela CRT): escolher, subir, descer, remover."
      icon={LayerDiagonalRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!targets.length}
      content={(close) => <LayersList env={env} close={close} />}
    />
  );
}

/** Tempo (ms) que separa SEGURAR (solta = volta) de CLICAR (alterna). */
export const COMPARE_HOLD_MS = 350;

function CompareControl({ env, size, iconOnly }: RibbonControlProps) {
  const styles = useStyles();
  const { targets } = useArtisticState(env);
  const [on, setOn] = useState(stageMode() === 'compare');
  useEffect(() => onStageMode(() => setOn(stageMode() === 'compare')), []);
  useEffect(() => () => endCompare(), []);
  const down = useRef<number | null>(null);
  const enabled = targets.some((t) => t.ref.colorOps?.some((o) => o.op === 'artistic'));
  const label = 'Comparar com o Original';
  const toggle = (): void => {
    if (stageMode() === 'compare') endCompare();
    else startCompare(env, targets);
  };
  const compact = !!iconOnly;
  return (
    <Tooltip
      content="Segure para ver a imagem sem os efeitos artísticos (ou clique para alternar). Só no palco: nada muda no projeto."
      relationship="description"
      withArrow
    >
      <Button
        {...keepFocus}
        appearance="subtle"
        size="small"
        className={`${compact ? styles.iconOnly : size === 'large' ? styles.large : styles.small} ${on ? styles.on : ''}`}
        aria-pressed={on}
        aria-label={label}
        data-control="artistic.compare"
        disabledFocusable={!enabled}
        icon={<ImageSplitRegular {...(size === 'large' && !compact ? { className: styles.largeIcon } : {})} />}
        onPointerDown={(e) => {
          if (!enabled || e.button !== 0) return;
          down.current = performance.now();
          if (stageMode() !== 'compare') startCompare(env, targets);
          else down.current = -1; // já ligado: o clique desliga
        }}
        onPointerUp={() => {
          const t = down.current;
          down.current = null;
          if (t === null) return;
          if (t < 0 || performance.now() - t >= COMPARE_HOLD_MS) endCompare();
        }}
        onPointerLeave={() => {
          const t = down.current;
          if (t !== null && t >= 0 && performance.now() - t >= COMPARE_HOLD_MS) {
            down.current = null;
            endCompare();
          }
        }}
        onKeyDown={(e) => {
          if (!enabled || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          toggle();
        }}
      >
        {compact ? null : label}
      </Button>
    </Tooltip>
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'artistic.gallery',
    label: 'Efeitos Artísticos',
    kind: 'gallery',
    icon: ImageSparkleRegular,
    tip: 'Galeria dos efeitos artísticos da imagem.',
    keywords: ['efeito artistico', 'filtro', 'estilo', 'lapis', 'aquarela', 'pixel art', 'desenho', 'pintura'],
    component: GalleryControl,
  },
  {
    id: 'picture.artisticEffects',
    label: 'Efeitos Artísticos',
    kind: 'menu',
    icon: ImageSparkleRegular,
    tip: 'Efeitos artísticos (como os do PowerPoint).',
    keywords: ['efeito artistico', 'artistic effects'],
    component: PictureMenuControl,
  },
  {
    id: 'artistic.amount',
    label: 'Transparência do Efeito',
    kind: 'spin',
    tip: 'Mistura com a imagem sem o efeito.',
    keywords: ['forca do efeito', 'intensidade', 'quantidade'],
    component: AmountControl,
  },
  {
    id: 'artistic.layers',
    label: 'Camadas',
    kind: 'menu',
    icon: LayerDiagonalRegular,
    tip: 'Efeitos empilhados (até 3).',
    keywords: ['empilhar', 'combinar efeitos'],
    component: LayersControl,
  },
  {
    id: 'artistic.compare',
    label: 'Comparar com o Original',
    kind: 'custom',
    icon: ImageSplitRegular,
    tip: 'Segure para ver a imagem sem os efeitos.',
    keywords: ['antes e depois', 'original', 'comparar'],
    component: CompareControl,
  },
];
