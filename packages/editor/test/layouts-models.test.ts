// @vitest-environment node
/**
 * V05 — MODELOS DE LAYOUT (docs/PLANO_F5.md V05, critério (c)): os 11 modelos (+ a Caixa padrão) validam,
 * passam na integridade, cada comportamento APARECE (a fala de exemplo do Slide Mestre, resolvida pelo
 * formato) e cada modelo reproduz a ANIMAÇÃO MEDIDA do estilo de origem — efeito, duração, atraso,
 * conferidos contra os números da análise (tabela `MEASURED`; sem pixel: DECISOES #19). Os números dos
 * jogos de verdade são conferidos de novo, com as cópias de `local/`, em `layouts-real.test.ts`.
 * Fixtures SINTÉTICAS (`vn`); nada dos jogos aqui.
 */
import {
  chatMessageId,
  checkProjectIntegrity,
  validateProject,
  type Effect,
  type LayoutDef,
  type LayoutEffect,
  type SceneObject,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { matchPreset } from '../src/animation/presets.ts';
import { createLayout } from '../src/doc/commands/layouts.ts';
import { sectionFiles } from '../src/doc/model.ts';
import { layoutSample } from '../src/layouts/sample.ts';
import { BASIC_LAYOUT_MODEL, GALLERY_MODELS, LAYOUT_MODELS, scaleLayout } from '../templates/layouts.ts';
import { run, vnDoc } from './doc-link-support.ts';

/**
 * A animação MEDIDA de cada estilo (origem: `local/analise/relatorios/`, privado — só os NÚMEROS vêm para
 * cá). `typewriter`: [presetId, subtipo, duração por letra (ms), intervalo entre letras (ms)]; `entrances`:
 * [papel/objeto, presetId, subtipo, duração (ms), depois de, atraso (ms)].
 */
const MEASURED: Readonly<
  Record<
    string,
    {
      typewriter: readonly [number, number, number, number] | null;
      entrances: readonly (readonly [string, number, number, number, 'start' | 'text', number])[];
      source: string;
    }
  >
> = {
  // SUB ep1 §2.1/§7: `ENTER Zoom (23/16) 100 ms` na "Dialogue", por letra a 10 % (1.271 efeitos no projeto)
  'caixa-inclinada': { typewriter: [23, 16, 100, 10], entrances: [], source: 'SUB estilo A' },
  // SUB ep1 §2.2: estilos B, C e D sem animação nas falas
  'texto-contornado': { typewriter: null, entrances: [], source: 'SUB estilo B' },
  balao: { typewriter: null, entrances: [], source: 'SUB estilo C' },
  'nome-fala': { typewriter: null, entrances: [], source: 'SUB estilo D' },
  // SUB ep1 §2.2/§7: "Wipe da esquerda 500 ms (preset=22 sub=8)" no texto (32 efeitos)
  rpg: { typewriter: null, entrances: [['Texto', 22, 8, 500, 'start', 0]], source: 'SUB estilo E' },
  // salve.md §5.2: Expandir (55) 250 ms por letra a 10 % (25 ms) + Esmaecer (10) 500 ms na tecla "após"
  'retrato-tecla': {
    typewriter: [55, 0, 250, 25],
    entrances: [['Tecla de avançar', 10, 0, 500, 'text', 0]],
    source: 'Salve, caixa padrão',
  },
  // salve.md §5.1 item 3: retrato/nome em cascata 0/250/500/750 ms (Esmaecer 500 ms) + a máquina de escrever
  julgamento: {
    typewriter: [55, 0, 250, 25],
    entrances: [
      ['Moldura do retrato', 10, 0, 500, 'start', 0],
      ['Faixa', 10, 0, 500, 'start', 250],
      ['Retrato', 10, 0, 500, 'start', 500],
      ['Nome', 10, 0, 500, 'start', 750],
      ['Tecla de avançar', 10, 0, 500, 'text', 0],
    ],
    source: 'Salve, Class Trial',
  },
  // salve.md §5.1 item 4: a mesma máquina de escrever; o "Z" virou ícone e esmaece após o texto
  celular: {
    typewriter: [55, 0, 250, 25],
    entrances: [['Ícone de avançar', 10, 0, 500, 'text', 0]],
    source: 'Salve, celular',
  },
  // salve.md §5.1 item 1 + §5.2: narração acumulada, mesma máquina de escrever e "Z"
  narracao: {
    typewriter: [55, 0, 250, 25],
    entrances: [['Tecla de avançar', 10, 0, 500, 'text', 0]],
    source: 'Salve, narração',
  },
  // jantar.md §5.10: nenhuma animação nas falas (a máquina de escrever é por duplicação de slides)
  pilula: { typewriter: null, entrances: [], source: 'JANTAR' },
  // genérico (sem origem medida): a mensagem nova esmaece em 250 ms
  conversa: { typewriter: null, entrances: [['Mensagem', 10, 0, 250, 'start', 0]], source: 'genérico' },
};

/** O efeito completo de um modelo (para a biblioteca reconhecer e dizer a duração). */
const full = (e: LayoutEffect): Effect => ({ ...e, target: { object: 'x' }, start: 'with', delay: 0 });

function nameOf(layout: LayoutDef, id: string): string {
  return (layout.objects ?? []).find((o) => o.id === id)?.name ?? id;
}

function built(id: string): LayoutDef {
  const m = GALLERY_MODELS.find((x) => x.id === id);
  if (!m) throw new Error(id);
  return m.build(m.id);
}

const find = (objects: readonly SceneObject[], id: string): SceneObject | undefined => objects.find((o) => o.id === id);
const textOf = (o: SceneObject | undefined): string =>
  o?.kind === 'shape' && o.text ? o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : '';

describe('V05 (c): os modelos de layout', () => {
  it('11 estilos (os 10 do PLANO + o chat genérico) e a Caixa padrão, com IDs e nomes únicos, sem nome de jogo', () => {
    expect(LAYOUT_MODELS).toHaveLength(11);
    expect(GALLERY_MODELS[0]).toBe(BASIC_LAYOUT_MODEL);
    const ids = GALLERY_MODELS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(GALLERY_MODELS.map((m) => m.name)).size).toBe(ids.length);
    const text = JSON.stringify(GALLERY_MODELS.map((m) => [m.name, m.description, m.build(m.id)]));
    expect(text).not.toMatch(
      /\b(SUB|Salve|JANTAR|Danganronpa|Persona|Comic Sans|Calibri|Cambria|Arial|Segoe|Trebuchet)\b/,
    );
    expect(Object.keys(MEASURED).sort()).toEqual(LAYOUT_MODELS.map((m) => m.id).sort());
  });

  for (const model of GALLERY_MODELS) {
    it(`${model.name}: inserido num projeto, valida e passa na integridade (o layout sem aviso)`, () => {
      const doc = vnDoc();
      const r = run(doc, createLayout, { model: model.id });
      const project = r.doc.project;
      expect(validateProject(project).ok).toBe(true);
      const issues = checkProjectIntegrity(project, sectionFiles(r.doc), { danglingSeverity: 'warning' });
      expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
      const at = (project.layouts ?? []).length - 1;
      expect(issues.filter((i) => i.path.startsWith(`$.layouts[${at}]`))).toEqual([]);
      const l = project.layouts?.[at] as LayoutDef;
      expect(l.behavior ?? 'adv').toBe(model.behavior);
      // as fontes livres do texto entram nas substituições (o build publica a fonte)
      for (const f of model.fonts) expect(project.fonts.substitutions[f]?.family).toBe(f);
      // objetos `layout:<id>/<n>`, vagas no topo
      for (const o of l.objects ?? []) expect(o.id).toMatch(new RegExp(`^layout:${l.id}/\\d+$`));
      const top = new Set((l.objects ?? []).map((o) => o.id));
      for (const s of l.slots ?? []) expect(top.has(s.object)).toBe(true);
      expect((l.slots ?? []).some((s) => s.role === 'dialogue')).toBe(true);
    });
  }

  it('cada COMPORTAMENTO aparece na fala de exemplo do Slide Mestre (resolvida pelo formato)', () => {
    const project = vnDoc().project;
    for (const model of GALLERY_MODELS) {
      const layout = built(model.id);
      const sample = layoutSample(project, layout);
      const dlg = (layout.slots ?? []).find((s) => s.role === 'dialogue')?.object as string;
      const spk = (layout.slots ?? []).find((s) => s.role === 'speaker')?.object;
      const objs = sample.slide.objects;
      const [a, b] = sample.characters;
      switch (model.behavior) {
        case 'adv': {
          expect(textOf(find(objs, dlg)), model.id).toContain('fala de exemplo');
          if (spk) expect(textOf(find(objs, spk)), model.id).toBe(a?.name);
          break;
        }
        case 'inline':
          expect(textOf(find(objs, dlg))).toMatch(new RegExp(`^${a?.name}: Esta é uma fala`));
          break;
        case 'nvl': {
          const page = find(objs, dlg) as ShapeObject;
          expect(page.text?.paragraphs).toHaveLength(3);
          expect(textOf(page)).toContain(`${b?.name}: E esta é a resposta`);
          // a letra só na fala NOVA (o parágrafo 3)
          const tw = sample.slide.timeline?.main[0]?.effects.find((e) => e.iterate?.type === 'letter');
          expect(tw?.target).toEqual({ object: dlg, paragraphs: [2, 2] });
          break;
        }
        case 'chat': {
          const msgs = sample.steps.map((s) => chatMessageId(layout.id, dlg, s.chain[0] as string));
          for (const id of msgs) expect(find(objs, id), id).toBeTruthy();
          // empilhadas para cima, a mais nova embaixo
          const ys = msgs.map((id) => (find(objs, id) as SceneObject).y);
          expect([...ys].sort((x, y) => x - y)).toEqual(ys);
          break;
        }
        case 'balloon': {
          const balloon = find(objs, dlg) as ShapeObject;
          const tpl = (layout.objects ?? []).find((o) => o.id === dlg) as ShapeObject;
          expect(textOf(balloon)).toContain('fala de exemplo');
          // foi para cima do sprite (âncora) — não ficou no lugar do modelo
          expect(balloon.x === tpl.x && balloon.y === tpl.y).toBe(false);
          break;
        }
      }
    }
  });

  for (const model of LAYOUT_MODELS) {
    const m = MEASURED[model.id];
    it(`${model.name}: animação medida (${m?.source})`, () => {
      const layout = built(model.id);
      const tw = layout.typewriter;
      if (!m?.typewriter) expect(tw).toBeUndefined();
      else {
        const [presetId, subtype, dur, letterMs] = m.typewriter;
        expect(tw?.letterMs).toBe(letterMs);
        expect(tw?.custom?.class).toBe('entr');
        expect(tw?.custom?.presetId).toBe(presetId);
        expect(tw?.custom?.presetSubtype).toBe(subtype);
        const match = matchPreset(full(tw?.custom as LayoutEffect));
        expect(match?.params.dur).toBe(dur);
      }
      const got = (layout.entrances ?? []).map((e) => {
        const match = matchPreset(full(e.effect));
        return [
          nameOf(layout, e.object),
          e.effect.presetId,
          e.effect.presetSubtype,
          match?.params.dur ?? -1,
          e.after ?? 'start',
          e.delayMs ?? 0,
        ];
      });
      expect(got).toEqual(m?.entrances.map((e) => [...e]));
    });
  }

  it('a máquina de escrever e a tecla do estilo padrão do Salve no RESOLVIDO: 25 ms por letra, Expandir 250 ms, tecla em (letras − 1) × 25 + 250', () => {
    const project = vnDoc().project;
    const layout = built('retrato-tecla');
    const sample = layoutSample(project, layout, 1);
    const effects = sample.slide.timeline?.main[0]?.effects ?? [];
    const tw = effects.find((e) => e.iterate?.type === 'letter') as Effect;
    expect(tw.iterate?.interval).toEqual({ ms: 25 });
    expect(matchPreset(tw)?.preset.key).toBe('entr.expand');
    const letters = 'Esta é uma fala de exemplo: o texto da fala aparece aqui.'.replace(/\s/g, '').length;
    const z = effects.find((e) => e.target.object === `layout:${layout.id}/5`) as Effect;
    expect(z.delay).toBe((letters - 1) * 25 + 250);
    expect(matchPreset(z)?.preset.key).toBe('entr.fade');
    // a cascata do julgamento: 0/250/500/750 ms desde o começo do grupo
    const trial = layoutSample(project, built('julgamento'), 1).slide.timeline?.main[0]?.effects ?? [];
    const cascade = ['/1', '/2', '/3', '/4'].map(
      (n) => trial.find((e) => e.target.object === `layout:julgamento${n}`)?.delay,
    );
    expect(cascade).toEqual([0, 250, 500, 750]);
  });

  it('modelo num palco de outro tamanho: posições e fontes escaladas', () => {
    const l = built('pilula');
    const big = scaleLayout(l, { w: 1280, h: 720 });
    const box = (big.objects ?? [])[0] as ShapeObject;
    const orig = (l.objects ?? [])[0] as ShapeObject;
    expect(box.x).toBeCloseTo((orig.x * 1280) / 960, 1);
    expect(box.text?.paragraphs[0]?.runs[0]?.size).toBeCloseTo((24 * 1280) / 960, 1);
    expect(scaleLayout(l, { w: 960, h: 540 })).toBe(l);
  });

  it('a amostra não toca no projeto e usa os personagens dele (com cor)', () => {
    const doc = vnDoc();
    const before = JSON.stringify(doc.project);
    const s = layoutSample(doc.project, built('pilula'));
    expect(JSON.stringify(doc.project)).toBe(before);
    expect(s.characters.map((c) => c.id)).toEqual(['ana', 'beto']);
    const name = (s.slide.objects as Slide['objects']).find((o) => o.id === 'layout:pilula/2') as ShapeObject;
    expect(name.fill).toEqual({ type: 'solid', color: '#D2486C' });
  });
});
