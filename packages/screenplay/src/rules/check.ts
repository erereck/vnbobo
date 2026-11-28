/**
 * O avaliador das regras de continuidade (F8_DESENHO §3.11; `docs/ROTEIRO_REGRAS.md`) sobre `CompileResult.frames`:
 * UM QUADRO POR SLIDE, na ordem das cenas do `roteiro.json`, com o modo do trecho e o estado narrativo da máquina
 * (`regras.json > estado`) sobreposto pelo `@estado` declarado DENTRO da cena (vale dali em diante). Como o quadro é o
 * FINAL do passo, a ordem das diretivas dentro de um passo não muda o veredito. Puro e determinístico.
 *
 * Cada violação é relatada UMA vez por ENTRADA no estado violador: a imagem proibida que fica dez falas no palco dá uma
 * violação (no 1º quadro), e a que passa a violar no meio da cena (um `@estado` muda) dá a sua no quadro da mudança.
 */
import { evaluateAst, isTruthy, type ExprValue } from '@vnbobo/format';
import type { Frame, FrameImage, SceneReport } from '../compile.ts';
import { DEFAULT_LAYERS } from '../constants.ts';
import { catalogAccess, type CatalogAccess, type CatalogImage } from '../data.ts';
import type { ScreenplayCast, ScreenplayCatalog, SourceLocation } from '../types.ts';
import { aliasMatcher, foldText, type AliasMatcher } from './match.ts';
import { normalizeRules, type NormalizedRules, type RuleCondition, type RuleId, type RuleSeverity } from './schema.ts';

export interface ContinuityViolation {
  readonly severity: RuleSeverity;
  readonly scene: string;
  readonly at: SourceLocation;
  /** `janela`, `estado`, `proibicao`, `inserto`, `espelho`, `termo`, `momento`, `sequencia`, `mesma_pessoa`, `rosto_coberto`, `figurino`, `regras.dados`. */
  readonly rule: RuleId;
  readonly reason: string;
  /** Slide do quadro (ausente nas violações do próprio `regras.json`). */
  readonly slide?: string;
  /** Aliases envolvidos. */
  readonly images?: readonly string[];
  /** Posição da regra no `regras.json` (ex. `proibicoes[2]`). */
  readonly path?: string;
}

/** Entradas opcionais que o comando tem e o quadro não traz. */
export interface ContinuityOptions {
  /** Resumo por cena (`CompileResult.scenes`): as marcas `@meta troca=…` da linha do figurino. */
  readonly scenes?: readonly SceneReport[];
  /** Todas as cenas na ordem do `roteiro.json` (com escopo parcial, os quadros só têm parte delas). */
  readonly sceneOrder?: readonly string[];
  /** Ordem das camadas do palco, de baixo para cima (padrão: as do ROTEIRO §9.4). */
  readonly layers?: readonly string[];
  /** Nome do arquivo das regras nas mensagens (padrão `regras.json`). */
  readonly rulesFile?: string;
}

/** Um trecho da linha do figurino: as etiquetas de figurino de um personagem numa cena. */
export interface CostumeStretch {
  readonly scene: string;
  readonly values: readonly string[];
  readonly at: SourceLocation;
}

export interface CostumeChange {
  readonly character: string;
  readonly from: string;
  readonly to: string;
  readonly before: string;
  readonly after: string;
  readonly marked: boolean;
  readonly at: SourceLocation;
}

/** Linha do figurino por personagem (relatório) e as trocas entre cenas vizinhas da linha dele. */
export interface CostumeLine {
  readonly tag: string;
  readonly characters: Readonly<Record<string, readonly CostumeStretch[]>>;
  readonly changes: readonly CostumeChange[];
}

export interface ContinuityReport {
  readonly violations: readonly ContinuityViolation[];
  readonly costume: CostumeLine;
}

const FACE_BAND = 0.25;
const EXEMPT_KINDS = new Set(['background', 'fullscreen', 'character', 'text', 'button']);

interface Seen {
  readonly alias: string;
  readonly identity: string;
  readonly image?: FrameImage;
}

/** Avalia as regras: as violações, na ordem dos quadros (as do próprio `regras.json` primeiro). */
export function checkContinuity(
  frames: readonly Frame[],
  rules: unknown,
  catalog: ScreenplayCatalog,
  cast: ScreenplayCast,
  options: ContinuityOptions = {},
): ContinuityViolation[] {
  return [...evaluateContinuity(frames, rules, catalog, cast, options).violations];
}

/** As violações e a linha do figurino (o relatório). */
export function evaluateContinuity(
  frames: readonly Frame[],
  rawRules: unknown,
  catalogData: ScreenplayCatalog,
  cast: ScreenplayCast,
  options: ContinuityOptions = {},
): ContinuityReport {
  const rulesFile = options.rulesFile ?? 'regras.json';
  const rulesAt: SourceLocation = { file: rulesFile, line: 1, column: 1 };
  const out: ContinuityViolation[] = [];
  const { rules, problems } = normalizeRules(rawRules ?? {});
  const dataProblem = (path: string, message: string, severity: RuleSeverity = 'erro'): void => {
    out.push({ severity, scene: '', at: rulesAt, rule: 'regras.dados', reason: `${path}: ${message}`, path });
  };
  for (const p of problems) dataProblem(p.path, p.message, p.severity);

  const catalog = memoCatalog(catalogAccess(catalogData));
  // --- ordem das cenas ------------------------------------------------------------------------------------------
  const order = new Map<string, number>();
  for (const s of options.sceneOrder ?? []) if (!order.has(s)) order.set(s, order.size);
  for (const f of frames) if (!order.has(f.scene)) order.set(f.scene, order.size);
  for (const c of rules.scenesCited)
    if (!order.has(c.scene)) dataProblem(c.path, `cena "${c.scene}" não existe no roteiro (regra ignorada)`, 'aviso');
  const idx = (scene: string | null): number | undefined => (scene === null ? undefined : order.get(scene));

  // --- máquina de estados ---------------------------------------------------------------------------------------
  const machines = rules.machines.map((m) => ({
    ...m,
    steps: m.transitions
      .map((t) => ({ at: order.get(t.scene), scene: t.scene, to: t.to }))
      .filter((t): t is { at: number; scene: string; to: string } => t.at !== undefined)
      .sort((a, b) => a.at - b.at),
  }));
  const machineCache = new Map<string, { start: Record<string, string>; allowed: Record<string, Set<string>> }>();
  const machineAt = (scene: string): { start: Record<string, string>; allowed: Record<string, Set<string>> } => {
    const hit = machineCache.get(scene);
    if (hit) return hit;
    const i = order.get(scene) ?? -1;
    const start: Record<string, string> = {};
    const allowed: Record<string, Set<string>> = {};
    for (const m of machines) {
      let v = m.initial;
      for (const s of m.steps) if (s.at < i) v = s.to;
      start[m.name] = v;
      allowed[m.name] = new Set([v, ...m.steps.filter((s) => s.at === i).map((s) => s.to)]);
    }
    const r = { start, allowed };
    machineCache.set(scene, r);
    return r;
  };

  // --- condições ------------------------------------------------------------------------------------------------
  const knownIds = new Set(['modo', 'cena', 'capitulo', 'falante', ...machines.map((m) => m.name)]);
  for (const f of frames) for (const k of Object.keys(f.state)) knownIds.add(k);
  const condPath = new Map<RuleCondition, string>();
  const register = (c: RuleCondition | null, path: string): void => {
    if (!c) return;
    condPath.set(c, path);
    for (const id of c.identifiers)
      if (!knownIds.has(id))
        dataProblem(path, `"${id}" não é um estado conhecido (nem modo/cena/capitulo/falante): vale null`, 'aviso');
  };
  rules.windows.forEach((w) => register(w.when, `janelas[${w.index}].quando`));
  rules.prohibitions.forEach((p) => register(p.when, `proibicoes[${p.index}].quando`));
  rules.terms.forEach((t) => register(t.when, `termos[${t.index}].quando`));
  const failed = new Set<RuleCondition>();
  let env: Readonly<Record<string, ExprValue>> = {};
  const ctx = { get: (name: string): ExprValue => (Object.hasOwn(env, name) ? (env[name] as ExprValue) : null) };
  const holds = (c: RuleCondition | null): boolean => {
    if (!c) return true;
    if (failed.has(c)) return false;
    try {
      return isTruthy(evaluateAst(c.ast, ctx));
    } catch (e) {
      failed.add(c);
      dataProblem(condPath.get(c) ?? '?', `a condição falhou: ${(e as Error).message} (regra desligada)`);
      return false;
    }
  };
  const inWindow = (scene: string, from: string | null, to: string | null): boolean => {
    const i = order.get(scene) ?? -1;
    const a = idx(from);
    const b = idx(to);
    return (from === null || a === undefined || i >= a) && (to === null || b === undefined || i <= b);
  };

  // --- elenco: quem é cada imagem ---------------------------------------------------------------------------------
  const personOfAlias = new Map<string, string>();
  for (const [code, c] of Object.entries(cast.personagens ?? {}))
    for (const alias of Object.values(c.sprites ?? {})) if (!personOfAlias.has(alias)) personOfAlias.set(alias, code);
  const families: { model: AliasMatcher; members: Set<string>; name: string }[] = [];
  for (const [name, f] of Object.entries(cast.familias ?? {}))
    if (f.modelo && f.individuos?.length)
      families.push({ name, model: aliasMatcher([f.modelo]), members: new Set(f.individuos) });

  // --- camadas -------------------------------------------------------------------------------------------------
  const layers = options.layers ?? DEFAULT_LAYERS;
  const rankOf = (name: string): number => layers.indexOf(name);
  const fallbackRank = (kind: string | undefined): number =>
    kind === 'fx' ? rankOf(layers.includes('efeitos') ? 'efeitos' : '') : rankOf('insertos');
  const layerRank = (img: FrameImage): number => {
    const r = rankOf(img.layer);
    if (r >= 0) return r;
    return img.kind === 'character' ? rankOf('personagens') : fallbackRank(img.kind);
  };
  const topRank = ((): number => {
    const t = rankOf('tela');
    return t >= 0 ? t : Number.POSITIVE_INFINITY;
  })();

  // --- momento: o valor esperado por cena -------------------------------------------------------------------------
  const momentTagValues = new Set<string>();
  if (rules.moment)
    for (const a of catalog.aliases()) {
      const v = catalog.get(a)?.tags[rules.moment.tag];
      if (v !== undefined) momentTagValues.add(v);
    }
  const momentExpected = new Map<string, string>();
  const momentSeen = new Set<string>();

  // --- figurino ------------------------------------------------------------------------------------------------
  const costumeOn =
    rules.checks.figurino !== 'desligada' &&
    (rules.costumeExplicit || catalog.aliases().some((a) => catalog.get(a)?.tags[rules.costumeTag] !== undefined));
  const costume = new Map<string, CostumeStretch[]>();

  // --- sequências ----------------------------------------------------------------------------------------------
  const seqSeenGlobal = rules.sequences.map(() => new Set<number>());
  // escopo parcial (`sceneOrder` com cenas sem quadros): um quadro anterior da sequência pode ter aparecido numa cena
  // fora do escopo, então "aparece antes do anterior" só é acusado quando TODAS as cenas anteriores estão nos quadros
  const framedScenes = new Set(frames.map((f) => f.scene));
  const firstUnframed = ((): number => {
    let first = Number.POSITIVE_INFINITY;
    for (const [s, i] of order) if (!framedScenes.has(s) && i < first) first = i;
    return first;
  })();
  const priorOutOfScope = (scene: string): boolean => (order.get(scene) ?? -1) > firstUnframed;

  // --- termos: texto dobrado em cache -----------------------------------------------------------------------------
  const foldCache = new Map<string, string>();
  const foldCached = (text: string): string => {
    let v = foldCache.get(text);
    if (v === undefined) {
      v = foldText(text);
      foldCache.set(text, v);
    }
    return v;
  };

  const emit = (
    f: Frame,
    rule: RuleId,
    severity: RuleSeverity,
    reason: string,
    images: readonly string[],
    path?: string,
  ): void => {
    out.push({
      severity,
      scene: f.scene,
      at: f.at,
      rule,
      reason,
      slide: f.slide,
      ...(images.length ? { images } : {}),
      ...(path ? { path } : {}),
    });
  };

  let scene = '';
  let active = new Set<string>();
  let onceInScene = new Set<string>();
  let seqInScene = rules.sequences.map(() => -1);
  let prevAliases = new Set<string>();
  const sceneCostume = new Map<string, string[]>();
  const sceneCostumeAt = new Map<string, SourceLocation>();
  const flushCostume = (): void => {
    for (const [code, values] of sceneCostume) {
      const list = costume.get(code) ?? [];
      list.push({ scene, values, at: sceneCostumeAt.get(code) as SourceLocation });
      costume.set(code, list);
    }
    sceneCostume.clear();
    sceneCostumeAt.clear();
  };

  // o corpo do quadro numa função própria: o V8 a otimiza como chamada comum (não por OSR de um laço gigante), e
  // uma desotimização dela não deixa o laço inteiro no interpretador (medido: 10× mais lento em parte das execuções)
  const step = (f: Frame): void => {
    if (f.scene !== scene) {
      if (scene) flushCostume();
      scene = f.scene;
      active = new Set();
      onceInScene = new Set();
      seqInScene = rules.sequences.map(() => -1);
      prevAliases = new Set();
    }
    const now = new Set<string>();
    /** Relata só na entrada no estado violador (a chave não estava ativa no quadro anterior da cena). */
    const fire = (key: string, then: () => void): void => {
      if (key.includes(':placa:')) {
        // o retrato da placa vai e volta a cada troca de falante: uma violação por cena
        if (!onceInScene.has(key)) then();
        onceInScene.add(key);
        return;
      }
      now.add(key);
      if (!active.has(key)) then();
    };
    const machine = machineAt(f.scene);
    const state: Record<string, string> = { ...machine.start, ...f.state };
    env = {
      ...state,
      modo: f.mode,
      cena: f.scene,
      capitulo: f.chapter ?? null,
      falante: f.speaker ?? null,
    };
    const presente = f.mode === 'presente';
    const seen: Seen[] = f.images.map((image) => ({ alias: image.alias, identity: image.identity, image }));
    if (f.portrait) seen.push({ alias: f.portrait, identity: 'placa' });

    // estado declarado × máquina (só no presente: a memória mostra o passado)
    if (presente)
      for (const m of machines) {
        const v = f.state[m.name];
        if (v !== undefined && !machine.allowed[m.name]?.has(v))
          fire(`estado:${m.name}:${v}`, () =>
            emit(
              f,
              'estado',
              m.severity,
              `@estado ${m.name}=${v} contradiz a máquina (nesta cena: ${[...(machine.allowed[m.name] ?? [])].join(' ou ')})`,
              [],
              `estado.${m.name}`,
            ),
          );
      }

    // janelas
    for (const w of rules.windows) {
      if (inWindow(f.scene, w.from, w.to)) continue;
      for (const s of seen)
        if (w.images.test(s.alias) && holds(w.when))
          fire(`janela:${w.index}:${s.identity}:${s.alias}`, () =>
            emit(
              f,
              'janela',
              w.severity,
              `"${s.alias}"${s.identity === 'placa' ? ' (retrato da placa)' : ''} fora da janela (${w.from ?? 'início'} → ${w.to ?? 'fim'}): ${w.reason}`,
              [s.alias],
              `janelas[${w.index}]`,
            ),
          );
    }

    // proibições (inclusive o retrato da placa)
    for (const p of rules.prohibitions) {
      const hit = seen.filter((s) => p.images.test(s.alias));
      if (!hit.length || !holds(p.when)) continue;
      for (const s of hit)
        fire(`proibicao:${p.index}:${s.identity}:${s.alias}`, () =>
          emit(
            f,
            'proibicao',
            p.severity,
            `"${s.alias}"${s.identity === 'placa' ? ' (retrato da placa)' : ''} proibida quando ${p.when.source}: ${p.reason}`,
            [s.alias],
            `proibicoes[${p.index}]`,
          ),
        );
    }

    // espelho
    if (rules.noMirror)
      for (const im of f.images)
        if (im.flipH && rules.noMirror.test(im.alias))
          fire(`espelho:${im.identity}`, () =>
            emit(
              f,
              'espelho',
              rules.noMirrorSeverity,
              `"${im.alias}" está em sem_espelhar e foi pedida com espelhar`,
              [im.alias],
              'sem_espelhar',
            ),
          );

    const characters = f.images.filter((im) => im.kind === 'character');

    // insertos sobre a imagem que já mostra o objeto
    for (const ins of rules.inserts)
      for (const x of f.images) {
        if (x.kind !== 'image' && x.kind !== 'fx') continue;
        const v = catalog.get(x.alias)?.tags[ins.tag];
        if (v === undefined) continue;
        const targets = x.owner
          ? characters.filter((c) => c.character === x.owner)
          : characters.filter((c) => overlaps(x.art ?? x.box, c.art ?? c.box));
        for (const c of targets)
          if (catalog.get(c.alias)?.tags[ins.tag] === v)
            fire(`inserto:${ins.index}:${x.identity}>${c.identity}`, () =>
              emit(
                f,
                'inserto',
                ins.severity,
                `inserto "${x.alias}" (${ins.tag}: ${v}) sobre "${c.alias}", que já mostra o mesmo: ${ins.reason}`,
                [x.alias, c.alias],
                `insertos[${ins.index}]`,
              ),
            );
      }

    // termos do texto
    // cada texto é dobrado UMA vez (cache por texto: o mesmo texto fica em vários quadros) e todos os termos o testam
    const folded = rules.terms.length ? f.text.map(foldCached) : [];
    for (const t of rules.terms) {
      if (!folded.some((tx) => t.test(tx))) continue;
      // proibido quando TODAS as condições dadas dizem que sim: fora da janela (se houver) e "quando" (se houver)
      const hasWindow = t.from !== null || t.to !== null;
      if ((!hasWindow || !inWindow(f.scene, t.from, t.to)) && (!t.when || holds(t.when)))
        emit(
          f,
          'termo',
          t.severity,
          `termo "${t.term}" no texto ${t.when ? `quando ${t.when.source}` : 'fora da janela'}: ${t.reason}`,
          [],
          `termos[${t.index}]`,
        );
    }

    // momento × luz
    const mom = rules.moment;
    const m = mom?.scenes[f.scene];
    if (mom && m !== undefined) {
      for (const s of seen) {
        const v = catalog.get(s.alias)?.tags[mom.tag];
        if (v === undefined) continue;
        let expected = mom.light[m] ?? (momentTagValues.has(m) ? m : momentExpected.get(m));
        if (expected === undefined) {
          momentExpected.set(m, v);
          expected = v;
        }
        const key = `${f.scene}:${s.alias}`;
        if (v !== expected && !momentSeen.has(key)) {
          momentSeen.add(key);
          emit(
            f,
            'momento',
            mom.severity,
            `"${s.alias}" tem ${mom.tag}=${v}, mas a cena é do momento "${m}" (${mom.tag}=${expected}): ${mom.reason}`,
            [s.alias],
            'momento',
          );
        }
      }
    }

    // sequências (no presente; a memória pode rever um quadro)
    const aliasesNow = new Set(f.images.map((im) => im.alias));
    if (presente)
      rules.sequences.forEach((sq, k) => {
        const global = seqSeenGlobal[k] as Set<number>;
        for (const a of aliasesNow) {
          const i = sq.images.index(a);
          if (i < 0 || prevAliases.has(a)) continue;
          if (i > 0 && !global.has(i - 1) && !priorOutOfScope(f.scene))
            emit(
              f,
              'sequencia',
              sq.severity,
              `"${a}" aparece antes de "${sq.images.patterns[i - 1]?.source}": ${sq.reason}`,
              [a],
              `sequencias[${sq.index}]`,
            );
          else if ((seqInScene[k] as number) > i)
            emit(
              f,
              'sequencia',
              sq.severity,
              `"${a}" volta depois de "${sq.images.patterns[seqInScene[k] as number]?.source}" na mesma cena: ${sq.reason}`,
              [a],
              `sequencias[${sq.index}]`,
            );
          global.add(i);
          seqInScene[k] = Math.max(seqInScene[k] as number, i);
        }
      });
    prevAliases = aliasesNow;

    // a mesma pessoa duas vezes (retrato/personagem + outra imagem dela, ou o modelo de grupo + um indivíduo)
    if (rules.checks.mesma_pessoa !== 'desligada') {
      const sev = rules.checks.mesma_pessoa;
      const byPerson = new Map<string, FrameImage[]>();
      for (const im of f.images) {
        const who = im.character ?? personOfAlias.get(im.alias);
        if (!who) continue;
        const l = byPerson.get(who) ?? [];
        l.push(im);
        byPerson.set(who, l);
      }
      for (const [who, list] of byPerson)
        if (new Set(list.map((x) => x.identity)).size > 1)
          fire(`pessoa:${who}`, () =>
            emit(
              f,
              'mesma_pessoa',
              sev,
              `${who} aparece duas vezes no palco (${list.map((x) => `"${x.alias}"`).join(', ')})`,
              list.map((x) => x.alias),
            ),
          );
      for (const fam of families) {
        const model = f.images.find((im) => fam.model.test(im.alias));
        if (!model) continue;
        for (const c of characters)
          if (c.character && fam.members.has(c.character))
            fire(`familia:${fam.name}:${c.character}`, () =>
              emit(
                f,
                'mesma_pessoa',
                sev,
                `${c.character} está no palco e também no modelo de grupo "${model.alias}" (família ${fam.name})`,
                [c.alias, model.alias],
              ),
            );
      }
    }

    // efeito/objeto acima dos personagens cobrindo a linha dos olhos CALIBRADA
    if (rules.checks.rosto_coberto !== 'desligada')
      for (const c of characters) {
        if (c.eyes === undefined || !c.art || !catalog.get(c.alias)?.eyesCalibrated) continue;
        const cr = layerRank(c);
        const band = { x: c.art.x + c.art.w * (0.5 - FACE_BAND), w: c.art.w * FACE_BAND * 2 };
        for (const x of f.images) {
          if (EXEMPT_KINDS.has(x.kind ?? '')) continue;
          const xr = layerRank(x);
          if (xr <= cr || xr >= topRank) continue;
          const r = x.art ?? x.box;
          if (!r || c.eyes < r.y || c.eyes > r.y + r.h) continue;
          if (r.x + r.w <= band.x || r.x >= band.x + band.w) continue;
          fire(`rosto:${x.identity}>${c.identity}`, () =>
            emit(
              f,
              'rosto_coberto',
              rules.checks.rosto_coberto as RuleSeverity,
              `"${x.alias}" (camada ${x.layer}) cobre a linha dos olhos de ${c.character ?? c.alias}`,
              [x.alias, c.alias],
            ),
          );
        }
      }

    // linha do figurino (só o presente)
    if (costumeOn && presente)
      for (const c of characters) {
        if (!c.character) continue;
        const v = catalog.get(c.alias)?.tags[rules.costumeTag];
        if (v === undefined) continue;
        const l = sceneCostume.get(c.character) ?? [];
        if (!l.includes(v)) l.push(v);
        sceneCostume.set(c.character, l);
        if (!sceneCostumeAt.has(c.character)) sceneCostumeAt.set(c.character, f.at);
      }

    active = now;
  };
  for (const f of frames) step(f);
  if (scene) flushCostume();

  // --- trocas de figurino entre cenas vizinhas da linha de cada personagem ----------------------------------------
  const marks = sceneMarks(options.scenes ?? [], rules);
  const changes: CostumeChange[] = [];
  const characters: Record<string, readonly CostumeStretch[]> = {};
  for (const code of [...costume.keys()].sort()) {
    const line = costume.get(code) as CostumeStretch[];
    characters[code] = line;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1] as CostumeStretch;
      const b = line[i] as CostumeStretch;
      const before = a.values[a.values.length - 1] as string;
      const after = b.values[0] as string;
      if (before === after) continue;
      const mk = marks.get(b.scene);
      const marked = mk === true || (mk !== undefined && mk.has(code));
      changes.push({ character: code, from: a.scene, to: b.scene, before, after, marked, at: b.at });
    }
  }
  if (rules.checks.figurino !== 'desligada')
    for (const ch of changes)
      if (!ch.marked)
        out.push({
          severity: rules.checks.figurino,
          scene: ch.to,
          at: ch.at,
          rule: 'figurino',
          reason: `${ch.character} troca de ${rules.costumeTag} (${ch.before} → ${ch.after}) entre "${ch.from}" e "${ch.to}" sem marca (@meta troca=${ch.character})`,
        });

  return { violations: out, costume: { tag: rules.costumeTag, characters, changes } };
}

/** O catálogo com cache também das ausências (cada alias é consultado em milhares de quadros, por várias regras). */
function memoCatalog(c: CatalogAccess): CatalogAccess {
  const memo = new Map<string, CatalogImage | undefined>();
  return {
    has: (a) => c.has(a),
    aliases: () => c.aliases(),
    get: (a) => {
      if (memo.has(a)) return memo.get(a);
      const v = c.get(a);
      memo.set(a, v);
      return v;
    },
  };
}

function overlaps(
  a: { x: number; y: number; w: number; h: number } | undefined,
  b: { x: number; y: number; w: number; h: number } | undefined,
): boolean {
  if (!a || !b) return false;
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** As marcas de troca de figurino por cena: `@meta troca=…` (cabeçalho ou meio) e `regras.json > figurino.trocas`. */
function sceneMarks(scenes: readonly SceneReport[], rules: NormalizedRules): Map<string, Set<string> | true> {
  const out = new Map<string, Set<string> | true>();
  const add = (scene: string, v: readonly string[] | true): void => {
    const cur = out.get(scene);
    if (cur === true) return;
    if (v === true) {
      out.set(scene, true);
      return;
    }
    const s = cur ?? new Set<string>();
    for (const c of v) s.add(c);
    out.set(scene, s);
  };
  for (const s of scenes)
    for (const [k, v] of Object.entries(s.meta))
      if (k === 'troca' || k.startsWith('troca@')) {
        const codes = v.split(/[\s,;]+/).filter((c) => /^[A-Z][A-Z0-9_]*$/.test(c));
        add(s.id, codes.length ? codes : true);
      }
  for (const [s, v] of Object.entries(rules.costumeMarks)) add(s, v);
  return out;
}

/** A linha do figurino em texto (para o relatório): uma linha por personagem e as trocas sem marca. */
export function formatCostumeLine(line: CostumeLine): string {
  const rows: string[] = [];
  for (const [code, stretches] of Object.entries(line.characters))
    rows.push(`${code}: ${stretches.map((s) => `${s.scene}[${s.values.join('|')}]`).join(' → ')}`);
  for (const c of line.changes)
    rows.push(
      `${c.marked ? 'troca marcada' : 'TROCA SEM MARCA'}: ${c.character} ${c.before} → ${c.after} (${c.from} → ${c.to}) ${c.at.file}:${c.at.line}:${c.at.column}`,
    );
  return rows.join('\n');
}
