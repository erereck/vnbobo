/**
 * Formatar › **Herança** (V02 — EDITOR §12.1, o ponto "Restaurar herança" no Formatar, por seção): para
 * o objeto selecionado num slide vinculado, de onde ele vem (a base ou o layout) e as propriedades
 * mudadas SÓ nesta fala, cada uma com **Restaurar** (e "Restaurar tudo"). O alcance das próximas
 * mudanças está à vista no seletor "Aplicar a".
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { ArrowResetRegular } from '@fluentui/react-icons/svg/arrow-reset';
import { placeOf } from '../doc/model.ts';
import { restoreInheritance } from '../doc/commands/link.ts';
import { inheritanceOf, layoutOfSlide } from '../doc/slide-view.ts';
import type { FormatSectionContext, FormatSectionDef, FormatSectionProps } from '../panes/format/ext.ts';

const useStyles = makeStyles({
  box: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: tokens.fontSizeBase200 },
  row: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' },
  muted: { color: tokens.colorNeutralForeground3 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

/** Nomes das propriedades sobrescrevíveis, como o painel as chama. */
export const KEY_NAMES: Readonly<Record<string, string>> = {
  x: 'Posição horizontal',
  y: 'Posição vertical',
  w: 'Largura',
  h: 'Altura',
  rot: 'Rotação',
  flipH: 'Inverter na horizontal',
  flipV: 'Inverter na vertical',
  hidden: 'Oculto',
  text: 'Texto',
  image: 'Imagem',
  fill: 'Preenchimento',
  line: 'Contorno',
};

function selected(ctx: FormatSectionContext) {
  const o = ctx.objects.length === 1 ? ctx.objects[0] : undefined;
  return o ? inheritanceOf(ctx.doc, ctx.slideId, o.id) : null;
}

function Inheritance({ ctx }: FormatSectionProps) {
  const styles = useStyles();
  const inh = selected(ctx);
  const o = ctx.objects[0];
  if (!inh || !o) return null;
  const layout = layoutOfSlide(inh.base);
  const where = layout
    ? `Do layout "${inh.layout?.name ?? layout}"`
    : `Herdado do slide ${placeOf(ctx.doc.project, inh.base)?.number ?? inh.base}`;
  const keys = inh.keys ?? [];
  const restore = (k?: string): void =>
    void ctx.env.store
      .getState()
      .dispatch(restoreInheritance, { slide: ctx.slideId, id: o.id, ...(k ? { keys: [k] } : {}) });
  return (
    <div className={styles.box} data-testid="format-inheritance">
      <span>{where}.</span>
      {keys.length ? (
        <>
          <span className={styles.muted}>Mudado só nesta fala:</span>
          {keys.map((k) => (
            <div key={k} className={styles.row}>
              <span>{KEY_NAMES[k] ?? k}</span>
              <Button
                size="small"
                appearance="subtle"
                icon={<ArrowResetRegular />}
                className={styles.coarse}
                data-restore={k}
                onClick={() => restore(k)}
              >
                Restaurar
              </Button>
            </div>
          ))}
          {keys.length > 1 ? (
            <Button size="small" className={styles.coarse} onClick={() => restore()}>
              Restaurar tudo
            </Button>
          ) : null}
        </>
      ) : (
        <span className={styles.muted}>Igual ao que vem de cima (nada mudado só nesta fala).</span>
      )}
    </div>
  );
}

export const FORMAT_SECTIONS: readonly FormatSectionDef[] = [
  {
    id: 'link.inheritance',
    order: 0,
    title: 'Herança',
    tabs: ['fill', 'size', 'picture', 'textbox'],
    placement: 'start',
    when: (ctx) => !ctx.background && selected(ctx) !== null,
    component: Inheritance,
  },
];
