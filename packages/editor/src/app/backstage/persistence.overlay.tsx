/**
 * Sobreposições da PERSISTÊNCIA (E02), todas sem editar App/Shell (`*.overlay.tsx`):
 *
 * - perguntas MODAIS: "Deseja salvar as alterações…?" (trocar de projeto/fechar — a guarda
 *   `beforeSwitch` do E02 fica registrada aqui), conflito com mudança feita fora do editor, "Concluir
 *   migração?" e "Recuperar alterações não salvas?" (diário oferecido na abertura);
 * - janelas de formulário abertas por atalho/comando: Novo projeto, Salvar como (F12), Informações,
 *   Tela de Título;
 * - a FAIXA de aviso (não modal) acima da barra de status: somente leitura (2ª aba/exemplo), seção
 *   que não abriu ("Tentar de novo"), outra aba abriu/soltou o projeto;
 * - os ganchos de teste do Edge em `window.__vnboboEditor` (`openDirectory(handle)` — pasta do OPFS).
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
  MessageBarActions,
  MessageBarBody,
  Text,
  tokens,
} from '@fluentui/react-components';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { retrySection } from '../../io/open.ts';
import { registerSwitchGuard } from '../../io/session.ts';
import { ioView, patchIoView } from '../../io/view.ts';
import { useEditor, useEditorEnv } from '../env.tsx';
import type { OverlayDef } from '../extensions.tsx';
import { discardJournal, uiDiscardRecovery, uiOpenHandle, uiRecover, uiSave } from './actions.ts';
import { askSwitch, subscribeDialogs, topDialog, type DialogRequest, type FormKind } from './dialogs.ts';
import { InfoForm, NewProjectForm, SaveAsForm, TitleScreenForm } from './Forms.tsx';

const useStyles = makeStyles({
  surface: { maxWidth: '560px' },
  // alvo de toque de 44 px no celular/tablet (W9, pedido 4 da V07: o Concluir migração pelo toque media 27–32 px)
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
  para: { marginTop: '8px' },
  wide: { maxWidth: '760px', width: '760px' },
  files: {
    margin: '8px 0',
    paddingLeft: '20px',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
  },
  // logo ABAIXO da faixa de opções (onde o Office põe "SOMENTE LEITURA"), por cima do cinza do palco —
  // nunca sobre as Anotações; fora das barras o clique passa (`pointer-events`)
  banner: {
    position: 'fixed',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: 1000,
    maxWidth: '760px',
    width: 'calc(100% - 64px)',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    pointerEvents: 'none',
    '& > *': { pointerEvents: 'auto' },
  },
});

/** Enquanto montada, a janela é MODAL para os atalhos do documento. */
function useModal(id: string, open: boolean): void {
  const env = useEditorEnv();
  useEffect(() => (open ? env.store.getState().openModal(id) : undefined), [env.store, id, open]);
}

/**
 * Pergunta modal. Fecha por `open={false}` (e só DEPOIS sai da árvore): desmontar o `Dialog` ainda
 * aberto deixava o `aria-hidden` do modo modal na raiz da janela para sempre (medido no Edge: o
 * Backstage inteiro sumia para o leitor de tela e para `getByRole` depois da 1ª pergunta).
 */
function Question({
  title,
  children,
  actions,
  onDismiss,
  testid,
  open = true,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
  onDismiss: () => void;
  testid: string;
  open?: boolean;
}) {
  const styles = useStyles();
  return (
    <Dialog open={open} modalType="alert" onOpenChange={(_, d) => !d.open && onDismiss()}>
      <DialogSurface className={styles.surface} data-testid={testid}>
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent>{children}</DialogContent>
          <DialogActions>{actions}</DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

const FORM_TITLES: Record<FormKind, string> = {
  new: 'Novo projeto',
  saveAs: 'Salvar como',
  info: 'Informações do projeto',
  titleScreen: 'Tela de Título',
};

function FormDialog({ req, open }: { req: Extract<DialogRequest, { kind: 'form' }>; open: boolean }) {
  const styles = useStyles();
  const done = (): void => req.resolve();
  const body =
    req.form === 'new' ? (
      <NewProjectForm onDone={done} />
    ) : req.form === 'saveAs' ? (
      <SaveAsForm onDone={done} />
    ) : req.form === 'info' ? (
      <InfoForm onDone={done} draftKey={req} />
    ) : (
      <TitleScreenForm onDone={done} />
    );
  return (
    <Dialog open={open} onOpenChange={(_, d) => !d.open && done()}>
      <DialogSurface className={styles.wide} data-testid={`dialog-${req.form}`}>
        <DialogBody>
          <DialogTitle
            action={
              <Button appearance="subtle" onClick={done} aria-label="Fechar">
                ✕
              </Button>
            }
          >
            {FORM_TITLES[req.form]}
          </DialogTitle>
          <DialogContent>{body}</DialogContent>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function TopDialog({ req, open }: { req: DialogRequest; open: boolean }) {
  const styles = useStyles();
  useModal(`file.${req.kind}`, open);
  if (req.kind === 'switch') {
    return (
      <Question
        open={open}
        title="VNbobo"
        testid="dialog-switch"
        onDismiss={() => req.resolve('cancel')}
        actions={
          <>
            <Button appearance="primary" onClick={() => req.resolve('save')} data-testid="switch-save">
              Salvar
            </Button>
            <Button onClick={() => req.resolve('discard')} data-testid="switch-discard">
              Não Salvar
            </Button>
            <Button onClick={() => req.resolve('cancel')}>Cancelar</Button>
          </>
        }
      >
        <Text>
          Deseja salvar as alterações feitas em “{req.question.title}” antes de {req.question.reason}?
        </Text>
      </Question>
    );
  }
  if (req.kind === 'conflict') {
    return (
      <Question
        open={open}
        title="O projeto foi alterado fora do editor"
        testid="dialog-conflict"
        onDismiss={() => req.resolve('cancel')}
        actions={
          <>
            <Button appearance="primary" onClick={() => req.resolve('saveAs')}>
              Salvar como…
            </Button>
            <Button onClick={() => req.resolve('overwrite')} data-testid="conflict-overwrite">
              Sobrescrever
            </Button>
            <Button onClick={() => req.resolve('reload')}>Recarregar</Button>
            <Button onClick={() => req.resolve('cancel')}>Cancelar</Button>
          </>
        }
      >
        <Text>
          Outro programa (outra janela, o importador, OneDrive, git…) mudou estes arquivos depois que você abriu o
          projeto. Sobrescrever apaga essas mudanças; Recarregar descarta as suas.
        </Text>
        <ul className={styles.files}>
          {req.files.slice(0, 8).map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </Question>
    );
  }
  if (req.kind === 'structural') {
    return (
      <Question
        open={open}
        title="Concluir a migração deste projeto?"
        testid="dialog-structural"
        onDismiss={() => req.resolve('cancel')}
        actions={
          <>
            <Button appearance="primary" onClick={() => req.resolve('conclude')} data-testid="structural-conclude">
              Concluir migração e salvar
            </Button>
            <Button onClick={() => req.resolve('keep')}>Salvar sem concluir</Button>
            <Button onClick={() => req.resolve('cancel')}>Cancelar</Button>
          </>
        }
      >
        <Text>
          Este jogo foi importado do PowerPoint e ainda pode ser importado de novo. Correções de texto, posição e links
          continuam valendo depois de uma nova importação; estas mudanças não:
        </Text>
        <ul className={styles.files}>
          {req.changes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Text>Concluir a migração faz o projeto passar a ser do editor: o importador não o regrava mais.</Text>
      </Question>
    );
  }
  if (req.kind === 'conclude') {
    return (
      <Question
        open={open}
        title="Concluir a migração deste projeto?"
        testid="dialog-conclude"
        onDismiss={() => req.resolve(false)}
        actions={
          <>
            <Button
              appearance="primary"
              className={styles.coarse}
              onClick={() => req.resolve(true)}
              data-testid="conclude-confirm"
            >
              Concluir migração
            </Button>
            <Button className={styles.coarse} onClick={() => req.resolve(false)}>
              Cancelar
            </Button>
          </>
        }
      >
        <Text block>
          Este jogo foi importado do PowerPoint e ainda pode ser importado de novo: correções de texto, posição e links
          feitas aqui continuam valendo depois de uma nova importação.
        </Text>
        <Text block className={styles.para}>
          Concluir a migração faz o projeto passar a ser do editor: o importador não o regrava mais, e isso não pode ser
          desfeito aqui. As alterações ainda não salvas continuam como estão — salve depois para gravá-las.
        </Text>
      </Question>
    );
  }
  if (req.kind === 'choice') {
    const q = req.question;
    return (
      <Question
        open={open}
        title={q.title}
        testid={q.testid ?? 'dialog-choice'}
        onDismiss={() => req.resolve(null)}
        actions={
          <>
            {q.choices.map((c, i) => (
              <Button
                key={c.id}
                appearance={i === 0 ? 'primary' : 'secondary'}
                className={styles.coarse}
                onClick={() => req.resolve(c.id)}
                data-testid={`choice-${c.id}`}
              >
                {c.label}
              </Button>
            ))}
          </>
        }
      >
        <Text block>{q.text}</Text>
      </Question>
    );
  }
  return <FormDialog req={req} open={open} />;
}

function RecoveryDialog() {
  const env = useEditorEnv();
  const current = useEditor((s) => ioView(s).recovery);
  useModal('file.recovery', !!current);
  // a pergunta respondida FECHA (`open={false}`) antes de sair da árvore — ver `Question`
  const [last, setLast] = useState(current);
  if (current && current !== last) setLast(current);
  const info = current ?? last;
  if (!info) return null;
  const when = new Date(info.updatedAt).toLocaleString('pt-BR');
  const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
  const parts = [
    info.slides ? count(info.slides, 'slide', 'slides') : '',
    info.assets ? count(info.assets, 'imagem ou som inserido', 'imagens ou sons inseridos') : '',
    // F6 (L01): tabelas (Dados) e scripts
    info.tables ? count(info.tables, 'tabela', 'tabelas') : '',
    info.scripts ? count(info.scripts, 'script', 'scripts') : '',
    info.project && !info.slides && !info.assets && !info.tables && !info.scripts ? 'os dados do projeto' : '',
  ].filter(Boolean);
  const what = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}` : (parts[0] ?? '');
  return (
    <Question
      open={!!current}
      title="Recuperar alterações não salvas?"
      testid="dialog-recovery"
      // Esc não decide por ninguém: descartar é só pelo botão (nada se perde em silêncio)
      onDismiss={() => undefined}
      actions={
        <>
          <Button appearance="primary" onClick={() => void uiRecover(env)} data-testid="recovery-apply">
            {info.mismatch.length ? 'Recuperar mesmo assim' : 'Recuperar'}
          </Button>
          <Button onClick={() => void uiDiscardRecovery(env)} data-testid="recovery-discard">
            Descartar
          </Button>
        </>
      }
    >
      <Text>
        O VNbobo guardou alterações deste projeto que não foram salvas ({when}): {what}.
      </Text>
      {info.mismatch.length ? (
        <Text weight="semibold">
          {' '}
          Atenção: {info.mismatch.join(', ')} mudou depois disso (outro programa gravou). Recuperar põe por cima a
          versão guardada no navegador.
        </Text>
      ) : null}
    </Question>
  );
}

/** Fundo da faixa de opções na tela (a faixa muda de altura: recolher, abas contextuais). */
function useRibbonBottom(active: boolean): number {
  const [bottom, setBottom] = useState(120);
  useEffect(() => {
    if (!active) return;
    let ribbon: Element | null = null;
    let ro: ResizeObserver | null = null;
    const update = (): void => {
      if (ribbon?.isConnected) setBottom(Math.round(ribbon.getBoundingClientRect().bottom));
    };
    // a faixa some com o Backstage e volta depois: reprocura de vez em quando
    const attach = (): void => {
      const el = document.querySelector('[data-testid="ribbon"]');
      if (el === ribbon) return;
      ro?.disconnect();
      ribbon = el;
      if (el && typeof ResizeObserver === 'function') {
        ro = new ResizeObserver(update);
        ro.observe(el);
      }
      update();
    };
    attach();
    const timer = setInterval(attach, 1000);
    window.addEventListener('resize', update);
    return () => {
      clearInterval(timer);
      ro?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [active]);
  return bottom;
}

function Banner() {
  const env = useEditorEnv();
  const styles = useStyles();
  const io = useEditor((s) => ioView(s));
  const hasDoc = useEditor((s) => s.doc !== null);
  // "OK" esconde o aviso de somente leitura (Salvar continua desabilitado e Ctrl+B explica)
  const [dismissed, setDismissed] = useState<string | null>(null);
  const show = hasDoc && ((!!io.readOnly && dismissed !== io.readOnly) || io.failed.length > 0 || io.otherTab !== null);
  const top = useRibbonBottom(show);
  if (!hasDoc) return null;
  const items: ReactNode[] = [];
  if (io.readOnly && dismissed !== io.readOnly)
    items.push(
      <MessageBar key="ro" intent="warning" data-testid="banner-readonly">
        <MessageBarBody>{io.readOnly}</MessageBarBody>
        <MessageBarActions>
          <Button size="small" onClick={() => setDismissed(io.readOnly)} data-testid="banner-readonly-ok">
            OK
          </Button>
        </MessageBarActions>
      </MessageBar>,
    );
  for (const key of io.failed)
    items.push(
      <MessageBar key={`f:${key}`} intent="error" data-testid={`banner-failed-${key}`}>
        <MessageBarBody>A seção {key} não pôde ser lida.</MessageBarBody>
        <MessageBarActions>
          <Button size="small" onClick={() => void retrySection(env.store, key)}>
            Tentar de novo
          </Button>
        </MessageBarActions>
      </MessageBar>,
    );
  if (io.otherTab === 'readonly-opened')
    items.push(
      <MessageBar key="other" intent="info">
        <MessageBarBody>Este projeto também foi aberto em outra aba (lá ele está somente leitura).</MessageBarBody>
        <MessageBarActions>
          <Button size="small" onClick={() => patchIoView(env.store, { otherTab: null })}>
            OK
          </Button>
        </MessageBarActions>
      </MessageBar>,
    );
  if (io.otherTab === 'released' && io.readOnly)
    items.push(
      <MessageBar key="released" intent="info">
        <MessageBarBody>A outra aba fechou este projeto: reabra-o para poder salvar.</MessageBarBody>
      </MessageBar>,
    );
  return items.length ? (
    <div className={styles.banner} style={{ top: `${top + 8}px` }} data-testid="file-banner">
      {items}
    </div>
  ) : null;
}

/** Chave estável de cada pedido (a mesma instância abre e depois fecha). */
const dialogKeys = new WeakMap<DialogRequest, string>();
let dialogSeq = 0;
function dialogKey(req: DialogRequest): string {
  let k = dialogKeys.get(req);
  if (!k) {
    k = `${req.kind}-${++dialogSeq}`;
    dialogKeys.set(req, k);
  }
  return k;
}

/** Perguntas + guarda "Salvar alterações?" + ganchos de teste. */
function Persistence() {
  const env = useEditorEnv();
  const store = env.store;
  const req = useSyncExternalStore(
    (fn) => subscribeDialogs(store, fn),
    () => topDialog(store),
  );
  // a pergunta que acabou de ser respondida continua na árvore FECHANDO (`open={false}`, mesma chave)
  // até a próxima tomar o lugar — ver `Question`
  const [shown, setShown] = useState<{ current: DialogRequest | null; closing: DialogRequest | null }>({
    current: req,
    closing: null,
  });
  if (shown.current !== req) setShown({ current: req, closing: shown.current ?? shown.closing });
  const closing = shown.current !== req ? (shown.current ?? shown.closing) : shown.closing;

  useEffect(
    () =>
      registerSwitchGuard(store, async (q) => {
        const a = await askSwitch(store, q);
        if (a === 'cancel') return false;
        if (a === 'discard') {
          await discardJournal({ store, source: env.source });
          return true;
        }
        const r = await uiSave({ store, source: env.source });
        return r.status === 'saved' || r.status === 'nothing';
      }),
    [store, env.source],
  );

  // ganchos do Edge (e2e): abrir uma pasta do OPFS sem o seletor nativo
  useEffect(() => {
    const w = globalThis as { __vnboboEditor?: Record<string, unknown> };
    const hook = w.__vnboboEditor;
    if (!hook || hook['store'] !== store) return;
    hook['openDirectory'] = (handle: FileSystemDirectoryHandle) => uiOpenHandle({ store, source: env.source }, handle);
    hook['save'] = () => uiSave({ store, source: env.source });
    return () => {
      delete hook['openDirectory'];
      delete hook['save'];
    };
  }, [store, env.source]);

  return (
    <>
      <RecoveryDialog />
      {closing && closing !== req ? <TopDialog key={dialogKey(closing)} req={closing} open={false} /> : null}
      {req ? <TopDialog key={dialogKey(req)} req={req} open /> : null}
    </>
  );
}

export const OVERLAYS: readonly OverlayDef[] = [
  { id: 'file.banner', order: 50, component: Banner },
  { id: 'file.dialogs', order: 900, component: Persistence },
];
