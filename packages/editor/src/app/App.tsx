/**
 * Raiz do editor: tema, ambiente (store + fonte do projeto + registros de comandos/controles),
 * atalhos globais e KeyTips (Alt/F10), aviso de saída, preferências por pessoa (perfil de teclado,
 * guia Desenvolvedor, unidades, faixa recolhida), tela inicial × janela de edição. Abrir =
 * `openProjectInto` com a abertura anterior ABORTADA (docs/EDITOR.md §8.2) — seções atrasadas de
 * outro projeto nunca entram no documento — e a fonte anterior DESCARTADA (`dispose`) quando a nova
 * entra (ou quando o projeto é fechado).
 */
import { FluentProvider } from '@fluentui/react-components';
import type { SlideId } from '@vnbobo/format';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { createRegistry } from '../commands-ui/builtin.ts';
import { handleShortcut } from '../commands-ui/shortcuts.ts';
import { createEditorStore, type EditorStore } from '../doc/store.ts';
import { disposeFolderColorBake } from '../image-tools/bake-folder.ts';
import { assetResolverFor, installProjectFonts, watchProjectFonts } from '../io/assets.ts';
import { createDevSource } from '../io/dev-source.ts';
import { openProjectInto, type OpenOptions, type OpenReport } from '../io/open.ts';
import { registerAppOpener } from '../io/opener.ts';
import type { ProjectSource } from '../io/source.ts';
import { switchable } from '../io/switchable.ts';
import { createControlRegistry } from '../ribbon/controls.ts';
import { createKeyTipKeys } from '../ribbon/KeyTips.tsx';
import { setWarnings } from '../status/warnings.ts';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv, type UiRegistries } from './env.tsx';
import { overlayDefs, Overlays } from './extensions.tsx';
import { closeContextMenu } from './menus/ContextMenu.tsx';
import { onBackstageRequest } from './backstage/pages.ts';
import { applyStoredPrefs, persistViewPrefs } from './preferences.ts';
import { Shell } from './Shell.tsx';
import { StartScreen, type OpenRequest } from './StartScreen.tsx';
import { vnboboTheme } from './theme.ts';
import { hasServer } from './host.ts';

const FILL = { height: '100%', width: '100%' } as const;

export interface InitialOpen {
  source: ProjectSource;
  focusSlide?: SlideId;
  focusChapter?: string;
}

export interface AppProps {
  /** Abre ao iniciar (ex. `?project=local/subteste&chapter=ep3`). */
  initial?: InitialOpen;
  /** Store pronto (testes). */
  store?: EditorStore;
  /** `fetch` do servidor local (testes). */
  fetcher?: typeof fetch;
  /** Avisado quando uma abertura termina (não é chamado para aberturas canceladas). */
  onOpened?: (report: OpenReport) => void;
}

export function App(props: AppProps) {
  const [store] = useState(() => props.store ?? createEditorStore());
  const [registry] = useState(() => createRegistry());
  const [controls] = useState(() => createControlRegistry());
  const [overlays] = useState(() => overlayDefs());
  const registries: UiRegistries = useMemo(() => ({ commands: registry, controls }), [registry, controls]);
  const profile = useStore(store, (s) => s.view.keyboardProfile);
  // o perfil de teclado vale JÁ nesta renderização: as dicas da faixa (que se desenham agora) e os
  // menus mostram o atalho do perfil novo — num efeito, a faixa ficava com o do perfil antigo
  if (registry.profile !== profile) registry.setProfile(profile);
  const [source, setSource] = useState<ProjectSource | null>(null);
  const [backstage, setBackstage] = useState(false);
  const hasDoc = useStore(store, (s) => s.doc !== null);
  const title = useStore(store, (s) => s.doc?.project.title ?? null);
  const dirty = useStore(store, (s) => s.isDirty());
  const env: EditorEnv = useMemo(
    () => ({ store, source, assets: source ? assetResolverFor(source) : null }),
    [store, source],
  );
  const envRef = useRef(env);
  envRef.current = env;
  // F7 (gancho G12 da M1, aplicado pela W13 onda 1): as cores assadas da pasta do computador saem junto com o
  // resolvedor de imagens largado (outro projeto aberto, janela fechada)
  useEffect(() => () => disposeFolderColorBake(env.assets), [env.assets]);
  // W18 (avancado-06): as fontes que o documento passa a usar depois de aberto (modelo de layout, fonte da faixa…)
  // (de novo a cada fonte: a 1ª conferência pede todas as famílias do documento aberto nela)
  useEffect(() => watchProjectFonts(store, () => source), [store, source]);
  const opening = useRef<AbortController | null>(null);
  const { onOpened, fetcher } = props;

  const open = useCallback(
    async (src: ProjectSource, opts: Pick<OpenOptions, 'focusSlide' | 'focusChapter' | 'confirm'> = {}) => {
      // texto digitado ainda pendente entra no documento atual antes de trocar (E02 pergunta se grava)
      store.getState().flushPending();
      opening.current?.abort();
      const ctl = new AbortController();
      opening.current = ctl;
      // a fonte que SAIU da janela nesta abertura (lida no `beforeOpen`, quando a troca acontece)
      const swap: { prev: ProjectSource | null; switched: boolean } = { prev: null, switched: false };
      const report = await openProjectInto(store, src, {
        ...opts,
        signal: ctl.signal,
        // a fonte das imagens troca junto com o documento (falha antes disso não mexe em nada)
        // W17 (AMIGO-08): SEM `flushSync` — a fonte nova e o documento novo (o `open` do store, logo depois, no mesmo
        // bloco síncrono) entram na MESMA renderização. Com o `flushSync`, a janela redesenhava ANTES com a fonte nova e
        // o documento ANTERIOR (o palco e as miniaturas — e, vindo do Backstage, o Shell montado de novo): as imagens do
        // projeto anterior eram pedidas no endereço do novo (404 e erro no console a cada troca)
        beforeOpen: () => {
          swap.prev = envRef.current.source;
          swap.switched = true;
          setSource(src);
          setBackstage(false);
          void installProjectFonts(src).catch(() => undefined);
        },
      });
      if (opening.current === ctl) opening.current = null;
      // limpeza total da fonte anterior (URLs `blob:` das imagens e miniaturas de uma pasta do
      // computador). O Salvar como NÃO passa por aqui: a fonte trocável continua a mesma e só o alvo
      // muda (`retarget`, que solta o alvo antigo). Reabrir a MESMA fonte não a descarta.
      const { prev } = swap;
      if (swap.switched && prev && prev !== src && prev !== envRef.current.source) prev.dispose?.();
      if (!report.cancelled) {
        // "N avisos" na barra de status = integridade da abertura até o Verificar Jogo (E13)
        const n = report.integrity.errors + report.integrity.warnings;
        setWarnings(store, n ? { count: n, source: 'open' } : null);
        onOpened?.(report);
      }
      return report;
    },
    [store, onOpened],
  );

  // (sem abortar ao desmontar: o StrictMode desmonta/remonta no desenvolvimento e a abertura
  // inicial roda uma vez só — abortá-la aqui deixaria o editor na tela inicial)

  // o abridor da JANELA para as outras áreas (Abrir pasta…, Recentes, Novo projeto, Salvar como — E02,
  // `io/opener.ts`): o mesmo caminho do `?project=` (aborta a abertura anterior, troca a fonte das
  // imagens, fecha o Backstage). `openInEditor` já perguntou "Salvar alterações?" antes de chamar;
  // a fonte vira TROCÁVEL como todas as que a janela guarda (o Salvar como troca só o alvo).
  useEffect(
    () =>
      registerAppOpener(store, (src, target) =>
        open(switchable(src), {
          confirm: false,
          ...(target.focusSlide ? { focusSlide: target.focusSlide } : {}),
          ...(target.focusChapter ? { focusChapter: target.focusChapter } : {}),
        }),
      ),
    [store, open],
  );

  const initial = useRef(props.initial);
  useEffect(() => {
    const first = initial.current;
    initial.current = undefined;
    if (first) {
      void open(first.source, {
        ...(first.focusSlide ? { focusSlide: first.focusSlide } : {}),
        ...(first.focusChapter ? { focusChapter: first.focusChapter } : {}),
      });
    }
  }, [open]);

  const [keyTips] = useState(() => createKeyTipKeys(() => ({ env: envRef.current, registry, controls })));

  // KeyTips (Alt/F10 e as letras) ANTES de qualquer outro ouvinte: CAPTURA na janela, registrada num
  // efeito de LAYOUT (roda antes dos efeitos comuns de toda a árvore — fica antes na fila da
  // captura). Com as letras na tela a tecla é delas: o "começar a digitar substitui o texto" do palco
  // (E09, também em captura) pegava o "C" de Alt, C e trocava o texto da forma selecionada.
  useLayoutEffect(() => {
    const take = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (keyTips.onKeyDown(e)) take(e);
    };
    // Alt solto sozinho: mostra/esconde as KeyTips (e não deixa o navegador levar o foco ao menu)
    const onKeyUp = (e: KeyboardEvent): void => {
      if (keyTips.onKeyUp(e)) take(e);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
    };
  }, [keyTips]);

  useEffect(() => {
    // atalhos na BOLHA: um campo (Tiptap, menu, caixa) que tratou a tecla vem antes
    const onKey = (e: KeyboardEvent): void => {
      // janelas modais (Backstage e as das tarefas) e a prévia vêm do store (`view.modals`/`preview`)
      const outcome = handleShortcut(e, registry, envRef.current);
      if (outcome !== 'none') e.preventDefault();
    };
    const onPointerDown = (): void => {
      keyTips.pointer(true); // antes do `dismiss`: o Alt já apertado vira "do mouse"
      keyTips.dismiss();
    };
    // botão apertado = o Alt é do MOUSE (Alt+arrastar): não abre as KeyTips no meio do gesto; o botão
    // solto fora da janela é visto no próximo `pointermove` sem botão
    const onPointerUp = (): void => keyTips.pointer(false);
    const onPointerMove = (e: PointerEvent): void => keyTips.pointer(e.buttons !== 0);
    const onBlur = (): void => {
      keyTips.dismiss();
      keyTips.pointer(false);
      closeContextMenu(store);
    };
    // aviso de saída (recarregar, fechar a aba com Ctrl+W, navegar) com alteração não gravada
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      const st = store.getState();
      st.flushPending();
      if (st.doc && st.isDirty()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown, { capture: true });
    window.addEventListener('pointerup', onPointerUp, { capture: true });
    window.addEventListener('pointercancel', onPointerUp, { capture: true });
    window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
    window.addEventListener('blur', onBlur);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
      window.removeEventListener('pointerup', onPointerUp, { capture: true });
      window.removeEventListener('pointercancel', onPointerUp, { capture: true });
      window.removeEventListener('pointermove', onPointerMove, { capture: true });
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [registry, keyTips, store]);

  // Arquivo › Fechar: o projeto saiu da janela e a fonte dele também (limpeza total; a próxima
  // abertura traz a sua). Uma abertura em andamento cuida da troca ela mesma.
  useEffect(
    () =>
      store.subscribe((s, p) => {
        if (!p.doc || s.doc || opening.current) return;
        const closed = envRef.current.source;
        if (!closed) return;
        setSource(null);
        closed.dispose?.();
      }),
    [store],
  );

  // Backstage = janela modal: o documento por trás não recebe Ctrl+D/Delete
  useEffect(() => (backstage ? store.getState().openModal('backstage') : undefined), [backstage, store]);

  // preferências POR PESSOA (navegador): perfil de teclado, guia Desenvolvedor, unidades e faixa
  // recolhida valem ao abrir e ficam guardadas quando mudam (Opções, Ctrl+F1, Exibir)
  useEffect(() => {
    applyStoredPrefs(store);
    return persistViewPrefs(store);
  }, [store]);

  useEffect(() => {
    // W20: no editor como site, "VNbobo (navegador)"
    const app = hasServer() ? 'VNbobo' : 'VNbobo (navegador)';
    document.title = title ? `${title}${dirty ? ' •' : ''} — ${app}` : `${app} — Editor`;
  }, [title, dirty]);

  // um comando pediu uma página do Arquivo (`requestBackstagePage` — ex.: Atualizar do roteiro): abre o Arquivo; o
  // Backstage pega o pedido ao montar
  useEffect(() => onBackstageRequest(store, () => setBackstage(true)), [store]);

  // estável: a janela (Shell, memorizada) não redesenha quando o App muda (título, "alterado", perfil)
  const onFile = useCallback(() => setBackstage(true), []);

  const onOpenRequest = (req: OpenRequest): void => {
    void open(createDevSource(req.root, req.id, fetcher), req.chapter ? { focusChapter: req.chapter } : {});
  };

  // tamanho por `style`, NÃO por className: o Fluent copia o className do provedor para os nós
  // dos portais (dicas, menus) — com altura 100 % eles cobriam a janela inteira de branco
  return (
    <FluentProvider theme={vnboboTheme} style={FILL}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>
          {hasDoc && !backstage ? (
            <Shell registry={registry} controls={controls} onFile={onFile} />
          ) : (
            <StartScreen
              onOpen={onOpenRequest}
              {...(hasDoc ? { onClose: () => setBackstage(false) } : {})}
              {...(fetcher ? { fetcher } : {})}
            />
          )}
          <Overlays defs={overlays} />
        </UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>
  );
}
