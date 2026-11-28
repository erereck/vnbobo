/**
 * A GUARDA DE ESTRUTURA do gerador (pedido 4 da F8.03c; ROTEIRO.md §11.3): slide/objeto incluído ou apagado fora do
 * roteiro (no editor) + um ajuste de propriedade (os patches mudam) → a regeneração RECUSA sem `--force` e nada é
 * gravado. Antes, com os patches mudados, a conferência era pulada e a estrutura nova sumia calada.
 *
 * (a) só ajuste → atualiza e o ajuste sobrevive; (b) slide incluído + ajuste → recusa, árvore igual; (c) objeto apagado
 * + ajuste → recusa; (d) `--force` → regrava (perde a inclusão, mantém o ajuste); (e) marca antiga (sem `estrutura`) →
 * passa como antes e grava a lista; bytes do projeto iguais com e sem a guarda (só a marca muda).
 * Roteiro SINTÉTICO (inventado: BIA e LEO num quarto; imagens geradas por código) numa pasta temporária fora do repositório.
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/index.ts';
import { MARK_FILE, readMark } from '../src/screenplay/mark.ts';
import { sectionStructure, slideIds, structureChanges, structureError } from '../src/screenplay/structure.ts';
import { capture, makePng, snapshot, tempRoot } from './roteiro-mundo.ts';

const root = tempRoot('estrutura');
const folder = join(root, 'roteiro');
const cache = join(root, 'cache');
const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

const SCENE =
  '@cena quarto\n@fundo fundo_quarto\n@entra BIA expr=calma em=direita\n@entra LEO expr=serio em=esquerda\nLEO: Bom dia, Bia.\nBIA: Acordei cedo.\nBIA: Hoje vai dar certo.\nBIA: Vamos.\n';

async function makeScreenplay(): Promise<void> {
  await makePng(join(folder, 'imagens', 'fundo_quarto.png'), 96, 54, 11);
  await makePng(join(folder, 'imagens', 'bia_calma.png'), 40, 80, 13, [10, 0, 20, 80]);
  await makePng(join(folder, 'imagens', 'leo_serio.png'), 40, 80, 17, [8, 0, 24, 80]);
  const img = (f: string): string => sha(readFileSync(join(folder, f)));
  writeFileSync(
    join(folder, 'roteiro.json'),
    JSON.stringify({
      _leia: 'Roteiro SINTÉTICO do teste da guarda de estrutura (inventado).',
      projeto: { id: 'teste-estrutura', titulo: 'Teste da estrutura' },
      capitulos: [{ id: 'cap1', titulo: 'Um', cenas: ['cap1/quarto.vnr'] }],
    }),
  );
  writeFileSync(
    join(folder, 'elenco.json'),
    JSON.stringify({
      personagens: {
        BIA: { nome: 'Bia', cor: '#88AACC', lado: 'right', sprites: { calma: 'bia_calma' } },
        LEO: { nome: 'Leo', cor: '#AA8844', lado: 'left', sprites: { serio: 'leo_serio' } },
      },
    }),
  );
  const entry = (arquivo: string, largura: number, altura: number, alfa: boolean) => ({
    arquivo,
    largura,
    altura,
    alfa,
    sha256: img(arquivo),
  });
  writeFileSync(
    join(folder, 'catalogo.json'),
    JSON.stringify({
      formato: 'catalogo/0',
      imagens: {
        fundo_quarto: entry('imagens/fundo_quarto.png', 96, 54, false),
        bia_calma: entry('imagens/bia_calma.png', 40, 80, true),
        leo_serio: entry('imagens/leo_serio.png', 40, 80, true),
      },
    }),
  );
  mkdirSync(join(folder, 'cap1'), { recursive: true });
  writeFileSync(join(folder, 'cap1', 'quarto.vnr'), SCENE);
}

async function roteiro(dir: string, ...extra: string[]): Promise<{ code: number; text: string }> {
  const io = capture();
  const code = await main(['roteiro', folder, '--dir', dir, '--cache', cache, ...extra], io);
  return { code, text: io.text() };
}

type Obj = { id: string; name: string; x: number };
type Slide = { id: string; objects: Obj[] };
type Sec = { slides: Slide[] };
const SEC = 'chapters/cap1/quarto.json';
const readSec = (dir: string): Sec => JSON.parse(readFileSync(join(dir, SEC), 'utf8')) as Sec;
const writeSec = (dir: string, s: Sec): void => writeFileSync(join(dir, SEC), `${JSON.stringify(s, null, 2)}\n`);
const biaOf = (s: Sec): Obj => s.slides[0]!.objects.find((o) => o.name === 'Bia')!;

/** O que o editor grava ao arrastar a BIA "em migração": a seção com o x novo + o ajuste em `patches/editor.json`. */
function editorMovesBia(dir: string, x: number): void {
  const s = readSec(dir);
  const bia = biaOf(s);
  for (const sl of s.slides) for (const o of sl.objects) if (o.id === bia.id) o.x = x;
  writeSec(dir, s);
  mkdirSync(join(dir, 'patches'), { recursive: true });
  writeFileSync(
    join(dir, 'patches', 'editor.json'),
    `${JSON.stringify({
      format: 'novelo-patches/1',
      patches: [
        {
          id: `editor:object:${bia.id}`,
          description: 'ajuste do editor',
          target: { kind: 'object', id: bia.id },
          ops: [{ op: 'set', path: '/x', value: x }],
        },
      ],
    })}\n`,
  );
}

/** Um slide incluído no editor (cópia do último com ID novo e sem objetos). */
function editorAddsSlide(dir: string): string {
  const s = readSec(dir);
  const last = s.slides.at(-1)!;
  const id = last.id.replace(/\.s[^.]*$/, '.s9999');
  s.slides.push({ ...structuredClone(last), id, objects: [] });
  writeSec(dir, s);
  return id;
}

let n = 0;
async function generated(): Promise<string> {
  const dir = join(root, 'projetos', `p${++n}`);
  const r = await roteiro(dir);
  expect(r.code, r.text).toBe(0);
  return dir;
}

beforeAll(async () => {
  await makeScreenplay();
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('guarda de estrutura — núcleo puro', () => {
  it('incluído = no disco, fora da marca e da geração nova; apagado = na marca e na geração nova, fora do disco', () => {
    const marked = { 'c/a.json': { slides: 'a.s1 a.s2', objetos: 'a.s1/1 a.s2/1' } };
    const disk = slideIds([
      { id: 'a.s1', objects: [] },
      { id: 'a.s3', objects: [{ id: 'a.s3/1', kind: 'shape' } as never] },
    ]);
    // a geração nova tem s1 e s2 (+ s2/1); s1/1 saiu do roteiro (não é "apagado no editor")
    const next = new Map([
      ['c/a.json', slideIds([{ id: 'a.s1' }, { id: 'a.s2', objects: [{ id: 'a.s2/1' } as never] }])],
    ]);
    const changes = structureChanges(['c/a.json'], marked, () => disk, next);
    expect(changes).toEqual([
      { change: 'added', kind: 'slide', id: 'a.s3', file: 'c/a.json' },
      { change: 'removed', kind: 'slide', id: 'a.s2', file: 'c/a.json' },
      { change: 'added', kind: 'object', id: 'a.s3/1', file: 'c/a.json' },
      { change: 'removed', kind: 'object', id: 'a.s2/1', file: 'c/a.json' },
    ]);
    // um patch que CRIA o slide (ele está na geração nova): não é perda
    const withPatch = new Map([['c/a.json', slideIds([{ id: 'a.s1' }, { id: 'a.s2' }, { id: 'a.s3' }])]]);
    expect(structureChanges(['c/a.json'], marked, () => disk, withPatch).map((c) => c.id)).not.toContain('a.s3');
    // até 10 linhas, slides primeiro, "… e mais"
    const many = Array.from({ length: 13 }, (_, i) => ({
      change: 'added' as const,
      kind: i < 12 ? ('object' as const) : ('slide' as const),
      id: `x.s1/${i}`,
      file: 'c/a.json',
    }));
    const e = structureError(many);
    expect(e.issues[0]).toBe('incluído no editor: slide x.s1/12 em c/a.json');
    expect(e.issues).toContain('… e mais 3');
    expect(e.issues.filter((l) => /^incluído/.test(l))).toHaveLength(10);
  });
});

describe('vnbobo roteiro — guarda de estrutura', { timeout: 180_000 }, () => {
  it('a marca guarda os IDs (slides e objetos) por arquivo de seção — os mesmos da seção gravada', async () => {
    const dir = await generated();
    const mark = readMark(dir);
    if (!mark || mark === 'invalid') throw new Error('sem marca');
    const s = readSec(dir);
    const ids = slideIds(s.slides as never);
    expect(mark.estrutura?.[SEC]).toEqual({
      slides: [...ids.slides].sort().join(' '),
      objetos: [...ids.objects].sort().join(' '),
    });
    expect(ids.slides.size).toBeGreaterThan(1);
    expect(ids.objects.size).toBeGreaterThan(1);
    const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
    expect([
      ...sectionStructure(p, [{ chapter: 'cap1', section: 'quarto', slides: s.slides as never }]).keys(),
    ]).toEqual([SEC]);
  });

  it('(a) só ajuste de propriedade → atualiza e o ajuste sobrevive (2 regenerações)', async () => {
    const dir = await generated();
    editorMovesBia(dir, 111.5);
    for (let i = 0; i < 2; i++) {
      const r = await roteiro(dir);
      expect(r.code, r.text).toBe(0);
      expect(r.text).toContain('Patches reaplicados: 1 de 1');
      expect(biaOf(readSec(dir)).x).toBe(111.5);
    }
  });

  it('(b) slide incluído + ajuste → recusa sem gravar nada; (d) --force regrava (perde o slide, mantém o ajuste)', async () => {
    const dir = await generated();
    const added = editorAddsSlide(dir);
    editorMovesBia(dir, 222.25);
    const before = snapshot(dir);
    const r = await roteiro(dir);
    expect(r.code, r.text).toBe(1);
    expect(r.text).toContain('INCLUÍDOS ou APAGADOS fora do roteiro');
    expect(r.text).toContain(`incluído no editor: slide ${added} em ${SEC}`);
    expect(r.text).toContain('faça a mesma inclusão (ou exclusão) no roteiro');
    expect(r.text).toContain('--force');
    expect(snapshot(dir)).toEqual(before); // nada gravado (bytes E datas)
    const forced = await roteiro(dir, '--force');
    expect(forced.code, forced.text).toBe(0);
    const s = readSec(dir);
    expect(s.slides.map((x) => x.id)).not.toContain(added);
    expect(biaOf(s).x).toBe(222.25);
    // depois do --force a marca é a nova: a próxima regeneração passa
    expect((await roteiro(dir)).code).toBe(0);
  });

  it('(c) objeto apagado + ajuste → recusa ("apagado no editor"), nada gravado', async () => {
    const dir = await generated();
    editorMovesBia(dir, 33);
    const s = readSec(dir);
    const victim = s.slides[0]!.objects.find((o) => o.name === 'Leo')!;
    s.slides[0]!.objects = s.slides[0]!.objects.filter((o) => o.id !== victim.id);
    writeSec(dir, s);
    const before = snapshot(dir);
    const r = await roteiro(dir);
    expect(r.code, r.text).toBe(1);
    expect(r.text).toContain(`apagado no editor: objeto ${victim.id} em ${SEC}`);
    expect(snapshot(dir)).toEqual(before);
  });

  it('slide incluído SEM ajuste (patches iguais): a recusa de antes ("mudaram FORA do gerador") continua', async () => {
    const dir = await generated();
    editorAddsSlide(dir);
    const r = await roteiro(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('mudaram FORA do gerador');
  });

  it('(e) marca antiga (sem a lista) → passa como antes e passa a gravar a lista; os bytes do projeto não mudam', async () => {
    const dir = await generated();
    const markPath = join(dir, MARK_FILE);
    const withList = readFileSync(markPath, 'utf8');
    const old = JSON.parse(withList) as Record<string, unknown>;
    delete old['estrutura'];
    writeFileSync(markPath, `${JSON.stringify(old, null, 2)}\n`);
    // regenerar sem mudança: só a marca muda (ganha a lista) — project.json e capítulos com os mesmos bytes
    const before = snapshot(dir);
    const r0 = await roteiro(dir);
    expect(r0.code, r0.text).toBe(0);
    const after = snapshot(dir);
    expect({ ...after, [MARK_FILE]: '' }).toEqual({ ...before, [MARK_FILE]: '' });
    expect(readFileSync(markPath, 'utf8')).toBe(withList);
    // marca antiga + slide incluído + ajuste: o comportamento de antes (passa; a inclusão se perde) e a lista é gravada
    writeFileSync(markPath, `${JSON.stringify(old, null, 2)}\n`);
    const added = editorAddsSlide(dir);
    editorMovesBia(dir, 44);
    const r = await roteiro(dir);
    expect(r.code, r.text).toBe(0);
    expect(readSec(dir).slides.map((x) => x.id)).not.toContain(added);
    const m = readMark(dir);
    expect(m && m !== 'invalid' && m.estrutura?.[SEC]?.slides).toBeTruthy();
  });

  it('o mesmo projeto copiado: a 2ª geração dá os mesmos bytes que a 1ª (marca com a lista é determinística)', async () => {
    const a = await generated();
    const b = join(root, 'projetos', 'copia');
    cpSync(a, b, { recursive: true });
    rmSync(join(b, 'project.json'));
    rmSync(join(b, MARK_FILE));
    rmSync(join(b, 'editor.json'));
    rmSync(join(b, 'chapters'), { recursive: true });
    const r = await roteiro(b);
    expect(r.code, r.text).toBe(0);
    for (const f of ['project.json', SEC, MARK_FILE])
      expect(readFileSync(join(b, f), 'utf8'), f).toBe(readFileSync(join(a, f), 'utf8'));
  });
});
