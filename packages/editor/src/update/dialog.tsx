/**
 * Janelas da "Versão nova do VNbobo" (F7, U1), como SOBREPOSIÇÕES (valem na tela inicial e com projeto aberto):
 *
 * - **Versão nova do VNbobo** (o "O que mudou"): versão, data, notas do autor, quanto vai baixar (só as partes
 *   que mudaram), o que acontece (salva, troca, abre de novo; os jogos não são tocados; dá para voltar), o
 *   progresso e as recusas em pt-BR. "Atualizar agora" / "Depois" — nada é instalado sem o clique;
 * - **aviso na tela inicial**: sem projeto aberto não há barra de status — o mesmo aviso num canto;
 * - **trocando de versão**: cobre a janela enquanto o VNbobo abre de novo (nada de editar no meio) e recarrega
 *   sozinho quando a versão nova responde.
 *
 * Esta é também a peça que LÊ o estado ao abrir a janela (`model.start()`). Entra pelo ponto `*.overlay.tsx` pela
 * ligação de 1 linha `src/update/update.overlay.tsx` (W14; desde a W15 o "só monta aberta" mora aqui).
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
  Spinner,
  tokens,
} from '@fluentui/react-components';
import { useEffect } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { saveOpenProject, useUpdateModel, useUpdateState } from './hooks.tsx';
import type { UpdateModel } from './model.ts';
import { downloadSummary, formatDate, jobFraction, jobLabel, shortVersion } from './text.ts';
import { UpdateStatusItem } from './status-item.tsx';

const useStyles = makeStyles({
  surface: { width: '520px', maxWidth: 'calc(100vw - 32px)' },
  body: { display: 'flex', flexDirection: 'column', gap: '10px' },
  notes: { margin: '0', paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '4px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
  corner: {
    position: 'fixed',
    right: '16px',
    bottom: '16px',
    zIndex: 20,
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '6px 10px',
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    boxShadow: tokens.shadow8,
    fontSize: tokens.fontSizeBase200,
  },
  cover: {
    position: 'fixed',
    inset: '0',
    zIndex: 1000,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    fontSize: tokens.fontSizeBase400,
    textAlign: 'center',
    padding: '24px',
  },
});

/** Ganchos da página para os roteiros no Edge (só diagnóstico: o estado da atualização, nada do documento). */
function exposeTestHook(model: UpdateModel): void {
  const w = globalThis as { __vnboboEditor?: Record<string, unknown> };
  if (w.__vnboboEditor && !w.__vnboboEditor['update'])
    w.__vnboboEditor['update'] = { state: () => model.store.getState() };
}

/**
 * A janela "Versão nova do VNbobo" — só MONTA aberta, como as outras sobreposições (W15; antes, a ligação da W14 em
 * `update.overlay.tsx` fazia isso por fora): um `<Dialog open={false}>` do Fluent sempre montado mantinha o tabster das
 * janelas modais vivo entre fechar e reabrir OUTRA janela — no happy-dom a janela reaberta ficava com `aria-hidden`
 * (`test/characters-ui.test.tsx`, "Fala v0: renomear…"). O que fica montado sempre é só isto: o modelo começa a seguir
 * a versão ao montar o editor (`start()` é idempotente) e o gancho de diagnóstico dos roteiros
 * (`__vnboboEditor.update`) existe desde o início. A janela fecha sem a animação de saída (como as outras).
 */
export function UpdateDialog() {
  const model = useUpdateModel();
  const open = useUpdateState((s) => s.notesOpen);
  useEffect(() => {
    model.start();
    exposeTestHook(model);
  }, [model]);
  return open ? <NotesDialog /> : null;
}

function NotesDialog() {
  const styles = useStyles();
  const env = useEditorEnv();
  const model = useUpdateModel();
  const status = useUpdateState((s) => s.status);
  const failure = useUpdateState((s) => s.failure);
  const pending = useUpdateState((s) => s.pending);
  useEffect(() => env.store.getState().openModal('update.notes'), [env.store]);
  const a = status?.available ?? null;
  const job = status?.job ?? null;
  const busy = !!job || !!pending || !!status?.restarting;
  const date = formatDate(a?.date ?? null);
  const fraction = job ? jobFraction(job) : undefined;
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : model.closeNotes())}>
      <DialogSurface className={styles.surface} data-testid="update-dialog" aria-label="Versão nova do VNbobo">
        <DialogBody>
          <DialogTitle>Versão nova do VNbobo</DialogTitle>
          <DialogContent className={styles.body}>
            {a ? (
              <>
                <span data-testid="update-version">
                  {`Versão ${shortVersion(a.version)}${date ? ` (${date})` : ''}`}
                  {status?.version ? ` — você está na ${shortVersion(status.version)}.` : '.'}
                </span>
                <span>O que mudou:</span>
                {a.notes.length ? (
                  <ul className={styles.notes} data-testid="update-notes-list">
                    {a.notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                ) : (
                  <span className={styles.hint}>O autor não escreveu notas para esta versão.</span>
                )}
                {a.needsFullPackage ? (
                  <MessageBar intent="warning">
                    <MessageBarBody>
                      {/* W19: "por cima desta pasta" não vale mais sempre — a raiz do zip é VNbobo\ e a pasta deste
                          pacote pode ser a Novelo (atualizado de antes do rename) */}
                      Esta versão precisa do pacote novo: baixe o zip do VNbobo, descompacte-o e abra pelo VNbobo.cmd da
                      pasta nova — seus jogos continuam onde estão. Depois, a pasta deste pacote pode ser apagada (a
                      pasta dos jogos, em Documentos, não).
                    </MessageBarBody>
                  </MessageBar>
                ) : (
                  <>
                    <span data-testid="update-download">{`Vai baixar ${downloadSummary(a)}.`}</span>
                    <span className={styles.hint}>
                      {/* W19: sem o nome da pasta — quem vem do Novelo continua em Documentos\Novelo */}O projeto
                      aberto é salvo antes e o VNbobo abre de novo já na versão nova. Seus jogos (a pasta de projetos,
                      em Documentos) não são tocados. Não gostou? Arquivo › Opções › Atualizações › Voltar à versão
                      anterior.
                    </span>
                  </>
                )}
              </>
            ) : (
              <span>{status?.version ? `Você está na versão ${shortVersion(status.version)}.` : ''}</span>
            )}
            {job ? (
              <div data-testid="update-progress">
                <span>{jobLabel(job)}</span>
                {fraction !== undefined ? <ProgressBar value={fraction} /> : <ProgressBar />}
              </div>
            ) : null}
            {failure ? (
              <MessageBar intent="error" data-testid="update-failure">
                <MessageBarBody>{failure.message}</MessageBarBody>
              </MessageBar>
            ) : null}
          </DialogContent>
          <DialogActions>
            {a && !a.needsFullPackage ? (
              <Button
                className={styles.coarse}
                appearance="primary"
                disabled={busy}
                data-testid="update-apply-now"
                onClick={() => void model.update(saveOpenProject(env))}
              >
                Atualizar agora
              </Button>
            ) : null}
            <Button className={styles.coarse} appearance="secondary" onClick={() => model.closeNotes()}>
              {a ? 'Depois' : 'Fechar'}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** Na tela inicial (sem projeto aberto, sem barra de status): o mesmo aviso, num canto. */
export function UpdateCorner() {
  const styles = useStyles();
  const hasDoc = useEditor((s) => s.doc !== null);
  const visible = useUpdateState(
    (s) => !!s.status && s.status.mode === 'portable' && (!!s.status.available || !!s.status.job),
  );
  if (hasDoc || !visible) return null;
  return (
    <div className={styles.corner} data-testid="update-corner" role="status">
      <UpdateStatusItem />
    </div>
  );
}

/** Cobre a janela enquanto o VNbobo abre de novo noutra versão (e diz o que fazer se ele não voltar). */
export function UpdateRestartCover() {
  const styles = useStyles();
  const env = useEditorEnv();
  const waitingFor = useUpdateState((s) => s.waitingFor);
  const failed = useUpdateState((s) => s.waitFailed);
  useEffect(() => (waitingFor ? env.store.getState().openModal('update.restart') : undefined), [waitingFor, env.store]);
  if (!waitingFor) return null;
  return (
    <div className={styles.cover} data-testid="update-restart" role="alertdialog" aria-live="polite">
      {failed ? (
        <span>
          O VNbobo não voltou sozinho. Feche esta janela e abra o VNbobo de novo (VNbobo.cmd) — ele já abre na versão
          {` ${shortVersion(waitingFor)}`}.
        </span>
      ) : (
        <>
          <Spinner />
          <span>{`Abrindo o VNbobo na versão ${shortVersion(waitingFor)}…`}</span>
          <span style={{ fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 }}>
            A janela recarrega sozinha. Seu projeto foi salvo.
          </span>
        </>
      )}
    </div>
  );
}

export const UPDATE_OVERLAYS: readonly OverlayDef[] = [
  // W20: Atualizações do portátil não existem no site (`needsServer`)
  { id: 'update.corner', order: 80, component: UpdateCorner, needsServer: true },
  { id: 'update.notes', order: 81, component: UpdateDialog, needsServer: true },
  { id: 'update.restart', order: 990, component: UpdateRestartCover, needsServer: true },
];
