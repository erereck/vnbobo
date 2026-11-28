// @vitest-environment node
/**
 * V05 com os JOGOS DE VERDADE (cópias de `local/projects` numa pasta temporária; `skipIf` sem elas — CLAUDE.md
 * #3): nada daqui entra no repositório além dos NÚMEROS.
 *
 * - critério (d): "Criar layout a partir da seleção" num slide do Ato II do Salve dá as 5 vagas (com o
 *   retrato) e a máquina de escrever/entrada do "Z" tiradas da timeline — e aplicado à sequência, o palco
 *   resolvido de cada fala tem a MESMA caixa (objeto a objeto, a menos dos IDs) e a fala dela;
 * - critério (c), conferência de volta: as animações MEDIDAS que os modelos reproduzem (`templates/layouts.ts`)
 *   são as que os projetos importados têm de fato (efeito, duração, intervalo, "após"), e o JANTAR não anima as
 *   falas.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Effect, Project, SceneObject, SectionFile, ShapeObject, Slide, SlideId } from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import { matchPreset } from '../src/animation/presets.ts';
import { layoutFromSelection, planLayoutFromSelection, suggestScene } from '../src/doc/commands/layouts.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { layoutModel } from '../templates/layouts.ts';
import { f5Problems, run } from './doc-link-support.ts';
import { LOCAL_PROJECTS } from './support.ts';

const temps: string[] = [];
afterAll(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true });
});

/** Cópia (sem as imagens) e o documento inteiro carregado. */
function loadCopy(id: string): EditorDoc | null {
  const src = join(LOCAL_PROJECTS, id);
  if (!existsSync(join(src, 'project.json'))) return null;
  const tmp = mkdtempSync(join(tmpdir(), `vnbobo-v05-${id}-`));
  temps.push(tmp);
  for (const name of readdirSync(src))
    if (name !== 'assets') cpSync(join(src, name), join(tmp, name), { recursive: true });
  const project = JSON.parse(readFileSync(join(tmp, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(tmp, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, sections);
}

const HAS = (id: string): boolean => existsSync(join(LOCAL_PROJECTS, id, 'project.json'));

function allSlides(doc: EditorDoc): Slide[] {
  return doc.project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides)).map((id) => doc.slides[id] as Slide);
}

const effectsOf = (s: Slide): Effect[] => s.timeline?.main.flatMap((g) => g.effects) ?? [];
const textOf = (o: SceneObject | undefined): string =>
  o?.kind === 'shape' && o.text ? o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : '';
const isImageFill = (o: SceneObject): boolean => o.kind === 'shape' && o.fill.type === 'image';

/**
 * O kit da caixa PADRÃO do Salve num slide: o texto da fala e o nome (papéis marcados pelo importador), o
 * retrato (forma com imagem), a caixa (forma sem texto em volta do texto) e a tecla "Z" (o alvo do esmaecer
 * "após" a máquina de escrever) — o que a pessoa seleciona.
 */
function salveKit(s: Slide): { ids: string[]; dialogue: string; z: string } | null {
  if (s.inherits) return null;
  const top = s.objects;
  const dialogue = top.find((o) => o.kind === 'shape' && o.text?.role === 'dialogue');
  const speaker = top.find((o) => o.kind === 'shape' && o.text?.role === 'speaker');
  const portrait = top.find(isImageFill);
  if (!dialogue || !speaker || !portrait) return null;
  const fx = effectsOf(s);
  const tw = fx.find((e) => e.target.object === dialogue.id && e.iterate?.type === 'letter' && e.presetId === 55);
  const z = tw ? fx[fx.indexOf(tw) + 1] : undefined;
  if (!tw || !z || z.start !== 'after' || z.presetId !== 10) return null;
  const cx = dialogue.x + dialogue.w / 2;
  const cy = dialogue.y + dialogue.h / 2;
  const box = top.find(
    (o) =>
      o.kind === 'shape' &&
      !textOf(o) &&
      !isImageFill(o) &&
      o.x <= cx &&
      o.x + o.w >= cx &&
      o.y <= cy &&
      o.y + o.h >= cy,
  );
  if (!box || !top.some((o) => o.id === z.target.object)) return null;
  return {
    ids: [box.id, portrait.id, speaker.id, dialogue.id, z.target.object],
    dialogue: dialogue.id,
    z: z.target.object,
  };
}

describe.skipIf(!HAS('salve'))('Salve (cópia): Criar layout a partir da seleção num slide do Ato II', () => {
  it('5 vagas (com o retrato), Expandir por letra 250 ms a 25 ms e o "Z" esmaecendo 500 ms depois do texto', () => {
    const doc = loadCopy('salve') as EditorDoc;
    const act2 = doc.project.chapters
      .flatMap((c) => c.sections)
      .find((s) => /II/.test(s.title) && !/III/.test(s.title));
    expect(act2, 'seção do Ato II').toBeTruthy();
    const slide = act2!.slides.map((id) => doc.slides[id] as Slide).find((s) => s && salveKit(s));
    expect(slide, 'um slide do Ato II com a caixa padrão').toBeTruthy();
    const kit = salveKit(slide!)!;
    const plan = planLayoutFromSelection(doc, slide!.id, kit.ids);
    expect(plan.slots.map((s) => s.role).sort()).toEqual(['advance', 'box', 'dialogue', 'portrait', 'speaker']);
    expect(plan.split).toBe(false);
    expect(plan.typewriter?.letterMs).toBe(25);
    const custom = plan.typewriter?.custom;
    const m = custom ? matchPreset({ ...custom, target: { object: 'x' }, start: 'with', delay: 0 }) : null;
    expect([m?.preset.key, m?.params.dur]).toEqual(['entr.expand', 250]);
    expect(plan.entrances).toBe(1);

    const r = run(doc, layoutFromSelection, { slide: slide!.id, ids: kit.ids, id: 'salve-padrao', apply: 'sequence' });
    const l = r.doc.project.layouts?.find((x) => x.id === 'salve-padrao');
    const z = l?.entrances?.[0];
    const zm = z ? matchPreset({ ...z.effect, target: { object: 'x' }, start: 'with', delay: 0 }) : null;
    expect([zm?.preset.key, zm?.params.dur, z?.after, z?.delayMs ?? 0]).toEqual(['entr.fade', 500, 'text', 0]);
    expect(f5Problems(r.doc)).toEqual([]);
    const converted = Object.values(r.doc.slides).filter((s) => s.layout === 'salve-padrao');
    expect(converted.length).toBeGreaterThan(1);
    console.log(`[V05] Salve: layout de 5 vagas aplicado a ${converted.length} slides da sequência de ${slide!.id}`);
    // o palco de cada fala convertida: a MESMA caixa (objeto a objeto, a menos dos IDs) e a fala dela
    const slotObject = (role: string): string => l?.slots?.find((x) => x.role === role)?.object as string;
    const near = (a: SceneObject, b: SceneObject): boolean => Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1;
    for (const s of converted) {
      const before = doc.slides[s.id] as Slide;
      const after = viewSlide(r.doc, s.id) as Slide;
      const mine = after.objects.filter((o) => o.id.startsWith('layout:'));
      expect(mine.length).toBe(5);
      // cada peça do layout no MESMO lugar, com o MESMO preenchimento e contorno da peça do slide de antes
      for (const o of mine) {
        if (o.id === slotObject('portrait') || o.id === slotObject('speaker')) continue; // dependem da fala
        const a = before.objects.find((x) => x.kind === o.kind && near(x, o) && Math.abs(x.w - o.w) <= 1) as
          ShapeObject | undefined;
        expect(a, `${s.id}: ${o.name}`).toBeTruthy();
        const b = o as ShapeObject;
        // a caixa de TEXTO cresce com o texto no PowerPoint (a altura acompanha a fala): só a largura conta
        const h = o.id === slotObject('dialogue') ? null : [b.h, a!.h];
        expect([b.w, h?.[0], b.fill?.type, b.line]).toEqual([a!.w, h?.[1], a!.fill?.type, a!.line]);
      }
      // a fala dela na vaga Fala
      const text = textOf(mine.find((o) => o.id === slotObject('dialogue')));
      const orig = before.objects.find((o) => o.kind === 'shape' && o.text?.role === 'dialogue');
      expect(text).toBe(textOf(orig));
    }
  });
});

describe('a animação MEDIDA dos modelos = a dos jogos importados (cópias)', () => {
  it.skipIf(!HAS('subteste'))(
    'SUB: o texto da fala com Zoom por letra, 100 ms a 10 % (o modelo "Caixa inclinada"); o estilo E com Revelar da esquerda 500 ms',
    () => {
      const doc = loadCopy('subteste') as EditorDoc;
      const counts = new Map<string, number>();
      let wipe = 0;
      for (const s of allSlides(doc)) {
        const dlg = new Set(
          s.objects.filter((o) => o.kind === 'shape' && o.text?.role === 'dialogue').map((o) => o.id),
        );
        for (const e of effectsOf(s)) {
          if (!dlg.has(e.target.object)) continue;
          const m = matchPreset(e);
          const key = `${e.presetId}/${e.presetSubtype}/${m?.params.dur}/${JSON.stringify(e.iterate?.interval ?? null)}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
          if (e.presetId === 22 && e.presetSubtype === 8 && m?.params.dur === 500 && !e.iterate) wipe++;
        }
      }
      const top = [...counts].sort((a, b) => b[1] - a[1])[0];
      expect(top?.[0]).toBe('23/16/100/{"fraction":0.1}');
      const tw = layoutModel('caixa-inclinada')!.build('x').typewriter!;
      expect([tw.custom?.presetId, tw.custom?.presetSubtype, tw.letterMs]).toEqual([23, 16, 100 * 0.1]);
      expect(wipe).toBeGreaterThanOrEqual(20);
      const e = layoutModel('rpg')!.build('x').entrances![0]!;
      expect([e.effect.presetId, e.effect.presetSubtype]).toEqual([22, 8]);
      console.log(
        `[V05] SUB: ${top?.[1]} falas com Zoom por letra (100 ms, 10 %); ${wipe} com Revelar da esquerda 500 ms`,
      );
    },
  );

  it.skipIf(!HAS('salve'))(
    'Salve: Expandir por letra 250 ms a 10 % + Esmaecer 500 ms "após" (o "Z" no fim do texto); a cascata 0/250/500/750',
    () => {
      const doc = loadCopy('salve') as EditorDoc;
      let tw = 0;
      let zAfter = 0;
      let cascade = 0;
      for (const s of allSlides(doc)) {
        const fx = effectsOf(s);
        for (let i = 0; i < fx.length; i++) {
          const e = fx[i] as Effect;
          const m = matchPreset(e);
          if (e.presetId === 55 && m?.params.dur === 250 && 'fraction' in (e.iterate?.interval ?? {})) {
            tw++;
            const next = fx[i + 1];
            if (next && next.presetId === 10 && next.start === 'after' && matchPreset(next)?.params.dur === 500)
              zAfter++;
          }
        }
        const fades = fx
          .filter((e) => e.presetId === 10 && e.class === 'entr' && e.start === 'with')
          .map((e) => e.delay);
        if ([0, 250, 500, 750].every((d) => fades.includes(d))) cascade++;
      }
      expect(tw).toBeGreaterThan(600);
      expect(zAfter / tw).toBeGreaterThan(0.85);
      expect(cascade).toBeGreaterThan(0);
      const model = layoutModel('retrato-tecla')!.build('x');
      expect(model.typewriter?.letterMs).toBe(25);
      console.log(
        `[V05] Salve: ${tw} máquinas de escrever (Expandir 250 ms, 10 %), ${zAfter} com o "Z" esmaecendo após; ${cascade} slides com a cascata`,
      );
    },
  );

  it.skipIf(!HAS('jantar'))('JANTAR: nenhuma animação nas caixas de fala (o modelo "Pílula" não anima)', () => {
    const doc = loadCopy('jantar') as EditorDoc;
    let dialogues = 0;
    let animated = 0;
    for (const s of allSlides(doc)) {
      const dlg = new Set(s.objects.filter((o) => o.kind === 'shape' && o.text?.role === 'dialogue').map((o) => o.id));
      dialogues += dlg.size;
      animated += effectsOf(s).filter((e) => dlg.has(e.target.object) && e.iterate).length;
    }
    expect(dialogues).toBeGreaterThan(700);
    expect(animated).toBe(0);
    const pill = layoutModel('pilula')!.build('x');
    expect(pill.typewriter).toBeUndefined();
    expect(pill.entrances).toBeUndefined();
  });
});

describe.skipIf(!HAS('jantar'))('JANTAR (cópia, Fala v0): Nova Fala na cena… sugere a cena de ANTES do corte', () => {
  it('nos cortes A-B-A pelo CENÁRIO (fundo + imagens de tela cheia), a sugestão do fim da cena B cai na cena A', () => {
    const doc = loadCopy('jantar') as EditorDoc;
    const order = orderedSlideIds(doc.project);
    const { w, h } = doc.project.stage;
    const asset = (o: SceneObject): string | null =>
      o.kind === 'image' ? o.image.asset : o.kind === 'shape' && o.fill.type === 'image' ? o.fill.image.asset : null;
    /** O cenário do slide: o fundo e as imagens de tela cheia (a pose dos sprites não muda a cena). */
    const scenery = (id: SlideId): string => {
      const s = doc.slides[id] as Slide;
      const full = s.objects.filter((o) => o.w >= w * 0.9 && o.h >= h * 0.9 && asset(o)).map((o) => asset(o));
      return `${JSON.stringify(s.background)}|${full.sort().join(',')}`;
    };
    let cuts = 0;
    let hits = 0;
    for (let i = 2; i < order.length; i++) {
      const id = order[i] as SlideId;
      const prev = order[i - 1] as SlideId;
      if (scenery(id) === scenery(prev)) continue;
      // corte em `id`: a cena de antes da cena de `prev` é a MESMA de `id`? (A-B-A)
      let j = i - 1;
      while (j > 0 && scenery(order[j - 1] as SlideId) === scenery(prev)) j--;
      const before = j > 0 ? (order[j - 1] as SlideId) : null;
      if (!before || scenery(before) !== scenery(id)) continue;
      cuts++;
      // a pessoa está no fim da cena B e quer voltar à A
      const sug = suggestScene(doc, prev);
      if (sug && scenery(sug) === scenery(id)) hits++;
    }
    // e a sugestão nunca é um slide da MESMA cena (antes, 558 das 773 falas com sugestão: a pose de um sprite
    // mudava a chave da cena)
    let same = 0;
    let suggested = 0;
    for (const id of order) {
      if (doc.slides[id]?.kind !== 'dialogue') continue;
      const sug = suggestScene(doc, id);
      if (!sug) continue;
      suggested++;
      if (scenery(sug) === scenery(id)) same++;
    }
    console.log(
      `[V05] JANTAR: ${cuts} cortes A-B-A, ${hits} com a sugestão certa; ${suggested} falas com sugestão, ${same} da mesma cena`,
    );
    expect(cuts).toBeGreaterThanOrEqual(31); // a análise contou 31 cortes A-B-A no original
    expect(hits).toBe(cuts);
    expect(suggested).toBeGreaterThan(700);
    expect(same).toBe(0);
  });
});
