/**
 * Pergunta do **"Ao tocar em qualquer lugar"** (Transições › Avançar Slide; dono: E10 — docs/EDITOR.md
 * §11.4 regra 2): ligar num slide que já tem objetos com clique (ação, link de trecho, gatilho de
 * animação) pergunta se eles continuam recebendo o toque. "Sim" (o padrão) marca `ui: true` neles NO
 * MESMO comando (`setAdvance` com `markUi`); "Não" liga o toque e eles ficam inertes (tocar neles avança).
 * Modal pelo store (`openModal`).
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
import { useEffect } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { setAdvance } from '../doc/commands/transition.ts';
import { setTransitionExt, transitionExt, type TapQuestion } from './view.ts';

const useStyles = makeStyles({
  surface: { width: '520px', maxWidth: 'calc(100vw - 32px)' },
  list: {
    margin: '6px 0 0',
    paddingLeft: '20px',
    maxHeight: '160px',
    overflowY: 'auto',
    fontSize: tokens.fontSizeBase200,
  },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
});

/** Os textos da pergunta, com a concordância pela quantidade de objetos e de slides. */
export function tapTexts(q: TapQuestion): { question: string; hint: string; yes: string } {
  const n = q.objects.length;
  const slides = new Set(q.objects.map((o) => o.slide)).size;
  const where = slides > 1 ? `Estes ${slides} slides têm` : 'Este slide tem';
  if (n === 1) {
    return {
      question: `${where} 1 objeto com clique. Ele continua recebendo o toque?`,
      hint:
        'Sim: tocar nele faz a ação dele (ele ganha "Recebe Toque"). Não: tocar em qualquer lugar — inclusive nele — ' +
        'avança a fala.',
      yes: 'Sim, continua',
    };
  }
  return {
    question: `${where} ${n} objetos com clique. Eles continuam recebendo o toque?`,
    hint:
      'Sim: tocar neles faz a ação deles (eles ganham "Recebe Toque"). Não: tocar em qualquer lugar — inclusive neles ' +
      '— avança a fala.',
    yes: 'Sim, continuam',
  };
}

function TapDialog({ q }: { q: TapQuestion }) {
  const env = useEditorEnv();
  const styles = useStyles();
  useEffect(() => env.store.getState().openModal('transition.tapAnywhere'), [env]);
  const close = (): void => setTransitionExt(env, { ask: null });
  const answer = (markUi: boolean): void => {
    close();
    env.store.getState().dispatch(setAdvance, { slides: q.slides, tapAnywhere: true, markUi });
  };
  const shown = q.objects.slice(0, 8);
  const t = tapTexts(q);
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Ao tocar em qualquer lugar">
        <DialogBody>
          <DialogTitle>Ao tocar em qualquer lugar</DialogTitle>
          <DialogContent>
            <span>{t.question}</span>
            <ul className={styles.list}>
              {shown.map((o) => (
                <li key={`${o.slide}|${o.id}`}>{o.name || o.id}</li>
              ))}
              {q.objects.length > shown.length ? <li>… e mais {q.objects.length - shown.length}</li> : null}
            </ul>
            <p className={styles.hint}>{t.hint}</p>
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={() => answer(true)} data-answer="yes">
              {t.yes}
            </Button>
            <Button onClick={() => answer(false)} data-answer="no">
              Não
            </Button>
            <Button onClick={close}>Cancelar</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function TapOverlay() {
  const q = useEditor((s) => transitionExt(s.view).ask);
  return q ? <TapDialog q={q} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'transition.tapAnywhere', order: 45, component: TapOverlay }];
