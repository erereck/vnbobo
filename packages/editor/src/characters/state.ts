/**
 * Estado de visão e ajudantes da interface de PERSONAGENS (dono: V04 — docs/PLANO_F5.md, V04): o personagem
 * a mostrar ao abrir a janela Personagens (`speech/characters.overlay.tsx`), as janelas **Falante…**
 * (`assign.overlay.tsx`) e **Expressão da fala…** (`expression.overlay.tsx`), o nome/a cor de antes da sessão
 * (`sessionLook`) e a URL das miniaturas das imagens. Nada de documento aqui (comandos em
 * `doc/commands/characters.ts`).
 */
import type { AssetId, Character, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import type { PreviousLook } from '../doc/commands/characters.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';
import type { EditorAssetResolver } from '../io/assets.ts';
import { openCharacters } from '../speech/state.ts';

/** `view.ext.characters`. */
export const CHARACTERS_EXT = 'characters';

export interface CharactersViewExt {
  /** Personagem a mostrar na janela Personagens (o recém-criado a partir da fala). */
  readonly focus?: string | undefined;
  /** Janela Falante… aberta para estes slides. */
  readonly assign?: readonly SlideId[] | undefined;
  /** Janela Expressão da fala… aberta para estes slides. */
  readonly expression?: readonly SlideId[] | undefined;
}

/** Nome e cor de cada personagem na 1ª vez que a janela Personagens o viu NESTA sessão (por store e projeto). */
const LOOKS = new WeakMap<EditorStore, Map<string, PreviousLook>>();

/**
 * O "antes" de `c` para **Atualizar falas já escritas**: o nome e a cor da 1ª vez que a janela o viu nesta sessão
 * do editor (fechar e abrir a janela de novo não esquece). As falas sem layout de jogo guardam o nome ESCRITO na
 * etiqueta, e só o nome de antes acha as que ainda mostram o nome velho (a cor não decide numa etiqueta com nome).
 */
export function sessionLook(
  store: EditorStore,
  projectId: string,
  c: Pick<Character, 'id' | 'name' | 'color'>,
): PreviousLook {
  let looks = LOOKS.get(store);
  if (!looks) {
    looks = new Map();
    LOOKS.set(store, looks);
  }
  const key = `${projectId}\u0000${c.id}`;
  let look = looks.get(key);
  if (!look) {
    look = { name: c.name, ...(c.color ? { color: c.color } : {}) };
    looks.set(key, look);
  }
  return look;
}

const EMPTY: CharactersViewExt = Object.freeze({});

export function charactersExt(view: Pick<ViewState, 'ext'>): CharactersViewExt {
  return (view.ext[CHARACTERS_EXT] as CharactersViewExt | undefined) ?? EMPTY;
}

function setCharactersExt(store: EditorStore, patch: Partial<CharactersViewExt>): void {
  const st = store.getState();
  const next: Record<string, unknown> = { ...charactersExt(st.view), ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  st.setViewExt(CHARACTERS_EXT, next);
}

/** Abre a janela Personagens mostrando `id`. */
export function showCharacter(store: EditorStore, id: string): void {
  setCharactersExt(store, { focus: id });
  openCharacters(store);
}

/** O personagem pedido (a janela consome o pedido ao abrir). */
export function takeCharacterFocus(store: EditorStore): string | null {
  const id = charactersExt(store.getState().view).focus ?? null;
  if (id) setCharactersExt(store, { focus: undefined });
  return id;
}

/** Abre (ou fecha, com `null`) a janela Falante… para os slides. */
export function openAssign(store: EditorStore, slides: readonly SlideId[] | null): void {
  setCharactersExt(store, { assign: slides && slides.length ? [...slides] : undefined });
}

/** Abre (ou fecha, com `null`) a janela Expressão da fala… para os slides. */
export function openExpression(store: EditorStore, slides: readonly SlideId[] | null): void {
  setCharactersExt(store, { expression: slides && slides.length ? [...slides] : undefined });
}

/** Slides selecionados na faixa (o ativo se não estiver na seleção). */
export function selectedSlides(env: EditorEnv): SlideId[] {
  const { selection } = env.store.getState();
  if (!selection.slide) return [...selection.slides];
  return selection.slides.includes(selection.slide) ? [...selection.slides] : [selection.slide];
}

/** URL da miniatura de uma imagem do projeto (`px` = lado em px de tela). */
export function imageSrc(env: EditorEnv, asset: AssetId, px: number): string | null {
  const a = env.assets as Partial<EditorAssetResolver> | null;
  if (!a) return null;
  if (a.thumbUrl) return a.thumbUrl({ asset }, Math.round(px * 2));
  return a.imageUrl ? a.imageUrl({ asset }, { w: px, h: px }) : null;
}
