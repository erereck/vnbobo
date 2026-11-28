/**
 * Depois da F8 (PE31, parte do player) — a CONFIRMAÇÃO NATIVA que o jogo pede antes de uma saída que perde o que não
 * foi salvo (`MenuAction.confirm` em `title`/`chapters`, `NewGameAction.confirm`): o `GameUi.confirm` do runtime
 * (`dom/game.ts#ConfirmRequest`). O intérprete pergunta; o player responde com o diálogo das telas nativas
 * (`saves/confirm.ts#confirmDialog`), que já é acessível só por teclado:
 *
 * - `role="alertdialog"`, `aria-modal`, pergunta e explicação ligadas por `aria-labelledby`/`aria-describedby`;
 * - foco inicial no **"Não"** (a resposta segura); Tab/Shift+Tab giram entre "Não" e "Sim";
 * - **Esc = Não** (e a tecla não chega ao jogo — não fecha a pausa por baixo); toque fora da caixa = Não;
 * - botões do player (`.nvp-btn`: ≥ 44 px — `--vnbobo-touch-min`), cores do tema (F8.05, `saves.css`).
 *
 * O texto é pelo `kind`, no idioma do jogo (`Project.locale`; sem tradução = pt-BR). A caixa mora na camada de
 * interface (`UiLayer.dialog`): o Voltar do Android responde "Não", o `clear()` (o jogo saiu para o título) também, e o
 * `signal` abortado (o slide que pediu saiu) idem — ninguém fica esperando.
 */
import type { ConfirmRequest } from '@vnbobo/runtime';
import { confirmDialog, type ConfirmSpec } from './saves/confirm.ts';
import type { UiLayer } from './ui.ts';

export type ConfirmKind = ConfirmRequest['kind'];

interface ConfirmTexts {
  readonly yes: string;
  readonly no: string;
  readonly kinds: Readonly<Record<ConfirmKind, { readonly title: string; readonly message: string }>>;
}

/** Os textos por idioma (a chave é o idioma base: `pt`, `en`). */
export const CONFIRM_TEXTS: Readonly<Record<string, ConfirmTexts>> = {
  pt: {
    yes: 'Sim',
    no: 'Não',
    kinds: {
      title: { title: 'Voltar ao título?', message: 'O progresso não salvo será perdido.' },
      chapters: { title: 'Ir para Capítulos?', message: 'O progresso não salvo será perdido.' },
      newGame: { title: 'Começar um jogo novo?', message: 'O progresso não salvo será perdido.' },
    },
  },
  en: {
    yes: 'Yes',
    no: 'No',
    kinds: {
      title: { title: 'Back to the title?', message: 'Anything not saved will be lost.' },
      chapters: { title: 'Go to Chapters?', message: 'Anything not saved will be lost.' },
      newGame: { title: 'Start a new game?', message: 'Anything not saved will be lost.' },
    },
  },
};

/** A especificação do diálogo para `kind` no idioma `locale` (sem tradução = pt-BR). */
export function confirmSpec(kind: ConfirmKind, locale?: string): ConfirmSpec {
  const base = (locale ?? 'pt-BR').toLowerCase().split(/[-_]/)[0] ?? 'pt';
  const t = CONFIRM_TEXTS[base] ?? (CONFIRM_TEXTS['pt'] as ConfirmTexts);
  const k = t.kinds[kind] ?? t.kinds.title;
  return { title: k.title, message: k.message, confirmLabel: t.yes, cancelLabel: t.no };
}

/**
 * O `GameUi.confirm` do player: abre a pergunta e resolve `true` só no "Sim". `false` = Não, Esc, toque fora, Voltar
 * do Android, `signal` abortado ou as telas limpas.
 */
export function gameConfirm(
  ui: UiLayer,
  req: ConfirmRequest,
  locale: string | undefined,
  signal?: AbortSignal,
): Promise<boolean> {
  const doc = ui.el.ownerDocument;
  return ui.dialog<boolean>(
    false,
    signal,
    (answer) => {
      const handle = confirmDialog(doc, ui.el, confirmSpec(req.kind, locale));
      handle.el.classList.add('nvp-game-confirm');
      handle.el.dataset['confirmKind'] = req.kind;
      void handle.answer.then(answer);
      return { close: () => handle.cancel() };
    },
    { back: true },
  );
}
