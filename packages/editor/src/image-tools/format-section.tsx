/**
 * Seção **Ferramentas de Imagem** do painel Formatar › Imagem (M1 — para o ponto de extensão `*.format.tsx` do painel,
 * sem editar o `FormatPane`): Remover Plano de Fundo…, Cor Transparente (com tolerância)…, Restaurar Imagem Original e
 * **Cortar para Proporção** (1:1, 4:3, 3:4, 16:9, 9:16 — o comando `picture.crop` do Cortar que já existe, numa
 * entrada de desfazer). Funciona mesmo sem os comandos registrados (abre a janela pelo estado de visão).
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import type { Insets, Placement } from '@vnbobo/format';
import type { FormatSectionDef, FormatSectionProps } from '../panes/format/ext.ts';
import { cropImage } from '../doc/commands/canvas.ts';
import { objectDerivation, restoreOriginalImage } from '../doc/commands/image-tools.ts';
import { ioView } from '../io/view.ts';
import { useEditor } from '../app/env.tsx';
import { CROP_RATIOS, cropToRatio } from './crop-ratio.ts';
import { GATE_TEXT, MIGRATING_WARNING, openImageTool, selectedImage, toolGate, type ImageToolMode } from './state.ts';

const useStyles = makeStyles({
  buttons: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  label: { fontSize: tokens.fontSizeBase200 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px', minWidth: '44px' } },
});

function ImageToolsSection({ ctx }: FormatSectionProps) {
  const styles = useStyles();
  const io = useEditor((s) => ioView(s));
  const only = ctx.objects.length === 1 ? ctx.objects[0] : undefined;
  const target = only ? selectedImage(ctx.doc, { slide: ctx.slideId, objects: [only.id] }) : null;
  const gate = toolGate(target, io);
  const derived = target ? objectDerivation(ctx.doc, target.slide, target.object) : null;
  const open = (mode: ImageToolMode): void => {
    if (target) openImageTool(ctx.env.store, { mode, slide: target.slide, object: target.object });
  };
  const ratio = (value: number): void => {
    if (!only || only.kind !== 'image') return;
    const r = cropToRatio(only as unknown as Placement, only.image.crop as Insets | undefined, value);
    if (!r) {
      ctx.env.store.getState().notify('info', 'A imagem já está nessa proporção.');
      return;
    }
    ctx.env.store.getState().dispatch(cropImage, { slide: ctx.slideId, id: only.id, crop: r.crop, box: r.box });
  };
  return (
    <>
      <div className={styles.buttons}>
        <Button
          size="small"
          className={styles.coarse}
          disabled={gate !== 'ok'}
          data-command="picture.removeBackground"
          onClick={() => open('removeBackground')}
          title="Tira o fundo da imagem (como o PowerPoint): a sugestão aparece sozinha; marque o que fica e o que sai."
        >
          Remover Plano de Fundo…
        </Button>
        <Button
          size="small"
          className={styles.coarse}
          disabled={gate !== 'ok'}
          data-command="picture.transparentColor"
          onClick={() => open('transparentColor')}
          title="Clique numa cor da imagem: ela e as parecidas (tolerância) ficam transparentes."
        >
          Cor Transparente…
        </Button>
        <Button
          size="small"
          className={styles.coarse}
          disabled={!derived || io.readOnly !== null}
          data-command="picture.restoreOriginal"
          onClick={() =>
            target &&
            ctx.env.store.getState().dispatch(restoreOriginalImage, { slide: target.slide, id: target.object })
          }
          title="Volta à imagem de antes do Remover Plano de Fundo / Cor Transparente."
        >
          Restaurar Imagem Original
        </Button>
      </div>
      {gate !== 'ok' && gate !== 'noImage' ? <span className={styles.hint}>{GATE_TEXT[gate]}</span> : null}
      <span className={styles.label}>Cortar para Proporção</span>
      <div className={styles.buttons} role="group" aria-label="Cortar para Proporção">
        {CROP_RATIOS.map((r) => (
          <Button
            key={r.id}
            size="small"
            className={styles.coarse}
            disabled={!only || only.kind !== 'image' || io.readOnly !== null}
            data-crop-ratio={r.id}
            onClick={() => ratio(r.value)}
          >
            {r.label}
          </Button>
        ))}
      </div>
      {io.migrating ? <span className={styles.hint}>{MIGRATING_WARNING}</span> : null}
    </>
  );
}

/**
 * A seção do painel. **Ainda não recolhida** (o painel só lê `src/**\/*.format.tsx`): o GANCHO pedido (CONTRACT, seção
 * M1) é um arquivo novo de UMA linha — `src/image-tools/image-tools.format.tsx`:
 *
 *     export { IMAGE_TOOLS_FORMAT_SECTIONS as FORMAT_SECTIONS } from './format-section.tsx';
 */
export const IMAGE_TOOLS_FORMAT_SECTIONS: readonly FormatSectionDef[] = [
  {
    id: 'picture.tools',
    order: 50,
    title: 'Ferramentas de Imagem',
    tabs: ['picture'],
    when: (ctx) => !ctx.background && ctx.objects.length === 1 && ctx.objects[0]?.kind === 'image',
    component: ImageToolsSection,
  },
];
