/**
 * Janela **Reajustar o texto das falas** (V08 — docs/PLANO_F5.md, "Entrada da V08" B.4; `refit-all.ts`): depois de
 * mudar a fonte, o tamanho do texto ou a caixa de um layout no Slide Mestre, as falas guardam o ajuste (`line.fit`)
 * medido com o estilo de ANTES — umas passam a transbordar, outras ficam menores que o necessário. A janela mede de
 * novo as falas (todas as do projeto ou só as de um layout), com progresso, e grava o que mudou numa entrada de
 * desfazer. Aberta por Jogo › Layouts de Jogo › Reajustar o texto das falas e pelo Slide Mestre.
 *
 * Modal enquanto aberta (`openModal`): o documento não muda por outro caminho no meio da medida.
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
  MessageBar,
  MessageBarBody,
  ProgressBar,
  Radio,
  RadioGroup,
  tokens,
} from '@fluentui/react-components';
import type { LayoutId } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { browserMeasurer } from './fit.ts';
import { slidesPhrase } from './refit.ts';
import {
  openRefitAll,
  refitAll,
  refitAllView,
  refitSummary,
  refitTargets,
  REFIT_EXT,
  type RefitAllResult,
} from './refit-all.ts';

const REFIT_MODAL = 'speech.refitLines';

const useStyles = makeStyles({
  surface: { width: '560px', maxWidth: 'calc(100vw - 32px)' },
  content: { display: 'flex', flexDirection: 'column', gap: '10px' },
  hint: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200, margin: 0 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

type Phase =
  | { readonly kind: 'ask' }
  | { readonly kind: 'running'; readonly done: number; readonly total: number }
  | { readonly kind: 'done'; readonly result: RefitAllResult };

function RefitDialog({ layout: start }: { layout: LayoutId | null }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const layouts = doc?.project.layouts ?? [];
  const [scope, setScope] = useState<string>(start && layouts.some((l) => l.id === start) ? start : '');
  const [phase, setPhase] = useState<Phase>({ kind: 'ask' });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => env.store.getState().openModal(REFIT_MODAL), [env]);
  useEffect(() => () => abort.current?.abort(), []);
  const counts = useMemo(() => {
    if (!doc) return { all: 0, layout: 0 };
    return { all: refitTargets(doc).length, layout: scope ? refitTargets(doc, scope).length : 0 };
  }, [doc, scope]);
  const close = (): void => {
    abort.current?.abort();
    openRefitAll(env.store, undefined);
  };
  const run = async (): Promise<void> => {
    const st = env.store.getState();
    st.flushPending();
    const d = st.doc;
    if (!d) return;
    const slides = refitTargets(d, scope || null);
    const measurer = browserMeasurer(d, env.assets);
    const ctrl = new AbortController();
    abort.current = ctrl;
    setPhase({ kind: 'running', done: 0, total: slides.length });
    try {
      const result = await refitAll(env.store, {
        slides,
        measurer,
        signal: ctrl.signal,
        onProgress: (done, total) => setPhase({ kind: 'running', done, total }),
        // um quadro entre as fatias: a barra de progresso aparece
        yieldEach: () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))),
      });
      if (ctrl.signal.aborted) return;
      setPhase({ kind: 'done', result });
      const now = env.store.getState().doc ?? d;
      const text =
        refitSummary(result) +
        (result.overflow.length
          ? ` (${slidesPhrase(now, result.overflow)}: encurte ou aumente a caixa no Slide Mestre)`
          : '');
      env.store.getState().notify(result.overflow.length || result.stale ? 'warning' : 'info', text);
    } finally {
      measurer?.dispose();
    }
  };
  const running = phase.kind === 'running';
  const result = phase.kind === 'done' ? phase.result : null;
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open || running ? undefined : close())}>
      <DialogSurface
        className={styles.surface}
        aria-label="Reajustar o texto das falas"
        data-testid="refit-dialog"
        data-refit-state={phase.kind}
      >
        <DialogBody>
          <DialogTitle>Reajustar o texto das falas</DialogTitle>
          <DialogContent className={styles.content}>
            <p className={styles.hint}>
              Mede de novo cada fala na caixa do layout — depois de mudar a fonte, o tamanho do texto ou a caixa no
              Slide Mestre — e reduz só o texto das falas que não cabem; as que voltaram a caber ficam com o texto
              inteiro. Uma entrada de desfazer.
            </p>
            <RadioGroup
              value={scope}
              onChange={(_, d) => setScope(d.value)}
              disabled={running || !!result}
              aria-label="Quais falas"
            >
              <Radio value="" label={`Todas as falas do projeto (${counts.all})`} className={styles.coarse} />
              {layouts.map((l) => (
                <Radio
                  key={l.id}
                  value={l.id}
                  label={`Só as falas do layout "${l.name}"${scope === l.id ? ` (${counts.layout})` : ''}`}
                  className={styles.coarse}
                />
              ))}
            </RadioGroup>
            {phase.kind === 'running' ? (
              <div aria-live="polite" data-refit-progress>
                <ProgressBar value={phase.total ? phase.done / phase.total : 0} max={1} thickness="medium" />
                <p className={styles.hint}>
                  Medindo as falas: {phase.done} de {phase.total}
                </p>
              </div>
            ) : null}
            {result ? (
              <MessageBar intent={result.overflow.length || result.stale ? 'warning' : 'success'}>
                <MessageBarBody data-testid="refit-result">
                  {refitSummary(result)}
                  {result.overflow.length && doc
                    ? ` Não cabem: ${slidesPhrase(doc, result.overflow)} — encurte a fala ou aumente a caixa no Slide Mestre.`
                    : ''}
                </MessageBarBody>
              </MessageBar>
            ) : null}
          </DialogContent>
          <DialogActions>
            {result ? null : (
              <Button
                appearance="primary"
                className={styles.coarse}
                disabled={running || !(scope ? counts.layout : counts.all)}
                onClick={() => void run()}
                data-testid="refit-run"
              >
                Reajustar
              </Button>
            )}
            <Button className={styles.coarse} onClick={close} data-testid="refit-close">
              {result ? 'Fechar' : running ? 'Cancelar' : 'Cancelar'}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function RefitOverlay() {
  const view = useEditor((s) => (s.doc ? refitAllView(s.view) : null));
  return view ? <RefitDialog layout={view.layout} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: REFIT_EXT, order: 47, component: RefitOverlay }];
