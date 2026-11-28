/**
 * Conformidade do ROTEIRO v0 (F8.03a, marcos A e B): o roteiro SINTÉTICO de `fixtures/conformidade/` (um exemplo por
 * tipo de cena: texto, escolha, ligação, memória, estado no meio, ordem livre e "tentar de novo") analisa na árvore
 * esperada (`arvore.json`), compila no resumo esperado (`esperado.json`), valida no formato e no Verificar e cumpre as
 * expectativas de compilação abaixo. Regerar os esperados (mudança intencional do gerador): `VNBOBO_REGERAR=1`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serializeDocument, type Action, type SceneObject, type Slide } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { describe, expect, it } from 'vitest';
import { formatDiagnostic, parseScreenplay, type LineNode } from '../src/index.ts';
import { compileConformidade, CONFORMIDADE, errorsOf, formatProblems, readVnr } from './support.ts';

const REGEN = process.env['VNBOBO_REGERAR'] === '1';

/** Projeção compacta de um nó (uma linha útil = um nó), estável para o arquivo esperado. */
function nodeOf(n: LineNode): Record<string, unknown> {
  const base = { l: n.at.line };
  switch (n.kind) {
    case 'directive':
      return {
        ...base,
        t: `@${n.name}`,
        ...(n.args.some((a) => a.kind !== 'named')
          ? { pos: n.args.filter((a) => a.kind !== 'named').map((a) => (a.quoted ? { texto: a.value } : a.value)) }
          : {}),
        ...(n.args.some((a) => a.kind === 'named')
          ? { attrs: Object.fromEntries(n.args.filter((a) => a.kind === 'named').map((a) => [a.key, a.value])) }
          : {}),
        ...(n.cond ? { se: n.cond.source } : {}),
      };
    case 'speech':
      return {
        ...base,
        t: 'fala',
        cod: n.speaker,
        ...(n.expr ? { expr: n.expr } : {}),
        ...(n.flags.length ? { marcas: n.flags } : {}),
        texto: n.plain,
        ...(n.anchor ? { ancora: n.anchor } : {}),
      };
    case 'narration':
      return { ...base, t: 'narracao', texto: n.plain, ...(n.anchor ? { ancora: n.anchor } : {}) };
    case 'option':
      return {
        ...base,
        t: 'opcao',
        texto: n.plain,
        alvo: n.target.raw,
        ...(n.cond ? { se: n.cond.source } : {}),
        ...(n.assigns.length ? { atrib: n.assigns.map((a) => `${a.name} ${a.op} ${a.value}`) } : {}),
        ...(n.anchor ? { ancora: n.anchor } : {}),
      };
    case 'label':
      return {
        ...base,
        t: 'rotulo',
        nome: n.name,
        ...(n.attrs.length ? { attrs: Object.fromEntries(n.attrs.map((a) => [a.key, a.value])) } : {}),
      };
    case 'jump':
      return { ...base, t: 'salto', alvo: n.target.raw };
  }
}

/**
 * Compara com a referência gravada pelo VALOR (o JSON lido), não pelos bytes: o arquivo segue o prettier do
 * repositório (o `npm run lint` confere `*.json`). Regerar (`VNBOBO_REGERAR=1`) grava com 2 espaços; passe o prettier
 * nele depois (`npx prettier --write <arquivo>`).
 */
function checkFile(name: string, actual: unknown): void {
  const path = join(CONFORMIDADE, name);
  // a referência some = FALHA (nada de o teste gravá-la sozinho e passar); só VNBOBO_REGERAR=1 grava
  if (REGEN) writeFileSync(path, `${JSON.stringify(actual, null, 2)}\n`);
  expect(
    existsSync(path),
    `${name}: a referência de conformidade não existe (gere com VNBOBO_REGERAR=1 e confira o diff)`,
  ).toBe(true);
  expect(JSON.parse(JSON.stringify(actual))).toEqual(JSON.parse(readFileSync(path, 'utf8')));
}

const result = compileConformidade();
const slides = new Map<string, Slide>(result.sections.flatMap((s) => s.slides.map((x) => [x.id, x] as const)));
const sceneSlides = (scene: string): Slide[] =>
  (result.scenes.find((s) => s.id === scene)?.slides ?? []).map((id) => slides.get(id) as Slide);
const lineText = (s: Slide): string => s.line?.runs.map((r) => r.text).join('') ?? '';
const byText = (scene: string, text: string): Slide => {
  const s = sceneSlides(scene).find((x) => lineText(x).startsWith(text));
  if (!s) throw new Error(`slide "${text}" não achado em ${scene}`);
  return s;
};
/** Objetos efetivos de um slide (base + sobrescritas), por nome, com `hidden`/`image`/`flipH`. */
function effective(s: Slide): Map<string, { hidden: boolean; asset?: string; flipH: boolean; x: number }> {
  const chain: Slide[] = [s];
  for (let cur = s; cur.inherits;) {
    cur = slides.get(cur.inherits.from) as Slide;
    chain.unshift(cur);
  }
  const out = new Map<string, { hidden: boolean; asset?: string; flipH: boolean; x: number }>();
  const byId = new Map<string, string>();
  const visit = (objs: readonly SceneObject[]): void => {
    for (const o of objs) {
      if (o.kind === 'group') visit(o.children);
      else {
        byId.set(o.id, o.name);
        out.set(o.name, {
          hidden: !!o.hidden,
          ...(o.kind === 'image' ? { asset: o.image.asset } : {}),
          flipH: !!o.flipH,
          x: o.x,
        });
      }
    }
  };
  visit(chain[0]?.objects ?? []);
  for (const c of chain.slice(1))
    for (const [id, ov] of Object.entries(c.overrides ?? {})) {
      const name = byId.get(id);
      const cur = name ? out.get(name) : undefined;
      if (!name || !cur) continue;
      out.set(name, {
        hidden: ov.hidden ?? cur.hidden,
        ...(ov.image ? { asset: ov.image.asset } : cur.asset ? { asset: cur.asset } : {}),
        flipH: ov.flipH ?? cur.flipH,
        x: ov.x ?? cur.x,
      });
    }
  return out;
}
const visibleNames = (s: Slide): string[] =>
  [...effective(s)]
    .filter(([, v]) => !v.hidden)
    .map(([k]) => k)
    .sort();
const flat = (acts: readonly Action[] | undefined): Action[] =>
  (acts ?? []).flatMap((a) => (a.do === 'if' ? [a, ...flat(a.then), ...flat(a.else)] : [a]));
const assetOf = (alias: string): string => result.assets[alias]?.id as string;

describe('conformidade do ROTEIRO v0 (roteiro sintético)', () => {
  it('a árvore sintática de referência (arvore.json)', () => {
    const tree: Record<string, unknown[]> = {};
    for (const src of readVnr(CONFORMIDADE)) {
      const r = parseScreenplay(src);
      expect(r.diagnostics.map(formatDiagnostic)).toEqual([]);
      tree[src.name] = (r.scene?.nodes ?? []).map(nodeOf);
    }
    checkFile('arvore.json', tree);
  });

  it('compila sem erro e o resumo por cena é o esperado (esperado.json)', () => {
    expect(errorsOf(result).map(formatDiagnostic)).toEqual([]);
    const resumo = result.scenes.map((s) => ({
      cena: s.id,
      capitulo: s.chapter,
      secao: s.section,
      slides: s.slides.length,
      ...s.counts,
      palavras: s.words,
      imagens: s.images.length,
      menus_opcoes: s.menus.map((m) => m.opcoes.length),
    }));
    // os avisos "ainda sem efeito" (roteiro.f8) dependem do formato instalado (S0 marco 1): ficam fora do esperado
    const diagnosticos = result.diagnostics.filter((d) => d.code !== 'roteiro.f8').map(formatDiagnostic);
    checkFile('esperado.json', { resumo, diagnosticos });
  });

  it('o projeto valida (formato + integridade) e o Verificar não acha erro nem link quebrado', () => {
    expect(formatProblems(result.project, result.sections)).toEqual([]);
    const rep = verifyProject(result.project, result.sections);
    expect(rep.issues.filter((i) => i.severity === 'error').map((i) => `${i.code} ${i.message}`)).toEqual([]);
    expect(rep.issues.filter((i) => i.code.startsWith('flow.dead')).length).toBe(0);
    // nenhum aviso (o painel NVL não conta para o object.underDialogue — plantão da onda 2a)
    expect(rep.issues.filter((i) => i.severity === 'warn').map((i) => i.code)).toEqual([]);
  });

  it('capítulos, seções e desbloqueio como no roteiro.json', () => {
    const p = result.project;
    expect(p.chapters.map((c) => [c.id, c.kind, c.sections.map((s) => s.id)])).toEqual([
      ['cap1', 'story', ['abertura', 'parque', 'recado']],
      ['cap2', 'story', ['lembranca', 'estacao']],
      ['cap3', 'story', ['biblioteca', 'estante_a', 'estante_b', 'estante_c', 'quiz']],
    ]);
    expect(p.chapters.map((c) => c.unlockWhen ?? null)).toEqual([null, 'completed("cap1")', 'completed("cap2")']);
    expect(p.chapters[0]?.sections[0]?.title).toBe('Portão do parque'); // @ponto
    expect(p.import).toBeUndefined();
    expect(p.start).toBe(result.scenes[0]?.slides[0]);
  });

  it('palco por slide: quem está, com que imagem, e a junção que não depende do ramo', () => {
    // fala de quem ainda não entrou: só ANA no palco
    expect(visibleNames(byText('abertura', 'Achei que você'))).toEqual(['Ana']);
    expect(visibleNames(byText('abertura', 'Caio vinha'))).toEqual(['Ana', 'Caio']);
    expect(effective(byText('abertura', 'Que horas são')).get('Ana')?.asset).toBe(assetOf('ana_casual_neutra'));
    // a junção do parque: o palco de antes da escolha; LIA some no slide seguinte ao @sai
    const after = byText('parque', 'O sol já estava alto');
    expect(visibleNames(after)).toEqual(['Ana', 'Caio', 'ciclistas']);
    expect(visibleNames(byText('parque', 'Ana guardou'))).toEqual(['Ana', 'Caio', 'ciclistas']);
    expect(visibleNames(byText('parque', 'Então vou pelo coreto'))).toContain('Bibliotecária');
    // a bola sai antes da tela e não volta
    for (const s of sceneSlides('lembranca').slice(3)) expect(visibleNames(s)).not.toContain('bola');
    // nenhum flipH sem "espelhar"; com ele, só a ANA da estação
    const flips: string[] = [];
    for (const s of slides.values()) for (const [name, v] of effective(s)) if (v.flipH) flips.push(`${s.id}:${name}`);
    const estacao = new Set(sceneSlides('estacao').map((s) => s.id));
    expect(flips.length).toBeGreaterThan(0);
    expect(flips.every((f) => estacao.has(f.split(':')[0] as string) && f.endsWith(':Ana'))).toBe(true);
  });

  it('camadas: multidão abaixo dos personagens; texto acima do inserto; efeitos acima de todos; três instâncias', () => {
    const base = sceneSlides('parque')[0] as Slide;
    const names = base.objects.map((o) => o.name);
    expect(names.indexOf('ciclistas')).toBeLessThan(names.indexOf('Ana'));
    const recado = sceneSlides('recado')[0] as Slide;
    const rn = recado.objects.map((o) => o.name);
    expect(rn.indexOf('texto_postal')).toBeGreaterThan(rn.indexOf('postal'));
    expect(rn.indexOf('estrela_a')).toBeGreaterThan(rn.indexOf('Ana'));
    const stars = recado.objects.filter((o) => o.name.startsWith('estrela_'));
    expect(stars.length).toBe(3);
    expect(new Set(stars.map((o) => (o.kind === 'image' ? o.image.asset : ''))).size).toBe(1);
    expect(new Set(stars.map((o) => o.id)).size).toBe(3);
  });

  it('escolhas: atribuições nas opções, condições, giveItem e a pergunta própria', () => {
    const menu = byText('parque', 'Está ali, no banco');
    expect(menu.choices?.items.length).toBe(2);
    expect(menu.advance).toEqual({ onClick: false }); // o toque é das escolhas
    const opts = menu.objects.filter((o) => o.tags?.includes('choice'));
    expect(flat(opts[0]?.on?.click).find((a) => a.do === 'setVar')).toMatchObject({
      name: 'passeio',
      value: '"coreto"',
    });
    const hub = byText('biblioteca', 'Qual estante');
    const hubOpts = hub.objects.filter((o) => o.tags?.includes('choice'));
    expect(hubOpts.map((o) => o.visibleWhen)).toEqual([
      '!has(visitadas, "azul")',
      '!has(visitadas, "verde")',
      '!has(visitadas, "amarela")',
    ]);
    expect(flat(hubOpts[0]?.on?.click)[0]).toEqual({ do: 'giveItem', list: 'visitadas', item: '"azul"' });
    // pergunta="…" ganha slide próprio com a caixa da pergunta
    const q = byText('quiz', 'Escolha a estante');
    expect(q.choices?.items.length).toBe(3);
    expect(q.line?.speaker).toBeUndefined();
  });

  it('saltos: as estantes voltam ao #hub; o @se do hub vai à pergunta do quiz; o erro volta à pergunta', () => {
    const hubQuestion = byText('biblioteca', 'Qual estante').id;
    for (const sc of ['estante_a', 'estante_b', 'estante_c']) {
      const last = sceneSlides(sc).at(-1) as Slide;
      expect(
        flat(last.advance.tapActions).some((a) => a.do === 'goto' && a.slide === hubQuestion),
        sc,
      ).toBe(true);
    }
    const pergunta = byText('quiz', 'Em qual estante').id;
    const first = sceneSlides('biblioteca')[0] as Slide;
    expect(flat(first.advance.tapActions).some((a) => a.do === 'goto' && a.slide === pergunta)).toBe(true);
    const errou = byText('quiz', 'Não pode ser');
    expect(errou.advance.tapActions).toEqual([{ do: 'goto', slide: pergunta }]);
    expect(errou.onEnter).toEqual([{ do: 'setVar', name: 'erros', op: 'add', value: '1' }]);
  });

  it('vistos, desbloqueios, paradas e o Auto que segura', () => {
    const all = [...slides.values()].flatMap((s) => [...flat(s.onEnter), ...flat(s.advance.tapActions)]);
    const flags = new Set(all.filter((a) => a.do === 'setFlag').map((a) => (a.do === 'setFlag' ? a.name : '')));
    expect([...flags].sort()).toEqual([
      'extra.bonus1',
      'extra.bonus2',
      'galeria.ilustracao_01',
      'galeria.ilustracao_02',
    ]);
    const parada = byText('lembranca', 'E as férias') as Slide & { autoStop?: boolean };
    expect(parada.autoStop).toBe(true);
    const segura = byText('lembranca', 'Até hoje') as Slide & { autoHoldMs?: number };
    expect(segura.autoHoldMs).toBe(1500);
    const clique = sceneSlides('lembranca').find((s) => !s.line) as Slide;
    expect(clique.kind).toBe('cutscene');
    expect(clique.advance.tapAnywhere).toBe(true);
  });

  it('layouts: pensamento, narração, fala, NVL com página nova, balão ancorado', () => {
    expect(byText('parque', 'Aquele postal').layout).toBe('pensamento');
    expect(byText('parque', 'Um grupo').layout).toBe('narracao');
    expect(byText('parque', 'Bom dia').layout).toBe('fala');
    const p1 = byText('estacao', 'Na viagem');
    const p2 = byText('estacao', 'Cada detalhe');
    const p3 = byText('estacao', 'Página nova');
    expect([p1.layout, p2.layout, p3.layout]).toEqual(['nvl', 'nvl', 'nvl']);
    expect(p2.inherits?.from).toBe(p1.id); // a página encadeia
    expect(p3.line?.clear).toBe(true); // @limpa
    const balao = byText('estacao', 'Chegamos');
    expect(balao.layout).toBe('balao');
    expect(balao.line?.anchor).toMatch(/\//); // o objeto do CAIO
    expect([...(result.project.layouts ?? [])].map((l) => l.id).sort()).toEqual([
      'balao',
      'fala',
      'narracao',
      'nvl',
      'pensamento',
    ]);
  });

  it('nome trocado, placa sem retrato, som e música', () => {
    const quem = byText('abertura', 'Hora de aproveitar');
    expect(quem.line?.name).toBe('???');
    expect((quem.line as { portrait?: unknown }).portrait).toBeNull();
    expect(byText('abertura', 'O sino').line?.name).toBeUndefined();
    expect(byText('abertura', 'O sino').onEnter).toEqual([{ do: 'sound', asset: assetOf('sino') }]);
    expect(byText('abertura', 'O parque abria').bgm).toEqual({ track: 'tema_calmo' });
    expect(result.project.tracks).toEqual([{ id: 'tema_calmo', asset: assetOf('tema_calmo'), loop: true }]);
  });

  it('tremor: o palco num grupo com o fundo sangrando; o efeito do personagem só nele; nunca a caixa', () => {
    const base = sceneSlides('estacao')[0] as Slide;
    expect(base.objects.length).toBe(1);
    const group = base.objects[0] as Extract<SceneObject, { kind: 'group' }>;
    expect(group.kind).toBe('group');
    const fundo = group.children[0] as SceneObject;
    expect(fundo.name).toBe('Fundo fundo_estacao');
    expect(fundo.w).toBeGreaterThan(result.project.stage.w);
    const trem = byText('estacao', 'O trem entrou');
    const eff = trem.timeline?.main[0]?.effects[0];
    expect(eff?.target).toEqual({ object: group.id });
    expect((eff as { intensity?: string }).intensity).toBe('shake');
    const caio = byText('estacao', 'Quase perdi');
    const caioEff = caio.timeline?.main[0]?.effects[0];
    expect(caioEff?.target).not.toEqual({ object: group.id });
    expect((caioEff as { intensity?: string }).intensity).toBe('shake');
  });

  it('o estado no meio da cena e o modo vão para os quadros (a saída das regras)', () => {
    const frames = result.frames.filter((f) => f.scene === 'estacao');
    expect(frames[0]?.state).toEqual({ maleta: 'fechada' });
    const i = frames.findIndex((f) => f.text[0]?.startsWith('Ana abriu'));
    expect(frames[i - 1]?.state).toEqual({ maleta: 'fechada' });
    expect(frames[i]?.state).toEqual({ maleta: 'aberta' });
    expect(result.frames.filter((f) => f.scene === 'lembranca').every((f) => f.mode === 'memoria')).toBe(true);
    const ana = frames.find((f) => f.text[0]?.startsWith('Ana olhava'))?.images.find((im) => im.character === 'ANA');
    expect(ana?.flipH).toBe(true);
    expect(ana?.layer).toBe('personagens');
    expect(result.frames.length).toBe(slides.size);
  });

  it('determinismo: compilar de novo dá os mesmos bytes', () => {
    const again = compileConformidade();
    const bytes = (r: typeof result): string =>
      serializeDocument(r.project) + r.sections.map((s) => serializeDocument(s)).join('');
    expect(bytes(again)).toBe(bytes(result));
    expect(JSON.stringify(again.locks)).toBe(JSON.stringify(result.locks));
  });
});
