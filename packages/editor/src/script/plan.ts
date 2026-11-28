/**
 * Do texto colado às FALAS a gravar (dono: V03 — docs/PLANO_F5.md V03): casa os nomes escritos com os
 * personagens (sem diferenciar maiúsculas/acentos — `nameKey` da V04), lista os nomes DESCONHECIDOS para a
 * janela perguntar ANTES de aplicar ("criar personagem" / "usar existente" / "não é nome — narração") e monta
 * cada fala (`PastedLine`): falante, nome mostrado ("???"), expressão e trechos. PURO.
 */
import { slugify, type Character, type CharacterId, type LineRun } from '@vnbobo/format';
import { isHiddenName, nameKey } from '../doc/commands/characters.ts';
import type { ScriptLine, ScriptParse } from './parse.ts';
import { nextCharacterColors } from '../speech/palette.ts';

/** O que fazer com um nome que não é personagem. */
export type NameChoice =
  | { readonly kind: 'character'; readonly id: CharacterId }
  | { readonly kind: 'create' }
  | { readonly kind: 'narration' };

/** Travessão sem nome (`— fala`): do último falante ou narração. */
export type DashChoice = 'previous' | 'narration';

export interface UnknownName {
  /** Chave (`nameKey`): as grafias diferentes do mesmo nome são UM nome. */
  readonly key: string;
  /** A grafia mais usada. */
  readonly name: string;
  /** Falas com ele. */
  readonly count: number;
  /** A 1ª fala (para a pessoa decidir). */
  readonly sample: string;
}

/** Personagem a criar no MESMO comando do colar. */
export interface NewCharacter {
  readonly id: CharacterId;
  readonly name: string;
  readonly color?: string;
}

/** Uma fala a gravar. */
export interface PastedLine {
  /** Personagem (`null` = narração). */
  readonly speaker: CharacterId | null;
  /** Nome mostrado no lugar do do personagem ("???"). */
  readonly name?: string;
  readonly expression?: string;
  readonly runs: readonly LineRun[];
}

export interface PastePlan {
  readonly lines: readonly PastedLine[];
  readonly create: readonly NewCharacter[];
  /** Falas por falante (`''` = narração) — a conferência "100 % dos falantes certos". */
  readonly bySpeaker: Readonly<Record<string, number>>;
}

/** Personagem com este nome (sem acento/caixa), ou `null`. */
export function characterNamed(characters: readonly Character[], name: string): Character | null {
  const k = nameKey(name);
  return characters.find((c) => nameKey(c.name) === k) ?? null;
}

/** Os nomes escritos que não são personagens nem "???", com quantas falas cada. */
export function unknownNames(parse: ScriptParse, characters: readonly Character[]): UnknownName[] {
  const byKey = new Map<string, { spellings: Map<string, number>; count: number; sample: string }>();
  for (const l of parse.lines) {
    if (l.name === null || isHiddenName(l.name) || characterNamed(characters, l.name)) continue;
    const key = nameKey(l.name);
    let e = byKey.get(key);
    if (!e) byKey.set(key, (e = { spellings: new Map(), count: 0, sample: l.text }));
    e.count++;
    e.spellings.set(l.name, (e.spellings.get(l.name) ?? 0) + 1);
  }
  return [...byKey].map(([key, e]) => ({
    key,
    name: [...e.spellings].sort((a, b) => b[1] - a[1])[0]?.[0] ?? key,
    count: e.count,
    sample: e.sample,
  }));
}

/** O padrão da janela: nome escrito por quem fala (WhatsApp, roteiro) = criar; o resto também — a pessoa muda. */
export function defaultChoice(): NameChoice {
  return { kind: 'create' };
}

/** IDs livres para os personagens novos (o slug do nome, como o `addCharacter`). */
function newCharacterIds(characters: readonly Character[], names: readonly string[]): string[] {
  const taken = new Set(characters.map((c) => c.id));
  return names.map((n) => {
    const base = slugify(n) || 'personagem';
    let id = base;
    for (let k = 2; taken.has(id); k++) id = `${base}-${k}`;
    taken.add(id);
    return id;
  });
}

export interface PlanOptions {
  readonly dash?: DashChoice;
  /** Cores dos personagens novos (em ordem; a paleta da janela Personagens). */
  readonly palette?: readonly string[];
  /** Falante de antes do colar (o travessão logo no começo continua dele). */
  readonly previous?: CharacterId | null;
}

/**
 * As falas do colar: nome conhecido → o personagem; "???" → narração com o nome escondido; desconhecido → a
 * escolha (`choices` pela chave; sem escolha = criar); "não é nome" → narração com a linha INTEIRA ("Obs: …");
 * travessão → o último falante ou narração (`dash`).
 */
export function planPaste(
  parse: ScriptParse,
  characters: readonly Character[],
  choices: ReadonlyMap<string, NameChoice> = new Map(),
  opts: PlanOptions = {},
): PastePlan {
  const unknown = unknownNames(parse, characters);
  const toCreate = unknown.filter((u) => (choices.get(u.key) ?? defaultChoice()).kind === 'create');
  const ids = newCharacterIds(
    characters,
    toCreate.map((u) => u.name),
  );
  const created = new Map<string, NewCharacter>();
  // W19 (autor-10): as cores que nenhum personagem usa (a paleta, depois geradas) — antes `paleta[n % 8]` repetia
  const colors = opts.palette?.length
    ? nextCharacterColors(
        characters.map((c) => c.color),
        toCreate.length,
        opts.palette,
      )
    : [];
  toCreate.forEach((u, i) => {
    const color = colors[i];
    created.set(u.key, { id: ids[i] as string, name: u.name, ...(color ? { color } : {}) });
  });
  const lines: PastedLine[] = [];
  const bySpeaker: Record<string, number> = {};
  let last: CharacterId | null = opts.previous ?? null;
  const push = (l: PastedLine): void => {
    lines.push(l);
    const k = l.speaker ?? '';
    bySpeaker[k] = (bySpeaker[k] ?? 0) + 1;
  };
  for (const l of parse.lines) push(planLine(l));
  return { lines, create: [...created.values()], bySpeaker };

  function planLine(l: ScriptLine): PastedLine {
    const expr = l.expression ? { expression: l.expression } : {};
    if (l.name === null) {
      if (l.format === 'dash' && (opts.dash ?? 'previous') === 'previous' && last) {
        return { speaker: last, runs: l.runs, ...expr };
      }
      return { speaker: null, runs: l.runs };
    }
    if (isHiddenName(l.name)) return { speaker: null, name: l.name.trim(), runs: l.runs, ...expr };
    const known = characterNamed(characters, l.name);
    if (known) {
      last = known.id;
      return { speaker: known.id, runs: l.runs, ...expr };
    }
    const key = nameKey(l.name);
    const choice = choices.get(key) ?? defaultChoice();
    if (choice.kind === 'character') {
      last = choice.id;
      return { speaker: choice.id, runs: l.runs, ...expr };
    }
    if (choice.kind === 'create') {
      const c = created.get(key) as NewCharacter;
      last = c.id;
      return { speaker: c.id, runs: l.runs, ...expr };
    }
    // não é nome: a linha inteira vira narração (o "Obs:" fica no texto)
    return { speaker: null, runs: l.whole };
  }
}
