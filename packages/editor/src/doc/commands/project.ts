/**
 * Comandos de PROJETO (Arquivo › Informações do E02, Jogo › Personagens do E15, Publicar do
 * E13): título/versão/autores/descrição/capa/início, configurações do jogador (`player`),
 * substituições de fonte, `contentVersion` e PERSONAGENS (`Project.characters`: nome, cor e
 * ícone — a Fala v0 usa; o player ignora, FORMATO §5.3).
 *
 * Padrões ausentes continuam ausentes (o mesmo JSON que o importador grava) e valores inválidos
 * são recusados com mensagem (`CommandError`) — nada inválido entra no `project.json`.
 */
import type { Draft } from 'immer';
import {
  COLOR_RE,
  isAssetId,
  slugify,
  type AssetId,
  type Character,
  type Color,
  type FontSubstitution,
  type PlayerSettings,
  type ProjectCover,
  type SlideId,
} from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, type ContractSamples } from '../command.ts';
import { placeOf, type EditorDoc } from '../model.ts';

type DraftDoc = Draft<EditorDoc>;

/** ID de personagem explícito: slug como os de capítulo/seção (até 40, o tamanho do `slugify`). */
const CHARACTER_ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

function requireImage(draft: DraftDoc, id: AssetId, what: string): void {
  const a = draft.project.assets[id];
  if (!isAssetId(id) || !a) throw new CommandError(`${what}: a imagem ${id} não está no projeto.`);
  if (a.kind !== 'image') throw new CommandError(`${what}: escolha uma imagem.`);
}

/** Cor `#RRGGBB` normalizada; qualquer outra coisa (inclusive `null` vindo da interface) = recusa. */
function color(value: unknown): Color {
  if (typeof value !== 'string') throw new CommandError('Cor inválida (use #RRGGBB).');
  const c = value.trim().toUpperCase();
  if (!COLOR_RE.test(c)) throw new CommandError(`Cor inválida: ${value} (use #RRGGBB).`);
  return c;
}

// ---------------------------------------------------------------------------
// Informações
// ---------------------------------------------------------------------------

export interface SetProjectInfoArgs {
  title?: string;
  /** Versão do jogo (texto livre, ex. "1.2.0"); vazio = tirar. */
  version?: string;
  authors?: readonly string[];
  /** Descrição curta (prévia de link); vazio = tirar. */
  description?: string;
  /** Idioma, ex. `pt-BR`. */
  locale?: string;
  /** Capa da prévia de link (`null` = o build escolhe sozinho). */
  cover?: ProjectCover | null;
  /** Primeiro slide depois de "Toque para jogar". */
  start?: SlideId;
}

export const setProjectInfo = defineCommand<SetProjectInfoArgs>({
  id: 'project.info',
  label: 'Informações do projeto',
  apply(draft, args) {
    const p = draft.project;
    if (args.title !== undefined) {
      const title = args.title.trim();
      if (!title) throw new CommandError('O título do jogo não pode ficar vazio.');
      if (p.title !== title) p.title = title;
    }
    const optionalText = (key: 'version' | 'description' | 'locale', value: string | undefined): void => {
      if (value === undefined) return;
      const v = value.trim();
      if (!v) {
        if (p[key] !== undefined) delete p[key];
      } else if (p[key] !== v) p[key] = v;
    };
    optionalText('version', args.version);
    optionalText('description', args.description);
    optionalText('locale', args.locale);
    if (args.authors !== undefined) {
      const authors = args.authors.map((a) => a.trim()).filter(Boolean);
      const same = (p.authors ?? []).length === authors.length && authors.every((a, i) => p.authors?.[i] === a);
      if (!same) {
        if (authors.length) p.authors = authors;
        else delete p.authors;
      }
    }
    if (args.cover !== undefined) {
      if (args.cover === null || (!args.cover.slide && !args.cover.image)) {
        if (p.cover !== undefined) delete p.cover;
      } else {
        const cover: ProjectCover = {};
        if (args.cover.slide) {
          if (!placeOf(baseDoc(draft).project, args.cover.slide)) {
            throw new CommandError(`O slide ${args.cover.slide} não existe.`);
          }
          cover.slide = args.cover.slide;
        }
        if (args.cover.image) {
          requireImage(draft, args.cover.image, 'Capa');
          cover.image = args.cover.image;
        }
        if (p.cover?.slide !== cover.slide || p.cover?.image !== cover.image) p.cover = cover;
      }
    }
    if (args.start !== undefined && args.start !== p.start) {
      if (!placeOf(baseDoc(draft).project, args.start)) throw new CommandError(`O slide ${args.start} não existe.`);
      p.start = args.start;
    }
  },
});

// ---------------------------------------------------------------------------
// Configurações do jogador
// ---------------------------------------------------------------------------

/** Número de verdade (nada de `NaN`, `Infinity` — "1e999" numa caixa numérica vira `Infinity`). */
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Campos de `PlayerSettings` que são liga/desliga. */
const PLAYER_FLAGS = ['kiosk', 'dialogueTapAdvance', 'pauseEverywhere', 'autosave', 'reduceFlashes', 'storyMode'];
const PLAYER_KEYS = new Set([
  ...PLAYER_FLAGS,
  'typewriterSpeed',
  'saveSlots',
  'orientation',
  'minTouchPx',
  'preload',
  'letterboxColor',
]);

/**
 * Argumentos de `setPlayerSettings`: os campos que mudam; `letterboxColor: null` tira a cor das faixas
 * (volta à padrão).
 */
export type SetPlayerSettingsArgs = Partial<Omit<PlayerSettings, 'letterboxColor'>> & {
  letterboxColor?: Color | null;
};

/** Faixas válidas (as mesmas do validador do formato), só números FINITOS e só campos conhecidos. */
function checkPlayer(s: SetPlayerSettingsArgs): void {
  for (const [k, v] of Object.entries(s)) {
    if (v === undefined) continue;
    if (!PLAYER_KEYS.has(k)) throw new CommandError(`Configuração do jogador desconhecida: ${k}.`);
    if (PLAYER_FLAGS.includes(k) && typeof v !== 'boolean') throw new CommandError(`${k}: use sim ou não.`);
  }
  if (s.orientation !== undefined && s.orientation !== 'landscape' && s.orientation !== 'any') {
    throw new CommandError('Orientação: paisagem ou qualquer uma.');
  }
  if (s.saveSlots !== undefined && (!Number.isInteger(s.saveSlots) || s.saveSlots < 0 || s.saveSlots > 9)) {
    throw new CommandError('Número de slots de save: de 0 a 9.');
  }
  if (s.typewriterSpeed !== undefined && !(finite(s.typewriterSpeed) && s.typewriterSpeed > 0)) {
    throw new CommandError('A velocidade do texto precisa ser um número maior que zero.');
  }
  if (s.minTouchPx !== undefined && !(finite(s.minTouchPx) && s.minTouchPx >= 0)) {
    throw new CommandError('Alvo de toque inválido.');
  }
  if (s.preload !== undefined) {
    if (typeof s.preload !== 'object' || s.preload === null) throw new CommandError('Pré-carga inválida.');
    const { slidesAhead, maxDecodedMB } = s.preload;
    if (!Number.isInteger(slidesAhead) || slidesAhead < 0 || !(finite(maxDecodedMB) && maxDecodedMB >= 1)) {
      throw new CommandError('Pré-carga inválida.');
    }
  }
  // `null` = tirar a cor (volta à padrão, preto — padrão ausente continua ausente)
  if (s.letterboxColor !== undefined && s.letterboxColor !== null) color(s.letterboxColor);
}

/** Muda campos de `project.player` (velocidade do texto, slots, toque avança fala, modo história…). */
export const setPlayerSettings = defineCommand<SetPlayerSettingsArgs>({
  id: 'project.player',
  label: 'Configurações do jogador',
  apply(draft, args) {
    checkPlayer(args);
    const player = draft.project.player as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(args)) {
      if (v === undefined) continue;
      if (k === 'letterboxColor' && v === null) {
        if (player[k] !== undefined) delete player[k];
        continue;
      }
      const value = k === 'letterboxColor' ? color(v) : v;
      if (k === 'preload') {
        const cur = draft.project.player.preload;
        const next = value as NonNullable<PlayerSettings['preload']>;
        if (cur?.slidesAhead === next.slidesAhead && cur?.maxDecodedMB === next.maxDecodedMB) continue;
        player[k] = { slidesAhead: next.slidesAhead, maxDecodedMB: next.maxDecodedMB };
        continue;
      }
      if (player[k] !== value) player[k] = value;
    }
  },
});

// ---------------------------------------------------------------------------
// Fontes
// ---------------------------------------------------------------------------

export interface SetFontSubstitutionArgs {
  /** Família AUTORADA (ex. "Comic Sans MS"). */
  family: string;
  /** Substituta livre (`null` = tirar a substituição). */
  substitution: FontSubstitution | null;
}

export const setFontSubstitution = defineCommand<SetFontSubstitutionArgs>({
  id: 'project.fontSubstitution',
  label: 'Substituir fonte',
  apply(draft, args) {
    const family = args.family.trim();
    if (!family) throw new CommandError('Informe a fonte original.');
    const subs = draft.project.fonts.substitutions;
    if (args.substitution === null) {
      if (subs[family] !== undefined) delete subs[family];
      return;
    }
    if (!args.substitution.family.trim()) throw new CommandError('Informe a fonte livre que substitui.');
    const cur = subs[family];
    if (cur && JSON.stringify(cur) === JSON.stringify(args.substitution)) return;
    subs[family] = { ...args.substitution };
  },
});

// ---------------------------------------------------------------------------
// Versão do conteúdo (Publicar, quando há mudança que afeta saves — FORMATO §10.4)
// ---------------------------------------------------------------------------

export const bumpContentVersion = defineCommand<Record<string, never>>({
  id: 'project.bumpContentVersion',
  label: 'Nova versão do conteúdo',
  apply(draft) {
    draft.project.contentVersion = (draft.project.contentVersion ?? 0) + 1;
  },
});

// ---------------------------------------------------------------------------
// Personagens (Jogo › Personagens — Fala v0, docs/EDITOR.md §12.0)
// ---------------------------------------------------------------------------

export interface AddCharacterArgs {
  name: string;
  color?: string;
  icon?: AssetId;
  /**
   * ID (padrão — ou só espaços: slug do nome, único). Explícito tem de ser slug
   * (`[a-z0-9][a-z0-9_-]*`, até 40) e livre — senão recusa (não inventa outro).
   */
  id?: string;
  /** Posição (Ctrl+1..9 = 1º..9º personagem); padrão: no fim. */
  index?: number;
}

export const addCharacter = defineCommand<AddCharacterArgs>({
  id: 'character.add',
  label: 'Novo personagem',
  apply(draft, args) {
    const name = args.name.trim();
    if (!name) throw new CommandError('O personagem precisa de um nome.');
    const list = draft.project.characters;
    const taken = new Set(list.map((c) => c.id));
    // ID explícito: slug (minúsculas, dígitos, `-`/`_`) — o E15 usa como chave do Falante e de
    // Ctrl+1..9; vazio/espaços = o slug do nome, único
    const explicit = args.id?.trim() ?? '';
    let id = explicit || slugify(name);
    if (explicit) {
      if (!CHARACTER_ID_RE.test(explicit)) {
        throw new CommandError(`ID de personagem inválido: "${explicit}" (use letras minúsculas, dígitos e "-").`);
      }
      if (taken.has(id)) throw new CommandError(`Já existe um personagem com o ID ${id}.`);
    } else {
      const base = id;
      for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    }
    const c: Character = { id, name };
    if (args.color !== undefined) c.color = color(args.color);
    if (args.icon !== undefined) {
      requireImage(draft, args.icon, 'Ícone');
      c.icon = args.icon;
    }
    const at = Math.max(0, Math.min(args.index ?? list.length, list.length));
    draft.project.characters = [...list.slice(0, at), c, ...list.slice(at)];
  },
});

export interface UpdateCharacterArgs {
  id: string;
  name?: string;
  /** `null` = sem cor. */
  color?: string | null;
  /** `null` = sem ícone. */
  icon?: AssetId | null;
}

export const updateCharacter = defineCommand<UpdateCharacterArgs>({
  id: 'character.update',
  label: 'Editar personagem',
  apply(draft, args) {
    const c = draft.project.characters.find((x) => x.id === args.id);
    if (!c) throw new CommandError(`O personagem ${args.id} não existe.`);
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name) throw new CommandError('O personagem precisa de um nome.');
      if (c.name !== name) c.name = name;
    }
    if (args.color !== undefined) {
      if (args.color === null) {
        if (c.color !== undefined) delete c.color;
      } else {
        const v = color(args.color);
        if (c.color !== v) c.color = v;
      }
    }
    if (args.icon !== undefined) {
      if (args.icon === null) {
        if (c.icon !== undefined) delete c.icon;
      } else if (c.icon !== args.icon) {
        requireImage(draft, args.icon, 'Ícone');
        c.icon = args.icon;
      }
    }
  },
});

export const deleteCharacter = defineCommand<{ id: string }>({
  id: 'character.delete',
  label: 'Excluir personagem',
  apply(draft, args) {
    const list = draft.project.characters;
    if (!list.some((c) => c.id === args.id)) throw new CommandError(`O personagem ${args.id} não existe.`);
    draft.project.characters = list.filter((c) => c.id !== args.id);
  },
});

/** Muda a ordem (Ctrl+1..9 = a posição na lista). `index` = posição final. */
export const moveCharacter = defineCommand<{ id: string; index: number }>({
  id: 'character.move',
  label: 'Mover personagem',
  apply(draft, args) {
    const list = draft.project.characters;
    const from = list.findIndex((c) => c.id === args.id);
    if (from < 0) throw new CommandError(`O personagem ${args.id} não existe.`);
    const rest = list.filter((_, i) => i !== from);
    const at = Math.max(0, Math.min(args.index, rest.length));
    if (at === from) return;
    draft.project.characters = [...rest.slice(0, at), list[from] as Character, ...rest.slice(at)];
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'project.info': (f) => [
    { title: 'Jogo', version: '2.0', authors: ['A', ' B '], description: 'x', cover: { slide: f.otherSlide } },
    { version: '', cover: null, start: f.otherSlide },
  ],
  'project.player': () => [{ typewriterSpeed: 1.5, saveSlots: 5, storyMode: true, letterboxColor: '#112233' }],
  'project.fontSubstitution': () => [
    { family: 'Segoe Print', substitution: { family: 'Comic Relief', metricCompatible: false } },
  ],
  'project.bumpContentVersion': () => [{}],
  'character.add': (f) => [
    { name: 'Ana', color: '#ff0000', icon: f.asset },
    { name: 'Ana', index: 0 },
  ],
  'character.update': () => [{ id: 'bia', name: 'Beatriz', color: null, icon: null }],
  'character.delete': () => [{ id: 'bia' }],
  'character.move': () => [{ id: 'bia', index: 0 }],
};
