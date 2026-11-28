/**
 * O ramo `menu` das ações (FORMATO §8: `{ do: 'menu', menu }`) e o que o jogo faz com cada menu. PURO. Extraído na F8
 * (S1) de `actions.ts` (o ramo do intérprete) e de `dom/game-runtime.ts#openMenu` (a decisão por menu). Dono: F8.04
 * (onda 2b — título desenhado e saída, F8_DESENHO §5.1).
 *
 * - `runMenuAction(a, host)`: o intérprete pede ao jogo (`ActionHost.openMenu`); depois da F8 (PE31), com `confirm` em
 *   `title`/`chapters` (`confirmKindOf`), o intérprete pergunta antes (`ActionHost.confirm`; Não = nada acontece).
 * - `menuEffect(menu, capabilities)`: `pause` abre a pausa; `title`/`chapters` tiram o jogador do slide (`halt`) para
 *   a tela do player; o resto (`save`, `load`, `settings`, `inventory`, F8.04: `backlog` e `quit`) congela o slide e
 *   sai como evento `menu` para o player (`player/src/title/menus.ts`): `backlog` abre o Histórico e, ao fechar, o jogo
 *   continua no MESMO slide (`resume`); `quit` chama `capabilities.quit` do hospedeiro (o pacote Windows, F8.10) — sem
 *   a capacidade (o site), o player só retoma e registra.
 * - `quitlessSlide(resolved, capabilities)`: sem `capabilities.quit`, os botões cujo clique pede `menu: 'quit'` SOMEM
 *   do slide resolvido (e das escolhas do teclado) — o "Sair" só existe onde o hospedeiro sabe sair. O jogo chama no
 *   gancho `transformResolvedSlide` (`dom/game-runtime.ts`, do plantão — pedido da F8.04).
 */
import type { Action, MenuAction, ResolvedSlide, SceneObject } from '@vnbobo/format';
import type { ActionHost } from './actions.ts';

/**
 * F8 (S1, gancho `host.capabilities`): o que o HOSPEDEIRO do jogo sabe fazer além da página. O site não sabe nada
 * (objeto vazio); o pacote Windows (F8.10) sabe sair (a rota `/__vnbobo/sair` fecha a janela e o servidor). O player
 * recebe em `PlayerDeps.host` e passa ao jogo (`GameOptions.host`).
 */
export interface HostCapabilities {
  /** Fecha o jogo (janela e servidor). Ausente = o hospedeiro não sabe sair (o botão `menu: 'quit'` some — F8.04). */
  quit?: () => void | Promise<void>;
}

/** Um menu que uma ação pode abrir (o tipo do formato — o valor novo de enum chega aqui sem mudar o jogo). */
export type MenuName = MenuAction['menu'];

/** O que o jogo faz com o menu pedido (`dom/game-runtime.ts#openMenu`). */
export type MenuEffect =
  /** Abre a pausa (`Chapter.pauseSlide` como sobreposição, ou a nativa). */
  | { readonly kind: 'pause' }
  /** Sai do slide para uma tela do player (o `halt` roda o `onExit` e para a música). */
  | { readonly kind: 'halt'; readonly reason: 'title' | 'chapters' }
  /** O player abre a tela por cima com o jogo congelado (evento `menu`); `resume` fecha. */
  | { readonly kind: 'overlay' };

/**
 * Depois da F8 (PE31): o pedido de CONFIRMAÇÃO que o intérprete faz ao jogo (`ActionHost.confirm`) — o mesmo formato
 * do `ConfirmRequest` do `GameUi` (`dom/game.ts`; o núcleo puro não importa o DOM). O texto é do player, pelo `kind`.
 */
export interface ConfirmAsk {
  readonly kind: 'title' | 'chapters' | 'newGame';
}

/**
 * Depois da F8 (PE31): a ação `menu` pede confirmação? Só `title` e `chapters` com `confirm: true` (as saídas que
 * perdem o que não foi salvo); nos outros menus o campo é ignorado. `null` = sem pergunta.
 */
export function confirmKindOf(a: MenuAction): ConfirmAsk['kind'] | null {
  if (a.confirm !== true) return null;
  return a.menu === 'title' || a.menu === 'chapters' ? a.menu : null;
}

/** O ramo `menu` do intérprete (`actions.ts#runOne`). */
export function runMenuAction(a: MenuAction, host: Pick<ActionHost, 'openMenu'>): void {
  host.openMenu(a.menu);
}

/** O efeito do menu pedido (regras no topo do arquivo). */
export function menuEffect(menu: MenuName, capabilities: Readonly<HostCapabilities> = {}): MenuEffect {
  void capabilities;
  if (menu === 'pause') return { kind: 'pause' };
  // telas do player que tiram o jogador do slide
  if (menu === 'title' || menu === 'chapters') return { kind: 'halt', reason: menu };
  // save/load/settings/inventory/backlog/quit: o player abre (ou faz) por cima com o jogo congelado; `resume` fecha
  return { kind: 'overlay' };
}

// ---------------------------------------------------------------------------
// "Sair" só onde o hospedeiro sabe sair
// ---------------------------------------------------------------------------

/** A lista pede `menu: 'quit'` (inclusive dentro de um `if`)? */
export function actionsQuit(list: readonly Action[] | undefined): boolean {
  if (!list) return false;
  for (const a of list) {
    if (a.do === 'menu' && a.menu === 'quit') return true;
    if (a.do === 'if' && (actionsQuit(a.then) || actionsQuit(a.else))) return true;
  }
  return false;
}

/** O objeto é um botão "Sair" (o clique pede `menu: 'quit'`)? */
export function isQuitButton(o: SceneObject): boolean {
  return actionsQuit(o.on?.click);
}

function withoutQuit(objects: readonly SceneObject[], removed: Set<string>): SceneObject[] | null {
  let out: SceneObject[] | null = null;
  objects.forEach((o, i) => {
    if (isQuitButton(o)) {
      removed.add(o.id);
      out ??= objects.slice(0, i);
      return;
    }
    let next = o;
    if (o.kind === 'group') {
      const kids = withoutQuit(o.children, removed);
      if (kids) next = { ...o, children: kids };
    }
    if (out) out.push(next);
    else if (next !== o) {
      out = objects.slice(0, i);
      out.push(next);
    }
  });
  return out;
}

const quitlessMemo = new WeakMap<ResolvedSlide, ResolvedSlide>();

/**
 * O slide resolvido SEM os botões "Sair" quando o hospedeiro não sabe sair (regras no topo). Nunca muta o recebido
 * (pode vir do cache da fonte de slides): devolve o MESMO quando nada muda e, para o mesmo resolvido, sempre o mesmo
 * objeto novo (memória fraca).
 */
export function quitlessSlide(resolved: ResolvedSlide, capabilities: Readonly<HostCapabilities>): ResolvedSlide {
  if (capabilities.quit) return resolved;
  const hit = quitlessMemo.get(resolved);
  if (hit) return hit;
  const removed = new Set<string>();
  const objects = withoutQuit(resolved.slide.objects, removed);
  if (!objects) {
    quitlessMemo.set(resolved, resolved);
    return resolved;
  }
  const slide = { ...resolved.slide, objects };
  const ch = resolved.slide.choices;
  if (ch) {
    const keep = ch.items.filter((id) => !removed.has(id));
    const was = ch.initial !== undefined ? ch.items[ch.initial] : undefined;
    const choices = { ...ch, items: keep };
    // o item inicial continua o MESMO objeto (o índice anda quando um "Sair" antes dele some)
    if (ch.initial !== undefined) choices.initial = Math.max(0, was !== undefined ? keep.indexOf(was) : 0);
    slide.choices = choices;
  }
  const out: ResolvedSlide = { ...resolved, slide };
  quitlessMemo.set(resolved, out);
  return out;
}
