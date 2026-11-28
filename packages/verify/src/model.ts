/**
 * Índices do projeto carregado, montados UMA vez e compartilhados pelas checagens.
 * A localização de um slide vem SEMPRE de `ProjectIndex.location` (IDs são opacos).
 *
 * F5 (FORMATO §5.3.7 — P03): `slides` guarda o slide RESOLVIDO de cada slide (herança, layout e
 * fala aplicados por UM `createSlideResolver` do formato) e `raw` o CRU. Fluxo, alvos de toque,
 * transbordo e expressões rodam sobre o resolvido; o que é DEFINIÇÃO (objetos, assets dos slides,
 * privacidade, ações de mundo) é lido do cru — cada coisa uma vez, no slide onde ela está gravada.
 * Um slide sem campos da F5 resolve para o MESMO objeto: nos jogos importados `slides` e `raw`
 * guardam as mesmas referências (nada é copiado nem recalculado).
 */
import {
  buildProjectIndex,
  createSlideResolver,
  forEachObject,
  hasF5Fields,
  InheritanceError,
  type Chapter,
  type ChapterId,
  type LayoutDef,
  type LayoutId,
  type ObjectId,
  type Project,
  type ProjectIndex,
  type ResolvedSlide,
  type SceneObject,
  type SectionFile,
  type Slide,
  type SlideId,
  type SlideResolver,
} from '@vnbobo/format';

export interface ObjectEntry {
  /**
   * Slide onde o objeto é DEFINIDO (o slide cujo JSON o contém). Para objeto de layout (`layout`
   * presente) é `''`: ele é definido no layout e aparece em todo slide que o usa.
   */
  slide: SlideId;
  object: SceneObject;
  /** Grupos ancestrais, do topo para baixo. */
  ancestors: readonly SceneObject[];
  /** F5: o objeto é de um layout de jogo (`Project.layouts`). */
  layout?: LayoutDef;
}

/** Objeto de um layout de jogo (F5). */
export interface LayoutObjectEntry {
  layout: LayoutDef;
  /** Posição do layout em `Project.layouts` (para o caminho JSON dos relatórios). */
  index: number;
}

export interface ProjectModel {
  project: Project;
  sections: readonly SectionFile[];
  /**
   * Slides na ordem do projeto (capítulos → seções → slides), RESOLVIDOS (F5). Slide sem campos da
   * F5 = o próprio cru. Slide cuja cadeia não resolve (base inexistente, ciclo, mais de 64 saltos —
   * erros que a INTEGRIDADE já dá) fica só com os objetos e o avanço próprios.
   */
  slides: ReadonlyMap<SlideId, Slide>;
  /** Slides CRUS (o que está gravado), na mesma ordem. */
  raw: ReadonlyMap<SlideId, Slide>;
  /** Resolução de cada slide com campos da F5 que resolveu (corrente, layout, falas, herdados). */
  resolutions: ReadonlyMap<SlideId, ResolvedSlide>;
  /** Slides com campos da F5 cuja cadeia NÃO resolve (a integridade acusa; o verificador não repete). */
  unresolved: ReadonlySet<SlideId>;
  /** O resolvedor do modelo (UM por verificação; o cache vale enquanto os crus forem os mesmos). */
  resolver: SlideResolver;
  /** Ordem estável dos slides (para relatórios determinísticos). */
  order: ReadonlyMap<SlideId, number>;
  index: ProjectIndex;
  chapters: ReadonlyMap<ChapterId, Chapter>;
  /** Objetos pela DEFINIÇÃO: os dos slides crus e os dos layouts de jogo. */
  objects: ReadonlyMap<ObjectId, ObjectEntry>;
  /** Identidade → objetos com ela (definições, em todos os slides e layouts). */
  identities: ReadonlyMap<string, readonly ObjectEntry[]>;
  /** F5: ID da LINHAGEM (`aliases`) → as cópias desvinculadas que respondem por ele. */
  aliases: ReadonlyMap<ObjectId, readonly ObjectEntry[]>;
  /** F5: objetos dos layouts de jogo. */
  layoutObjects: ReadonlyMap<ObjectId, LayoutObjectEntry>;
  /**
   * F5: IDs de objeto que aparecem em MAIS de um slide resolvido (herdados — com a definição — e
   * objetos de layout, mensagens de chat inclusive), com o layout quando é objeto de layout. Os
   * achados sobre eles são citados uma vez só (`VerifyIssue.alsoIn`).
   */
  shared: ReadonlyMap<ObjectId, LayoutId | null>;
  /** Slides que são `Chapter.pauseSlide` → capítulos que os usam. */
  pauseSlides: ReadonlyMap<SlideId, readonly ChapterId[]>;
  /**
   * F6 (L03): slides que são o HUD de um capítulo (`Chapter.hud.slide`) → capítulos que os usam. O slide de
   * pausa não entra (a integridade recusa HUD = pausa; aqui a pausa vence).
   */
  hudSlides: ReadonlyMap<SlideId, readonly ChapterId[]>;
  /**
   * F6 (L03): "Mostrar na sequência só quando…" — o `showWhen` de cada slide com condição (a cópia
   * `Section.conditional`, que é o que a navegação do runtime lê, unida ao `showWhen` dos slides: uma cópia
   * desatualizada é erro da integridade; aqui vale a união, o conjunto do que PODE ser pulado).
   */
  conditional: ReadonlyMap<SlideId, string>;
  /** Arquivo de seção de cada slide (para caminhos JSON nos relatórios). */
  sectionOf: ReadonlyMap<SlideId, { file: string; position: number }>;
}

/** Slide cru sem os campos da F5 (só o que é dele): o que sobra de um slide cuja cadeia não fecha. */
function ownPart(raw: Slide): Slide {
  const { inherits: _i, line: _l, overrides: _o, removed: _r, layout: _y, ...rest } = raw;
  return rest;
}

export function buildModel(project: Project, sections: readonly SectionFile[]): ProjectModel {
  const byKey = new Map<string, SectionFile>();
  for (const f of sections) byKey.set(`${f.chapter}/${f.section}`, f);

  const raw = new Map<SlideId, Slide>();
  const sectionOf = new Map<SlideId, { file: string; position: number }>();
  const used = new Set<SectionFile>();
  const addFile = (f: SectionFile, file: string): void => {
    used.add(f);
    f.slides.forEach((s, position) => {
      if (!raw.has(s.id)) {
        raw.set(s.id, s);
        sectionOf.set(s.id, { file, position });
      }
    });
  };
  // ordem do projeto primeiro; arquivos não declarados (a integridade já avisa) no fim
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const f = byKey.get(`${ch.id}/${sec.id}`);
      if (f) addFile(f, sec.file);
    }
  for (const f of sections) if (!used.has(f)) addFile(f, `chapters/${f.chapter}/${f.section}.json`);

  // --- F5: o slide resolvido de cada slide (UM resolvedor; sem F5 = o próprio cru) ----------------
  const resolver = createSlideResolver((id) => raw.get(id));
  const resolutions = new Map<SlideId, ResolvedSlide>();
  const unresolved = new Set<SlideId>();
  let slides: Map<SlideId, Slide> = raw;
  for (const s of raw.values()) {
    if (!hasF5Fields(s)) continue;
    if (slides === raw) slides = new Map(raw);
    try {
      const r = resolver.resolve(project, s.id);
      resolutions.set(s.id, r);
      slides.set(s.id, r.slide);
    } catch (e) {
      if (!(e instanceof InheritanceError)) throw e;
      unresolved.add(s.id);
      slides.set(s.id, ownPart(s));
    }
  }

  const hiddenFromSlides = [...raw.values()].filter((s) => s.hidden).map((s) => s.id);
  const index = buildProjectIndex(project, hiddenFromSlides);

  const order = new Map<SlideId, number>();
  for (const id of raw.keys()) order.set(id, order.size);

  // --- definições: objetos dos slides crus e dos layouts --------------------------------------------
  const objects = new Map<ObjectId, ObjectEntry>();
  const identities = new Map<string, ObjectEntry[]>();
  const aliases = new Map<ObjectId, ObjectEntry[]>();
  const define = (entry: ObjectEntry): void => {
    const { object } = entry;
    if (!objects.has(object.id)) objects.set(object.id, entry);
    if (object.identity !== undefined) {
      const list = identities.get(object.identity) ?? [];
      list.push(entry);
      identities.set(object.identity, list);
    }
    for (const a of object.aliases ?? []) {
      const list = aliases.get(a) ?? [];
      list.push(entry);
      aliases.set(a, list);
    }
  };
  for (const s of raw.values())
    forEachObject(s.objects, (object, ancestors) => define({ slide: s.id, object, ancestors }));
  const layoutObjects = new Map<ObjectId, LayoutObjectEntry>();
  (project.layouts ?? []).forEach((layout, i) =>
    forEachObject(layout.objects ?? [], (object, ancestors) => {
      if (!layoutObjects.has(object.id)) layoutObjects.set(object.id, { layout, index: i });
      define({ slide: '', object, ancestors, layout });
    }),
  );

  // --- F5: objetos presentes em mais de um slide (herdados e de layout) ------------------------------
  const shared = new Map<ObjectId, LayoutId | null>();
  for (const r of resolutions.values()) {
    for (const id of r.inherited.keys()) if (!shared.has(id)) shared.set(id, null);
    for (const id of r.layoutObjects) shared.set(id, r.layout?.id ?? null);
  }

  const chapters = new Map<ChapterId, Chapter>(project.chapters.map((c) => [c.id, c]));
  const pauseSlides = new Map<SlideId, ChapterId[]>();
  for (const ch of project.chapters)
    if (ch.pauseSlide !== undefined && raw.has(ch.pauseSlide)) {
      const list = pauseSlides.get(ch.pauseSlide) ?? [];
      list.push(ch.id);
      pauseSlides.set(ch.pauseSlide, list);
    }
  const hudSlides = new Map<SlideId, ChapterId[]>();
  for (const ch of project.chapters) {
    const hud = ch.hud?.slide;
    if (hud === undefined || !raw.has(hud) || pauseSlides.has(hud)) continue;
    const list = hudSlides.get(hud) ?? [];
    list.push(ch.id);
    hudSlides.set(hud, list);
  }
  const conditional = new Map<SlideId, string>(index.conditional);
  for (const [id, s] of slides) if (s.showWhen !== undefined && !conditional.has(id)) conditional.set(id, s.showWhen);

  return {
    project,
    sections,
    slides,
    raw,
    resolutions,
    unresolved,
    resolver,
    order,
    index,
    chapters,
    objects,
    identities,
    aliases,
    layoutObjects,
    shared,
    pauseSlides,
    hudSlides,
    conditional,
    sectionOf,
  };
}

/** F6: slide que só aparece como SOBREPOSIÇÃO (pausa ou HUD) quando não é alcançado normalmente. */
export function isOverlaySlide(model: ProjectModel, slide: SlideId): boolean {
  return model.pauseSlides.has(slide) || model.hudSlides.has(slide);
}

/**
 * F6: o HUD do capítulo aparece sobre este slide? (FORMATO §5.9.4: todos os slides do capítulo, menos
 * `hud: 'hide'`, os com `module` sem `hud: 'show'` e as próprias sobreposições.)
 */
export function showsHud(model: ProjectModel, slide: SlideId): boolean {
  if (isOverlaySlide(model, slide)) return false;
  const s = model.slides.get(slide);
  if (!s || s.hud === 'hide') return false;
  return s.module === undefined || s.hud === 'show';
}

/** Capítulo onde o slide ESTÁ (pela ordem das seções, não pelo prefixo do ID). */
export function chapterOf(model: ProjectModel, slide: SlideId): Chapter | undefined {
  const loc = model.index.location.get(slide);
  return loc ? model.chapters.get(loc.chapter) : undefined;
}

/** Objeto (ou algum grupo ancestral) oculto no estado base. */
export function isBaseHidden(entry: { object: SceneObject; ancestors: readonly SceneObject[] }): boolean {
  return entry.object.hidden === true || entry.ancestors.some((a) => a.hidden === true);
}

/**
 * O objeto está no palco RESOLVIDO do slide? Os próprios (a definição está nele) e, na F5, os
 * herdados (não removidos) e os do layout que o slide usa.
 */
export function isOnSlide(model: ProjectModel, slide: SlideId, id: ObjectId): boolean {
  if (model.objects.get(id)?.slide === slide) return true;
  const r = model.resolutions.get(slide);
  return r !== undefined && (r.inherited.has(id) || r.layoutObjects.has(id));
}

/** Saltos da cadeia de herança do slide (0 = não herda). */
export function chainLength(model: ProjectModel, slide: SlideId): number {
  return (model.resolutions.get(slide)?.chain.length ?? 1) - 1;
}
