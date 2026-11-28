/**
 * Regras da camada de visual novel (F5, FORMATO §5.3 — P03). O que já é da INTEGRIDADE
 * (`checkProjectIntegrity`: base inexistente, ciclo, cadeia > 64, sobrescrita/remoção órfã, chave que
 * não vale para o tipo, falante/âncora inexistentes, fala sem lugar) NÃO se repete aqui.
 *
 * Semântica sempre a do formato: o slide resolvido (`ProjectModel.resolutions`), `collectWorldTargets`
 * (o que o mundo alcança), `characterImage` (pelo resolvedor), `OVERRIDABLE_KEYS`/`overrideApplies`.
 * Cada coisa é citada onde está GRAVADA: ações de mundo no slide CRU (uma ação de objeto herdado
 * aparece uma vez, no slide que o define) ou no layout; sobrescritas no slide que as grava.
 *
 * | Código | Severidade | Quando |
 * |---|---|---|
 * | `vn.chainNearLimit` | aviso | fim de cadeia com ≥ 56 de 64 saltos |
 * | `vn.layoutUnused` | info | layout que nenhum slide usa |
 * | `vn.characterUnused` | info | (com layouts ou falas) personagem sem fala, sem a Fala v0 (etiqueta, "Nome:", cor), sem imagem em slide |
 * | `vn.portraitMissing` | aviso | vaga de retrato do layout e personagem sem imagem para a expressão |
 * | `vn.balloonNoAnchor` | aviso | fala em layout de balão sem `line.anchor` |
 * | `vn.overrideNoop` | info | sobrescrita igual ao valor herdado |
 * | `vn.worldOnLayoutSlot` | aviso | ação de mundo que ESCREVE num objeto de layout |
 * | `vn.worldPoseVsOverride` | aviso | `setPos` do mundo num objeto com pose por sobrescrita (`x`/`y`) |
 */
import {
  buildDependentsIndex,
  collectAssetIds,
  collectLayoutAssetIds,
  collectLayoutWorldTargets,
  collectWorldTargets,
  createSlideResolver,
  findObject,
  forEachAction,
  forEachLayoutAction,
  forEachObject,
  INHERITANCE_MAX_DEPTH,
  OVERRIDABLE_KEYS,
  overrideApplies,
  type Action,
  type ActionSite,
  type AssetId,
  type Character,
  type Fill,
  type LayoutDef,
  type ObjectId,
  type ObjectOverride,
  type ObjectRef,
  type ResolveContext,
  type SceneObject,
  type SlideId,
  type SlideResolver,
  type TextBody,
  type WorldTargets,
} from '@vnbobo/format';
import { VERIFY_CONFIG, VERIFY_CODES } from './config.ts';
import { isOnSlide, type ProjectModel } from './model.ts';
import { sameJson } from './same.ts';
import type { VerifyCode, VerifyIssue } from './types.ts';

function issue(
  code: VerifyCode,
  message: string,
  at: { slideId?: SlideId | undefined; objectId?: ObjectId | undefined; path?: string | undefined } = {},
): VerifyIssue {
  return {
    code,
    severity: VERIFY_CODES[code].severity,
    message,
    ...(at.slideId !== undefined ? { slideId: at.slideId } : {}),
    ...(at.objectId !== undefined ? { objectId: at.objectId } : {}),
    ...(at.path !== undefined ? { path: at.path } : {}),
  };
}

function listIds(ids: readonly string[]): string {
  const max = VERIFY_CONFIG.maxListedInMessage;
  return ids.length <= max ? ids.join(', ') : `${ids.slice(0, max).join(', ')} e mais ${ids.length - max}`;
}

function refText(ref: ObjectRef): string {
  return typeof ref === 'string' ? ref : `identidade "${ref.identity}"`;
}

/** O valor sobrescrito é igual ao herdado (com os padrões do formato para o que falta)? */
function sameAsInherited(key: keyof ObjectOverride, value: unknown, base: SceneObject): boolean {
  const b = base as unknown as Record<string, unknown>;
  switch (key) {
    case 'rot':
      return value === (b['rot'] ?? 0);
    case 'flipH':
    case 'flipV':
    case 'hidden':
      return value === (b[key] ?? false);
    case 'text':
    case 'line':
      return value === null ? b[key] === undefined : sameJson(value, b[key]);
    default:
      return sameJson(value, b[key]);
  }
}

function plainText(body: TextBody | null | undefined): string | undefined {
  return body ? body.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : undefined;
}

/** Nome comparável (sem acento, sem caixa, sem espaço sobrando) — o mesmo critério da Fala v0 do editor. */
function nameKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Etiqueta curta o bastante para ser um nome (as falas longas nem entram na comparação). */
const LABEL_MAX_CHARS = 64;

// ---------------------------------------------------------------------------
// Regras
// ---------------------------------------------------------------------------

function chainNearLimit(model: ProjectModel, out: VerifyIssue[]): void {
  const limit = VERIFY_CONFIG.chainNearLimitHops;
  let dependents: Map<SlideId, SlideId[]> | null = null;
  for (const [id, r] of model.resolutions) {
    const hops = r.chain.length - 1;
    if (hops < limit) continue;
    dependents ??= buildDependentsIndex(model.raw.values());
    if (dependents.get(id)?.length) continue; // o aviso vai no FIM da cadeia (onde a próxima fala entraria)
    const root = r.chain[r.chain.length - 1] as SlideId;
    out.push(
      issue(
        'vn.chainNearLimit',
        `cadeia de herança com ${hops} de ${INHERITANCE_MAX_DEPTH} saltos (a partir de ${root}): faltam ${INHERITANCE_MAX_DEPTH - hops} para o limite — para continuar encadeando, desvincule um slide do meio (Desvincular só a herança mantém layout e fala; numa página NVL/chat ela recomeça ali); a fala com clear zera só a página, não os saltos`,
        { slideId: id },
      ),
    );
  }
}

function layoutUnused(model: ProjectModel, out: VerifyIssue[]): void {
  const layouts = model.project.layouts ?? [];
  if (!layouts.length) return;
  const used = new Set<string>();
  for (const r of model.resolutions.values()) if (r.layout) used.add(r.layout.id);
  // slides cuja cadeia não resolve: o layout gravado conta (a integridade acusa a cadeia)
  for (const s of model.raw.values()) if (typeof s.layout === 'string') used.add(s.layout);
  layouts.forEach((l, i) => {
    if (!used.has(l.id))
      out.push(
        issue('vn.layoutUnused', `layout «${l.name}» (${l.id}) não é usado por nenhum slide`, {
          path: `project.json#$.layouts[${i}]`,
        }),
      );
  });
}

/** `#RRGGBB` (sem a transparência, maiúsculo) de um preenchimento sólido. */
function solidRgb(fill: Fill | undefined): string | undefined {
  return fill?.type === 'solid' ? fill.color.slice(0, 7).toUpperCase() : undefined;
}

/**
 * O projeto usa a camada de FALA da F5 (layouts de jogo ou alguma `line`)? Num projeto da F4 o
 * personagem é só uma ficha da Fala v0 (o editor reconhece o falante por etiqueta, prefixo e cor, de
 * jeitos que o verificador não reproduz): `vn.characterUnused` não roda — o relatório é o de antes.
 */
function usesDialogueLayer(model: ProjectModel): boolean {
  if (model.project.layouts?.length) return true;
  for (const s of model.raw.values()) if (s.line !== undefined) return true;
  return false;
}

function characterUnused(model: ProjectModel, out: VerifyIssue[]): void {
  const characters = model.project.characters;
  if (!characters.length || !usesDialogueLayer(model)) return;
  const speakers = new Set<string>();
  // Fala v0 (slides sem `line` num projeto que mistura as duas): a etiqueta com o nome, o prefixo
  // "Nome: fala" na caixa e a COR do personagem na etiqueta/no contorno da caixa (o `currentSpeakerOf`
  // do editor) — tudo sem acento/caixa
  const labels = new Set<string>();
  const colors = new Set<string>();
  const label = (body: TextBody | null | undefined): void => {
    const t = plainText(body);
    if (t === undefined) return;
    if (t.length <= LABEL_MAX_CHARS) labels.add(nameKey(t));
    const colon = t.indexOf(':');
    if (colon > 0 && colon <= LABEL_MAX_CHARS && !t.slice(0, colon).includes('\n'))
      labels.add(nameKey(t.slice(0, colon)));
  };
  const color = (fill: Fill | undefined): void => {
    const c = solidRgb(fill);
    if (c !== undefined) colors.add(c);
  };
  const labelsOf = (objects: readonly SceneObject[]): void =>
    forEachObject(objects, (o) => {
      if (o.kind !== 'shape' || !o.text) return;
      label(o.text);
      color(o.fill);
      color(o.line?.fill);
    });
  for (const s of model.raw.values()) {
    if (s.line?.speaker !== undefined) speakers.add(s.line.speaker);
    labelsOf(s.objects);
    for (const ov of Object.values(s.overrides ?? {})) {
      label(ov.text);
      color(ov.fill);
      color(ov.line?.fill);
    }
  }
  for (const l of model.project.layouts ?? []) labelsOf(l.objects ?? []);
  const left = characters
    .map((c, i) => ({ c, i }))
    .filter(
      ({ c }) =>
        !speakers.has(c.id) &&
        !labels.has(nameKey(c.name)) &&
        !(c.color !== undefined && colors.has(c.color.slice(0, 7).toUpperCase())),
    );
  if (!left.length) return;
  // as imagens no palco (pose, cenário) só para quem sobrou — e só até achar todas
  const wanted = new Set<AssetId>(
    left.flatMap(({ c }) => [c.icon, ...Object.values(c.sprites ?? {})]).filter((a) => a !== undefined),
  );
  const found = new Set<AssetId>();
  const look = (assets: Iterable<AssetId>): boolean => {
    for (const a of assets) if (wanted.has(a)) found.add(a);
    return found.size === wanted.size;
  };
  if (wanted.size) {
    let done = false;
    for (const l of model.project.layouts ?? []) if ((done = look(collectLayoutAssetIds(l)))) break;
    if (!done) for (const s of model.raw.values()) if (look(collectAssetIds(s))) break;
  }
  for (const { c, i } of left) {
    const images = [c.icon, ...Object.values(c.sprites ?? {})];
    if (images.some((a) => a !== undefined && found.has(a))) continue;
    out.push(
      issue(
        'vn.characterUnused',
        `personagem «${c.name}» (${c.id}) não fala em nenhum slide, nenhuma etiqueta tem o nome dele e as imagens dele não aparecem em nenhum slide`,
        { path: `project.json#$.characters[${i}]` },
      ),
    );
  }
}

/** Asset que nenhum projeto tem: o retrato "de teste" que mostra se a vaga apareceria. */
const PROBE_ASSET = '0000000000000000';

function portraitMissing(model: ProjectModel, out: VerifyIssue[]): void {
  let probe: { resolver: SlideResolver; ctx: ResolveContext } | null = null;
  for (const [id, r] of model.resolutions) {
    const line = r.line;
    const layout = r.layout;
    const who = line?.character;
    if (!line || !layout || !who || line.portrait !== undefined) continue;
    const slots = (layout.slots ?? []).filter(
      (s) => s.role === 'portrait' && (s.side === undefined || s.side === line.side),
    );
    if (!slots.length) continue;
    // a vaga apareceria se o personagem TIVESSE imagem? (o resolvedor decide: removida ou oculta por
    // sobrescrita da cadeia = o autor tirou o retrato de propósito, nada a acusar)
    probe ??= {
      resolver: createSlideResolver((x) => model.raw.get(x)),
      ctx: {
        stage: model.project.stage,
        layouts: model.project.layouts,
        characters: model.project.characters.map((c): Character => {
          const { sprites: _s, ...rest } = c;
          return { ...rest, icon: PROBE_ASSET };
        }),
      },
    };
    const shown = probe.resolver.resolve(probe.ctx, id).slide;
    for (const slot of slots) {
      const o = findObject(shown.objects, slot.object)?.object;
      if (!o || o.hidden) continue;
      const expr = line.expression !== undefined ? ` (expressão «${line.expression}»)` : '';
      out.push(
        issue(
          'vn.portraitMissing',
          `fala de «${who.name}» (${who.id})${expr} sem imagem: a vaga de retrato ${slot.object} do layout «${layout.name}» fica vazia — dê ao personagem um ícone ou a imagem da expressão`,
          { slideId: id, objectId: slot.object },
        ),
      );
    }
  }
}

function balloonNoAnchor(model: ProjectModel, out: VerifyIssue[]): void {
  for (const [id, r] of model.resolutions) {
    if (!r.line || r.behavior !== 'balloon' || !r.layout) continue;
    if (model.raw.get(id)?.line?.anchor !== undefined) continue; // âncora fora do palco = integridade
    if (!(r.layout.slots ?? []).some((s) => s.role === 'dialogue')) continue; // fala sem lugar = integridade
    out.push(
      issue(
        'vn.balloonNoAnchor',
        `fala num balão (layout «${r.layout.name}») sem âncora: o balão fica no lugar do modelo, sem apontar para quem fala`,
        { slideId: id },
      ),
    );
  }
}

function overrideNoop(model: ProjectModel, out: VerifyIssue[]): void {
  const report = (slideId: SlideId, oid: ObjectId, keys: readonly string[]): void => {
    if (keys.length)
      out.push(
        issue(
          'vn.overrideNoop',
          `sobrescrita igual ao valor herdado em ${oid} (${keys.join(', ')}): não muda nada — Restaurar herança limpa`,
          { slideId, objectId: oid },
        ),
      );
  };
  for (const [id, r] of model.resolutions) {
    // PALCO: as chaves que ESTE slide sobrescreve (`InheritedObject.overridden`) — o valor resolvido
    // aqui × o da base resolvida (a semântica é a do resolvedor; nada de reaplicar a sobrescrita)
    const baseId = r.chain[1];
    const base = baseId !== undefined ? model.slides.get(baseId) : undefined;
    if (base)
      for (const [oid, inh] of r.inherited) {
        if (!inh.overridden.length) continue;
        const now = findObject(r.slide.objects, oid)?.object;
        const before = findObject(base.objects, oid)?.object;
        if (!now || !before) continue;
        report(
          id,
          oid,
          OVERRIDABLE_KEYS.filter(
            (k) => inh.overridden.includes(k) && overrideApplies(before.kind, k) && sameProp(k, now, before),
          ),
        );
      }
    // LAYOUT: a vaga resolvida já recebeu a fala/tinta/retrato, então o herdado é o objeto do LAYOUT —
    // e só quando ninguém acima na cadeia sobrescreve o objeto (a sobrescrita gravada é o assunto aqui)
    const own = model.raw.get(id)?.overrides;
    if (!r.layout || !own) continue;
    for (const [oid, ov] of Object.entries(own)) {
      if (r.inherited.has(oid) || !r.layoutObjects.has(oid)) continue;
      if (r.chain.slice(1).some((c) => model.raw.get(c)?.overrides?.[oid] !== undefined)) continue;
      const before = findObject(r.layout.objects ?? [], oid)?.object;
      if (!before) continue;
      report(
        id,
        oid,
        OVERRIDABLE_KEYS.filter(
          (k) => ov[k] !== undefined && overrideApplies(before.kind, k) && sameAsInherited(k, ov[k], before),
        ),
      );
    }
  }
}

/** A propriedade é a mesma nos dois objetos (com os padrões do formato para o que falta)? */
function sameProp(key: keyof ObjectOverride, a: SceneObject, b: SceneObject): boolean {
  const value = (a as unknown as Record<string, unknown>)[key];
  // `text`/`line` ausentes = a sobrescrita `null` (tirou a propriedade)
  return sameAsInherited(key, value === undefined && (key === 'text' || key === 'line') ? null : value, b);
}

/** Onde há ações gravadas: cada slide CRU e cada layout (uma vez cada), com os alvos do mundo. */
interface ActionHolder {
  slideId?: SlideId;
  path?: string;
  targets: WorldTargets;
  each(fn: (a: Action, site: ActionSite) => void): void;
}

function holders(model: ProjectModel): ActionHolder[] {
  const out: ActionHolder[] = [];
  for (const s of model.raw.values())
    out.push({ slideId: s.id, targets: collectWorldTargets(s), each: (fn) => forEachAction(s, fn) });
  (model.project.layouts ?? []).forEach((l: LayoutDef, i) =>
    out.push({
      path: `project.json#$.layouts[${i}]`,
      targets: collectLayoutWorldTargets(l),
      each: (fn) => forEachLayoutAction(l, fn),
    }),
  );
  return out;
}

/** Alvos que uma ação de mundo ESCREVE (o resto de `collectWorldTargets` só lê). */
function writtenRefs(a: Action): readonly ObjectRef[] {
  switch (a.do) {
    case 'show':
    case 'hide':
      return a.targets;
    case 'setText':
    case 'setImage':
    case 'setPos':
      return [a.target];
    default:
      return [];
  }
}

function worldRules(model: ProjectModel, out: VerifyIssue[]): void {
  // poses por sobrescrita (passos de movimento): objeto do palco → slides que sobrescrevem `x`/`y`
  // (as chaves que cada slide sobrescreve vêm da resolução: `InheritedObject.overridden`)
  const poses = new Map<ObjectId, { slide: SlideId; x: boolean; y: boolean }[]>();
  for (const [sid, r] of model.resolutions)
    for (const [oid, inh] of r.inherited) {
      const x = inh.overridden.includes('x');
      const y = inh.overridden.includes('y');
      if (!x && !y) continue;
      const list = poses.get(oid) ?? [];
      list.push({ slide: sid, x, y });
      poses.set(oid, list);
    }
  const layoutIdentity = new Map<string, LayoutDef>();
  for (const [oid, e] of model.layoutObjects) {
    const identity = model.objects.get(oid)?.object.identity;
    if (identity !== undefined && !layoutIdentity.has(identity)) layoutIdentity.set(identity, e.layout);
  }
  if (!model.layoutObjects.size && !poses.size) return;
  const layoutOf = (ref: ObjectRef): LayoutDef | undefined =>
    typeof ref === 'string' ? model.layoutObjects.get(ref)?.layout : layoutIdentity.get(ref.identity);
  /** Objetos que respondem por uma referência do mundo: o ID, as cópias com ele na linhagem, ou a identidade. */
  const answering = (ref: ObjectRef): ObjectId[] =>
    typeof ref === 'string'
      ? [ref, ...(model.aliases.get(ref) ?? []).map((e) => e.object.id)]
      : (model.identities.get(ref.identity) ?? []).map((e) => e.object.id);
  const posed = (ref: ObjectRef): boolean => answering(ref).some((id) => poses.has(id));

  for (const h of holders(model)) {
    // filtro barato pelos alvos do mundo; depois, só as ações que ESCREVEM
    const ids = [...h.targets.objects];
    const idents = [...h.targets.identities];
    const touchesLayout =
      model.layoutObjects.size > 0 &&
      (ids.some((id) => model.layoutObjects.has(id)) || idents.some((i) => layoutIdentity.has(i)));
    const touchesPose =
      poses.size > 0 && (ids.some((id) => posed(id)) || idents.some((identity) => posed({ identity })));
    if (!touchesLayout && !touchesPose) continue;
    h.each((a, site) => {
      for (const ref of writtenRefs(a)) {
        const at = { slideId: h.slideId, objectId: site.objectId, path: h.path };
        const layout = touchesLayout ? layoutOf(ref) : undefined;
        if (layout)
          out.push(
            issue(
              'vn.worldOnLayoutSlot',
              `ação de mundo «${a.do}» em ${refText(ref)} (objeto do layout «${layout.name}»): o estado do mundo fica por cima da fala em todas as falas seguintes que usam o layout, até o fim do capítulo — para mudar só uma fala, use uma sobrescrita no slide`,
              at,
            ),
          );
        if (a.do !== 'setPos' || !touchesPose) continue;
        const conflicts = answering(ref)
          .flatMap((id) => poses.get(id) ?? [])
          .filter((p) => (a.x !== undefined && p.x) || (a.y !== undefined && p.y));
        if (!conflicts.length) continue;
        const slides = [...new Set(conflicts.map((p) => p.slide))].sort(
          (x, y) => (model.order.get(x) ?? 0) - (model.order.get(y) ?? 0),
        );
        out.push(
          issue(
            'vn.worldPoseVsOverride',
            `setPos do mundo em ${refText(ref)} e pose por sobrescrita (x/y) em ${listIds(slides)}: o mundo é aplicado depois da herança e anula esses passos de movimento — mova pelos passos (sobrescrita) ou tire o setPos`,
            // ação de "Ao Entrar" (sem objeto dono): o achado aponta o objeto MOVIDO, se ele está no slide
            site.objectId === undefined &&
              h.slideId !== undefined &&
              typeof ref === 'string' &&
              isOnSlide(model, h.slideId, ref)
              ? { ...at, objectId: ref }
              : at,
          ),
        );
      }
    });
  }
}

/** Todas as regras da F5 (vazio num projeto sem nada da F5: sem layouts, falas, vínculos nem sobrescritas). */
export function checkVn(model: ProjectModel): VerifyIssue[] {
  const out: VerifyIssue[] = [];
  chainNearLimit(model, out);
  layoutUnused(model, out);
  characterUnused(model, out);
  portraitMissing(model, out);
  balloonNoAnchor(model, out);
  overrideNoop(model, out);
  worldRules(model, out);
  return out;
}
