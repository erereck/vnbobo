/**
 * V07 — COMPACTAÇÃO OPCIONAL DOS IMPORTADOS, a parte PURA de APLICAR (docs/PLANO_F5.md, V07): a proposta da
 * detecção (`detect.ts`, V07a) vira, seção a seção, um PLANO conferido contra o original — o que o comando
 * `compact.section` (`doc/commands/compact.ts`) grava numa entrada de desfazer.
 *
 * - **Sanidade ANTES de aplicar, automática, slide a slide** (`planSection`): a parte da seção
 *   (`sliceProposal`, sobre o projeto de AGORA) passa pelas TRÊS réguas da V07a — `verifyProposal` (palco
 *   resolvido = original e o Morph com os vizinhos do capítulo), `verifyProposalWorld` (um MUNDO SORTEADO:
 *   visibilidade, texto, pose e imagem efetivos = os do original) e `mergedWorldTargets` (nenhum objeto
 *   fundido alcançado pelo mundo). Slide com diferença = FICA DE FORA (como está no original) e entra no
 *   relatório com o motivo; uma base que fica de fora leva junto as falas que herdam dela (sem a base
 *   compactada elas não reproduzem o palco). A conferência roda de novo até fechar (tirar um slide muda o
 *   Morph do vizinho) — no limite de rodadas, a seção inteira fica de fora.
 * - **`text.role` nas caixas que SOBRAM** (`markSpeechRoles`): caixa de fala e etiqueta do nome que continuam
 *   objetos (a caixa como objeto, a base que fica como está, o slide deixado de fora) e que a importação (I01)
 *   não marcou — achadas pelo MESMO "semelhante" da Fala v0 (`speechPartsOf`) — ganham o papel, no slide que
 *   as define e na sobrescrita de texto de quem herda (`overrides[id].text` troca o corpo inteiro). As vagas
 *   do layout já saem com o papel do resolvedor. Só o papel muda (o palco é o mesmo).
 * - **Confirmação** (`renameProposal`): os nomes dos LAYOUTS e das VARIANTES de personagem ("Ana (2)") podem
 *   mudar antes de aplicar — nenhum dos dois aparece no palco (as falas de uma variante levam o texto da
 *   etiqueta em `line.name`). O nome do personagem principal é o texto da etiqueta: mudar mudaria o jogo.
 *
 * - **O documento inteiro** (`compactDocument`): o MESMO roteiro da janela sem o store (detecta uma vez; seção a
 *   seção, planeja no documento de então e aplica) — para quem precisa de um projeto compactado em teste (V08, V09)
 *   e para medir; `summarizePlans` dá o resumo (a janela e a barra de mensagens).
 *
 * PURO (`src/compact`, como a detecção): sem DOM, sem Node; pode ler os campos crus da F5.
 */
import {
  ENGINE_ACCEPT,
  forEachObject,
  validateProject,
  validateSectionFile,
  type CharacterId,
  type LayoutId,
  type ObjectId,
  type ObjectOverride,
  type Project,
  type SceneObject,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { freeze } from 'immer';
import { speechPartsOf } from '../doc/commands/speech.ts';
import { findSection, placeOf, sectionFileOf, type EditorDoc } from '../doc/model.ts';
import {
  applyProposal,
  canonicalBytes,
  detectCompaction,
  mergedWorldTargets,
  sliceProposal,
  verifyProposal,
  verifyProposalWorld,
  type CompactionProposal,
  type CompactSectionRef,
  type SlideCompaction,
  type StageDifference,
} from './detect.ts';

/** Semente PADRÃO do mundo sorteado da conferência (a mesma em toda execução: o resultado é reprodutível). */
export const COMPACT_WORLD_SEED = 'v07';
/** Rodadas da conferência de uma seção (tirar slides muda o Morph dos vizinhos); passou disso, a seção fica de fora. */
export const COMPACT_MAX_ROUNDS = 6;

/** Por que um slide da proposta ficou de fora na conferência. */
export type ExcludedCode =
  /** O palco resolvido difere do original (`verifyProposal`). */
  | 'stage'
  /** O Morph com um vizinho casaria outros objetos. */
  | 'morph'
  /** Com o mundo sorteado, o estado efetivo de um objeto mudaria (`verifyProposalWorld`). */
  | 'world'
  /** Um objeto fundido é alcançado pelo mundo (`mergedWorldTargets`). */
  | 'merged'
  /** A base dele ficou de fora (sem ela compactada a fala não reproduz o palco). */
  | 'base'
  /** A conferência não fechou em `COMPACT_MAX_ROUNDS` rodadas. */
  | 'rounds';

export interface ExcludedSlide {
  readonly slide: SlideId;
  readonly code: ExcludedCode;
  /** pt-BR, para o relatório. */
  readonly why: string;
}

export interface RoleMarks {
  /** Caixas de fala marcadas `text.role: 'dialogue'` (objetos e sobrescritas de texto). */
  readonly dialogue: number;
  /** Etiquetas do nome marcadas `text.role: 'speaker'`. */
  readonly speaker: number;
  /** Slides que mudam só por isso (fora da parte). */
  readonly slides: number;
}

/** O que o comando grava para UMA seção (uma entrada de desfazer). */
export interface SectionPlan {
  readonly ref: CompactSectionRef;
  /** A parte que passou nas três réguas (pode ficar sem slides). */
  readonly part: CompactionProposal;
  /** Slides da proposta que a conferência deixou de fora (como estão no original), com o motivo. */
  readonly excluded: readonly ExcludedSlide[];
  /** Os slides CRUS a gravar: os da parte (com o `text.role` das caixas que sobram) e os que só ganham o papel. */
  readonly slides: Readonly<Record<SlideId, Slide>>;
  readonly roles: RoleMarks;
  /** O documento conferido: o comando recusa outro (o plano vale para ESTE documento). */
  readonly doc: EditorDoc;
  /** Rodadas da conferência. */
  readonly rounds: number;
  /** Tempo da conferência (ms; o relógio de quem chama, para o relatório). */
  readonly ms: number;
  /** Bytes da seção no JSON canônico: no documento conferido e depois do plano. */
  readonly bytes: { readonly before: number; readonly after: number };
  /** Erro ao fatiar (layout/personagem da proposta mudou no projeto): nada a aplicar. */
  readonly error?: string;
}

export interface PlanOptions {
  /** Semente do mundo sorteado (padrão `COMPACT_WORLD_SEED`). */
  readonly seed?: string;
  /** Relógio (ms) para `SectionPlan.ms` (padrão: nenhum — 0). */
  readonly now?: () => number;
}

const sameRef = (a: CompactSectionRef, b: { chapter: string; section: string }): boolean =>
  a.chapter === b.chapter && a.section === b.section;

/** A proposta sem alguns slides (as sequências continuam listando todos: só os slides contam no fatiar). */
function withoutSlides(full: CompactionProposal, out: ReadonlySet<SlideId>): CompactionProposal {
  return out.size ? { ...full, slides: full.slides.filter((s) => !out.has(s.id)) } : full;
}

/** A 1ª diferença em pt-BR (o relatório não precisa de todas). */
function firstDetail(diffs: readonly StageDifference[]): { code: ExcludedCode; why: string } {
  const d = diffs[0];
  if (!d) return { code: 'stage', why: 'o palco resolvido difere do original' };
  if (d.kind === 'morph') return { code: 'morph', why: d.detail };
  if (d.kind === 'world') return { code: 'world', why: `com o mundo do jogo, ${d.detail}` };
  return { code: 'stage', why: `o palco mudaria: ${d.detail}` };
}

/** Bytes de uma seção no JSON canônico (o arquivo que a gravação escreve). */
export function sectionBytesOf(doc: EditorDoc, ref: CompactSectionRef): number {
  const f = sectionFileOf(doc, ref.chapter, ref.section);
  return f ? canonicalBytes(f) : 0;
}

/**
 * O PLANO de UMA seção sobre o documento de AGORA (`doc`: as seções já aplicadas inclusive): fatia a proposta
 * inteira (`full`), confere com as três réguas e tira os slides que mudariam (com a base, as falas dela),
 * até a conferência fechar; depois marca `text.role` nas caixas que sobram. Não muda `doc`.
 */
export function planSection(
  doc: EditorDoc,
  full: CompactionProposal,
  ref: CompactSectionRef,
  opts: PlanOptions = {},
): SectionPlan {
  const clock = opts.now ?? (() => 0);
  const t0 = clock();
  const seed = opts.seed ?? COMPACT_WORLD_SEED;
  const excluded = new Map<SlideId, ExcludedSlide>();
  const bytesBefore = sectionBytesOf(doc, ref);
  const exclude = (slide: SlideId, code: ExcludedCode, why: string): void => {
    if (!excluded.has(slide)) excluded.set(slide, { slide, code, why });
  };
  let part: CompactionProposal | null = null;
  let rounds = 0;
  try {
    for (;;) {
      rounds++;
      part = sliceProposal(withoutSlides(full, new Set(excluded.keys())), [ref], doc.project);
      if (!part.slides.length) break;
      const fails = new Map<SlideId, { code: ExcludedCode; why: string }>();
      for (const c of verifyProposal(doc, part)) fails.set(c.slide, firstDetail(c.diffs));
      for (const c of verifyProposalWorld(doc, part, { seed }))
        if (!fails.has(c.slide)) fails.set(c.slide, firstDetail(c.diffs));
      const reached = new Set(mergedWorldTargets(doc, part));
      if (reached.size)
        for (const s of part.slides)
          for (const [from, to] of Object.entries(s.merged))
            if ((reached.has(from) || reached.has(to)) && !fails.has(s.id))
              fails.set(s.id, {
                code: 'merged',
                why: `o objeto fundido ${reached.has(from) ? from : to} é alcançado pelo mundo`,
              });
      if (!fails.size) break;
      if (rounds >= COMPACT_MAX_ROUNDS) {
        for (const s of part.slides)
          exclude(s.id, 'rounds', `a conferência da seção não fechou em ${COMPACT_MAX_ROUNDS} rodadas`);
        part = sliceProposal(withoutSlides(full, new Set(excluded.keys())), [ref], doc.project);
        break;
      }
      for (const [id, f] of fails) {
        exclude(id, f.code, f.why);
        const s = part.slides.find((x) => x.id === id);
        if (s?.role !== 'base') continue;
        const n = placeOf(doc.project, id)?.number;
        for (const d of part.slides)
          if (d.base === id) exclude(d.id, 'base', `a base dela (slide ${n ?? id}) ficou de fora`);
      }
    }
  } catch (e) {
    const empty = sliceProposal({ ...full, slides: [] }, [ref], doc.project);
    return {
      ref,
      part: empty,
      excluded: [],
      slides: {},
      roles: { dialogue: 0, speaker: 0, slides: 0 },
      doc,
      rounds,
      ms: clock() - t0,
      bytes: { before: bytesBefore, after: bytesBefore },
      error: (e as Error).message,
    };
  }
  const ok = part as CompactionProposal;
  const marked = markSpeechRoles(doc, ok, ref);
  const plan: SectionPlan = {
    ref,
    part: ok,
    excluded: [...excluded.values()],
    slides: marked.slides,
    roles: marked.roles,
    doc,
    rounds,
    ms: 0,
    bytes: { before: bytesBefore, after: 0 },
  };
  const after = applyPlan(doc, plan);
  return { ...plan, ms: clock() - t0, bytes: { before: bytesBefore, after: sectionBytesOf(after, ref) } };
}

/** O documento depois do plano (puro, congelado) — o mesmo que o comando grava. */
export function applyPlan(doc: EditorDoc, plan: Pick<SectionPlan, 'part' | 'slides'>): EditorDoc {
  const base = applyProposal(doc, plan.part);
  const slides = { ...base.slides };
  for (const [id, s] of Object.entries(plan.slides)) slides[id] = s;
  return { ...base, slides };
}

/** As chaves do projeto que um plano pode mudar (layouts e personagens novos; `redirects` com `merged`). */
export const PLAN_PROJECT_KEYS = ['layouts', 'characters', 'redirects'] as const;

/** O plano não grava nada (nenhum slide, nenhum layout/personagem/redirecionamento novo). */
export function isEmptyPlan(plan: SectionPlan): boolean {
  return (
    !Object.keys(plan.slides).length && PLAN_PROJECT_KEYS.every((k) => plan.part.project[k] === plan.doc.project[k])
  );
}

// ---------------------------------------------------------------------------
// `text.role` nas caixas que sobram
// ---------------------------------------------------------------------------

type SpeechRole = 'dialogue' | 'speaker';

function withRole(text: TextBody, role: SpeechRole): TextBody {
  return { ...text, role };
}

/** O slide com o papel no objeto PRÓPRIO `id` (ou na sobrescrita de texto dele); `null` = nada a marcar aqui. */
function markedIn(slide: Slide, id: ObjectId, role: SpeechRole): Slide | null {
  let found: SceneObject | undefined;
  forEachObject(slide.objects, (o) => {
    if (o.id === id) found = o;
  });
  if (found) {
    if (found.kind !== 'shape' || !found.text || found.text.role !== undefined) return null;
    const next = { ...found, text: withRole(found.text, role) } as SceneObject;
    const swap = (list: readonly SceneObject[]): SceneObject[] =>
      list.map((o) =>
        o.id === id ? next : o.kind === 'group' ? ({ ...o, children: swap(o.children) } as SceneObject) : o,
      );
    return { ...slide, objects: swap(slide.objects) };
  }
  const ov = slide.overrides?.[id];
  const text = ov?.text;
  if (!text || text.role !== undefined) return null;
  const nextOv: ObjectOverride = { ...ov, text: withRole(text, role) };
  return { ...slide, overrides: { ...slide.overrides, [id]: nextOv } };
}

/**
 * `text.role` nas caixas de fala e etiquetas que SOBRAM como objeto na seção (as do layout já têm o papel):
 * achadas no documento de ANTES (`speechPartsOf`: o papel da I01 ou o "semelhante" da Fala v0), seguidas pelo
 * `merged` da parte até o slide compactado. Devolve os slides crus a gravar (os da parte, marcados, e os que só
 * ganham o papel) e as contagens.
 */
export function markSpeechRoles(
  doc: EditorDoc,
  part: CompactionProposal,
  ref: CompactSectionRef,
): { slides: Record<SlideId, Slide>; roles: RoleMarks } {
  const proposed = new Map<SlideId, SlideCompaction>(part.slides.map((s) => [s.id, s]));
  const layoutIds = new Set<ObjectId>();
  for (const l of part.project.layouts ?? []) forEachObject(l.objects ?? [], (o) => layoutIds.add(o.id));
  const out: Record<SlideId, Slide> = {};
  let dialogue = 0;
  let speaker = 0;
  let only = 0;
  for (const id of findSection(doc.project, ref.chapter, ref.section)?.slides ?? []) {
    const raw = doc.slides[id];
    if (!raw) continue;
    const p = proposed.get(id);
    let slide: Slide = p ? p.slide : raw;
    const parts = speechPartsOf(doc, id);
    const wants: [ObjectId, SpeechRole][] = [
      ...parts.dialogue.map((x): [ObjectId, SpeechRole] => [x, 'dialogue']),
      ...parts.speaker.map((x): [ObjectId, SpeechRole] => [x, 'speaker']),
    ];
    let changed = false;
    for (const [old, role] of wants) {
      const now = p?.merged[old] ?? old;
      if (layoutIds.has(now)) continue;
      const next = markedIn(slide, now, role);
      if (!next) continue;
      slide = next;
      changed = true;
      if (role === 'dialogue') dialogue++;
      else speaker++;
    }
    if (p) out[id] = freeze(slide, true);
    else if (changed) {
      out[id] = freeze(slide, true);
      only++;
    }
  }
  return { slides: out, roles: { dialogue, speaker, slides: only } };
}

// ---------------------------------------------------------------------------
// Confirmação: nomes dos layouts e das variantes
// ---------------------------------------------------------------------------

export interface ProposalNames {
  readonly layouts?: Readonly<Record<LayoutId, string>>;
  /** Só VARIANTES (`CharacterProposal.variantOf`) novas: as outras são recusadas (lança). */
  readonly characters?: Readonly<Record<CharacterId, string>>;
}

/** O nome que um personagem da proposta pode receber na confirmação (`false` = não pode mudar). */
export function renamableCharacter(full: CompactionProposal, id: CharacterId): boolean {
  const c = full.characters.find((x) => x.character.id === id);
  return !!c && !c.existing && c.variantOf !== undefined;
}

/** Um layout da proposta pode ser renomeado na confirmação: só os NOVOS (o reaproveitado é do projeto). */
export function renamableLayout(full: CompactionProposal, id: LayoutId): boolean {
  const l = full.layouts.find((x) => x.layout.id === id);
  return !!l && !l.existing;
}

/**
 * A proposta com os nomes da confirmação (layouts e variantes novas). Nome vazio = o da detecção. Lança se
 * pedirem para renomear um personagem que já existe ou um principal (o nome dele é o da etiqueta), ou um layout
 * que já existe (reaproveitado: renomear é pelo Slide Mestre, como qualquer layout).
 */
export function renameProposal(full: CompactionProposal, names: ProposalNames): CompactionProposal {
  const layoutNames = Object.entries(names.layouts ?? {}).filter(([, n]) => n.trim().length > 0);
  const charNames = Object.entries(names.characters ?? {}).filter(([, n]) => n.trim().length > 0);
  if (!layoutNames.length && !charNames.length) return full;
  for (const [id] of charNames)
    if (!renamableCharacter(full, id))
      throw new Error(`O personagem ${id} não pode ser renomeado aqui (o nome dele é o da etiqueta das falas).`);
  for (const [id] of layoutNames)
    if (!renamableLayout(full, id))
      throw new Error(`O layout ${id} já existe no projeto: renomeie pelo Slide Mestre (Layouts de Jogo).`);
  const ln = new Map(layoutNames.map(([k, v]) => [k, v.trim()] as const));
  const cn = new Map(charNames.map(([k, v]) => [k, v.trim()] as const));
  const layouts = full.layouts.map((l) =>
    ln.has(l.layout.id) ? { ...l, layout: { ...l.layout, name: ln.get(l.layout.id) as string } } : l,
  );
  const characters = full.characters.map((c) =>
    cn.has(c.character.id) ? { ...c, character: { ...c.character, name: cn.get(c.character.id) as string } } : c,
  );
  const byLayout = new Map(layouts.map((l) => [l.layout.id, l.layout] as const));
  const byChar = new Map(characters.filter((c) => !c.existing).map((c) => [c.character.id, c.character] as const));
  const project: Project = {
    ...full.project,
    characters: full.project.characters.map((c) => byChar.get(c.id) ?? c),
  };
  if (full.project.layouts) project.layouts = full.project.layouts.map((l) => byLayout.get(l.id) ?? l);
  return { ...full, layouts, characters, project };
}

// ---------------------------------------------------------------------------
// Validação do que seria gravado (a seção e o projeto)
// ---------------------------------------------------------------------------

/** Erros de validação (projeto + a seção, com `ENGINE_ACCEPT`) do documento depois do plano. */
export function planProblems(plan: SectionPlan): string[] {
  const after = applyPlan(plan.doc, plan);
  const out: string[] = [];
  const pv = validateProject(after.project, ENGINE_ACCEPT);
  if (!pv.ok) out.push(...pv.errors.map((e) => `projeto ${e.path}: ${e.message}`));
  const f = sectionFileOf(after, plan.ref.chapter, plan.ref.section);
  if (f) {
    const r = validateSectionFile(f, ENGINE_ACCEPT);
    if (!r.ok) out.push(...r.errors.map((e) => `${f.chapter}/${f.section} ${e.path}: ${e.message}`));
  }
  return out;
}

/** O relatório da detecção desta seção (o da proposta inteira). */
export function detectionReportOf(full: CompactionProposal, ref: CompactSectionRef) {
  return full.sections.find((r) => sameRef(ref, r)) ?? null;
}

// ---------------------------------------------------------------------------
// O documento inteiro (o roteiro do comando, puro) e o resumo
// ---------------------------------------------------------------------------

export interface CompactAllOptions extends PlanOptions {
  /** Seções, na ordem (padrão: todas as do projeto). */
  readonly sections?: readonly CompactSectionRef[];
  /** `redirects.objects` dos fundidos (padrão `none` — desvio 11 da V07a, decidido pelo arquiteto da F5). */
  readonly redirects?: 'merged' | 'none';
  /** Nomes da confirmação (layouts e variantes). */
  readonly names?: ProposalNames;
}

export interface CompactAllResult {
  /** O documento depois de TODAS as seções (cada uma conferida no documento de então). */
  readonly doc: EditorDoc;
  /** A proposta inteira (a detecção, com os nomes da confirmação). */
  readonly full: CompactionProposal;
  /** O plano de cada seção, na ordem (vazio = nada a gravar nela). */
  readonly plans: readonly SectionPlan[];
}

/**
 * O MESMO roteiro do Jogo › Compactar falas…, sem o store: detecta uma vez e, seção a seção, confere o plano no
 * documento de AGORA (`planSection`: as três réguas, os de fora, os papéis) e aplica (`applyPlan`). Para quem
 * precisa de um projeto compactado em teste (V08, V09) e para medir; a interface grava cada plano pelo comando
 * `compact.section` (uma entrada de desfazer por seção). Exige o projeto inteiro carregado (a detecção lança).
 */
export function compactDocument(doc: EditorDoc, opts: CompactAllOptions = {}): CompactAllResult {
  const refs: CompactSectionRef[] = opts.sections
    ? [...opts.sections]
    : doc.project.chapters.flatMap((c) => c.sections.map((s) => ({ chapter: c.id, section: s.id })));
  const found = detectCompaction(doc, { sections: refs, ...(opts.redirects ? { redirects: opts.redirects } : {}) });
  const full = opts.names ? renameProposal(found, opts.names) : found;
  let now = doc;
  const plans: SectionPlan[] = [];
  for (const ref of refs) {
    const plan = planSection(now, full, ref, opts);
    plans.push(plan);
    if (!plan.error && !isEmptyPlan(plan)) now = applyPlan(now, plan);
  }
  return { doc: now, full, plans };
}

export interface PlansSummary {
  /** Seções com algo gravado. */
  readonly sections: number;
  /** Slides compactados (vinculados, passos e os que só trocam a caixa pelo layout). */
  readonly slides: number;
  /** Falas vinculadas (herdam o palco). */
  readonly linked: number;
  /** Slides que a conferência deixou de fora. */
  readonly excluded: number;
  /** Layouts e personagens NOVOS no projeto. */
  readonly layouts: number;
  readonly characters: number;
  /** Caixas e etiquetas que ganharam o papel de fala. */
  readonly roles: number;
  /** Bytes das seções (JSON canônico) antes e depois. */
  readonly bytes: { readonly before: number; readonly after: number };
  /** Seções que não puderam ser conferidas (`SectionPlan.error`). */
  readonly errors: number;
}

/** O resumo de vários planos (a janela e a barra de mensagens). */
export function summarizePlans(plans: readonly SectionPlan[]): PlansSummary {
  let sections = 0;
  let slides = 0;
  let linked = 0;
  let excluded = 0;
  let roles = 0;
  let before = 0;
  let after = 0;
  let errors = 0;
  const layouts = new Set<string>();
  const characters = new Set<string>();
  for (const p of plans) {
    if (p.error) errors++;
    excluded += p.excluded.length;
    before += p.bytes.before;
    after += p.bytes.after;
    if (isEmptyPlan(p)) continue;
    sections++;
    slides += p.part.slides.length;
    linked += p.part.slides.filter((s) => s.slide.inherits !== undefined).length;
    roles += p.roles.dialogue + p.roles.speaker;
    const hadL = new Set((p.doc.project.layouts ?? []).map((l) => l.id));
    for (const l of p.part.project.layouts ?? []) if (!hadL.has(l.id)) layouts.add(l.id);
    const hadC = new Set(p.doc.project.characters.map((c) => c.id));
    for (const c of p.part.project.characters) if (!hadC.has(c.id)) characters.add(c.id);
  }
  return {
    sections,
    slides,
    linked,
    excluded,
    layouts: layouts.size,
    characters: characters.size,
    roles,
    bytes: { before, after },
    errors,
  };
}
