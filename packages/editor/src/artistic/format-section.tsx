/**
 * Seção **Efeitos Artísticos** do painel Formatar (docs/EFEITOS_ARTISTICOS.md §3.1), pelo ponto de extensão
 * `*.format.tsx` (sem editar o `FormatPane`): na guia Imagem (imagens selecionadas) e na guia Preenchimento (forma
 * com preenchimento de imagem; Formatar Plano de Fundo com fundo de imagem). Galeria pequena, "Transparência", os
 * parâmetros do efeito gerados da especificação, Nova Variação, Camadas e Redefinir.
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { ArrowResetRegular } from '@fluentui/react-icons/svg/arrow-reset';
import { ArrowShuffleRegular } from '@fluentui/react-icons/svg/arrow-shuffle';
import { ImageSparkleRegular } from '@fluentui/react-icons/svg/image-sparkle';
import type { FormatSectionDef, FormatSectionProps } from '../panes/format/ext.ts';
import { GalleryDropButton } from './drop.tsx';
import { applyArtisticChange, canEdit } from './apply.ts';
import { LayersList } from './artistic.ribbon.tsx';
import { ArtisticGallery, useArtisticState } from './gallery.tsx';
import { activeIndex, defOf, listLabel, reseed } from './model.ts';
import { ParamRows, TransparencyRow } from './params.tsx';

const useStyles = makeStyles({
  col: { display: 'flex', flexDirection: 'column', gap: '6px' },
  buttons: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px', minWidth: '44px' } },
  current: { fontSize: tokens.fontSizeBase200 },
});

function ArtisticSection({ ctx }: FormatSectionProps) {
  const styles = useStyles();
  const env = ctx.env;
  const background = ctx.background;
  const state = useArtisticState(env, { background });
  const editable = canEdit(env);
  const def = defOf(state.active);
  const layer = state.ext.layer;
  return (
    <div className={styles.col} data-artistic-section="">
      <div className={styles.buttons}>
        <GalleryDropButton
          id="artistic.paneGallery"
          label="Efeito"
          tip="Escolha o efeito artístico (passe o mouse para ver no slide)."
          icon={ImageSparkleRegular}
          size="small"
          disabled={!state.targets.length || !editable}
          content={(close) => <ArtisticGallery env={env} compact onPicked={close} background={background} />}
        />
        <span className={styles.current} data-artistic-current="">
          {listLabel(state.list)}
          {def?.pending ? ' (em breve)' : ''}
        </span>
      </div>
      {def ? <div className={styles.hint}>{def.look}</div> : null}
      {state.list === 'mixed' ? (
        <div className={styles.hint}>A seleção tem efeitos diferentes: escolha um para aplicar a todas.</div>
      ) : null}
      <TransparencyRow env={env} op={state.active} index={state.index} disabled={!editable} targets={state.targets} />
      <ParamRows env={env} op={state.active} index={state.index} disabled={!editable} targets={state.targets} />
      <div className={styles.buttons}>
        <Button
          className={styles.coarse}
          size="small"
          icon={<ArrowShuffleRegular />}
          disabled={!editable || !def?.seeded}
          onClick={() =>
            void applyArtisticChange(env, (l) => reseed(l, activeIndex(l, layer)), 'Nova Variação do Efeito', {
              targets: state.targets,
            })
          }
        >
          Nova Variação
        </Button>
        <Button
          className={styles.coarse}
          size="small"
          icon={<ArrowResetRegular />}
          disabled={!editable || !state.targets.some((t) => t.ref.colorOps?.some((o) => o.op === 'artistic'))}
          onClick={() =>
            void applyArtisticChange(env, () => [], 'Redefinir Efeitos Artísticos', { targets: state.targets })
          }
        >
          Redefinir
        </Button>
      </div>
      {state.list !== 'mixed' && state.list.length ? <LayersList env={env} /> : null}
    </div>
  );
}

export const ARTISTIC_FORMAT_SECTIONS: readonly FormatSectionDef[] = [
  {
    id: 'picture.artisticEffects',
    order: 40,
    title: 'Efeitos Artísticos',
    tabs: ['picture', 'fill'],
    when: (ctx) => {
      if (ctx.tab === 'picture') return !ctx.background && ctx.objects.some((o) => o.kind === 'image');
      if (ctx.background) return ctx.slide.background.type === 'image';
      return ctx.objects.some((o) => o.kind === 'shape' && o.fill?.type === 'image');
    },
    component: ArtisticSection,
  },
];
