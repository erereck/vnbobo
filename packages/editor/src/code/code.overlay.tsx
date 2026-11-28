/**
 * As janelas da guia Desenvolvedor como SOBREPOSIÇÕES do editor (dono: L10): o **Editor de Scripts** e a janela
 * **Novo Script** em BLOCOS PREGUIÇOSOS (o CodeMirror, a documentação da API e os moldes só carregam quando abrem —
 * critério (h): o JS principal cresce o mínimo) e a pergunta de **confiança** ("Este projeto tem scripts…"), que
 * aparece UMA vez por projeto recebido (F6_DESENHO §D7.6) — quando os scripts importam: ao abrir o Editor de Scripts
 * ou depois de uma prévia que mostrou o cartão no lugar de um minigame de script (nunca na abertura do projeto).
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Spinner,
} from '@fluentui/react-components';
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { scriptsStatus } from './client.ts';
import { flushScriptDrafts } from './live.ts';
import {
  isProjectTrusted,
  projectTrustKey,
  setTrust,
  subscribeTrust,
  trustQuestionNeeded,
  trustQuestionRequested,
  trustVersion,
} from './trust.ts';
import type { EditorStore } from '../doc/store.ts';
import { codeExt, patchCodeExt, TRUST_MODAL } from './view.ts';

const ScriptsWindow = lazy(() => import('./ScriptsWindow.tsx'));
const NewScriptDialog = lazy(() => import('./NewScriptDialog.tsx'));

function Loading() {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(255,255,255,0.6)',
      }}
    >
      <Spinner label="Abrindo o Editor de Scripts…" />
    </div>
  );
}

/**
 * Com a PRÉVIA aberta, Alt+F11 encaixa (ou tira) o Editor de Scripts à direita, por cima do jogo. Esconder descarrega
 * antes (o rascunho entra no documento — nunca some com a janela). Com o Console solto aberto, a janela encaixada
 * abre na aba Console dela (o solto sai da frente do código).
 */
export function toggleDockedScripts(store: EditorStore): void {
  const cur = codeExt(store.getState().view);
  const show = !(cur.open === true && cur.dock === true);
  if (!show) store.getState().flushPending();
  patchCodeExt(
    store,
    show
      ? { open: true, dock: true, ...(cur.console === true ? { bottom: 'console' as const } : {}) }
      : { dock: undefined },
  );
}

function ScriptsOverlay() {
  const env = useEditorEnv();
  // os RASCUNHOS do Editor de Scripts entram no documento em TODO `flushPending` (Salvar, desfazer, trocar de projeto,
  // sair da página…), com a janela aberta ou não — este ouvinte vive enquanto o editor vive
  useEffect(() => env.store.getState().registerFlush(() => void flushScriptDrafts(env.store)), [env.store]);
  // Alt+F11 na prévia: o roteador de atalhos só olha o escopo `preview` lá (o `dev.scripts` é do app) e devolve a
  // tecla — este ouvinte a pega (nenhum 2º comando no mesmo atalho)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'F11' || !e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      if (env.store.getState().view.preview === null || !env.store.getState().doc) return;
      e.preventDefault();
      toggleDockedScripts(env.store);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [env.store]);
  // projeto com scripts e com a confiança: o servidor aquece o empacotador (o 1º F5 não paga a carga do Vite)
  const scripted = useEditor((s) => (s.doc?.project.modules ?? []).some((m) => m.entry.startsWith('scripts/')));
  useSyncExternalStore(subscribeTrust, trustVersion, trustVersion);
  const warm = scripted && isProjectTrusted(env.store);
  useEffect(() => {
    if (warm) void scriptsStatus();
  }, [warm]);
  const open = useEditor((s) => !!s.doc && codeExt(s.view).open === true);
  // com a prévia aberta, só ENCAIXADO (Alt+F11 na prévia); senão a prévia fica por cima
  const hidden = useEditor((s) => s.view.preview !== null && codeExt(s.view).dock !== true);
  if (!open || hidden) return null;
  return (
    <Suspense fallback={<Loading />}>
      <ScriptsWindow />
    </Suspense>
  );
}

function NewScriptOverlay() {
  const open = useEditor((s) => !!s.doc && !!codeExt(s.view).newScript && s.view.preview === null);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <NewScriptDialog />
    </Suspense>
  );
}

/** "Este projeto tem scripts…" — uma vez por projeto (a resposta fica no navegador). */
function TrustOverlay() {
  const env = useEditorEnv();
  const store = env.store;
  useSyncExternalStore(subscribeTrust, trustVersion, trustVersion);
  const project = useEditor((s) => s.doc?.project);
  const files = useEditor((s) => s.doc?.files);
  const preview = useEditor((s) => s.view.preview !== null);
  // a pergunta vem quando os scripts IMPORTAM: o Editor de Scripts aberto, ou depois de uma prévia que mostrou o cartão
  const editorOpen = useEditor((s) => codeExt(s.view).open === true);
  const [later, setLater] = useState<string | null>(null);
  const key = project ? projectTrustKey(store) : null;
  const need =
    !!project &&
    !!files &&
    !!key &&
    key !== later &&
    trustQuestionNeeded(store) &&
    (editorOpen || trustQuestionRequested(key));
  useEffect(() => {
    if (!need || preview) return;
    return store.getState().openModal(TRUST_MODAL);
  }, [need, preview, store]);
  if (!need || preview) return null;
  const answer = (trusted: boolean): void => {
    if (!key) return;
    setTrust(key, trusted ? 'trusted' : 'distrusted');
    setLater(key);
  };
  return (
    <Dialog open modalType="alert">
      <DialogSurface aria-label="Este projeto tem scripts" data-testid="code-trust">
        <DialogBody>
          <DialogTitle>Este projeto tem scripts</DialogTitle>
          <DialogContent>
            <p>
              "{project?.title}" tem código (JavaScript/TypeScript na pasta scripts/) que roda na prévia do editor, com
              acesso ao projeto aberto. Confie só se ele foi feito por você ou por alguém de confiança.
            </p>
            <p>
              Sem confiança, os minigames de script viram o cartão Vencer/Perder/Pular na prévia, o Editor de Scripts só
              mostra o código e nada é empacotado. Dá para mudar depois no Editor de Scripts.
            </p>
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={() => answer(true)}>
              Confiar neste projeto
            </Button>
            <Button onClick={() => answer(false)}>Não confiar (só ler)</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

export const OVERLAYS: readonly OverlayDef[] = [
  { id: 'code.scripts', order: 1000, component: ScriptsOverlay },
  { id: 'code.newScript', order: 1010, component: NewScriptOverlay },
  { id: 'code.trust', order: 1020, component: TrustOverlay },
];
