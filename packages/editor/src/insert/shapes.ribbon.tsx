/**
 * Galeria **Formas** (Inserir › Ilustrações, Página Inicial › Desenho, Formato da Forma › Inserir
 * Formas) e **Editar Forma ▾ › Alterar Forma** (dono: E08). A galeria arma a ferramenta do palco
 * (`insert`, ou `draw` para Forma Livre) — o próximo arrasto/clique no slide cria a forma; a 1ª
 * linha são as Formas Usadas Recentemente, como no PowerPoint. Alterar Forma troca o preset das
 * formas selecionadas (`setGeometry`, um desfazer).
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { ShapesRegular } from '@fluentui/react-icons/svg/shapes';
import { ShapeSubtractRegular } from '@fluentui/react-icons/svg/shape-subtract';
import { useMemo } from 'react';
import { useEditor } from '../app/env.tsx';
import type { EditorEnv } from '../app/env.tsx';
import { setGeometry } from '../doc/commands/format.ts';
import { selectedObjects } from '../panes/format/model.ts';
import { DropButton, keepFocus, MenuTitle } from '../panes/format/ui.tsx';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { shapeIconPaths, SHAPE_CATEGORIES, type ShapeSpec } from './shapes.ts';
import { armShape, recentShapes } from './tool.ts';

const useStyles = makeStyles({
  scroll: { maxHeight: '440px', overflowY: 'auto', width: '330px' },
  grid: { display: 'flex', flexWrap: 'wrap', gap: '1px', padding: '3px' },
  cell: { width: '26px', height: '26px', minWidth: '26px', padding: '0', borderRadius: tokens.borderRadiusSmall },
});

/** Ícone de uma forma (o MESMO desenho da geometria do render). */
export function ShapeIcon({ spec, size = 20 }: { spec: ShapeSpec; size?: number }) {
  const paths = useMemo(() => shapeIconPaths(spec, size - 3), [spec, size]);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <g transform="translate(1.5 1.5)">
        {paths.map((p, i) => (
          <path
            key={i}
            d={p.d}
            fill={p.filled ? '#DAE3F3' : 'none'}
            stroke="#2F528F"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </g>
    </svg>
  );
}

/** Grade de formas por categoria; `onPick` recebe a forma (ou só os presets, em Alterar Forma). */
export function ShapeGallery({
  onPick,
  presetsOnly = false,
  recent = true,
}: {
  onPick: (spec: ShapeSpec) => void;
  presetsOnly?: boolean;
  recent?: boolean;
}) {
  const styles = useStyles();
  const recentList = recent ? recentShapes() : [];
  const cats = SHAPE_CATEGORIES.filter((c) => !presetsOnly || c.id !== 'lines').map((c) => ({
    ...c,
    shapes: presetsOnly ? c.shapes.filter((s) => !s.draw && !s.style) : c.shapes,
  }));
  const cell = (s: ShapeSpec, key: string) => (
    <Button
      key={key}
      {...keepFocus}
      appearance="subtle"
      className={styles.cell}
      title={s.name}
      aria-label={s.name}
      data-shape={s.draw ? `draw:${s.draw}` : s.preset}
      onClick={() => onPick(s)}
      icon={<ShapeIcon spec={s} />}
    />
  );
  return (
    <div className={styles.scroll}>
      {recentList.length ? (
        <div>
          <MenuTitle>Formas Usadas Recentemente</MenuTitle>
          <div className={styles.grid}>{recentList.map((s, i) => cell(s, `r${i}`))}</div>
        </div>
      ) : null}
      {cats.map((c) => (
        <div key={c.id} data-category={c.id}>
          <MenuTitle>{c.title}</MenuTitle>
          <div className={styles.grid}>{c.shapes.map((s) => cell(s, s.draw ?? s.preset))}</div>
        </div>
      ))}
    </div>
  );
}

const canInsert = (env: EditorEnv): boolean => {
  const s = env.store.getState();
  return !!s.doc && !!s.selection.slide && !!s.doc.slides[s.selection.slide] && s.view.preview === null;
};

function ShapesControl({ env, size, iconOnly }: RibbonControlProps) {
  useEditor((s) => s.doc);
  const enabled = useEditor(() => canInsert(env));
  return (
    <DropButton
      id="insert.shapes"
      label="Formas"
      tip="Formas: escolha e arraste no slide (Shift = proporção; clique = 2,54 cm). Linhas › Forma Livre desenha à mão."
      icon={ShapesRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!enabled}
      content={(close) => (
        <ShapeGallery
          onPick={(spec) => {
            close();
            armShape(env, spec);
          }}
        />
      )}
    />
  );
}

/** Formas selecionadas que trocam de forma (formas e imagens — a imagem ganha a máscara). */
function editableShapes(env: EditorEnv): string[] {
  const s = env.store.getState();
  return selectedObjects(s.doc, s.selection.slide, s.selection.objects)
    .filter((o): boolean => o.kind === 'shape' || o.kind === 'image')
    .map((o) => o.id);
}

function EditShapeControl({ env, size, iconOnly }: RibbonControlProps) {
  useEditor((s) => s.doc);
  useEditor((s) => s.selection);
  const enabled = editableShapes(env).length > 0;
  return (
    <DropButton
      id="shape.edit"
      label="Editar Forma"
      tip="Alterar Forma: troca a forma mantendo tamanho, cores e texto (numa imagem, corta na forma)."
      icon={ShapeSubtractRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!enabled}
      content={(close) => (
        <div>
          <MenuTitle>Alterar Forma</MenuTitle>
          <ShapeGallery
            presetsOnly
            recent={false}
            onPick={(spec) => {
              close();
              const slide = env.store.getState().selection.slide;
              const ids = editableShapes(env);
              if (slide && ids.length)
                env.store.getState().dispatch(setGeometry, { slide, ids, geometry: { preset: spec.preset } });
            }}
          />
        </div>
      )}
    />
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'insert.shapes',
    label: 'Formas',
    kind: 'gallery',
    tip: 'Galeria dos presets (inclui Linhas › Forma Livre).',
    icon: ShapesRegular,
    component: ShapesControl,
  },
  { id: 'shape.edit', label: 'Editar Forma', kind: 'menu', icon: ShapeSubtractRegular, component: EditShapeControl },
];
