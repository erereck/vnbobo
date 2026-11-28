/**
 * Janela **Expressão da fala…** (dono: V04 — PLANO_F5 V04: "trocar a expressão de uma fala = 1 ação"): para as
 * falas selecionadas (na faixa de miniaturas, ou a do palco com um objeto do kit dela), a faixa com TODAS as
 * imagens do falante, em linhas por arco — UM clique troca a expressão de todas numa entrada (`setLineExpression`:
 * só `line.expression` muda; o retrato vem do personagem pelo resolvedor) e fecha. Não depende da vaga de retrato
 * estar à vista: com um personagem sem imagem padrão e a fala sem expressão, a vaga some do palco.
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type { SlideId } from '@vnbobo/format';
import { useEffect } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { lineExpressionTarget, setLineExpression } from '../doc/commands/characters.ts';
import { ExpressionStrip } from './ExpressionStrip.tsx';
import { charactersExt, openExpression } from './state.ts';

/** ID da janela (modal pelo store). */
const EXPRESSION_MODAL = 'character.expression';

const useStyles = makeStyles({
  surface: { width: '560px', maxWidth: 'calc(100vw - 32px)' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

function ExpressionDialog({ slides }: { slides: readonly SlideId[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  useEffect(() => env.store.getState().openModal(EXPRESSION_MODAL), [env]);
  const close = (): void => openExpression(env.store, null);
  const targets = doc ? slides.map((id) => lineExpressionTarget(doc, id)) : [];
  const first = targets[0];
  const c = first?.characters[0];
  // a falha (o personagem sem imagens, a fala apagada enquanto a janela abria) fecha a janela
  useEffect(() => {
    if (!c) close();
  });
  if (!c || !first) return null;
  // marcada só a imagem que TODAS mostram (falas com expressões diferentes = nenhuma marcada)
  const shown = targets.map((t) => t?.current(c)[0] ?? null);
  const same = shown.every((k) => k === shown[0]);
  const pick = (key: string | null): void => {
    const st = env.store.getState();
    st.flushPending();
    st.dispatch(setLineExpression, { slides, expression: key });
    close();
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Expressão da fala" data-testid="line-expression">
        <DialogBody>
          <DialogTitle>
            {slides.length === 1
              ? `Expressão de ${c.name} nesta fala`
              : `Expressão de ${c.name} nas ${slides.length} falas selecionadas`}
          </DialogTitle>
          <DialogContent>
            <ExpressionStrip
              character={c}
              current={same ? [shown[0] ?? null] : []}
              onPick={pick}
              label={`Expressões de ${c.name}`}
            />
            <p className={styles.hint}>
              O retrato da fala vem de Jogo › Personagens: a expressão escolhe qual imagem dele aparece.
            </p>
          </DialogContent>
          <DialogActions>
            <Button className={styles.coarse} data-testid="line-expression-cancel" onClick={close}>
              Cancelar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function ExpressionOverlay() {
  const slides = useEditor((s) => (s.doc ? charactersExt(s.view).expression : undefined));
  return slides?.length ? <ExpressionDialog slides={slides} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: EXPRESSION_MODAL, order: 47, component: ExpressionOverlay }];
