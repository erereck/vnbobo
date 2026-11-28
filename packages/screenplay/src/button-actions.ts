/**
 * Ações de `@botao` da ROTEIRO v0.6 (depois da F8: PE28, PE30, PE31, PE34) — as partes PURAS (sem o estado da
 * montagem): a leitura de `acao=` e as transformações das listas de ações. A montagem (`build.ts#buttonActions`)
 * resolve os alvos e emite os diagnósticos.
 */
import type { Action, ConfirmKind } from '@vnbobo/format';

/** `acao=menu:<nome>` que viram gravação/carga no slot rápido (PE31) — não são `MenuAction`. */
export const BUTTON_QUICK_SLOTS: Readonly<Record<string, Action>> = Object.freeze({
  salvar_rapido: { do: 'save', slot: 'quick' } as Action,
  carregar_rapido: { do: 'load', slot: 'quick' } as Action,
});

/** O atributo posicional do `@botao` que pede a pergunta antes de sair (PE31). */
export const BUTTON_CONFIRM_FLAG = 'confirmar';

/** Alcance da revisita no roteiro (`revisitar:<cena>:cena|:capitulo`, PE30) → `StartChapterAction.until`. */
export const REVISIT_UNTIL: Readonly<Record<string, 'section' | 'chapter'>> = Object.freeze({
  cena: 'section',
  capitulo: 'chapter',
});

/** `revisitar:<cena>[:<alcance>]` → a cena e o alcance (cru). `null` = não é revisita. */
export function parseRevisit(a: string): { scene: string; until?: string } | null {
  if (!a.startsWith('revisitar:')) return null;
  const rest = a.slice(10);
  const i = rest.indexOf(':');
  return i < 0 ? { scene: rest } : { scene: rest.slice(0, i), until: rest.slice(i + 1) };
}

/** `retornar[:titulo|:<alvo>]` → a reserva (`null` = não é retorno; `''` = sem reserva). */
export function parseReturn(a: string): string | null {
  if (a === 'retornar') return '';
  return a.startsWith('retornar:') ? a.slice(9) : null;
}

/** `ir:`/`chamar:` → o alvo como no `ir:` (`#rotulo`, `CENA`, `CENA#rotulo`). */
export function parseTargetRaw(raw: string): { scene?: string; label?: string } {
  if (raw.startsWith('#')) return { label: raw.slice(1) };
  if (raw.includes('#')) return { scene: raw.split('#')[0] as string, label: raw.split('#')[1] as string };
  return { scene: raw };
}

/**
 * PE34: o fluxo de um `ir:` com o `goto` FINAL de cada caminho trocado por `call` (as ações antes dele e os `if` do
 * caminho, iguais). `null` = algum caminho não termina num slide (fim de jogo/capítulo): não há o que chamar.
 */
export function gotoToCall(actions: readonly Action[]): Action[] | null {
  const last = actions[actions.length - 1];
  if (!last) return null;
  const head = actions.slice(0, -1);
  if (last.do === 'goto') return [...head, { do: 'call', slide: (last as { slide: string }).slide } as Action];
  if (last.do === 'if') {
    const f = last as { do: 'if'; cond: string; then: Action[]; else?: Action[] };
    const then = gotoToCall(f.then);
    const els = f.else ? gotoToCall(f.else) : null;
    if (!then || !els) return null;
    return [...head, { ...f, then, else: els } as Action];
  }
  return null;
}

/**
 * PE31: `confirm: true` nas ações que saem perdendo o que não foi salvo (`menu` `title`/`chapters`, `newGame`).
 * `null` = a lista não é uma dessas (o `confirmar` não se aplica).
 */
export function withConfirm(actions: readonly Action[]): Action[] | null {
  if (actions.length !== 1) return null;
  const a = actions[0] as Action & { menu?: string };
  if (a.do === 'newGame' || (a.do === 'menu' && (a.menu === 'title' || a.menu === 'chapters')))
    return [{ ...a, confirm: true } as Action];
  return null;
}

/** ROTEIRO v0.7 (PE38): `confirmar=<tipo>` no `@botao` → `Interactions.confirm` (o texto da pergunta nativa). */
export const BUTTON_CONFIRM_KINDS: Readonly<Record<string, ConfirmKind>> = Object.freeze({
  novo_jogo: 'newGame',
  titulo: 'title',
  capitulos: 'chapters',
});

/** O atributo nomeado do `@botao` (PE38): `confirmar=novo_jogo|titulo|capitulos`. */
export const BUTTON_CONFIRM_ATTR = 'confirmar';

/** `confirmar=<valor>` → o tipo, ou `null` (valor desconhecido; nomes do protótipo do JavaScript também). */
export function parseConfirmKind(value: string): ConfirmKind | null {
  return Object.hasOwn(BUTTON_CONFIRM_KINDS, value) ? (BUTTON_CONFIRM_KINDS[value] as ConfirmKind) : null;
}
