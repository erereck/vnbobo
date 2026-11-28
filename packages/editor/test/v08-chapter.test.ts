// @vitest-environment node
/**
 * V08 — ACEITAÇÃO DA F5, critério (a) no Node (docs/PLANO_F5.md, V08): o capítulo de teste escrito pelos MESMOS
 * comandos que a interface despacha (`v08-support.ts` — o roteiro do Edge `e2e/V08-chapter.ts` faz o mesmo com
 * teclado e mouse, contando as AÇÕES), conferido como seria GRAVADO:
 *
 * - 50+ falas (Nova Fala, colar 30 de uma vez = 1 entrada, NVL, chat, ramos), 3 personagens com expressões, 2 layouts
 *   novos (NVL + chat) além do ADV do modelo, 5 passos de movimento com Morph, 1 escolha com 2 ramos que voltam, música
 *   por zonas;
 * - **0 objetos de palco copiados** entre slides (cada fala vinculada = só `line` + sobrescritas; a desvinculada é a
 *   cópia DE PROPÓSITO e tem o MESMO palco), **≤ 600 bytes por fala sem sobrescrita** (JSON canônico);
 * - válido (com `{ f5: 'accept' }`), íntegro, a FAMÍLIA inteira resolvível, `@vnbobo/verify` sem erro;
 * - o cenário mudado no meio: as falas SEGUINTES acompanham e as de antes ficam; a herança restaurada; desfazer TUDO
 *   = o modelo (`toEqual`);
 * - "o palco nunca depende do caminho" (PLANO_F5 regra 6): o resolvido de cada slide é o mesmo resolvendo em
 *   QUALQUER ordem, num resolvedor novo (sem o cache do editor) — o jogo (`v08-play.test.ts`) confere no runtime.
 */
import { WEB_FONTS } from '@vnbobo/fonts';
import { createSlideResolver, serializeDocument, type SlideId } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { describe, expect, it } from 'vitest';
import { musicMap, musicZones } from '../src/doc/commands/music-zones.ts';
import { addLineHere } from '../src/doc/commands/speech.ts';
import { sectionFiles } from '../src/doc/model.ts';
import { resolvedOf, viewSlide } from '../src/doc/slide-view.ts';
import { novelaVisualVn } from '../templates/projects.ts';
import { f5Problems, stageShape } from './doc-link-support.ts';
import { backgroundOf, buildChapter, canonicalBytes, lineSlides, STEPS_AFTER } from './v08-support.ts';

const ch = buildChapter();
const doc = ch.doc;

describe('V08 (a) — o capítulo de teste escrito sem duplicar', () => {
  it('50+ falas, 3 personagens com expressões, ADV + NVL + chat, 5 passos com Morph, a escolha e as zonas', () => {
    const lines = lineSlides(doc);
    expect(lines.length).toBeGreaterThanOrEqual(50);
    expect(doc.project.characters.map((c) => c.id)).toEqual(['ana', 'beto', 'cora']);
    for (const c of doc.project.characters)
      expect(Object.keys(c.sprites ?? {}).sort()).toEqual(['bravo', 'feliz', 'triste']);
    const expressions = lines.filter((id) => !!doc.slides[id]?.line?.expression);
    expect(expressions.length).toBeGreaterThanOrEqual(3);
    // o retrato da vaga mostra a expressão (o resolvedor troca só a imagem da vaga)
    const ex = expressions[0] as SlideId;
    const portrait = resolvedOf(doc, ex)?.layout?.slots?.find((s) => s.role === 'portrait')?.object;
    const shown = viewSlide(doc, ex)?.objects.find((o) => o.id === portrait);
    // a vaga de retrato é uma forma com a imagem no preenchimento (ou uma imagem)
    const shownAsset =
      shown?.kind === 'image'
        ? shown.image.asset
        : shown?.kind === 'shape' && shown.fill.type === 'image'
          ? shown.fill.image.asset
          : null;
    expect(shownAsset).toBe(
      doc.project.characters.find((c) => c.id === doc.slides[ex]?.line?.speaker)?.sprites?.[
        doc.slides[ex]?.line?.expression as string
      ],
    );
    const behaviors = new Set(lines.map((id) => resolvedOf(doc, id)?.behavior));
    expect([...behaviors].sort()).toEqual(['adv', 'chat', 'nvl']);
    expect((doc.project.layouts ?? []).map((l) => l.id).sort()).toEqual(['conversa', 'fala', 'narracao']);
    expect(ch.steps).toHaveLength(5);
    for (const s of ch.steps) {
      const raw = doc.slides[s];
      expect(raw?.transition?.type).toBe('morph');
      expect(raw?.line).toBeUndefined();
      expect(raw?.objects).toEqual([]);
      expect(Object.keys(raw?.overrides ?? {})).toHaveLength(1);
    }
    // a escolha: os 2 botões levam aos ramos; o ramo A volta pela ação do toque; o B segue até a volta
    const choice = viewSlide(doc, ch.choice);
    const click = (oid: string) => JSON.stringify(choice?.objects.find((o) => o.id === oid)?.on?.click);
    expect(click('cap1.s4/3')).toBe(JSON.stringify([{ do: 'goto', slide: ch.branchA[0] }]));
    expect(click('cap1.s4/4')).toBe(JSON.stringify([{ do: 'goto', slide: ch.branchB[0] }]));
    expect(doc.slides[ch.branchA[1] as SlideId]?.advance.tapActions).toEqual([{ do: 'goto', slide: ch.merge }]);
    const order = doc.project.chapters[0]?.sections.flatMap((s) => s.slides) ?? [];
    expect(order.indexOf(ch.merge)).toBe(order.indexOf(ch.branchB[1] as SlideId) + 1);
    // as zonas de música: Tema (cena ADV), Noite (narração), silêncio na conversa
    const map = musicMap(doc);
    expect(musicZones(map).map((z) => z.track)).toEqual(['tema', 'noite']);
    expect(map.runOf(ch.base)?.track).toBe('tema');
    expect(map.runOf(ch.pasted.at(-1) as SlideId)?.track).toBe('tema');
    expect(map.runOf(ch.nvl[2] as SlideId)?.track).toBe('noite');
    expect(map.runOf(ch.chat[0] as SlideId)?.kind).toBe('silence');
  });

  it('0 objetos de palco copiados: cada fala vinculada é só `line` + sobrescritas (a desvinculada tem o MESMO palco)', () => {
    const linked = lineSlides(doc).filter((id) => !!doc.slides[id]?.inherits);
    expect(linked.length).toBeGreaterThanOrEqual(50);
    const copied = linked.filter((id) => (doc.slides[id]?.objects.length ?? 0) > 0);
    expect(copied).toEqual([]);
    // a desvinculada: cópia comum, sem herança, com os objetos — e o palco IGUAL ao de antes (a menos dos IDs)
    const before = (() => {
      const s = ch.store.getState();
      const h = s.history.past.length;
      s.undo();
      const shape = stageShape(s.doc as never, ch.unlinked);
      s.redo();
      expect(s.history.past.length).toBe(h);
      return shape;
    })();
    expect(doc.slides[ch.unlinked]?.inherits).toBeUndefined();
    expect(doc.slides[ch.unlinked]?.objects.length).toBeGreaterThan(0);
    expect(stageShape(doc, ch.unlinked)).toBe(before);
  });

  it('≤ 600 bytes por fala sem sobrescrita (JSON canônico); ≤ 1 KB com a pose copiada', () => {
    const lines = lineSlides(doc).filter((id) => !!doc.slides[id]?.inherits);
    const plain = lines.filter((id) => !doc.slides[id]?.overrides && !doc.slides[id]?.removed);
    const bytes = plain.map((id) => canonicalBytes(doc.slides[id] as never));
    expect(plain.length).toBeGreaterThanOrEqual(30);
    expect(Math.max(...bytes)).toBeLessThanOrEqual(600);
    const withPose = lines.filter((id) => !!doc.slides[id]?.overrides);
    for (const id of withPose) expect(canonicalBytes(doc.slides[id] as never), id).toBeLessThanOrEqual(1024);
    console.info(
      `[V08 (a)] ${lines.length} falas vinculadas: ${plain.length} sem sobrescrita (máx. ${Math.max(...bytes)} B), ${withPose.length} com sobrescrita`,
    );
  });

  it('válido com { f5: accept }, íntegro, a família inteira resolvível e @vnbobo/verify sem erro', () => {
    expect(f5Problems(doc, { orphans: true })).toEqual([]);
    const files = sectionFiles(doc);
    const report = verifyProject(doc.project, files, { freeFontFamilies: Object.keys(WEB_FONTS) });
    const errors = report.issues.filter((i) => i.severity === 'error');
    expect(errors.map((e) => `${e.code} ${e.slideId ?? ''}`)).toEqual([]);
    console.info(`[V08 (a)] verificador: ${JSON.stringify(report.counts)}`);
  });

  it('o cenário muda no meio: as falas SEGUINTES acompanham, as de antes ficam como estavam', () => {
    const order = lineSlides(doc);
    const at = order.indexOf(ch.sceneryAt);
    const newBg = backgroundOf(doc, ch.sceneryAt);
    expect(newBg).toContain('#203A5C');
    const old = backgroundOf(doc, ch.base);
    expect(old).not.toBe(newBg);
    // as falas ADV coladas daqui até o fim da cena acompanham; as de antes, não
    const after = ch.pasted.slice(ch.pasted.indexOf(ch.sceneryAt));
    for (const id of after) expect(backgroundOf(doc, id), id).toBe(newBg);
    for (const id of order.slice(0, at)) if (ch.adv.includes(id)) expect(backgroundOf(doc, id), id).toBe(old);
    // a herança restaurada: a fala volta a mostrar o que vem de cima (nenhuma sobrescrita do sprite)
    expect(doc.slides[ch.restored]?.overrides?.[ch.sprites.beto]).toBeUndefined();
  });

  it('os passos movem o sprite e a pose SEGUE nas falas de depois ("Daqui em diante"); cadeias ≤ 64', () => {
    const xOf = (id: SlideId, oid: string): number | undefined =>
      viewSlide(doc, id)?.objects.find((o) => o.id === oid)?.x;
    const first = ch.adv[STEPS_AFTER[0] + 2] as SlideId; // a fala com o passo logo depois (2 do modelo antes)
    const firstStep = ch.steps[0] as SlideId;
    expect(xOf(firstStep, ch.sprites.ana)).toBe(150);
    expect(xOf(first, ch.sprites.ana)).toBe(90);
    const order = lineSlides(doc);
    const afterStep = order[order.indexOf(first) + 1] as SlideId;
    expect(xOf(afterStep, ch.sprites.ana)).toBe(150);
    for (const id of lineSlides(doc)) expect((resolvedOf(doc, id)?.chain.length ?? 0) - 1).toBeLessThanOrEqual(64);
  });

  it('toda fala ESPERA o toque — também as criadas depois de um passo (e o colar a partir delas); só os passos saem sozinhos', () => {
    // V08: a Nova Fala depois de um passo copiava o avanço automático e o Morph do passo — 30 falas coladas viravam
    // "passos" que passavam sem o jogador ler (e o site travava num deles)
    const auto = lineSlides(doc).filter((id) => doc.slides[id]?.advance.tapAnywhere !== true);
    expect(auto).toEqual([]);
    const morphLines = lineSlides(doc).filter((id) => doc.slides[id]?.transition?.type === 'morph');
    expect(morphLines).toEqual([]);
    for (const s of ch.steps) expect(doc.slides[s]?.advance).toEqual({ onClick: false, afterMs: 0 });
  });

  it('"Escrever fala neste slide" num passo: a fala espera o toque (o Morph do movimento fica)', () => {
    const s = ch.store.getState();
    const step = ch.steps[0] as SlideId;
    expect(s.dispatch(addLineHere, { slide: step })).toBe(true);
    const raw = ch.store.getState().doc?.slides[step];
    expect(raw?.line).toBeDefined();
    expect(raw?.advance.tapAnywhere).toBe(true);
    expect(raw?.transition?.type).toBe('morph');
    ch.store.getState().undo();
    expect(ch.store.getState().doc?.slides[step]?.line).toBeUndefined();
  });

  it('o palco não depende do caminho: o resolvido de cada slide é o mesmo em QUALQUER ordem (resolvedor novo)', () => {
    const ids = Object.keys(doc.slides) as SlideId[];
    const fwd = createSlideResolver((id) => doc.slides[id]);
    const rev = createSlideResolver((id) => doc.slides[id]);
    const a = new Map(ids.map((id) => [id, serializeDocument(fwd.resolve(doc.project, id).slide)]));
    for (const id of [...ids].reverse())
      expect(serializeDocument(rev.resolve(doc.project, id).slide), id).toBe(a.get(id));
    // e o slide visto do editor (o cache dele, por referência)
    for (const id of ids) expect(serializeDocument(viewSlide(doc, id)), id).toBe(a.get(id));
  });

  it('cada gesto = uma entrada; colar 30 falas = 1 entrada; desfazer TUDO = o modelo do Novo projeto', () => {
    expect(ch.entries['paste']).toBe(1);
    expect(ch.entries['unlink']).toBe(1);
    expect(ch.entries['scenery']).toBe(2); // o tipo e a cor (Formatar Plano de Fundo)
    const s = ch.store.getState();
    while (s.canUndo()) ch.store.getState().undo();
    const { project, sections } = novelaVisualVn();
    const back = ch.store.getState().doc;
    expect(back?.project.chapters).toEqual(project.chapters);
    for (const f of sections) for (const sl of f.slides) expect(back?.slides[sl.id], sl.id).toEqual(sl);
    expect(Object.keys(back?.slides ?? {}).length).toBe(sections.reduce((n, f) => n + f.slides.length, 0));
  });
});
