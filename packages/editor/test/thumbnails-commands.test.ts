// @vitest-environment node
/**
 * Miniaturas e seções (E04): nomes de slide (e a frase "Ir para: Parque" que sobrevive a inserir
 * slides), "(era N no .pptm)", Renomear Slide, Excluir e Redirecionar…, aviso de links relativos
 * depois de mover, Ctrl+↑/↓ e F2 pelos atalhos (foco nas miniaturas), seções pelo menu (comandos
 * do núcleo), Classificação de Slides (modo), cache LRU das miniaturas montadas.
 */
import type { SlideView } from '@vnbobo/render';
import { describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { handleShortcut } from '../src/commands-ui/shortcuts.ts';
import { deleteLinkPlan, newSlide } from '../src/doc/commands/slides.ts';
import { renameSlide } from '../src/doc/commands/thumbnails.ts';
import { createDoc, placeOf, type EditorDoc } from '../src/doc/model.ts';
import { refsOf } from '../src/doc/refs.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { deleteSlidesFromUi } from '../src/thumbnails/delete.ts';
import { firstText, namedSlides, originNote, slideCaption, slideLabel, slideTooltip } from '../src/thumbnails/names.ts';
import { currentSection, sectionActions, setCurrentSection } from '../src/thumbnails/sections.ts';
import { scaledAssets, ThumbCache } from '../src/thumbnails/thumb-cache.ts';
import { thumbsExt } from '../src/thumbnails/view.ts';
import { docProblems, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { fixtureDoc, seqUlid } from './support.ts';

function storeWith(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc);
  return store;
}
const envOf = (store: EditorStore): EditorEnv => ({ store, source: null, assets: null });
/** Tecla (ambiente Node, sem KeyboardEvent: o atalho só lê estes campos). */
const key = (k: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}) =>
  ({
    key: k,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...mods,
    target: null,
    defaultPrevented: false,
  }) as unknown as KeyboardEvent;

describe('nomes de slide', () => {
  const doc = fixtureDoc();

  it('nome; sem nome = seção · 1º texto; legenda e dica', () => {
    expect(slideLabel(doc, 'demo.s256')).toBe('Título');
    expect(firstText(doc, 'demo.s257')).toMatch(/^Ana: Isto é uma fala de teste\. Segunda linha\.$/);
    expect(slideLabel(doc, 'demo.s257', 30)).toBe('Principal · Ana: Isto é uma f…');
    expect(slideLabel(doc, 'demo.s258')).toBe('Principal');
    expect(slideCaption(doc, 'demo.s256')).toBe('Slide 1 · Título');
    expect(slideTooltip(doc, 'demo.s258')).toBe('Slide 3 — oculto');
    expect([...namedSlides(doc.slides)]).toEqual(['demo.s256']);
    expect(namedSlides(doc.slides)).toBe(namedSlides(doc.slides)); // memoizado
  });

  it('"(era N no .pptm)" quando a posição atual difere da original', () => {
    const store = storeWith(fixtureDoc());
    expect(originNote(store.getState().doc!, 'demo.s258')).toBeNull();
    store.getState().dispatch(newSlide, { after: 'demo.s256' });
    const d = store.getState().doc!;
    expect(originNote(d, 'demo.s258')).toBe('era 3 no .pptm');
    expect(slideTooltip(d, 'demo.s258')).toBe('Slide 4 (era 3 no .pptm) — oculto');
    // slide criado no editor não tem posição original
    expect(originNote(d, d.project.chapters[0]!.sections[0]!.slides[1]!)).toBeNull();
  });

  it('critério: inserir 3 slides antes do destino mantém a frase "Ir para: Parque" (o NOME)', () => {
    const store = storeWith(fixtureDoc());
    expect(store.getState().dispatch(renameSlide, { slide: 'demo.s259', name: '  Parque   (hub) ' })).toBe(true);
    const frase = (d: EditorDoc): string => `Ir para: ${slideLabel(d, 'demo.s259')}`;
    expect(frase(store.getState().doc!)).toBe('Ir para: Parque (hub)');
    const n0 = placeOf(store.getState().doc!.project, 'demo.s259')!.number;
    for (let i = 0; i < 3; i++) store.getState().dispatch(newSlide, { after: 'demo.s256' });
    const d = store.getState().doc!;
    expect(placeOf(d.project, 'demo.s259')!.number).toBe(n0 + 3);
    expect(frase(d)).toBe('Ir para: Parque (hub)');
    expect(docProblems(d)).toEqual([]);
  });
});

describe('Renomear Slide', () => {
  it('grava, tira com vazio, recusa nome longo; desfazer', () => {
    const doc = fixtureDoc();
    const store = storeWith(doc);
    const s = store.getState();
    expect(s.dispatch(renameSlide, { slide: 'demo.s257', name: 'Cozinha' })).toBe(true);
    expect(store.getState().doc!.slides['demo.s257']!.name).toBe('Cozinha');
    expect(store.getState().dispatch(renameSlide, { slide: 'demo.s257', name: 'Cozinha' })).toBe(false); // sem efeito
    expect(store.getState().dispatch(renameSlide, { slide: 'demo.s257', name: 'x'.repeat(81) })).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toMatch(/até 80/);
    expect(store.getState().dispatch(renameSlide, { slide: 'demo.s256', name: '' })).toBe(true);
    expect('name' in store.getState().doc!.slides['demo.s256']!).toBe(false);
    expect(docProblems(store.getState().doc!)).toEqual([]);
    store.getState().undo();
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('F2 com o foco nas miniaturas abre a janela; no palco não', () => {
    const store = storeWith(fixtureDoc());
    const env = envOf(store);
    const reg = createRegistry();
    store.getState().setView({ focus: 'slides' });
    // a TECLA no estado atual do registro: com o "Editar Texto" (E09) ainda planejado, o F2 da
    // faixa é tratado pela própria faixa (onKeyDown) — o comando funciona pela faixa/menu
    reg.run('slide.rename', env);
    expect(thumbsExt(store.getState().view).dialog).toEqual({ kind: 'renameSlide', slide: 'demo.s256' });
    const f2 = reg.forKey('F2').map((c) => c.id);
    expect(f2).toContain('slide.rename');
    store.getState().setView({ focus: 'canvas' });
    expect(reg.get('slide.rename')!.keyWhen!(env, 'F2')).toBe(false);
  });
});

describe('Excluir e Redirecionar… / Excluir Slide (interface → deleteSlides do núcleo)', () => {
  it('links de outros slides e saves vão para o destino ESCOLHIDO; 1 entrada; desfazer', () => {
    const doc = syntheticDoc();
    const store = storeWith(doc);
    const env = envOf(store);
    // a.s6 é alvo do hub (a.s5 → goto a.s6); manda para a.s10 em vez do "slide que ficou no lugar"
    expect(refsOf(doc.slides['a.s5']!).slides).toContain('a.s6');
    expect(deleteSlidesFromUi(env, ['a.s6'], 'a.s10')).toBe(true);
    const d = store.getState().doc!;
    expect(placeOf(d.project, 'a.s6')).toBeNull();
    expect(refsOf(d.slides['a.s5']!).slides).toContain('a.s10');
    expect(refsOf(d.slides['a.s5']!).slides).not.toContain('a.s6');
    expect(d.project.redirects?.slides?.['a.s6']).toBe('a.s10');
    const texts = store.getState().messages.map((m) => m.text);
    expect(texts).toContainEqual(expect.stringMatching(/1 link que levava ao slide excluído agora leva ao slide 9/));
    expect(docProblems(d)).toEqual([]);
    expect(store.getState().history.past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('sem destino escolhido: o slide que ficou no lugar; recusa destino excluído; nunca gravado = sem redirecionamento', () => {
    const doc = syntheticDoc();
    const store = storeWith(doc);
    const env = envOf(store);
    expect(deleteSlidesFromUi(env, ['a.s6'], 'a.s6')).toBe(false);
    expect(store.getState().doc).toBe(store.getState().savedDoc);
    // Delete comum: o link do hub vai para o seguinte VISÍVEL (a.s7)
    expect(deleteSlidesFromUi(env, ['a.s6'])).toBe(true);
    expect(refsOf(store.getState().doc!.slides['a.s5']!).slides).toContain('a.s7');
    expect(store.getState().messages.map((m) => m.text)).toContainEqual(
      expect.stringMatching(/1 link que levava ao slide excluído agora leva ao slide 6/),
    );
    store.getState().undo();
    // slide criado nesta sessão (não está no documento gravado): sem `redirects`
    expect(store.getState().dispatch(newSlide, { after: 'a.s2' })).toBe(true);
    const fresh = store.getState().selection.slide!;
    expect(deleteSlidesFromUi(env, [fresh], 'a.s1')).toBe(true);
    expect(store.getState().doc!.project.redirects?.slides?.[fresh]).toBeUndefined();
    expect(docProblems(store.getState().doc!)).toEqual([]);
  });

  it('a frase conta SÓ os links que foram ao destino (Pedido 5 do E01): os do slide seguinte vão ao ANTERIOR', () => {
    // a.s6 (o slide que fica no lugar do a.s5) com um link EXPLÍCITO para o a.s5; o a.s1 também leva ao a.s5
    const { project, sections } = syntheticProject();
    const back = sections.flatMap((f) => f.slides).find((s) => s.id === 'a.s6')!;
    back.objects = back.objects.map((o) =>
      o.id === 'a.s6/2' ? { ...o, on: { click: [{ do: 'goto' as const, slide: 'a.s5' }] } } : o,
    );
    const doc = createDoc(project, sections);
    const plan = deleteLinkPlan(doc, { ids: ['a.s5'] })!;
    expect(plan).toMatchObject({ total: 2, toPrevious: 1 });
    const store = storeWith(doc);
    expect(deleteSlidesFromUi(envOf(store), ['a.s5'])).toBe(true);
    const text = store.getState().messages.at(-1)!.text;
    // ANTES: "2 links que levavam ao slide excluído agora levam ao slide 5" (só 1 foi ao 5)
    expect(text).toMatch(/^1 link que levava ao slide excluído agora leva ao slide 5 \(Ctrl\+Z desfaz\)\./);
    expect(text).toMatch(/1 link do slide seguinte ao excluído passou a levar ao slide ANTERIOR/);
    expect(text).not.toMatch(/2 links/);
    const d = store.getState().doc!;
    expect(refsOf(d.slides['a.s1']!).slides).toContain('a.s6');
    expect(refsOf(d.slides['a.s6']!).slides).toContain('a.s4');
    expect(docProblems(d)).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
    // destino ESCOLHIDO = o próprio slide que tem o link: a frase conta o do a.s1; o do a.s6 vem no
    // aviso "a ele mesmo" do comando
    expect(deleteSlidesFromUi(envOf(store), ['a.s5'], 'a.s6')).toBe(true);
    const chosen = store.getState().messages.at(-1)!.text;
    expect(chosen).toMatch(/^1 link que levava ao slide excluído agora leva ao slide 5 \(Ctrl\+Z desfaz\)\./);
    expect(chosen).toMatch(/1 link do slide escolhido passou a levar a ele mesmo/);
    store.getState().undo();
    // só o link do slide seguinte (nenhum vai ao destino principal): só o aviso do comando
    const onlyNext = createDoc(
      { ...project, chapters: project.chapters },
      sections.map((f) => ({
        ...f,
        slides: f.slides.map((s) =>
          s.id === 'a.s1' ? { ...s, objects: s.objects.filter((o) => o.id !== 'a.s1/30'), choices: { items: [] } } : s,
        ),
      })),
    );
    const store3 = storeWith(onlyNext);
    expect(deleteLinkPlan(onlyNext, { ids: ['a.s5'] })).toMatchObject({ total: 1, toPrevious: 1 });
    expect(deleteSlidesFromUi(envOf(store3), ['a.s5'])).toBe(true);
    const only = store3.getState().messages.at(-1)!.text;
    expect(only).not.toMatch(/levava ao slide excluído/);
    expect(only).toMatch(/1 link do slide seguinte ao excluído passou a levar ao slide ANTERIOR/);
  });
});

describe('links relativos depois de mover (aviso do store, uma vez só)', () => {
  it('Ctrl+↓ no hub: o "Slide anterior" do slide seguinte muda de destino → UM aviso com "Fixar destino antigo"', () => {
    const doc = syntheticDoc();
    const store = storeWith(doc);
    const env = envOf(store);
    const reg = createRegistry();
    store.getState().select({ slide: 'a.s5', slides: ['a.s5'] });
    store.getState().setView({ focus: 'slides' });
    // a.s6 tem `prev` (voltar ao hub a.s5): descer o hub uma posição
    expect(handleShortcut(key('ArrowDown', { ctrlKey: true }), reg, env)).toBe('ran');
    expect(store.getState().doc!.project.chapters[0]!.sections[1]!.slides).toEqual(['a.s6', 'a.s5', 'a.s7', 'a.s8']);
    const notices = store.getState().messages.filter((m) => /Slide anterior/.test(m.text));
    expect(notices).toHaveLength(1);
    expect(notices[0]!.action?.label).toBe('Fixar destino antigo');
    // "Fixar" converte o `prev` em `goto` para o hub (uma entrada a mais)
    expect(store.getState().runMessageAction(notices[0]!.id)).toBe(true);
    expect(JSON.stringify(store.getState().doc!.slides['a.s6'])).toContain('"goto"');
    expect(store.getState().history.past).toHaveLength(2);
    expect(docProblems(store.getState().doc!)).toEqual([]);
  });
});

describe('atalhos e comandos da faixa (registro real)', () => {
  it('Ctrl+↓ / Ctrl+↑ com o foco nas miniaturas movem o slide; no palco não', () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    const reg = createRegistry();
    store.getState().select({ slide: 'a.s6', slides: ['a.s6'] });
    store.getState().setView({ focus: 'slides' });
    expect(handleShortcut(key('ArrowDown', { ctrlKey: true }), reg, env)).toBe('ran');
    expect(store.getState().doc!.project.chapters[0]!.sections[1]!.slides).toEqual(['a.s5', 'a.s7', 'a.s6', 'a.s8']);
    expect(handleShortcut(key('ArrowUp', { ctrlKey: true }), reg, env)).toBe('ran');
    expect(store.getState().doc!.project.chapters[0]!.sections[1]!.slides).toEqual(['a.s5', 'a.s6', 'a.s7', 'a.s8']);
    store.getState().setView({ focus: 'canvas' });
    const before = store.getState().doc;
    handleShortcut(key('ArrowUp', { ctrlKey: true }), reg, env);
    expect(store.getState().doc).toBe(before);
    // no limite do capítulo o botão fica desabilitado
    store.getState().select({ slide: 'a.s1', slides: ['a.s1'] });
    expect(reg.isEnabled(reg.get('slide.moveUp')!, env)).toBe(false);
  });

  it('Classificação de Slides / Normal (modo + marcado)', () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    const reg = createRegistry();
    expect(reg.get('view.slideSorter')!.checked!(env)).toBe(false);
    reg.run('view.slideSorter', env);
    expect(store.getState().view.mode).toBe('sorter');
    expect(reg.get('view.slideSorter')!.checked!(env)).toBe(true);
    reg.run('view.normal', env);
    expect(store.getState().view.mode).toBe('normal');
  });

  it('nada do E04 continua "planejado"; Localizar/Substituir globais nos dois perfis', () => {
    const reg = createRegistry();
    const mine = [
      'section.add',
      'slide.moveUp',
      'slide.moveDown',
      'view.normal',
      'view.slideSorter',
      'find.find',
      'find.next',
      'find.prev',
      'find.replace',
      'find.replaceFonts',
    ];
    expect(mine.filter((id) => reg.get(id)?.pending)).toEqual([]);
    for (const id of ['find.find', 'find.next', 'find.prev', 'find.replace']) expect(reg.get(id)!.global).toBe(true);
    expect(reg.keysOf(reg.get('find.find')!)).toEqual(['Ctrl+L', 'Ctrl+F']);
    expect(reg.keysOf(reg.get('find.replace')!)).toEqual(['Ctrl+U', 'Ctrl+H']);
    reg.setProfile('en');
    expect(reg.keysOf(reg.get('find.find')!)).toEqual(['Ctrl+F']);
  });
});

describe('seções pelo menu (comandos do núcleo)', () => {
  it('Adicionar Seção no slide ativo abre o Renomear; Remover; Mover; seção "atual"', () => {
    const doc = syntheticDoc();
    const store = storeWith(doc);
    const env = envOf(store);
    store.getState().select({ slide: 'a.s7', slides: ['a.s7'] });
    expect(sectionActions.add(env)).toBe(true);
    const ch = store.getState().doc!.project.chapters[0]!;
    expect(ch.sections.map((s) => s.slides.length)).toEqual([4, 2, 2, 2]);
    const created = ch.sections[2]!;
    expect(created.slides).toEqual(['a.s7', 'a.s8']);
    expect(thumbsExt(store.getState().view).dialog).toEqual({
      kind: 'renameSection',
      chapter: 'a',
      section: created.id,
    });
    expect(currentSection(env)).toEqual({ chapter: 'a', section: created.id });
    // mover a seção nova para cima e removê-la (os slides ficam na de cima)
    expect(sectionActions.move(env, { chapter: 'a', section: created.id }, -1)).toBe(true);
    expect(store.getState().doc!.project.chapters[0]!.sections[1]!.id).toBe(created.id);
    expect(sectionActions.remove(env, { chapter: 'a', section: created.id }, false)).toBe(true);
    expect(store.getState().doc!.project.chapters[0]!.sections.map((s) => s.slides.length)).toEqual([6, 2, 2]);
    expect(docProblems(store.getState().doc!)).toEqual([]);
    // sem cabeçalho clicado: a seção do slide ativo
    setCurrentSection(env, null);
    store.getState().select({ slide: 'a.s10', slides: ['a.s10'] });
    expect(currentSection(env)).toEqual({ chapter: 'a', section: 'extra' });
    expect(sectionActions.canMove(env, currentSection(env), 1)).toBe(false);
    expect(sectionActions.canRemove(env, { chapter: 'b', section: 'principal' })).toBe(false);
  });
});

describe('cache LRU de miniaturas montadas', () => {
  const view = () => {
    let disposed = 0;
    const root = { remove: () => undefined } as unknown as HTMLElement;
    return {
      v: { root, dispose: () => void disposed++ } as unknown as SlideView,
      disposed: () => disposed,
    };
  };
  const doc = syntheticDoc();
  const ctx = {
    stage: doc.project.stage,
    fonts: doc.project.fonts,
    assets: { imageUrl: () => '', mediaUrl: () => '' },
  };

  it('reaproveita a mesma referência; slide editado = descarta; capacidade descarta a mais antiga', () => {
    const cache = new ThumbCache(2);
    const s1 = doc.slides['a.s1']!;
    const a = view();
    cache.release(s1, ctx, a.v);
    expect(cache.take(s1, ctx)).toBe(a.v);
    expect(cache.take(s1, ctx)).toBeNull(); // tirado
    cache.release(s1, ctx, a.v);
    const edited = { ...s1 };
    expect(cache.take(edited, ctx)).toBeNull();
    expect(a.disposed()).toBe(1);
    const b = view();
    const c = view();
    const d = view();
    cache.release(doc.slides['a.s2']!, ctx, b.v);
    cache.release(doc.slides['a.s4']!, ctx, c.v);
    cache.release(doc.slides['a.s5']!, ctx, d.v);
    expect(cache.size).toBe(2);
    expect(b.disposed()).toBe(1);
    expect(cache.stats().hits).toBe(1);
    cache.clear();
    expect(c.disposed() + d.disposed()).toBe(2);
  });

  it('ciclo de vida: o cache segue o projeto ABERTO — trocar/fechar descarta as do anterior, agora e as que chegarem depois', () => {
    const cache = new ThumbCache(8);
    const other = syntheticDoc(); // outro projeto lido = outro objeto `stage`
    const ctxB = { ...ctx, stage: other.project.stage, fonts: other.project.fonts };
    expect(ctxB.stage).not.toBe(ctx.stage);
    // sem dono (sem o app): aceita qualquer projeto
    const a1 = view();
    cache.release(doc.slides['a.s1']!, ctx, a1.v);
    expect(cache.size).toBe(1);
    // o projeto B abriu: o de A sai na hora…
    cache.retainProject(ctxB.stage);
    expect(cache.size).toBe(0);
    expect(a1.disposed()).toBe(1);
    // …e a miniatura de A que uma linha ainda devolve DEPOIS da troca (o React desmonta depois) também
    const a2 = view();
    cache.release(doc.slides['a.s2']!, ctx, a2.v);
    expect(a2.disposed()).toBe(1);
    expect(cache.size).toBe(0);
    // as de B ficam (reaproveitadas)
    const b1 = view();
    cache.release(other.slides['a.s1']!, ctxB, b1.v);
    expect(cache.take(other.slides['a.s1']!, ctxB)).toBe(b1.v);
    cache.release(other.slides['a.s1']!, ctxB, b1.v);
    // Fechar: nada fica
    cache.retainProject(null);
    expect(cache.size).toBe(0);
    expect(b1.disposed()).toBe(1);
    const b2 = view();
    cache.release(other.slides['a.s2']!, ctxB, b2.v);
    expect(b2.disposed()).toBe(1);
    expect(cache.size).toBe(0);
  });

  it('imagens das miniaturas pedidas no tamanho da miniatura (potências de 2, mesmo resolvedor)', () => {
    const asked: { w: number; h: number }[] = [];
    const base = {
      imageUrl: (_r: unknown, d?: { w: number; h: number }) => {
        if (d) asked.push(d);
        return 'u';
      },
      mediaUrl: () => 'm',
    };
    const r = scaledAssets(base, 176 / 960);
    expect(scaledAssets(base, 170 / 960)).toBe(r);
    r.imageUrl({ asset: 'x' }, { w: 960, h: 540 });
    expect(asked[0]).toEqual({ w: 240, h: 135 });
    expect(scaledAssets(base, 3)).not.toBe(r);
  });

  it('resolvedor do editor: a variante REDUZIDA pela largura em px de tela (`thumbUrl` → `?w=`)', () => {
    const widths: number[] = [];
    const editor = {
      imageUrl: () => 'palco',
      mediaUrl: () => 'm',
      thumbUrl: (_r: unknown, w: number) => {
        widths.push(w);
        return `mini?w=${w}`;
      },
    };
    // faixa de 176 px num monitor 1× → escala 1/4: imagem de slide inteiro (960 pt) = 240 px
    const r = scaledAssets(editor, 176 / 960);
    expect(r.imageUrl({ asset: 'x' }, { w: 960, h: 540 })).toBe('mini?w=240');
    expect(r.imageUrl({ asset: 'x' }, { w: 100, h: 50 })).toBe('mini?w=25');
    expect(r.imageUrl({ asset: 'x' })).toBe('palco'); // sem tamanho: a variante normal
    expect(widths).toEqual([240, 25]);
  });
});
