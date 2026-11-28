/**
 * Publicar com LINK QUEBRADO avisa e não bloqueia (PLANO_F4 E13; docs/EDITOR.md §8.3) — PURO.
 *
 * O `vnbobo build` recusa projeto com referência pendurada (integridade estrita + `flow.deadLink`
 * como erro), mas no editor um link que perdeu o destino é AVISO: o Salvar grava, o Verificar mostra.
 * No jogo, a ação que aponta para um slide ou objeto que não existe FALHA e é ignorada (o runtime
 * registra e segue — `runtime/src/core/actions.ts`). Esta função tira essas ações de uma CÓPIA dos
 * arquivos para a versão PUBLICADA — o jogo publicado se comporta igual ao que o jogador veria — e
 * lista o que tirou (o Publicar mostra). O projeto do autor não muda.
 *
 * O que é "pendurado" é exatamente o que a integridade marca com `danglingSeverity`
 * (`format/src/validate/integrity.ts`): `goto`/`call`/`gameOver {slide}` para slide inexistente,
 * `randomGoto` (só os destinos que faltam; sem nenhum, a ação sai), `show`/`hide` (só os alvos que
 * faltam), `setText`/`setImage`/`setPos`/`media` com objeto inexistente, `checkpoint` de
 * módulo/desafio inexistente (sai o `checkpoint`: sem ele o módulo começa — com ele a ação inteira
 * falharia), e no `project.json` os redirecionamentos para o que não existe e a capa
 * (`cover.slide`). Pedido ao T11 (CONTRACT do editor, seção E13): `BuildOptions` com referências
 * penduradas como aviso — aí isto vira só a lista para o aviso.
 */

/** O que foi tirado da versão publicada. */
export interface NeutralizedRef {
  readonly slide?: string;
  readonly object?: string;
  /** F6: a referência é de um CAPÍTULO (Regras do Capítulo, HUD) — sem `slide`. */
  readonly chapter?: string;
  /** Ação ou campo (`goto`, `show`, `module.checkpoint`, `redirects.slides`…). */
  readonly what: string;
  /** O ID que não existe. */
  readonly target: string;
}

export interface SectionInput {
  /** Caminho relativo do arquivo da seção (`chapters/ep1/x.json`). */
  readonly file: string;
  readonly data: unknown;
}

export interface SanitizeResult {
  /** `project.json` reescrito (só quando mudou). */
  readonly project: unknown | null;
  /** Arquivos de seção reescritos (só os que mudaram). */
  readonly sections: ReadonlyMap<string, unknown>;
  readonly items: readonly NeutralizedRef[];
}

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown): x is string => typeof x === 'string';

/** IDs de slide e de objeto (inclusive filhos de grupo) que existem nos arquivos. */
function collectIds(sections: readonly SectionInput[]): { slides: Set<string>; objects: Set<string> } {
  const slides = new Set<string>();
  const objects = new Set<string>();
  const walkObjects = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const o of list) {
      if (!isObj(o)) continue;
      if (str(o['id'])) objects.add(o['id']);
      walkObjects(o['children']);
    }
  };
  for (const s of sections) {
    const list = isObj(s.data) ? s.data['slides'] : undefined;
    if (!Array.isArray(list)) continue;
    for (const slide of list) {
      if (!isObj(slide)) continue;
      if (str(slide['id'])) slides.add(slide['id']);
      walkObjects(slide['objects']);
    }
  }
  return { slides, objects };
}

interface Ctx {
  slides: Set<string>;
  objects: Set<string>;
  items: NeutralizedRef[];
  slide?: string | undefined;
  object?: string | undefined;
  /** F6: capítulo dono da referência de PROJETO (Regras do Capítulo, HUD). */
  chapter?: string | undefined;
  changed: boolean;
  /** Só procura (não muda nada): a seção sem nada pendurado não é copiada. */
  dry?: boolean;
}

const note = (ctx: Ctx, what: string, target: string): void => {
  ctx.items.push({
    ...(ctx.slide ? { slide: ctx.slide } : {}),
    ...(ctx.object ? { object: ctx.object } : {}),
    ...(ctx.chapter ? { chapter: ctx.chapter } : {}),
    what,
    target,
  });
  ctx.changed = true;
};

/** Ação de ID de objeto que não existe? (referência por identidade — `{ identity }` — fica.) */
const missingObject = (ctx: Ctx, ref: unknown): boolean => str(ref) && !ctx.objects.has(ref);

/**
 * Trata UMA ação (mutando a cópia). `false` = a ação inteira sai da lista.
 */
function keepAction(a: Json, ctx: Ctx): boolean {
  const kind = a['do'];
  switch (kind) {
    case 'goto':
    case 'call':
      if (str(a['slide']) && !ctx.slides.has(a['slide'])) {
        note(ctx, kind, a['slide']);
        return false;
      }
      return true;
    case 'gameOver':
      if (str(a['slide']) && !ctx.slides.has(a['slide'])) {
        note(ctx, kind, a['slide']);
        return false;
      }
      return true;
    case 'randomGoto': {
      const list = Array.isArray(a['slides']) ? (a['slides'] as unknown[]) : [];
      const weights = Array.isArray(a['weights']) ? (a['weights'] as unknown[]) : null;
      const keep = list.map((s) => !str(s) || ctx.slides.has(s));
      if (keep.every(Boolean)) return true;
      list.forEach((s, i) => {
        if (!keep[i]) note(ctx, kind, String(s));
      });
      const slides = list.filter((_, i) => keep[i]);
      if (!slides.length) return false;
      if (ctx.dry) return true;
      a['slides'] = slides;
      if (weights && weights.length === list.length) a['weights'] = weights.filter((_, i) => keep[i]);
      return true;
    }
    case 'show':
    case 'hide': {
      const targets = Array.isArray(a['targets']) ? (a['targets'] as unknown[]) : [];
      const gone = targets.filter((t) => missingObject(ctx, t));
      if (!gone.length) return true;
      for (const t of gone) note(ctx, kind, String(t));
      const rest = targets.filter((t) => !missingObject(ctx, t));
      if (!rest.length) return false;
      if (!ctx.dry) a['targets'] = rest;
      return true;
    }
    case 'setText':
    case 'setImage':
    case 'setPos':
    case 'media':
      if (missingObject(ctx, a['target'])) {
        note(ctx, kind, String(a['target']));
        return false;
      }
      return true;
    case 'startModule':
    case 'challenge':
      if (str(a['checkpoint']) && !ctx.slides.has(a['checkpoint'])) {
        note(ctx, `${kind}.checkpoint`, a['checkpoint']);
        if (!ctx.dry) delete a['checkpoint'];
      }
      return true;
    default:
      return true;
  }
}

/** Percorre um valor qualquer do slide: listas de ações perdem as que apontam para o nada. */
function walk(value: unknown, ctx: Ctx): void {
  if (Array.isArray(value)) {
    let removed = false;
    const kept: unknown[] = [];
    for (const item of value) {
      if (isObj(item) && str(item['do'])) {
        if (!keepAction(item, ctx)) {
          removed = true;
          continue;
        }
      }
      walk(item, ctx);
      kept.push(item);
    }
    if (removed && !ctx.dry) value.splice(0, value.length, ...kept);
    return;
  }
  if (!isObj(value)) return;
  // dentro de um objeto de cena, o achado diz qual objeto
  const isSceneObject = str(value['id']) && str(value['kind']) && value['id'].includes('/');
  const prev = ctx.object;
  if (isSceneObject) ctx.object = value['id'] as string;
  for (const v of Object.values(value)) walk(v, ctx);
  ctx.object = prev;
}

function sanitizeSlide(slide: Json, ctx: Ctx): void {
  ctx.slide = str(slide['id']) ? slide['id'] : undefined;
  ctx.object = undefined;
  for (const key of ['module', 'challenge'] as const) {
    const holder = slide[key];
    if (isObj(holder) && str(holder['checkpoint']) && !ctx.slides.has(holder['checkpoint'])) {
      note(ctx, `${key}.checkpoint`, holder['checkpoint']);
      if (!ctx.dry) delete holder['checkpoint'];
    }
  }
  walk(slide, ctx);
  ctx.slide = undefined;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** Tira as referências penduradas de cópias do projeto e das seções (o original não muda). */
export function neutralizeDanglingRefs(project: unknown, sections: readonly SectionInput[]): SanitizeResult {
  const { slides, objects } = collectIds(sections);
  const items: NeutralizedRef[] = [];
  const out = new Map<string, unknown>();
  for (const s of sections) {
    if (!isObj(s.data) || !Array.isArray(s.data['slides'])) continue;
    // 1ª passada só procurando (sem copiar): o comum é não haver nada pendurado
    const probe: Ctx = { slides, objects, items: [], changed: false, dry: true };
    for (const slide of s.data['slides'] as unknown[]) if (isObj(slide)) sanitizeSlide(slide, probe);
    if (!probe.changed) continue;
    const copy = clone(s.data) as Json;
    const ctx: Ctx = { slides, objects, items, changed: false };
    for (const slide of copy['slides'] as unknown[]) if (isObj(slide)) sanitizeSlide(slide, ctx);
    if (ctx.changed) out.set(s.file, copy);
  }
  let projectOut: unknown | null = null;
  if (isObj(project)) {
    const copy = clone(project) as Json;
    const ctx: Ctx = { slides, objects, items, changed: false };
    const redirects = copy['redirects'];
    if (isObj(redirects)) {
      for (const [key, known] of [
        ['slides', slides],
        ['objects', objects],
      ] as const) {
        const map = redirects[key];
        if (!isObj(map)) continue;
        for (const [from, to] of Object.entries(map)) {
          if (str(to) && !known.has(to)) {
            note(ctx, `redirects.${key}`, to);
            delete map[from];
          }
        }
      }
    }
    const cover = copy['cover'];
    if (isObj(cover) && str(cover['slide']) && !slides.has(cover['slide'])) {
      note(ctx, 'cover.slide', cover['slide']);
      delete cover['slide'];
    }
    // F6 (L01): as referências de CAPÍTULO (as que o `forEachProjectReference` do formato visita além do início e
    // da Pausa): as ações das Regras do Capítulo (`watches[].actions`) perdem as que apontam para o nada, como as
    // dos slides; um HUD (`hud.slide`) que não existe sai (o jogo publicado fica sem HUD, como o jogador veria)
    for (const ch of Array.isArray(copy['chapters']) ? (copy['chapters'] as unknown[]) : []) {
      if (!isObj(ch)) continue;
      ctx.chapter = str(ch['id']) ? ch['id'] : undefined;
      if (Array.isArray(ch['watches'])) walk(ch['watches'], ctx);
      const hud = ch['hud'];
      if (isObj(hud) && str(hud['slide']) && !slides.has(hud['slide'])) {
        note(ctx, 'chapter.hud', hud['slide']);
        delete ch['hud'];
      }
      ctx.chapter = undefined;
    }
    if (ctx.changed) projectOut = copy;
  }
  return { project: projectOut, sections: out, items };
}

const WHAT: Readonly<Record<string, string>> = {
  goto: '"Ir para"',
  call: '"Chamar"',
  gameOver: '"Fim de jogo"',
  randomGoto: '"Ir para slide aleatório"',
  show: '"Mostrar"',
  hide: '"Ocultar"',
  setText: '"Trocar texto"',
  setImage: '"Trocar imagem"',
  setPos: '"Mover"',
  media: '"Mídia"',
  'startModule.checkpoint': 'ponto de volta do minigame',
  'challenge.checkpoint': 'ponto de volta do desafio',
  'module.checkpoint': 'ponto de volta do minigame',
  'redirects.slides': 'redirecionamento de saves',
  'redirects.objects': 'redirecionamento de saves',
  'cover.slide': 'capa do jogo',
  'chapter.hud': 'HUD do capítulo',
};

/** O que saiu da versão publicada, em pt-BR (`"Ir para" → um slide que não existe (ep1.s9)`). */
export function describeNeutralized(n: NeutralizedRef): string {
  return describeWith(n, undefined);
}

/**
 * O mesmo, com o capítulo pelo TÍTULO que a pessoa vê em vez do ID (pendência da L01) — a janela do Publicar passa os
 * títulos do projeto aberto. Fábrica (não um 2º parâmetro): `lista.map(describeNeutralized)` continua valendo.
 */
export const neutralizedDescriber =
  (chapterTitle: (id: string) => string | undefined) =>
  (n: NeutralizedRef): string =>
    describeWith(n, chapterTitle);

function describeWith(n: NeutralizedRef, chapterTitle: ((id: string) => string | undefined) | undefined): string {
  const what = WHAT[n.what] ?? n.what;
  const kind = /\//.test(n.target) ? 'um objeto' : 'um slide';
  // F6: numa Regra do Capítulo (a ação não mora num slide)
  const title = n.chapter ? chapterTitle?.(n.chapter) : undefined;
  const name = title ? `"${title}"` : n.chapter;
  const where = n.chapter && !n.slide && n.what !== 'chapter.hud' ? ` (Regras do Capítulo ${name})` : '';
  return `${what}${where} → ${kind} que não existe (${n.target})`;
}
