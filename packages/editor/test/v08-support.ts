/**
 * Apoio dos testes de ACEITAÇÃO da F5 (V08 — docs/PLANO_F5.md, V08 (a)): o **capítulo de teste** escrito pelos MESMOS
 * comandos que a interface despacha (o roteiro do Edge, `e2e/V08-chapter.ts`, faz o mesmo com teclado e mouse), a
 * partir do modelo "Novela visual" do Novo projeto (`novelaVisualVn`) — tudo SINTÉTICO (nomes, textos, imagens e
 * músicas inventados; nada dos jogos — CLAUDE.md #3):
 *
 * - 3 personagens (Ana, Beto e Cora — nova) com 4 imagens cada (padrão + feliz/bravo/triste) e a vaga de RETRATO no
 *   layout "Caixa padrão" (a expressão aparece);
 * - 2 layouts além do ADV do modelo: NVL ("Narração") e chat ("Conversa"), modelos da V05;
 * - a cena ADV: os sprites da Ana e do Beto no palco da base; 14 falas pela Nova Fala (3 com expressão), 5 PASSOS de
 *   movimento com Morph (o sprite arrastado com "Daqui em diante"), 30 falas COLADAS de uma vez (o Modo Roteiro);
 * - o cenário muda NO MEIO (fundo com "Daqui em diante") e as falas seguintes acompanham; um sprite movido "Só nesta
 *   fala" e a herança RESTAURADA; uma fala DESVINCULADA;
 * - uma página NVL (6 falas, a 4ª com página nova) e uma conversa de chat (5 mensagens);
 * - 1 ESCOLHA com 2 ramos que VOLTAM (o slide de escolha do modelo: "Ir ao parque" → ramo A, "Ouvir de novo" → ramo B;
 *   a última fala do ramo A vai para a fala de volta; o ramo B segue até ela) — as falas dos ramos pela "Nova Fala na
 *   cena…";
 * - música por ZONAS: "Tema" da 1ª fala até o fim da cena ADV, "Noite" na narração, silêncio na conversa.
 */
import {
  serializeDocument,
  type AssetEntry,
  type AssetId,
  type LineRun,
  type ObjectId,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { addCharacter } from '../src/doc/commands/project.ts';
import { setLink, setSlideActions } from '../src/doc/commands/actions.ts';
import { setCharacterImages, setLineExpression } from '../src/doc/commands/characters.ts';
import { setBackground } from '../src/doc/commands/format.ts';
import { insertImage } from '../src/doc/commands/insert.ts';
import { createLayout, insertLayoutObject, newLineInScene, newSlideWithLayout } from '../src/doc/commands/layouts.ts';
import { newStep, restoreInheritance, unlink } from '../src/doc/commands/link.ts';
import { addTrack } from '../src/doc/commands/music.ts';
import { newMusicZone, stopMusicHere } from '../src/doc/commands/music-zones.ts';
import { transformObjects } from '../src/doc/commands/objects.ts';
import { newLine, setLineMeta, setLineSpeaker, setLineText } from '../src/doc/commands/speech.ts';
import type { DocCommand } from '../src/doc/command.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { setEditScope, viewSlide, type EditScope } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { parseScript } from '../src/script/parse.ts';
import { pasteSteps } from '../src/script/paste.ts';
import { planPaste } from '../src/script/plan.ts';
import { novelaVisualVn } from '../templates/projects.ts';
import { assetId, imageEntry } from './characters-support.ts';
import { seqUlid } from './support.ts';

/** Os personagens do capítulo (Ctrl+1/2/3). */
export const WHO = ['ana', 'beto', 'cora'] as const;
export type Who = (typeof WHO)[number];
export const EXPRESSIONS = ['feliz', 'bravo', 'triste'] as const;

/** Imagens SINTÉTICAS (só a entrada do manifesto): padrão + 3 expressões por personagem. */
export const IMAGES: Record<Who, { icon: AssetId } & Record<(typeof EXPRESSIONS)[number], AssetId>> = {
  ana: { icon: assetId(801), feliz: assetId(802), bravo: assetId(803), triste: assetId(804) },
  beto: { icon: assetId(811), feliz: assetId(812), bravo: assetId(813), triste: assetId(814) },
  cora: { icon: assetId(821), feliz: assetId(822), bravo: assetId(823), triste: assetId(824) },
};
export const AUDIO = { tema: 'a0f0000000000a01', noite: 'a0f0000000000a02' } as const;

function audioEntry(id: string, name: string): AssetEntry {
  return {
    kind: 'audio',
    mime: 'audio/wav',
    file: `assets/${id}.wav`,
    bytes: 4096,
    durationMs: 1500,
    originalName: name,
    origin: [{ file: name }],
  };
}

/** Quem fala nas 14 falas da cena ADV (depois das 2 do modelo): trocas de falante nos 3 personagens. */
export const ADV_SCRIPT: readonly Who[] = [
  'ana',
  'ana',
  'beto',
  'cora',
  'cora',
  'ana',
  'beto',
  'beto',
  'ana',
  'cora',
  'ana',
  'beto',
  'beto',
  'ana',
];
/** Depois de quais falas da cena ADV (índice em `ADV_SCRIPT`) entra um passo de movimento (3 aqui + 2 no colado). */
export const STEPS_AFTER = [3, 7, 11] as const;
/** As falas com expressão (índice em `ADV_SCRIPT` → expressão). */
export const EXPRESSION_AT: Readonly<Record<number, (typeof EXPRESSIONS)[number]>> = {
  1: 'feliz',
  5: 'bravo',
  9: 'triste',
};

/** As 30 falas COLADAS (roteiro "Nome: fala"; uma expressão, um travessão e acentos/maiúsculas diferentes). */
export function pastedScript(): string {
  const lines: string[] = [];
  const names = ['Ana', 'Beto', 'Cora', 'ANA', 'beto', 'Córa'];
  for (let i = 1; i <= 30; i++) {
    const n = names[i % names.length] as string;
    lines.push(i === 7 ? `${n} (feliz): Fala colada ${i}, com expressão.` : `${n}: Fala colada ${i} do roteiro.`);
  }
  return lines.join('\n');
}

export interface Chapter {
  store: EditorStore;
  doc: EditorDoc;
  /** A base da cena ADV (`cap1.s2`, do modelo) e as falas ADV na ordem da faixa (com as 2 do modelo). */
  base: SlideId;
  adv: SlideId[];
  /** Os 5 passos de movimento. */
  steps: SlideId[];
  pasted: SlideId[];
  nvl: SlideId[];
  chat: SlideId[];
  branchA: SlideId[];
  branchB: SlideId[];
  merge: SlideId;
  choice: SlideId;
  end: SlideId;
  /** A fala onde o cenário muda ("Daqui em diante") e a desvinculada. */
  sceneryAt: SlideId;
  unlinked: SlideId;
  /** A fala com o sprite movido "Só nesta fala" e depois restaurado. */
  restored: SlideId;
  sprites: { ana: ObjectId; beto: ObjectId };
  /** Entradas de desfazer por etapa (quantas cada gesto criou). */
  entries: Record<string, number>;
}

const text = (t: string): LineRun[] => [{ text: t }];

/** O capítulo de teste inteiro, pelos comandos (o store como a interface). */
export function buildChapter(): Chapter {
  const store = createEditorStore({ newUlid: seqUlid(), idle: null });
  const { project, sections } = novelaVisualVn();
  store
    .getState()
    .open(createDoc({ ...project, id: 'capitulo-de-teste', title: 'Capítulo de Teste' }, sections), 'v08');
  const st = () => store.getState();
  const entries: Record<string, number> = {};
  const past = (): number => st().history.past.length;
  /** Despacha; recusa (mensagem de erro) = falha do roteiro; sem efeito (nada mudou, sem mensagem) = segue. */
  const run = <A>(cmd: DocCommand<A>, args: A): void => {
    const m0 = st().messages.length;
    const ok = st().dispatch(cmd, args);
    const msg = st()
      .messages.slice(m0)
      .find((m) => m.level === 'error');
    if (!ok && msg) throw new Error(`${cmd.id} recusado: ${msg.text}`);
  };
  const phase = (name: string, fn: () => void): void => {
    const h0 = past();
    fn();
    entries[name] = past() - h0;
  };
  const sel = (): SlideId => st().selection.slide as SlideId;
  const goTo = (id: SlideId): void => st().select({ slide: id, slides: [id], objects: [] });
  const scope = (s: EditScope): void => setEditScope(s);

  // --- personagens, imagens e layouts ------------------------------------------------------------------
  phase('characters', () => {
    run(addCharacter, { name: 'Cora', color: '#3E8E41', id: 'cora' });
    for (const who of WHO) {
      const im = IMAGES[who];
      const entries: Record<AssetId, AssetEntry> = {};
      for (const [k, a] of Object.entries(im)) entries[a] = imageEntry(a, `${k === 'icon' ? who : k}.png`, 240, 360);
      run(setCharacterImages, {
        id: who,
        icon: im.icon,
        set: { feliz: im.feliz, bravo: im.bravo, triste: im.triste },
        entries,
      });
    }
  });
  phase('layouts', () => {
    run(insertLayoutObject, { layout: 'fala', part: 'portrait' });
    run(createLayout, { id: 'narracao', model: 'narracao' });
    run(createLayout, { id: 'conversa', model: 'conversa' });
  });

  // --- palco da base: os sprites ---------------------------------------------------------------------------
  const base = 'cap1.s2' as SlideId;
  goTo(base);
  run(insertImage, { slide: base, asset: IMAGES.ana.icon, box: { x: 90, y: 110, w: 200, h: 300 } });
  const anaSprite = st().selection.objects[0] as ObjectId;
  run(insertImage, { slide: base, asset: IMAGES.beto.icon, box: { x: 670, y: 110, w: 200, h: 300 } });
  const betoSprite = st().selection.objects[0] as ObjectId;

  // --- cena ADV: 2 falas do modelo + 14 pela Nova Fala, 3 passos ------------------------------------------
  const adv: SlideId[] = [base, 'cap1.s3' as SlideId];
  const steps: SlideId[] = [];
  scope('forward');
  phase('adv', () => {
    run(setLineText, { slide: base, runs: text('Ana: começa a cena de teste.') });
    run(setLineText, { slide: 'cap1.s3' as SlideId, runs: text('Beto: e eu respondo do lado direito.') });
    let cur: SlideId = 'cap1.s3' as SlideId;
    let who: Who = 'beto';
    ADV_SCRIPT.forEach((next, i) => {
      goTo(cur);
      run(newLine, { after: cur });
      cur = sel();
      if (next !== who) run(setLineSpeaker, { slides: [cur], character: next });
      who = next;
      run(setLineText, { slide: cur, runs: text(`Fala ${i + 1} de ${next}: a cena continua.`) });
      const ex = EXPRESSION_AT[i];
      if (ex) run(setLineExpression, { slides: [cur], expression: ex });
      adv.push(cur);
      if ((STEPS_AFTER as readonly number[]).includes(i)) {
        run(newStep, { after: cur });
        const step = sel();
        steps.push(step);
        // o sprite da Ana anda (arrastar no passo = sobrescrita com "Daqui em diante")
        const x = 90 + 60 * steps.length;
        run(transformObjects, { slide: step, items: [{ id: anaSprite, x }] });
        cur = step;
      }
    });
  });

  // --- 30 falas coladas (Modo Roteiro) + 2 passos no meio -------------------------------------------------
  const lastAdv = adv.at(-1) as SlideId;
  const pasted: SlideId[] = [];
  phase('paste', () => {
    const doc = st().doc as EditorDoc;
    const parse = parseScript({ text: pastedScript(), names: doc.project.characters.map((c) => c.name) });
    const plan = planPaste(parse, doc.project.characters);
    const ok = st().dispatchBatch('Colar roteiro', pasteSteps(doc, plan, { after: lastAdv }));
    if (!ok) throw new Error(`colar recusado: ${st().messages.at(-1)?.text}`);
    const order = orderedSlideIds((st().doc as EditorDoc).project);
    const at = order.indexOf(lastAdv);
    pasted.push(...order.slice(at + 1, at + 31));
  });
  phase('steps2', () => {
    for (const k of [9, 19]) {
      const after = pasted[k] as SlideId;
      run(newStep, { after });
      const step = sel();
      steps.push(step);
      run(transformObjects, { slide: step, items: [{ id: betoSprite, x: 670 - 40 * (steps.length - 3) }] });
    }
  });

  // --- o cenário muda no meio ("Daqui em diante") --------------------------------------------------------------
  const sceneryAt = pasted[15] as SlideId;
  phase('scenery', () => {
    scope('forward');
    goTo(sceneryAt);
    // como o Formatar Plano de Fundo: o TIPO (sólido, a cor padrão) e depois a COR — dois gestos, os dois com "Daqui em
    // diante" (o 2º chegava só a esta fala: as seguintes ficavam na cor do 1º — corrigido na V08)
    run(setBackground, { slides: [sceneryAt], fill: { type: 'solid', color: '#FFFFFF' } });
    run(setBackground, { slides: [sceneryAt], fill: { type: 'solid', color: '#203A5C' } });
  });

  // --- um sprite movido "Só nesta fala" e a herança restaurada ----------------------------------------------
  const restored = pasted[4] as SlideId;
  phase('restore', () => {
    scope('here');
    run(transformObjects, { slide: restored, items: [{ id: betoSprite, x: 600, y: 140 }] });
    scope('forward');
    run(restoreInheritance, { slide: restored, id: betoSprite });
  });

  // --- página NVL e conversa de chat -----------------------------------------------------------------------------
  const lastPasted = pasted.at(-1) as SlideId;
  const nvl: SlideId[] = [];
  phase('nvl', () => {
    goTo(lastPasted);
    run(newSlideWithLayout, { after: lastPasted, layout: 'narracao' });
    let cur = sel();
    run(setLineSpeaker, { slides: [cur], character: null });
    run(setLineText, { slide: cur, runs: text('Narração: a noite caiu sobre a praça.') });
    nvl.push(cur);
    for (let i = 2; i <= 6; i++) {
      run(newLine, { after: cur });
      cur = sel();
      run(setLineText, { slide: cur, runs: text(`Narração ${i}: o vento mudou de direção.`) });
      if (i === 4) run(setLineMeta, { slides: [cur], clear: true });
      nvl.push(cur);
    }
  });
  const chat: SlideId[] = [];
  phase('chat', () => {
    const after = nvl.at(-1) as SlideId;
    run(newSlideWithLayout, { after, layout: 'conversa' });
    let cur = sel();
    run(setLineSpeaker, { slides: [cur], character: 'ana' });
    run(setLineText, { slide: cur, runs: text('Mensagem 1: chegou?') });
    chat.push(cur);
    const order: Who[] = ['beto', 'ana', 'cora', 'beto'];
    order.forEach((w, i) => {
      run(newLine, { after: cur });
      cur = sel();
      run(setLineSpeaker, { slides: [cur], character: w });
      run(setLineText, { slide: cur, runs: text(`Mensagem ${i + 2}: sim, estou aqui.`) });
      chat.push(cur);
    });
  });

  // --- a escolha com 2 ramos que voltam ------------------------------------------------------------------------
  const choice = 'cap1.s4' as SlideId;
  const end = 'cap1.s5' as SlideId;
  const branchA: SlideId[] = [];
  const branchB: SlideId[] = [];
  let merge = '' as SlideId;
  phase('choice', () => {
    goTo(choice);
    run(newLineInScene, { after: choice, scene: base });
    branchA.push(sel());
    run(newLine, { after: sel() });
    branchA.push(sel());
    run(newLine, { after: sel() });
    branchB.push(sel());
    run(newLine, { after: sel() });
    branchB.push(sel());
    run(newLine, { after: sel() });
    merge = sel();
    const lines: [SlideId, Who, string][] = [
      [branchA[0] as SlideId, 'ana', 'Ramo A: fomos ao parque.'],
      [branchA[1] as SlideId, 'beto', 'Ramo A: e voltamos para casa.'],
      [branchB[0] as SlideId, 'cora', 'Ramo B: ouvimos tudo de novo.'],
      [branchB[1] as SlideId, 'beto', 'Ramo B: e voltamos para casa.'],
      [merge, 'ana', 'De volta: os dois caminhos se encontram aqui.'],
    ];
    for (const [id, w, t] of lines) {
      run(setLineSpeaker, { slides: [id], character: w });
      run(setLineText, { slide: id, runs: text(t) });
    }
    run(setLink, { slide: choice, ids: ['cap1.s4/3'], target: { kind: 'slide', slide: branchA[0] as SlideId } });
    run(setLink, { slide: choice, ids: ['cap1.s4/4'], target: { kind: 'slide', slide: branchB[0] as SlideId } });
    run(setSlideActions, { slide: branchA[1] as SlideId, tapActions: [{ do: 'goto', slide: merge }] });
  });

  // --- música por zonas --------------------------------------------------------------------------------------
  phase('music', () => {
    run(addTrack, { id: 'tema', asset: AUDIO.tema, entry: audioEntry(AUDIO.tema, 'tema.wav'), title: 'Tema' });
    run(addTrack, { id: 'noite', asset: AUDIO.noite, entry: audioEntry(AUDIO.noite, 'noite.wav'), title: 'Noite' });
    run(newMusicZone, { slide: base, until: lastPasted, track: 'tema' });
    run(newMusicZone, { slide: nvl[0] as SlideId, until: nvl.at(-1) as SlideId, track: 'noite' });
    run(stopMusicHere, { slide: chat[0] as SlideId });
  });

  // --- desvincular uma fala (a cópia comum com o MESMO palco) --------------------------------------------------
  const unlinked = adv[6] as SlideId;
  phase('unlink', () => {
    run(unlink, { slide: unlinked });
  });

  return {
    store,
    doc: st().doc as EditorDoc,
    base,
    adv,
    steps,
    pasted,
    nvl,
    chat,
    branchA,
    branchB,
    merge,
    choice,
    end,
    sceneryAt,
    unlinked,
    restored,
    sprites: { ana: anaSprite, beto: betoSprite },
    entries,
  };
}

/** Todas as falas (`line`) do capítulo na ordem da faixa. */
export function lineSlides(doc: EditorDoc): SlideId[] {
  return orderedSlideIds(doc.project).filter((id) => !!doc.slides[id]?.line);
}

/** Bytes do slide CRU no JSON canônico (o que é gravado). */
export function canonicalBytes(slide: Slide): number {
  return new TextEncoder().encode(serializeDocument(slide)).length;
}

/** O fundo do palco RESOLVIDO (JSON). */
export function backgroundOf(doc: EditorDoc, id: SlideId): string {
  return JSON.stringify(viewSlide(doc, id)?.background ?? null);
}
