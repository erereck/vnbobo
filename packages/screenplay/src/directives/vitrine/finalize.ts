/**
 * Pós-passo da vitrine (F8.03d; `docs/ROTEIRO_VITRINE.md` §2): aplica no projeto compilado o que o palco do núcleo
 * não sabe dizer e ficou anotado na sessão (`session.ts`): pontos clicáveis com `choices` (e o contador "N de M"),
 * véus de cor, controles `label`/`meter`, operações de cor e recorte, estilo de texto, parâmetros extras da transição
 * e a iteração por letra (a posição do menu, PE07, usa o gancho (a) da F8.03a-fix, não este pós-passo). Os slides são achados pelos quadros (`CompileResult.frames`: um por
 * slide, com arquivo:linha), nunca pela posição. Só mexe nos objetos e slides que a vitrine anotou: um roteiro sem
 * vitrine sai IGUAL (mesmos bytes). Puro e determinístico. Dono: F8.03d.
 */
import type { Action, Fill, ObjectId, RunStyle, SceneObject, SectionFile, Slide, TextBody } from '@vnbobo/format';
import type { CompileResult, Frame } from '../../compile.ts';
import type { ScreenplayDiagnostic, SourceLocation } from '../../types.ts';
import { takeAmbientSession, type ItemSpec, type VitrineSession } from './session.ts';
import { cmpAt, VITRINE_CONFIG, withAlpha } from './util.ts';

export interface FinalizeOptions {
  /** A sessão da compilação (`compileVitrine` passa a dela); ausente = a ambiente. */
  readonly session?: VitrineSession;
}

type Obj = SceneObject & Record<string, unknown>;

/** Visita os objetos de um slide (os filhos de grupo também), com a lista que contém cada um. */
function forEachObject(list: SceneObject[], fn: (o: Obj, parent: SceneObject[], index: number) => void): void {
  list.forEach((o, i) => {
    fn(o as Obj, list, i);
    if (o.kind === 'group') forEachObject(o.children, fn);
  });
}

/** O estilo do 1º trecho de um corpo de texto (para os controles). */
function firstRunStyle(body: TextBody | undefined): RunStyle | undefined {
  const run = body?.paragraphs[0]?.runs[0];
  if (!run) return undefined;
  const {
    text: _t,
    link: _l,
    field: _f,
    ...style
  } = run as RunStyle & { text?: string; link?: unknown; field?: unknown };
  return style;
}

/** Aplica cor/tamanho/fonte/negrito/itálico de uma anotação `texto` num corpo de texto. */
function patchBody(body: TextBody, spec: Extract<ItemSpec, { type: 'texto' }>): TextBody {
  return {
    ...body,
    paragraphs: body.paragraphs.map((p) => ({
      ...p,
      runs: p.runs.map((r) => ({
        ...r,
        ...(spec.font ? { font: spec.font } : {}),
        ...(spec.size !== undefined ? { size: spec.size } : {}),
        ...(spec.color ? { color: spec.color } : {}),
        ...(spec.bold ? { bold: true } : {}),
        ...(spec.italic ? { italic: true } : {}),
      })),
    })),
  };
}

/** O destino (slide) de uma lista de ações de clique (o último `goto`). */
function gotoTarget(actions: readonly Action[] | undefined): string | undefined {
  let out: string | undefined;
  for (const a of actions ?? [])
    if (a.do === 'goto' && typeof (a as { slide?: unknown }).slide === 'string') out = (a as { slide: string }).slide;
  return out;
}

interface SlideRef {
  readonly slide: Slide;
  readonly section: number;
}

export function finalizeVitrine(result: CompileResult, opts: FinalizeOptions = {}): CompileResult {
  const session = opts.session ?? takeAmbientSession();
  if (!session.items.size && !session.patches.length) return result;
  const diagnostics: ScreenplayDiagnostic[] = [...result.diagnostics];
  const warn = (code: string, message: string, at?: SourceLocation): void => {
    diagnostics.push({ severity: 'warning', code, message, ...(at ? { at } : {}) });
  };
  const sections: SectionFile[] = JSON.parse(JSON.stringify(result.sections)) as SectionFile[];
  const byId = new Map<string, SlideRef>();
  sections.forEach((s, k) => {
    for (const slide of s.slides) byId.set(slide.id, { slide, section: k });
  });
  // --- os objetos anotados (por identidade) ---------------------------------------------------------------------
  const identityOf = new Map<ObjectId, string>();
  for (const s of sections)
    for (const slide of s.slides)
      forEachObject(slide.objects, (o) => {
        if (o.identity) identityOf.set(o.id, o.identity);
      });
  const styleOf = (identity: string): Extract<ItemSpec, { type: 'texto' }> | undefined => {
    const s = session.items.get(`${identity}#estilo`);
    return s?.type === 'texto' ? s : undefined;
  };
  for (const s of sections)
    for (const slide of s.slides) {
      forEachObject(slide.objects, (o, parent, index) => {
        const identity = o.identity;
        if (!identity) return;
        const spec = session.items.get(identity);
        if (!spec) return;
        const next = convertObject(o, spec, styleOf(identity));
        if (next) parent[index] = next;
      });
      // sobrescritas de texto dos objetos com estilo próprio (`@texto` num texto com `cor=`…)
      for (const [oid, ov] of Object.entries(slide.overrides ?? {})) {
        const identity = identityOf.get(oid);
        const spec = identity ? session.items.get(identity) : undefined;
        if (spec?.type === 'texto' && ov.text) ov.text = patchBody(ov.text, spec);
      }
    }

  // --- quadros por cena (para achar o slide de uma diretiva) ------------------------------------------------------
  const framesOf = new Map<string, Frame[]>();
  for (const f of result.frames) {
    const k = `${f.scene}|${f.at.file}`;
    const list = framesOf.get(k) ?? [];
    list.push(f);
    framesOf.set(k, list);
  }
  const sceneOfAt = (scene: string, at: SourceLocation): Frame[] => framesOf.get(`${scene}|${at.file}`) ?? [];
  /** O 1º slide emitido DEPOIS da posição (o que recebe o pendente da diretiva). */
  const nextSlide = (scene: string, at: SourceLocation): Slide | undefined => {
    let best: Frame | undefined;
    for (const f of sceneOfAt(scene, at)) if (cmpAt(f.at, at) > 0 && (!best || cmpAt(f.at, best.at) < 0)) best = f;
    return best ? byId.get(best.slide)?.slide : undefined;
  };

  // --- pontos clicáveis: o slide do menu, as choices, o contador e o resto escondido ------------------------------
  const sceneOfIdentity = (identity: string): string => identity.split(':')[1] ?? '';
  const menus = new Map<string, { slide: Slide; ids: string[] }>();
  for (const [identity, spec] of [...session.items.entries()].sort((a, b) => cmpAt(a[1].at, b[1].at))) {
    if (spec.type !== 'alvo' && spec.type !== 'alvoSair' && spec.type !== 'contador') continue;
    const slide = nextSlide(sceneOfIdentity(identity), spec.at);
    if (!slide) {
      warn('vitrine.alvo', 'o @alvo não chegou a nenhum slide (falta uma fala ou passo depois dele)', spec.at);
      continue;
    }
    const m = menus.get(slide.id) ?? { slide, ids: [] };
    m.ids.push(identity);
    menus.set(slide.id, m);
  }
  const allMenuIdentities = new Set([...menus.values()].flatMap((m) => m.ids));
  if (allMenuIdentities.size) {
    // esconde os pontos em todo slide que não é o do menu deles (o palco do núcleo os mantém até a cena acabar)
    const menuOf = new Map<string, string>();
    for (const [sid, m] of menus) for (const idt of m.ids) menuOf.set(idt, sid);
    for (const s of sections)
      for (const slide of s.slides)
        for (const r of resolvedObjects(slide, byId))
          if (r.visible && r.identity && allMenuIdentities.has(r.identity) && menuOf.get(r.identity) !== slide.id)
            setHidden(slide, r.id, true);
    for (const [, m] of menus) {
      const slide = m.slide;
      const objs = resolvedObjects(slide, byId);
      const idOf = (identity: string): ObjectId | undefined => objs.find((o) => o.identity === identity)?.id;
      for (const identity of m.ids) {
        const oid = idOf(identity);
        if (oid && !objs.find((o) => o.id === oid)?.visible) setHidden(slide, oid, false);
      }
      const items: ObjectId[] = [];
      const targets: string[] = [];
      for (const identity of m.ids) {
        const spec = session.items.get(identity);
        const oid = idOf(identity);
        if (!oid || !spec) continue;
        if (spec.type === 'alvo' || spec.type === 'alvoSair') items.push(oid);
        if (spec.type === 'alvo') {
          const t = gotoTarget(objs.find((o) => o.id === oid)?.object.on?.click);
          if (t) targets.push(t);
        }
      }
      if (slide.choices) {
        warn(
          'vitrine.alvo',
          'o slide dos pontos clicáveis já tem um menu (@escolha): os pontos ficam fora dele',
          session.items.get(m.ids[0] as string)?.at,
        );
        continue;
      }
      // dois alvos de toque do mesmo menu um por cima do outro: o toque cai no de cima sem o autor saber
      const boxes = m.ids.flatMap((idt) => {
        const sp = session.items.get(idt);
        return sp && (sp.type === 'alvo' || sp.type === 'alvoSair') ? [sp] : [];
      });
      for (let i = 0; i < boxes.length; i++)
        for (let j = 0; j < i; j++) {
          const a = boxes[i] as (typeof boxes)[number];
          const b = boxes[j] as (typeof boxes)[number];
          if (
            a.box.x < b.box.x + b.box.w &&
            b.box.x < a.box.x + a.box.w &&
            a.box.y < b.box.y + b.box.h &&
            b.box.y < a.box.y + a.box.h
          ) {
            warn('vitrine.alvo', 'dois alvos do mesmo menu se sobrepõem (o toque cai num só): afaste as regiões', a.at);
            break;
          }
        }
      if (items.length) {
        slide.choices = { items, wrap: true };
        slide.advance = { onClick: false };
      }
      const count = targets.map((t) => `(visited(${JSON.stringify(t)}) ? 1 : 0)`).join(' + ') || '0';
      for (const identity of m.ids) {
        if (session.items.get(identity)?.type !== 'contador') continue;
        const oid = idOf(identity);
        if (!oid) continue;
        const owner = ownerOf(oid, sections);
        if (owner && owner.kind === 'control' && owner.control.type === 'label')
          owner.control.text = `{${count}} de ${targets.length}`;
      }
    }
  }

  // --- alterações por slide (transição, iteração) ------------------------------------------------------------------
  for (const p of session.patches) {
    if (p.kind === 'transicao') {
      const slide = nextSlide(p.scene, p.at);
      if (!slide?.transition) {
        warn(
          'vitrine.transicao',
          'parâmetro de transição sem transição: ponha transicao=<tipo> na mesma diretiva',
          p.at,
        );
        continue;
      }
      Object.assign(slide.transition, p.transition);
    } else if (p.kind === 'iteracao') {
      const slide = nextSlide(p.scene, p.at);
      const ids = new Set(
        slide
          ? resolvedObjects(slide, byId)
              .filter((o) => o.identity === p.identity)
              .map((o) => o.id)
          : [],
      );
      let n = 0;
      for (const g of slide?.timeline?.main ?? [])
        for (const e of g.effects)
          if (ids.has(e.target.object) && e.class === 'entr' && p.iterate) {
            e.iterate = p.iterate;
            n++;
          }
      if (!n) warn('vitrine.letra', 'letra=/palavra= sem efeito de entrada no slide', p.at);
    }
  }
  // fontes livres que a vitrine usa: entram em `fonts.substitutions` (identidade) para o build publicar os arquivos
  // (`@vnbobo/assets` só publica as famílias citadas ali; o Arimo do núcleo vem com o player)
  const families = new Set<string>();
  for (const spec of session.items.values()) if (spec.type === 'texto' && spec.font) families.add(spec.font);
  let project = result.project;
  const missing = [...families].sort().filter((f) => !project.fonts.substitutions[f]);
  if (missing.length) {
    const substitutions = { ...project.fonts.substitutions };
    for (const f of missing) substitutions[f] = { family: f, metricCompatible: true };
    project = { ...project, fonts: { ...project.fonts, substitutions } };
  }
  return { ...result, project, sections, diagnostics };
}

/** O objeto (definido em algum slide) de um ID. */
function ownerOf(oid: ObjectId, sections: readonly SectionFile[]): SceneObject | undefined {
  let found: SceneObject | undefined;
  for (const s of sections)
    for (const slide of s.slides)
      forEachObject(slide.objects, (o) => {
        if (o.id === oid) found = o;
      });
  return found;
}

/** Os objetos de um slide resolvido (os próprios e os herdados), com a visibilidade efetiva. */
function resolvedObjects(
  slide: Slide,
  byId: ReadonlyMap<string, SlideRef>,
): { id: ObjectId; identity?: string; visible: boolean; object: SceneObject }[] {
  const out: { id: ObjectId; identity?: string; visible: boolean; object: SceneObject }[] = [];
  const seen = new Set<string>();
  const walk = (s: Slide, depth: number, overrides: Slide[]): void => {
    forEachObject(s.objects, (o) => {
      if (seen.has(o.id)) return;
      seen.add(o.id);
      let visible = !o.hidden;
      let removed = false;
      // a sobrescrita do slide mais próximo vence
      for (const child of overrides) {
        if (child.removed?.includes(o.id)) removed = true;
        const ov = child.overrides?.[o.id];
        if (ov?.hidden !== undefined) {
          visible = !ov.hidden;
          break;
        }
      }
      if (!removed) out.push({ id: o.id, ...(o.identity ? { identity: o.identity } : {}), visible, object: o });
    });
    const from = s.inherits?.from;
    const parent = from ? byId.get(from)?.slide : undefined;
    if (parent && depth < 16) walk(parent, depth + 1, [...overrides, s]);
  };
  walk(slide, 0, []);
  return out;
}

/** Mostra/esconde um objeto num slide (no próprio objeto, se é dele; senão por sobrescrita). */
function setHidden(slide: Slide, oid: ObjectId, hidden: boolean): void {
  let own: SceneObject | undefined;
  forEachObject(slide.objects, (o) => {
    if (o.id === oid) own = o;
  });
  if (own) {
    if (hidden) own.hidden = true;
    else delete own.hidden;
    return;
  }
  slide.overrides ??= {};
  slide.overrides[oid] = { ...slide.overrides[oid], hidden };
}

/** O objeto convertido pela anotação (ou `null` = fica como está). */
function convertObject(
  o: Obj,
  spec: ItemSpec,
  style: Extract<ItemSpec, { type: 'texto' }> | undefined,
): SceneObject | null {
  const base = {
    id: o.id,
    name: o.name,
    x: o.x,
    y: o.y,
    w: o.w,
    h: o.h,
    ...(o.hidden ? { hidden: true } : {}),
    ...(o.identity ? { identity: o.identity } : {}),
    ...(o.visibleWhen ? { visibleWhen: o.visibleWhen } : {}),
  };
  switch (spec.type) {
    case 'alvo': {
      if (o.kind !== 'shape') return null;
      if (!spec.ring)
        return { ...base, kind: 'hotspot', ui: true, tags: ['choice'], ...(o.on ? { on: o.on } : {}) } as SceneObject;
      const { text: _text, ...rest } = o as Obj & { text?: unknown };
      return {
        ...rest,
        fill: { type: 'none' },
        line: {
          width: VITRINE_CONFIG.ringWidth,
          fill: { type: 'solid', color: VITRINE_CONFIG.ringColor },
          dash: 'dash',
        },
        hit: 'bounds',
        tags: ['choice'],
      } as unknown as SceneObject;
    }
    case 'alvoSair':
      return { ...o, tags: ['choice'] } as SceneObject;
    case 'contador':
    case 'quadro': {
      const st = runStyleOf(o, style);
      return {
        ...base,
        kind: 'control',
        control: { type: 'label', text: spec.type === 'quadro' ? spec.template : '', ...(st ? { style: st } : {}) },
      } as SceneObject;
    }
    case 'medidor':
      return { ...base, kind: 'control', control: { ...spec.meter } } as SceneObject;
    case 'veu': {
      const { text: _text, line: _line, ...rest } = o as Obj & { text?: unknown; line?: unknown };
      return { ...rest, fill: spec.fill, hit: 'none' } as unknown as SceneObject;
    }
    case 'imagem': {
      if (o.kind !== 'image') return null;
      return {
        ...o,
        image: {
          ...o.image,
          ...(spec.colorOps ? { colorOps: [...spec.colorOps] } : {}),
          ...(spec.crop ? { crop: { ...spec.crop } } : {}),
        },
      } as SceneObject;
    }
    case 'texto': {
      if (o.kind !== 'shape') return null;
      const next: Obj = { ...o };
      if (o.text) next['text'] = patchBody(o.text, spec);
      if (spec.fill) next['fill'] = spec.fill as Fill;
      if (spec.line) next['line'] = { width: spec.line.width, fill: { type: 'solid', color: spec.line.color } };
      if (spec.rot) next['rot'] = spec.rot;
      return next as SceneObject;
    }
  }
}

/** O estilo do rótulo: o do 1º trecho do texto que o núcleo montou, com a anotação `#estilo` por cima. */
function runStyleOf(o: Obj, spec: Extract<ItemSpec, { type: 'texto' }> | undefined): RunStyle | undefined {
  const base = o.kind === 'shape' ? firstRunStyle(o.text) : undefined;
  if (!base) return undefined;
  return {
    ...base,
    ...(spec?.font ? { font: spec.font } : {}),
    ...(spec?.size !== undefined ? { size: spec.size } : {}),
    ...(spec?.color ? { color: spec.color } : {}),
    ...(spec?.bold ? { bold: true } : {}),
    ...(spec?.fill?.type === 'solid' ? { highlight: withAlpha(spec.fill.color, 0.85) } : {}),
  };
}
