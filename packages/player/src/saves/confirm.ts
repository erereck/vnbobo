/**
 * F8.06 (F8_DESENHO §5.3) — o DIÁLOGO DE CONFIRMAÇÃO das telas nativas: apagar save, sobrescrever slot (e o "Novo
 * jogo" com progresso, que a F8.04 pede por ele). Acessível só por teclado:
 *
 * - `role="alertdialog"`, `aria-modal`, título e mensagem ligados por `aria-labelledby`/`aria-describedby`;
 * - foco inicial em **"Voltar"** (a resposta segura); Tab/Shift+Tab giram SÓ entre os dois botões;
 * - **Esc** cancela (e não chega ao jogo — a tecla de pausa); Enter/Espaço ativam o botão com foco (nativo);
 * - ao fechar, o foco VOLTA ao controle de origem (o que tinha o foco quando abriu) — ou, se a tela foi refeita
 *   (`returnFocus`), ao controle equivalente da tela nova.
 *
 * O diálogo é filho da tela que o abriu (`parent`): fechar a tela fecha o diálogo (respondendo "não").
 * Cores só pelas variáveis do tema (`saves.css`).
 */
import { button, h } from '../ui.ts';

export interface ConfirmSpec {
  /** Pergunta curta (título). */
  title: string;
  /** Explicação (o que acontece). */
  message?: string;
  /** Rótulo do botão que confirma ("Apagar", "Substituir"…). */
  confirmLabel: string;
  /** Rótulo do botão que desiste (padrão "Voltar"). */
  cancelLabel?: string;
  /** Ação destrutiva: o botão de confirmar ganha o estilo de perigo. */
  danger?: boolean;
}

export interface ConfirmHandle {
  /** `true` = confirmou; `false` = Voltar, Esc, toque fora ou a tela fechou. */
  readonly answer: Promise<boolean>;
  /** Fecha respondendo "não" (o Voltar do Android). */
  cancel(): void;
  readonly el: HTMLElement;
}

let seq = 0;

/** Abre o diálogo sobre `parent` (a tela de origem). */
export function confirmDialog(
  doc: Document,
  parent: HTMLElement,
  spec: ConfirmSpec,
  opts: { returnFocus?: () => HTMLElement | null } = {},
): ConfirmHandle {
  const origin = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
  const id = `nvp-confirm-${++seq}`;
  let settle: (v: boolean) => void = () => undefined;
  const answer = new Promise<boolean>((resolve) => (settle = resolve));
  let done = false;
  const finish = (v: boolean): void => {
    if (done) return;
    done = true;
    observer?.disconnect();
    overlay.remove();
    const back = opts.returnFocus?.() ?? (origin?.isConnected ? origin : null);
    back?.focus();
    settle(v);
  };
  const cancelBtn = button(doc, {
    label: spec.cancelLabel ?? 'Voltar',
    id: 'confirm-cancel',
    onClick: () => finish(false),
  });
  const okBtn = button(doc, { label: spec.confirmLabel, id: 'confirm-ok', onClick: () => finish(true) });
  if (spec.danger) okBtn.classList.add('nvp-danger');
  const box = h(
    doc,
    'div',
    { class: 'nvp-confirm-box' },
    h(doc, 'h2', { class: 'nvp-subtitle', text: spec.title, attrs: { id: `${id}-t` } }),
    spec.message ? h(doc, 'p', { class: 'nvp-text', text: spec.message, attrs: { id: `${id}-m` } }) : null,
    h(doc, 'div', { class: 'nvp-row' }, cancelBtn, okBtn),
  );
  const overlay = h(
    doc,
    'div',
    {
      class: 'nvp-confirm',
      attrs: {
        'data-nv-ui': '',
        role: 'alertdialog',
        'aria-modal': 'true',
        'aria-labelledby': `${id}-t`,
        ...(spec.message ? { 'aria-describedby': `${id}-m` } : {}),
      },
    },
    box,
  );
  overlay.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    // toque FORA da caixa = Voltar
    if (!box.contains(e.target as Node)) finish(false);
  });
  overlay.addEventListener('keydown', (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === 'Escape') {
      ke.preventDefault();
      ke.stopPropagation();
      finish(false);
      return;
    }
    if (ke.key === 'Tab') {
      ke.preventDefault();
      ke.stopPropagation();
      (doc.activeElement === cancelBtn ? okBtn : cancelBtn).focus();
      return;
    }
    // nenhuma tecla daqui chega ao jogo (Enter/Espaço ativam o botão com foco — o padrão do navegador)
    ke.stopPropagation();
  });
  parent.appendChild(overlay);
  cancelBtn.focus();
  // a tela de origem saiu (fechou por outro caminho): o diálogo responde "não"
  const observer =
    typeof MutationObserver === 'function' && parent.parentNode
      ? new MutationObserver(() => {
          if (!parent.isConnected) finish(false);
        })
      : null;
  if (observer && parent.parentNode) observer.observe(parent.parentNode, { childList: true });
  return { answer, cancel: () => finish(false), el: overlay };
}
