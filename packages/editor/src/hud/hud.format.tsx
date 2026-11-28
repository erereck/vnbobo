/**
 * Design › **Formatar Plano de Fundo** › **Ocultar o HUD do capítulo** (dono: L08 — docs/PLANO_F6.md L08; F6_DESENHO
 * §D5.6: onde o PowerPoint tem "Ocultar gráficos de fundo"): a caixa do slide (ou dos slides selecionados na faixa),
 * pelo ponto de extensão `FORMAT_SECTIONS`. Num slide de minigame (lá o HUD é OCULTO por padrão — ele cobriria os
 * controles de toque) a caixa vira **Mostrar o HUD neste slide**. Sem HUD no capítulo, a seção diz onde criar.
 */
import { Button, Checkbox, makeStyles, tokens } from '@fluentui/react-components';
import { viewSlide } from '../doc/slide-view.ts';
import type { FormatSectionDef, FormatSectionProps } from '../panes/format/ext.ts';
import { hudHiddenOnAll, hudTargets, openChapterHud, setHudHidden } from './actions.ts';
import {
  chapterOfSlide,
  HUD_COMMAND_LABEL,
  HUD_HIDE_LABEL,
  HUD_NONE_TIP,
  HUD_SHOW_LABEL,
  hudSlideOf,
  isHudSlide,
  isModuleSlide,
} from './model.ts';

const useStyles = makeStyles({
  col: { display: 'flex', flexDirection: 'column', gap: '6px' },
  note: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
});

function HudSection({ ctx }: FormatSectionProps) {
  const styles = useStyles();
  const env = ctx.env;
  const doc = ctx.doc;
  const chapter = chapterOfSlide(doc.project, ctx.slideId);
  if (!hudSlideOf(chapter)) {
    return (
      <div className={styles.col} data-hud-format="none">
        <span className={styles.note}>{HUD_NONE_TIP}</span>
        <Button size="small" onClick={() => void openChapterHud(env)}>
          {HUD_COMMAND_LABEL}
        </Button>
      </div>
    );
  }
  const ids = hudTargets(env);
  const module = ids.length > 0 && ids.every((id) => isModuleSlide(viewSlide(doc, id)));
  const hidden = hudHiddenOnAll(env);
  return (
    <div className={styles.col} data-hud-format="slide">
      {module ? (
        <Checkbox
          label={HUD_SHOW_LABEL}
          checked={!hidden}
          onChange={(_, d) => void setHudHidden(env, !d.checked)}
          data-hud-check="show"
        />
      ) : (
        <Checkbox
          label={HUD_HIDE_LABEL}
          checked={hidden}
          onChange={(_, d) => void setHudHidden(env, !!d.checked)}
          data-hud-check="hide"
        />
      )}
      <span className={styles.note}>
        {module
          ? 'Num minigame o HUD fica oculto (cobriria os controles de toque).'
          : 'O placar, a vida e a mochila do capítulo aparecem por cima deste slide.'}
      </span>
    </div>
  );
}

export const FORMAT_SECTIONS: readonly FormatSectionDef[] = [
  {
    id: 'hud.slide',
    order: 60,
    title: 'HUD do capítulo',
    tabs: ['fill'],
    placement: 'end',
    when: (ctx) => ctx.background && !ctx.slideId.startsWith('layout:') && !isHudSlide(ctx.doc.project, ctx.slideId),
    component: HudSection,
  },
];
