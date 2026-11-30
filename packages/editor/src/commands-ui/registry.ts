/**
 * Comandos de INTERFACE (docs/EDITOR.md §4.4): tudo o que a faixa de opções, os menus de
 * contexto, os atalhos e a caixa "Pesquisar" fazem é um `UiCommand` registrado aqui — uma
 * definição, quatro lugares. Um `UiCommand` normalmente despacha um comando do DOCUMENTO
 * (`doc/commands`); os de visão (zoom, painéis) só mudam `view`.
 */
import type { ComponentType } from 'react';
import type { EditorEnv } from '../app/env.tsx';
import { DEFAULT_KEYBOARD_PROFILE, type KeyboardProfile } from '../doc/store.ts';

export type IconComponent = ComponentType<{ className?: string; fontSize?: number | string }>;

/**
 * Quem tem prioridade num atalho repetido (o 1º da ordem que estiver habilitado vence),
 * independentemente da ordem de registro/arquivo: a prévia (Esc fecha a apresentação) vence uma
 * janela modal, que vence a edição de texto, que vence o palco, que vence as miniaturas, que vence
 * os comandos gerais do app.
 */
export const SCOPE_ORDER = ['preview', 'modal', 'textEdit', 'canvas', 'slides', 'app'] as const;
export type CommandScope = (typeof SCOPE_ORDER)[number];

export interface UiCommand {
  /** ID estável (`slide.duplicate`, `view.zoomFit`). */
  readonly id: string;
  /** Rótulo pt-BR, como no PowerPoint ("Duplicar Slide"). */
  readonly label: string;
  /** Dica (tooltip) — também aparece na pesquisa. */
  readonly tip?: string;
  /**
   * F6 (PLANO_F6 §1.2): PALAVRAS DO USUÁRIO que acham o comando na Pesquisar comandos além do rótulo e da dica
   * ("placar", "mochila", "QTE", "VBA"…) — sem acento e sem caixa. Uma palavra da busca que COMEÇA uma palavra-chave
   * conta como uma palavra do rótulo (o comando sobe para perto do topo).
   */
  readonly keywords?: readonly string[];
  /**
   * Rótulo do MOMENTO para a dica (o botão continua com `label`): "Desfazer Duplicar slide",
   * "Refazer Excluir objeto" — como o PowerPoint mostra no Acesso Rápido.
   */
  describe?(env: EditorEnv): string;
  readonly icon?: IconComponent;
  /**
   * Atalhos canônicos (`Ctrl+Shift+Z`, `F5`, `Delete`) — ver `shortcuts.ts`. Valem nos DOIS perfis
   * de teclado, menos onde `keysByProfile` diz outra coisa.
   */
  readonly keys?: readonly string[];
  /**
   * Atalhos de um perfil (substituem `keys` nele): o PowerPoint em português localiza os de
   * formatação e de arquivo (Ctrl+N negrito, Ctrl+S sublinhado, Ctrl+B salvar, Ctrl+T selecionar
   * tudo…) — docs/EDITOR.md §3.6.
   */
  readonly keysByProfile?: Readonly<Partial<Record<KeyboardProfile, readonly string[]>>>;
  /** Vale mesmo com o foco num campo de texto e com uma janela modal aberta (Ctrl+S, F5). */
  readonly global?: boolean;
  /**
   * Prioridade do atalho (padrão `app`). `textEdit` vale DENTRO do campo de texto em edição (com
   * `keyWhen` conferindo `view.editingText`); `modal`, dentro de uma janela modal; `preview`, com a
   * prévia aberta (e só ele).
   */
  readonly scope?: CommandScope;
  /** Tarefa do PLANO_F4 que entrega o comando (enquanto não existe: desabilitado com a dica). */
  readonly pending?: string;
  /** W20: só com o servidor do VNbobo — no editor como site o comando não existe (`createRegistry`). */
  readonly needsServer?: boolean;
  /** Botão/menu habilitado? (padrão: sim) */
  enabled?(env: EditorEnv): boolean;
  /**
   * O ATALHO vale agora? (roteamento por foco, separado de `enabled`: "Excluir Slide" fica
   * habilitado na faixa com o foco no palco, mas a tecla Delete ali é do objeto). Padrão: sim.
   */
  keyWhen?(env: EditorEnv, key: string): boolean;
  checked?(env: EditorEnv): boolean;
  run(env: EditorEnv): void | Promise<void>;
}

/**
 * Texto de um comando PLANEJADO para o usuário. No build de desenvolvimento mostra a tarefa (para
 * quem está construindo); no build do usuário só "Em breve" — nada de número de tarefa ou caminho
 * de documento na interface. O `import.meta.env.DEV` fica EM LINHA no ramo de desenvolvimento: no
 * build de produção ele vira `false` e o minificador tira o ramo (e o modelo do texto) do JS. `dev`
 * só desliga o ramo (testes); no build do usuário não há como ligá-lo.
 */
export function pendingNote(cmd: Pick<UiCommand, 'pending'>, dev = true): string {
  if (!cmd.pending) return '';
  if (import.meta.env.DEV && dev) return `em breve (tarefa ${cmd.pending})`;
  return 'em breve';
}

/** Atalhos de um comando num perfil de teclado. */
export function keysOf(cmd: Pick<UiCommand, 'keys' | 'keysByProfile'>, profile: KeyboardProfile): readonly string[] {
  return cmd.keysByProfile?.[profile] ?? cmd.keys ?? [];
}

function scopeRank(c: UiCommand): number {
  return SCOPE_ORDER.indexOf(c.scope ?? 'app');
}

export class UiCommandRegistry {
  private readonly byId = new Map<string, UiCommand>();
  private readonly byKey = new Map<KeyboardProfile, Map<string, UiCommand[]>>();
  private current: KeyboardProfile;

  constructor(profile: KeyboardProfile = DEFAULT_KEYBOARD_PROFILE) {
    this.current = profile;
  }

  /**
   * Registra comandos. Um comando REAL substitui o marcador `pending` de mesmo ID (é assim que
   * cada tarefa entrega o seu botão sem editar `builtin.ts`/`tabs.ts`); dois reais com o mesmo ID
   * = erro; um marcador depois do real é ignorado. Num atalho repetido, a ordem é a do `scope`
   * (`SCOPE_ORDER`) e, dentro do mesmo escopo, a do registro (o real fica no lugar do planejado).
   */
  register(...cmds: readonly UiCommand[]): this {
    for (const c of cmds) {
      const old = this.byId.get(c.id);
      if (old && !old.pending && !c.pending) throw new Error(`Comando de interface duplicado: ${c.id}`);
      if (old && !old.pending && c.pending) continue;
      this.byId.set(c.id, c);
    }
    this.byKey.clear();
    return this;
  }

  /** Perfil de teclado em uso (Arquivo › Opções, E03). */
  get profile(): KeyboardProfile {
    return this.current;
  }

  setProfile(profile: KeyboardProfile): void {
    this.current = profile;
  }

  /** Atalhos do comando no perfil atual (dicas, menus, pesquisa). */
  keysOf(cmd: UiCommand): readonly string[] {
    return keysOf(cmd, this.current);
  }

  private index(profile: KeyboardProfile): Map<string, UiCommand[]> {
    let map = this.byKey.get(profile);
    if (map) return map;
    map = new Map();
    const order = [...this.byId.values()];
    for (const c of order) {
      for (const k of keysOf(c, profile)) {
        const list = map.get(k) ?? [];
        if (!list.includes(c)) list.push(c);
        map.set(k, list);
      }
    }
    // ordenação estável por escopo (dentro do escopo, a ordem de registro)
    for (const [k, list] of map) {
      map.set(
        k,
        list
          .map((c, i) => ({ c, i }))
          .sort((a, b) => scopeRank(a.c) - scopeRank(b.c) || a.i - b.i)
          .map((x) => x.c),
      );
    }
    this.byKey.set(profile, map);
    return map;
  }

  get(id: string): UiCommand | undefined {
    return this.byId.get(id);
  }

  all(): UiCommand[] {
    return [...this.byId.values()];
  }

  /** Comandos ligados a um atalho (no perfil atual, ou no pedido), na ordem de prioridade. */
  forKey(key: string, profile: KeyboardProfile = this.current): readonly UiCommand[] {
    return this.index(profile).get(key) ?? [];
  }

  /** Todos os atalhos usados num perfil (testes de colisão). */
  keyMap(profile: KeyboardProfile = this.current): ReadonlyMap<string, readonly UiCommand[]> {
    return this.index(profile);
  }

  isEnabled(cmd: UiCommand, env: EditorEnv): boolean {
    if (cmd.pending) return false;
    return cmd.enabled ? cmd.enabled(env) : true;
  }

  /**
   * Roda se habilitado; `false` = não rodou. Descarrega antes as edições pendentes (texto
   * digitado nas Anotações/Tiptap ainda não despachado — `flushPending`).
   */
  run(id: string, env: EditorEnv): boolean {
    const cmd = this.byId.get(id);
    if (!cmd || !this.isEnabled(cmd, env)) return false;
    env.store.getState().flushPending();
    void cmd.run(env);
    return true;
  }

  /**
   * Pesquisa ("Diga-me o que você deseja fazer"): rótulo/dica/palavras-chave (F6) sem acento e sem caixa. Lista
   * também os PLANEJADOS (a interface mostra "(em breve)"), para a pesquisa não responder
   * "Nenhum comando" sobre algo que está a caminho.
   */
  search(text: string): UiCommand[] {
    const norm = (s: string): string =>
      s
        .normalize('NFD')
        .replace(/\p{M}+/gu, '')
        .toLowerCase();
    const q = norm(text.trim());
    if (!q) return [];
    return this.all().filter((c) => norm(`${c.label} ${c.tip ?? ''} ${(c.keywords ?? []).join(' ')}`).includes(q));
  }
}
