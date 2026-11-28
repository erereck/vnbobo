// @vitest-environment node
/**
 * Comandos do DOCUMENTO da guia Desenvolvedor (L10 — `src/code/doc-commands.ts`; fora de `src/doc/commands/`, então
 * o contrato é conferido AQUI, como o `doc-contract` faria): cada um = UMA entrada; o resultado valida com
 * `ENGINE_ACCEPT` + integridade (`docProblems`); desfazer devolve o documento igual (`toEqual`).
 *
 * - Novo Script (Minigame/Função/Vazio): o arquivo + o `ModuleDecl` (o nome pela regra do empacotador);
 * - Usar neste slide num slide VAZIO: as 4 peças do molde (formas comuns com o nome) + `Slide.module`;
 * - Reescrever em script: o esboço em `scripts/macros.ts` com o VBA como comentário + o módulo `macros`;
 * - o script alterado FORA do editor entra desfazível.
 */
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { describe, expect, it } from 'vitest';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import {
  MACROS_FILE,
  newScript,
  reloadScriptFromDisk,
  rewriteMacro,
  slideObjectNames,
  takenScriptNames,
  useScriptOnSlide,
} from '../src/code/doc-commands.ts';
import { MINIGAME_PIECES, minigameTemplate, macroTemplate, emptyTemplate } from '../src/code/templates.ts';
import { viewSlide, walkObjects } from '../src/doc/slide-view.ts';
import { docProblems } from './doc-fixture.ts';
import { logicDoc } from './logic-support.ts';
import { fakeClock, fixtureProject, seqUlid } from './support.ts';

const EMPTY = 'demo.s256';

function store(opts: { emptyFirst?: boolean } = {}): EditorStore {
  const { project, sections } = fixtureProject();
  if (opts.emptyFirst) {
    const s0 = sections[0]!.slides[0]!;
    sections[0]!.slides[0] = { ...s0, objects: [] };
  }
  const st = createEditorStore({ now: fakeClock().now, newUlid: seqUlid() });
  st.getState().open(createDoc(project, sections), 'minimal');
  return st;
}

const doc = (s: EditorStore): EditorDoc => s.getState().doc!;

describe('Novo Script', () => {
  it('Minigame: scripts/<nome>.ts + ModuleDecl numa entrada; válido; desfazer devolve igual', () => {
    const s = store();
    const before = doc(s);
    expect(s.getState().dispatch(newScript, { name: 'heli', text: minigameTemplate('heli'), module: true })).toBe(true);
    const after = doc(s);
    expect(after.files['scripts/heli.ts']).toBe(minigameTemplate('heli'));
    expect(after.project.modules?.find((m) => m.id === 'heli')).toEqual({
      id: 'heli',
      entry: 'scripts/heli.ts',
      title: 'Heli',
    });
    expect(docProblems(after)).toEqual([]);
    expect(s.getState().undoLabel()).toBe('Novo Script');
    s.getState().undo();
    expect(doc(s)).toEqual(before);
  });

  it('Função: o módulo; Vazio: só o arquivo; nome repetido (sem caixa), do disco ou inválido: recusa com a frase', () => {
    const s = store();
    expect(s.getState().dispatch(newScript, { name: 'funcoes1', text: macroTemplate('funcoes1'), module: true })).toBe(
      true,
    );
    expect(s.getState().dispatch(newScript, { name: 'util', text: emptyTemplate('util'), module: false })).toBe(true);
    expect(doc(s).project.modules?.map((m) => m.id)).toEqual(['battle', 'funcoes1']);
    expect(Object.keys(doc(s).files).sort()).toEqual(['scripts/funcoes1.ts', 'scripts/util.ts']);
    for (const name of ['Funcoes1', 'UTIL', 'battle', 'con', 'a b', '']) {
      expect(s.getState().dispatch(newScript, { name, text: '', module: true }), name).toBe(false);
    }
    expect(s.getState().messages.at(-1)?.text).toBeTruthy();
    expect(
      s.getState().dispatch(newScript, { name: 'jaexiste', text: '', module: true, onDisk: ['scripts/JaExiste.ts'] }),
    ).toBe(false);
    expect(takenScriptNames(doc(s), ['scripts/sub/x.mjs', 'scripts/vnbobo.d.ts'])).toEqual(
      expect.arrayContaining(['battle', 'funcoes1', 'util', 'x', 'vnbobo']),
    );
    expect(docProblems(doc(s))).toEqual([]);
  });
});

describe('Usar neste slide (a)', () => {
  it('slide VAZIO: as 4 peças (Jogador, Inimigo, Tiro, Tempo) e o minigame ligado — numa entrada; desfazer igual', () => {
    const s = store({ emptyFirst: true });
    s.getState().dispatch(newScript, { name: 'heli', text: minigameTemplate('heli'), module: true });
    const before = doc(s);
    expect(viewSlide(before, EMPTY)!.objects).toEqual([]);
    expect(s.getState().dispatch(useScriptOnSlide, { slide: EMPTY, module: 'heli' })).toBe(true);
    const after = doc(s);
    const names = [...slideObjectNames(after, EMPTY)];
    expect(names.sort()).toEqual(MINIGAME_PIECES.map((p) => p.name).sort());
    expect(after.slides[EMPTY]!.module).toEqual({ module: 'heli' });
    // as peças são formas COMUNS (desenho trocável), no lugar do molde, com a cor
    walkObjects(after, EMPTY, (o) => {
      const piece = MINIGAME_PIECES.find((p) => p.name === o.name)!;
      expect(o.kind).toBe('shape');
      expect([o.x, o.y, o.w, o.h]).toEqual([piece.box.x, piece.box.y, piece.box.w, piece.box.h]);
    });
    expect(docProblems(after)).toEqual([]);
    expect(s.getState().messages.at(-1)?.text).toMatch(/Criadas as peças.*Jogador/);
    s.getState().undo();
    expect(doc(s)).toEqual(before);
  });

  it('slide que JÁ tem as peças: só liga o módulo; mesmo módulo de novo mantém os resultados (nada a fazer)', () => {
    const s = store({ emptyFirst: true });
    s.getState().dispatch(newScript, { name: 'heli', text: minigameTemplate('heli'), module: true });
    s.getState().dispatch(useScriptOnSlide, { slide: EMPTY, module: 'heli' });
    const n = viewSlide(doc(s), EMPTY)!.objects.length;
    // resultados ligados no Minigame deste slide (L06) não se perdem com um 2º "Usar neste slide"
    const withOutcomes = { ...doc(s).slides[EMPTY]!.module!, onWin: [{ do: 'next' as const }] };
    s.getState().rebaseOutsideHistory(
      (d) => ({ ...d, slides: { ...d.slides, [EMPTY]: { ...d.slides[EMPTY]!, module: withOutcomes } } }),
      (p) => p,
    );
    expect(s.getState().dispatch(useScriptOnSlide, { slide: EMPTY, module: 'heli' })).toBe(false);
    expect(viewSlide(doc(s), EMPTY)!.objects.length).toBe(n);
    expect(doc(s).slides[EMPTY]!.module).toEqual(withOutcomes);
  });

  it('TROCAR o minigame do slide (fixture logic, slide vazio com Se vencer/Se perder): os destinos ficam', () => {
    const st = createEditorStore({ now: fakeClock().now, newUlid: seqUlid() });
    st.getState().open(logicDoc(), 'logic');
    const before = st.getState().doc!.slides['jogo.s7']!.module!;
    expect(before.module).toBe('heli');
    st.getState().dispatch(newScript, { name: 'minigame1', text: minigameTemplate('minigame1'), module: true });
    expect(st.getState().dispatch(useScriptOnSlide, { slide: 'jogo.s7', module: 'minigame1' })).toBe(true);
    const after = st.getState().doc!.slides['jogo.s7']!.module!;
    expect(after).toEqual({ module: 'minigame1', onWin: before.onWin, onLose: before.onLose });
    expect([...slideObjectNames(st.getState().doc!, 'jogo.s7')].sort()).toEqual([
      'Inimigo',
      'Jogador',
      'Tempo',
      'Tiro',
    ]);
    expect(docProblems(st.getState().doc!)).toEqual([]);
  });

  it('recusa: módulo que não existe, Slide Mestre', () => {
    const s = store();
    expect(s.getState().dispatch(useScriptOnSlide, { slide: EMPTY, module: 'nada' })).toBe(false);
    expect(s.getState().messages.at(-1)?.text).toMatch(/não está no projeto/);
    expect(s.getState().dispatch(useScriptOnSlide, { slide: 'layout:x', module: 'battle' })).toBe(false);
  });
});

describe('Reescrever em script (l) e edições de fora (f)', () => {
  const VBA = 'Public Sub AbrirPorta(n)\n  ActivePresentation.SlideShowWindow.View.GotoSlide 5\nEnd Sub';

  it('o esboço em scripts/macros.ts com o VBA como comentário + o módulo macros; 2ª macro acrescenta; repetida não duplica', () => {
    const s = store();
    const before = doc(s);
    expect(
      s
        .getState()
        .dispatch(rewriteMacro, { macro: 'Modulo1.AbrirPorta', vba: VBA, where: 'import/vba/ep1/M.bas, linha 4' }),
    ).toBe(true);
    let d = doc(s);
    const text = d.files[MACROS_FILE]!;
    expect(text).toMatch(/import type \{ ScriptApi \} from 'vnbobo';/);
    expect(text).toMatch(/export function AbrirPorta\(api: ScriptApi\): void \{/);
    expect(text).toMatch(/\/\/ {3}ActivePresentation\.SlideShowWindow\.View\.GotoSlide 5/);
    expect(d.project.modules?.find((m) => m.id === 'macros')).toEqual({
      id: 'macros',
      entry: MACROS_FILE,
      title: 'Macros reescritas',
    });
    expect(docProblems(d)).toEqual([]);
    expect(s.getState().dispatch(rewriteMacro, { macro: 'FecharPorta', vba: null, where: null })).toBe(true);
    d = doc(s);
    expect(d.files[MACROS_FILE]!.match(/export function/g)).toHaveLength(2);
    expect(d.files[MACROS_FILE]).toMatch(/não foi achado em import\/vba/);
    expect(s.getState().dispatch(rewriteMacro, { macro: 'AbrirPorta', vba: VBA, where: null })).toBe(false);
    s.getState().undo();
    s.getState().undo();
    expect(doc(s)).toEqual(before);
  });

  it('o script mudou fora: entra desfazível; texto igual = nada', () => {
    const s = store();
    s.getState().dispatch(newScript, { name: 'heli', text: 'export default 1;\n', module: true });
    expect(
      s.getState().dispatch(reloadScriptFromDisk, { path: 'scripts/heli.ts', text: 'export default 1;\r\n' }),
    ).toBe(false);
    expect(s.getState().dispatch(reloadScriptFromDisk, { path: 'scripts/heli.ts', text: 'export default 2;\n' })).toBe(
      true,
    );
    expect(doc(s).files['scripts/heli.ts']).toBe('export default 2;\n');
    expect(s.getState().undoLabel()).toBe('Script alterado fora do editor');
    s.getState().undo();
    expect(doc(s).files['scripts/heli.ts']).toBe('export default 1;\n');
  });
});
