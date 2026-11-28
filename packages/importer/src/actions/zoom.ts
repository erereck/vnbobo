/**
 * W19 (PPTX-05/10): links do PowerPoint que VOLTAM — o Zoom de Seção/de Slide com "Voltar ao Zoom"
 * (`zmPr@returnToParent`) e a Apresentação Personalizada com "Mostrar e retornar" (`ppaction://customshow?id=N&
 * return=true`). No formato: `call` para o 1º slide e, no ÚLTIMO slide (visível) da seção / da apresentação, o avanço
 * genérico (`next`) vira `return` — com a pilha vazia o `return` cai no `next` (o `fallback` padrão), então quem
 * chega lá jogando em sequência continua como antes; quem veio pelo Zoom volta ao slide do Zoom (o menu).
 *
 * O Zoom: o PowerPoint grava o `mc:Choice` (`psez:sectionZmObj`/`pslz:sldZmObj`/`psuz:summaryZmObj`, namespaces que o
 * importador não "entende") e um `mc:Fallback` com uma imagem e um `hlinksldjump` — o importador usa o Fallback e,
 * antes, gravava só o `goto` (sem aviso: o fim da seção seguia para a seção seguinte). Aqui o hyperlink do Fallback é
 * reconhecido pelo `mc:Choice` irmão.
 *
 * Onde o "voltar" não cabe (o último slide avança sozinho — "Após" —, ou não tem avanço genérico que dê para trocar)
 * fica o aviso `action.approx` com o slide (W19, fechamento: o código próprio; antes o contorno `project.integrity`).
 * A Apresentação Personalizada com slides FORA de sequência (ex.: 62 e 20) não tem como ser reproduzida sem mudar o
 * formato: o link vai ao 1º slide dela (`goto`) e o aviso diz o que ficou de fora.
 *
 * Dono: grupo pipeline (W19).
 */
import { forEachObject, type Action, type SceneObject, type Slide, type SlideId } from '@vnbobo/format';
import type { ImportContext, SlideContext, WarningLocation } from '../context.ts';
import type { SlideEntry } from '../pkg/package.ts';
import { NS, attr, elements, type XElement } from '../pkg/xml.ts';

const ZOOM_OBJECTS: ReadonlySet<string> = new Set(['sldZmObj', 'sectionZmObj', 'summaryZmObj']);

/** Um caminho com volta: o 1º slide e os slides (em ordem) cujo ÚLTIMO visível recebe o `return`. */
export interface ReturnRegion {
  /** "Zoom de Seção", "Zoom de Slide", "apresentação personalizada «Galeria»". */
  label: string;
  entries: readonly SlideEntry[];
}

function findAll(el: XElement, pred: (e: XElement) => boolean, out: XElement[] = []): XElement[] {
  for (const c of elements(el)) {
    if (pred(c)) out.push(c);
    findAll(c, pred, out);
  }
  return out;
}

const truthy = (v: string | undefined): boolean => v === '1' || v === 'true';

/**
 * O Zoom cujo `mc:Fallback` contém este hyperlink (`hlinksldjump` para `target`), se ele tem "Voltar ao Zoom". `null`
 * = não é Zoom, ou é Zoom sem volta (o `goto` de sempre está certo).
 */
export function zoomReturnOf(hlink: XElement, slide: SlideContext, target: SlideId): ReturnRegion | null {
  let fb: XElement | null = hlink.parent;
  while (fb && !(fb.uri === NS.mc && fb.local === 'Fallback')) {
    if (fb.uri === NS.p && fb.local === 'spTree') return null;
    fb = fb.parent;
  }
  const choice = fb?.parent ? elements(fb.parent).find((e) => e.uri === NS.mc && e.local === 'Choice') : undefined;
  if (!choice) return null;
  const objs = findAll(choice, (e) => ZOOM_OBJECTS.has(e.local));
  if (!objs.length) return null;
  const pres = slide.file.pkg.presentation;
  const entries = slide.file.slides;
  const entryOf = (sldId: number | undefined): SlideEntry | undefined => entries.find((e) => e.sldId === sldId);
  const idOf = (e: SlideEntry | undefined): SlideId | null => (e ? slide.file.slideIdByIndex(e.index) : null);
  const sectionOf = (obj: XElement): { name: string; sldIds: number[] } | undefined => {
    const guid = attr(obj, 'sectionId')?.toUpperCase();
    return (pres.sections ?? []).find((s) => s.id !== undefined && s.id === guid);
  };
  const firstOf = (obj: XElement): SlideEntry | undefined =>
    obj.local === 'sldZmObj' ? entryOf(Number(attr(obj, 'sldId'))) : entryOf(sectionOf(obj)?.sldIds[0]);
  const match = objs.length === 1 ? objs[0] : objs.find((o) => idOf(firstOf(o)) === target);
  if (!match) return null;
  const zmPr = elements(match).find((e) => e.local === 'zmPr');
  if (!truthy(attr(zmPr, 'returnToParent'))) return null;
  if (match.local === 'sldZmObj') {
    const e = entries.find((x) => idOf(x) === target);
    return e ? { label: 'Zoom de Slide', entries: [e] } : null;
  }
  // seção: pelo GUID; sem ele (arquivo editado à mão), a seção do slide de destino
  const targetEntry = entries.find((x) => idOf(x) === target);
  const sec =
    sectionOf(match) ?? (targetEntry?.sectionIndex !== undefined ? pres.sections[targetEntry.sectionIndex] : undefined);
  if (!sec) return null;
  const list = sec.sldIds.map(entryOf).filter((e): e is SlideEntry => !!e);
  return list.length ? { label: `Zoom de Seção «${sec.name}»`, entries: list } : null;
}

/** `ppaction://customshow?id=N&return=true` → id e volta; `null` = não é apresentação personalizada. */
export function parseCustomShow(action: string): { id: string; back: boolean } | null {
  const m = /^ppaction:\/\/customshow\?(.*)$/i.exec(action.trim());
  if (!m) return null;
  // sem `URLSearchParams` (o núcleo é puro: sem DOM nem Node — `core-pure.test.ts`)
  const q = new Map(
    (m[1] ?? '').split('&').map((kv) => {
      const i = kv.indexOf('=');
      return i < 0 ? ([kv, ''] as const) : ([kv.slice(0, i), kv.slice(i + 1)] as const);
    }),
  );
  return { id: q.get('id') ?? '', back: truthy(q.get('return')) };
}

/**
 * As ações do link para a apresentação personalizada: `call` (com volta) ou `goto` para o 1º slide dela; a volta no
 * último slide quando os slides dela são uma SEQUÊNCIA do arquivo (o "próximo" do jogo percorre a mesma ordem); senão
 * `goto` + aviso (a ordem própria e a volta não cabem no formato).
 */
export function customShowActions(
  show: { id: string; back: boolean },
  slide: SlideContext,
  where: Omit<WarningLocation, 'chapter' | 'slideId'>,
): Action[] {
  const def = (slide.file.pkg.presentation.customShows ?? []).find((c) => c.id === show.id);
  const entries = (def?.sldIds ?? [])
    .map((n) => slide.file.slides.find((e) => e.sldId === n))
    .filter((e): e is SlideEntry => !!e);
  const first = entries[0] ? slide.file.slideIdByIndex(entries[0].index) : null;
  if (!def || !first) {
    slide.warn(
      'action.deadLink',
      `link para a apresentação personalizada ${def ? `«${def.name}» sem slides` : `${show.id} que não existe`}: o clique não faz nada`,
      where,
    );
    return [];
  }
  const label = `apresentação personalizada «${def.name}»`;
  if (sequential(entries)) {
    if (!show.back) return [{ do: 'goto', slide: first }];
    scheduleReturn(slide, { label, entries });
    return [{ do: 'call', slide: first }];
  }
  const nums = entries.map((e) => e.index).join(', ');
  slide.warn(
    'action.approx',
    `${label} (slides ${nums}): o link vai ao 1º slide dela (${entries[0]?.index}); a ordem própria${show.back ? ' e a volta a este slide' : ''} não ${show.back ? 'são reproduzidas' : 'é reproduzida'} — no jogo, a partir dele vale a ordem normal dos slides`,
    { ...where, data: { customShow: def.name, slides: entries.map((e) => e.index) } },
  );
  return [{ do: 'goto', slide: first }];
}

/**
 * Os slides seguem a ordem do arquivo como o "próximo" do jogo a percorre: posições seguidas, e de um slide VISÍVEL o
 * próximo não é oculto (o "próximo" de um visível pula os ocultos; o de um oculto vai ao seguinte — DECISOES #18b).
 */
function sequential(entries: readonly SlideEntry[]): boolean {
  for (let i = 0; i + 1 < entries.length; i++) {
    const a = entries[i] as SlideEntry;
    const b = entries[i + 1] as SlideEntry;
    if (b.index !== a.index + 1) return false;
    if (!a.hidden && b.hidden) return false;
  }
  return entries.length > 0;
}

/** Último slide visível já agendado por importação (dois Zooms para a mesma seção = um passo só). */
const scheduled = new WeakMap<ImportContext, Set<string>>();

/** Agenda o passo de projeto que põe a volta no último slide (visível) da região. */
export function scheduleReturn(slide: SlideContext, region: ReturnRegion): void {
  const ctx = slide.file.ctx;
  const visible = region.entries.filter((e) => !e.hidden);
  const last = visible[visible.length - 1] ?? region.entries[region.entries.length - 1];
  const lastId = last ? slide.file.slideIdByIndex(last.index) : null;
  if (!last || !lastId) return;
  let seen = scheduled.get(ctx);
  if (!seen) scheduled.set(ctx, (seen = new Set()));
  if (seen.has(lastId)) return;
  seen.add(lastId);
  const chapter = slide.file.chapter;
  ctx.defer(`volta: ${region.label} → ${lastId}`, (draft, c) => {
    const target = draft.sections.flatMap((s) => s.slides).find((s) => s.id === lastId);
    if (!target) return;
    const done = putReturn(target, draft.project.player?.kiosk === true);
    if (done.ok && !done.why) return;
    if (done.ok) {
      c.warnings.add(
        'action.approx',
        `${region.label}: no fim dela (slide ${last.index}) o toque volta ao slide de origem, mas ${done.why}`,
        { chapter, slideId: lastId, data: { returnTo: region.label, slide: last.index } },
      );
      return;
    }
    c.warnings.add(
      'action.approx',
      `${region.label}: "Voltar ao Zoom" não convertido no fim dela (slide ${last.index}) — ${done.why}; no jogo ele segue para o slide seguinte. Ponha nele um botão com a ação "Voltar"`,
      { chapter, slideId: lastId, data: { returnTo: region.label, slide: last.index } },
    );
  });
}

/** Troca o `next` de topo de uma lista por `return` (o `fallback` padrão é `next`). Devolve se trocou. */
function nextToReturn(list: Action[] | undefined): boolean {
  let changed = false;
  list?.forEach((a, i) => {
    if (a.do !== 'next') return;
    const { do: _do, ...rest } = a;
    void _do;
    list[i] = { ...rest, do: 'return' } as Action;
    changed = true;
  });
  return changed;
}

/**
 * Põe a volta no slide: o avanço de "tocar em qualquer lugar" e os botões "Próximo slide" (`next`) viram `return`. O
 * clique genérico (fora do quiosque, sem "tocar em qualquer lugar" — o runtime vai SEMPRE ao próximo, nunca às
 * `tapActions`) vira "tocar em qualquer lugar" com `return`; os objetos clicáveis ganham "Recebe Toque" (`ui`) para
 * continuar recebendo o clique (num slide de toque só os `ui` recebem). Com grupo "Ao Clicar" (o toque não o dispara
 * num slide de toque) ou avanço automático ("Após" — sempre `next`, FORMATO §5.1) a volta não cabe: `why`.
 */
export function putReturn(slide: Slide, kiosk: boolean): { ok: boolean; why?: string } {
  const adv = slide.advance;
  let ok = false;
  if (adv.tapAnywhere) {
    const list = adv.tapActions ? [...adv.tapActions] : [{ do: 'next' } as Action];
    if (nextToReturn(list)) {
      adv.tapActions = list;
      ok = true;
    }
  }
  const clickable: SceneObject[] = [];
  forEachObject(slide.objects, (o) => {
    if (nextToReturn(o.on?.click)) ok = true;
    let c = !!(o.on?.click?.length || o.on?.hover?.length);
    if (o.kind === 'shape')
      for (const p of o.text?.paragraphs ?? []) for (const r of p.runs) if (r.link?.click?.length) c = true;
    if (c) clickable.push(o);
  });
  const clickGroups =
    (slide.timeline?.main.some((g) => g.trigger === 'click') ?? false) ||
    (slide.timeline?.interactive?.length ?? 0) > 0;
  let generic = false;
  if (!adv.tapAnywhere && adv.onClick && !kiosk) {
    if (clickGroups) generic = true;
    else {
      adv.tapAnywhere = true;
      adv.tapActions = [{ do: 'return' }];
      for (const o of clickable) o.ui = true;
      ok = true;
    }
  }
  if (!ok)
    return {
      ok: false,
      why:
        adv.afterMs !== undefined
          ? 'ele avança sozinho ("Após")'
          : clickGroups
            ? 'ele tem animações "Ao Clicar"'
            : 'ele não avança com o toque nem com um botão "Próximo slide"',
    };
  // o toque no slide (com grupo "Ao Clicar") e o avanço automático continuam indo ao próximo
  if (generic)
    return { ok: true, why: 'o toque fora dos botões segue para o slide seguinte (ele tem animações "Ao Clicar")' };
  if (adv.afterMs !== undefined) return { ok: true, why: 'o avanço automático ("Após") segue para o slide seguinte' };
  return { ok: true };
}

/** Destino do `hlinksldjump` como `call` quando o link é de um Zoom com volta (agenda a volta). */
export function zoomJump(hlink: XElement, slide: SlideContext, target: SlideId): Action | null {
  const region = zoomReturnOf(hlink, slide, target);
  if (!region) return null;
  scheduleReturn(slide, region);
  return { do: 'call', slide: target };
}
