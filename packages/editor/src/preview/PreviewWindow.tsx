/**
 * A janela da APRESENTAÇÃO (prévia F5/Shift+F5/Do Começo do Jogo — E12; docs/EDITOR.md §9): o jogo
 * em tela cheia por cima do editor, com uma barra fina (onde está, Pausa, Depuração, "Ver como
 * celular", Fechar). Aberta por `view.preview` (com ela aberta os atalhos do editor só valem no
 * escopo `preview`: Esc fecha e volta ao editor no slide em que o jogo parou).
 *
 * "Ver como celular (paisagem)": o MESMO jogo numa moldura de 800 × 360 px CSS (um Android em
 * paisagem) — confere a legibilidade sem celular e sem rede, com o aviso de texto < 12 px.
 *
 * Teclado: aberta, o Tab fica DENTRO da prévia (laço — nada de chegar a um botão escondido atrás
 * dela); fechada, o foco VOLTA para onde estava (no meio de uma edição de texto, o cursor volta ao
 * texto: o que o autor digita depois entra na caixa e o Backspace apaga um caractere, não a caixa).
 */
import { Button, makeStyles, ToggleButton } from '@fluentui/react-components';
import type { SlideId } from '@vnbobo/format';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { placeOf } from '../doc/model.ts';
import type { EditorState, EditorStore } from '../doc/store.ts';
import { scriptsDocked, SCRIPTS_DOCK_WIDTH } from '../code/view.ts';
import { activeTextSession } from '../text/active.ts';
import { lowContrastMessage, smallTextMessage, smallTextOn } from './legibility.ts';
import { createPreviewSession, PREVIEW_TEST_DEPS, type PreviewSession } from './session.ts';
import { closePreview, patchPreviewExt, PHONE_FRAME, previewExt } from './view.ts';

const useStyles = makeStyles({
  root: {
    position: 'fixed',
    inset: '0',
    zIndex: 1100,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#000000',
    color: '#ffffff',
    outlineStyle: 'none',
  },
  bar: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    minHeight: '40px',
    padding: '0 8px',
    backgroundColor: '#1f1f1f',
    borderBottom: '1px solid #333333',
    flexShrink: 0,
  },
  label: {
    flexGrow: 1,
    fontSize: '13px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: '#dddddd',
  },
  btn: { color: '#ffffff', minWidth: '44px' },
  area: {
    flexGrow: 1,
    minHeight: 0,
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '10px',
  },
  full: { position: 'absolute', inset: '0' },
  phone: {
    position: 'relative',
    width: `${PHONE_FRAME.w}px`,
    height: `${PHONE_FRAME.h}px`,
    flexShrink: 0,
    outline: '12px solid #2b2b2b',
    borderRadius: '6px',
    boxShadow: '0 0 0 14px #555555',
    overflow: 'hidden',
  },
  layer: { position: 'absolute', inset: '0' },
  note: { fontSize: '13px', color: '#ffd166', maxWidth: `${PHONE_FRAME.w}px`, textAlign: 'center', marginTop: '16px' },
  ok: { fontSize: '13px', color: '#9be29b', marginTop: '16px' },
});

const HOST_STYLE = { position: 'absolute', inset: 0 } as const;

/** "Episódio 3 · slide 12 · Parque" (o rótulo da barra; primitivo — seletor estável). */
function labelOf(s: EditorState, at: SlideId | null): string {
  if (!s.doc) return '';
  if (!at) return `${s.doc.project.title} · tela de título`;
  const place = placeOf(s.doc.project, at);
  if (!place) return at;
  const chapter = s.doc.project.chapters.find((c) => c.id === place.chapter);
  const name = s.doc.slides[at]?.name;
  return `${chapter?.title || place.chapter} · slide ${place.number}${name ? ` · ${name}` : ''}`;
}

/** Região do editor que recebe o teclado quando o elemento de antes sumiu (`view.focus`). */
const REGION_SELECTOR: Readonly<Record<EditorState['view']['focus'], string>> = {
  canvas: '[data-testid="slide-canvas"]',
  slides: '[data-testid="thumbnails"], [data-testid="slide-sorter"]',
};

/**
 * Devolve o teclado ao editor quando a prévia fecha (chamada DEPOIS de tirar o `inert` da janela):
 *
 * 1. edição de texto que continua no MESMO slide → o cursor volta ao texto (`ActiveTextSession.focus`);
 * 2. o elemento que tinha o foco ao abrir, se continua na tela (não o texto de uma edição que acabou —
 *    o jogo parou em outro slide e a edição fecha);
 * 3. senão, a região do editor (`view.focus`: palco ou miniaturas).
 *
 * Sem isto o foco ficava no `<body>` com a edição "aberta": o que se digitava sumia e o Backspace
 * excluía a caixa inteira (achado da verificação no Edge).
 */
export function restoreEditorFocus(store: EditorStore, prev: HTMLElement | null): void {
  if (typeof document === 'undefined') return;
  const st = store.getState();
  const text = activeTextSession(store);
  if (text && st.view.editingText === text.id && st.selection.slide === text.slide) {
    text.focus();
    if (document.activeElement && document.activeElement !== document.body) return;
  }
  if (prev && prev.isConnected && !prev.isContentEditable && !prev.closest('[inert]')) {
    prev.focus({ preventScroll: true });
    if (document.activeElement === prev) return;
  }
  const region = document.querySelector<HTMLElement>(REGION_SELECTOR[st.view.focus]);
  if (region && !region.closest('[inert]')) region.focus({ preventScroll: true });
}

/** Elementos que o Tab alcança dentro de `root` (na ordem do documento; visíveis e habilitados). */
function tabbables(root: HTMLElement): HTMLElement[] {
  const all = root.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]',
  );
  const out: HTMLElement[] = [];
  const view = root.ownerDocument.defaultView;
  for (const el of all) {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) continue;
    if (el.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
    const cs = view?.getComputedStyle(el);
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) continue;
    out.push(el);
  }
  return out;
}

export function PreviewOverlay() {
  const open = useEditor((s) => s.view.preview !== null);
  return open ? <PreviewWindow /> : null;
}

export function PreviewWindow() {
  const env = useEditorEnv();
  const styles = useStyles();
  const docked = useEditor((s) => scriptsDocked(s.view));
  const run = useEditor((s) => previewExt(s.view).run);
  const phoneFrame = useEditor((s) => previewExt(s.view).phoneFrame);
  const at = useEditor((s) => previewExt(s.view).at);
  const label = useEditor((s) => labelOf(s, previewExt(s.view).at));
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<PreviewSession | null>(null);
  /** Quem tinha o foco antes de a prévia abrir (recebe de volta ao fechar). */
  const returnFocus = useRef<HTMLElement | null>(null);
  const [small, setSmall] = useState<string | null>(null);

  // um jogo NOVO a cada abertura (`run`); limpeza total ao fechar
  useEffect(() => {
    const host = hostRef.current;
    const layer = layerRef.current;
    const st = env.store.getState();
    const ext = previewExt(st.view);
    if (!host || !layer || !st.doc || !ext.start || !env.assets) return;
    const source = env.source;
    const session = createPreviewSession({
      host,
      layer,
      doc: st.doc,
      read: source ? (path) => source.readJson(path) : null,
      assets: env.assets,
      start: ext.start,
      onSlide: (slide) => patchPreviewExt(env.store, { at: slide }),
      onClose: () => closePreview(env.store),
      ...(PREVIEW_TEST_DEPS.current ? { deps: PREVIEW_TEST_DEPS.current } : {}),
    });
    sessionRef.current = session;
    PREVIEW_TEST_DEPS.onSession?.(session);
    return () => {
      session.dispose();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, [env, run]);

  // a janela do editor por trás fica INERTE enquanto a prévia está aberta: o Tab não leva o foco a
  // um botão da faixa escondido (Enter nele mudaria o documento), nem o leitor de tela o anuncia.
  // Ao fechar: tira o `inert` e DEVOLVE o foco (o texto em edição recebe o cursor de volta).
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>('[data-testid="editor-shell"]');
    const own = !!shell && !shell.hasAttribute('inert');
    if (own) shell.setAttribute('inert', '');
    return () => {
      if (own) shell.removeAttribute('inert');
      restoreEditorFocus(env.store, returnFocus.current);
      returnFocus.current = null;
    };
  }, [env]);

  // o teclado vai para a prévia (um campo do editor com foco prenderia as teclas do jogo e o Esc)
  useLayoutEffect(() => {
    const root = rootRef.current;
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && !root?.contains(active)) {
      returnFocus.current ??= active;
      active.blur?.();
    }
    root?.focus({ preventScroll: true });
  }, [run]);

  useEffect(() => {
    sessionRef.current?.fit();
  }, [phoneFrame]);

  useEffect(() => {
    const slide = sessionRef.current?.game.slide ?? null;
    const doc = env.store.getState().doc;
    if (!phoneFrame || !slide || !doc) {
      setSmall(null);
      return;
    }
    const s = smallTextOn(slide, doc.project);
    const low = lowContrastMessage(slide);
    setSmall([s ? smallTextMessage(s) : '', low ?? ''].filter(Boolean).join(' '));
  }, [phoneFrame, at, env]);

  /**
   * Esc fecha a apresentação MESMO com o foco num botão da prévia (pausa, título, cartão): a regra
   * da janela dá teclas sem Ctrl/Alt ao controle focado (`shortcuts.ts`), e o PowerPoint encerra a
   * apresentação com Esc de qualquer jeito. Num campo de texto da prévia (caixa de texto do jogo,
   * depuração), Esc é do campo (cancela/sai dele).
   */
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.defaultPrevented) {
      trapTab(e);
      return;
    }
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;
    e.preventDefault();
    closePreview(env.store);
  };

  /**
   * Laço do Tab (janela modal): do último vai ao primeiro e, com Shift, do primeiro (ou da própria
   * janela) ao último — nunca a um botão escondido atrás da prévia (a janela "Jogar no Celular", que
   * fica fora do editor inerte, também é inerte enquanto a prévia está aberta).
   */
  const trapTab = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const root = rootRef.current;
    if (!root) return;
    const items = tabbables(root);
    const first = items[0];
    const last = items[items.length - 1];
    const cur = document.activeElement;
    let to: HTMLElement | null = null;
    if (!first || !last) to = root;
    else if (e.shiftKey && (cur === first || cur === root || !root.contains(cur))) to = last;
    else if (!e.shiftKey && (cur === last || !root.contains(cur))) to = first;
    if (!to) return;
    e.preventDefault();
    to.focus({ preventScroll: true });
  };

  /** Botão da barra: age e devolve o teclado ao jogo (Espaço/Enter não "clicam" o botão de novo). */
  const act = (fn: () => void) => () => {
    fn();
    rootRef.current?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={rootRef}
      className={styles.root}
      // F6 (L11): o Editor de Scripts encaixado à direita (Alt+F11) — a prévia encolhe e fica inteira à esquerda dele
      style={docked ? { right: SCRIPTS_DOCK_WIDTH } : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="Apresentação de Slides"
      tabIndex={-1}
      data-testid="preview"
      data-phone={phoneFrame ? '1' : '0'}
      onKeyDown={onKeyDown}
    >
      <div className={styles.bar}>
        <span className={styles.label} data-testid="preview-label">
          {label}
        </span>
        <Button
          className={styles.btn}
          appearance="transparent"
          title="Pausa (P)"
          data-testid="preview-pause"
          onClick={act(() => sessionRef.current?.togglePause())}
        >
          Pausa
        </Button>
        <Button
          className={styles.btn}
          appearance="transparent"
          title="Depuração: ir para um slide, variáveis, vencer minigame (F2)"
          data-testid="preview-dev"
          onClick={act(() => sessionRef.current?.toggleDev())}
        >
          Depuração
        </Button>
        <ToggleButton
          className={styles.btn}
          appearance="transparent"
          checked={phoneFrame}
          title={`O jogo numa tela de celular em paisagem (${PHONE_FRAME.w} × ${PHONE_FRAME.h} px)`}
          data-testid="preview-phone-frame"
          onClick={act(() => patchPreviewExt(env.store, { phoneFrame: !phoneFrame }))}
        >
          Ver como celular
        </ToggleButton>
        <Button
          className={styles.btn}
          appearance="transparent"
          title="Encerrar a apresentação e voltar ao editor no slide atual (Esc)"
          data-testid="preview-close"
          onClick={() => closePreview(env.store)}
        >
          Fechar (Esc)
        </Button>
      </div>
      <div className={styles.area}>
        <div className={phoneFrame ? styles.phone : styles.full} data-testid="preview-frame">
          {/* posição INLINE: o `createStage` põe `relative` quando o elemento não tem posição no
              `style` (a da classe não conta) — e aí o palco ficava com altura 0 (achado no Edge) */}
          <div ref={hostRef} style={HOST_STYLE} data-testid="preview-stage" />
          <div ref={layerRef} className={styles.layer} style={{ pointerEvents: 'none' }} />
        </div>
        {phoneFrame && small !== null ? (
          <div className={small ? styles.note : styles.ok} data-testid="preview-legibility">
            {small || 'Textos deste slide legíveis no celular (12 px ou mais; rótulos com contraste).'}
          </div>
        ) : null}
      </div>
    </div>
  );
}
