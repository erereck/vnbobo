/**
 * IMPORTER-TEXT (T03) × jogos reais: mede a conversão de texto nos 6 originais (SOMENTE
 * LEITURA, catálogo `local/games.json`) contra o censo (`local/analise/relatorios/census_tabelas.md`).
 * Nenhum dado dos jogos vem para o repositório: as referências são lidas de `local/` em tempo
 * de teste, e o teste é pulado sem elas (`it.skipIf`). Dono: T03.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateSlide, type TextBody } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  NS,
  child,
  createFileContext,
  createImportContext,
  createSlideContext,
  elements,
  elementsResolved,
  attr,
  loadBuiltinProfile,
  openPackage,
  type SlideContext,
  type XElement,
} from '../src/index.ts';
import { preloadSlideMedia } from '../src/shapes/paint.ts';
import { convertTextBodyDetailed } from '../src/text/convert.ts';
import { textInheritanceFor } from '../src/text/inherit.ts';

const LOCAL = resolve(import.meta.dirname, '../../../local');
const CATALOG = resolve(LOCAL, 'games.json');
const CENSUS = resolve(LOCAL, 'analise/relatorios/census_tabelas.md');

interface Source {
  key: string;
  chapter: string;
  file: string;
}

function catalogSources(): Source[] {
  const cat = JSON.parse(readFileSync(CATALOG, 'utf8')) as Record<
    string,
    { sources?: { chapter: string; file: string; renders: string }[] }
  >;
  const out: Source[] = [];
  for (const g of ['subteste', 'salve', 'jantar']) {
    for (const s of cat[g]?.sources ?? []) out.push({ key: s.renders, chapter: s.chapter, file: s.file });
  }
  return out;
}

const COLUMNS = ['sub_main', 'sub_ep1', 'sub_ep2', 'sub_ep3', 'salve', 'jantar'];

/** Tabela `### <nome>` do censo: linha → coluna (chave do jogo) → número. */
function censusTable(md: string, name: string): Map<string, Record<string, number>> {
  const start = md.indexOf(`### ${name}\n`);
  if (start < 0) throw new Error(`tabela ${name} não encontrada no censo`);
  const end = md.indexOf('\n### ', start + 4);
  const rows = new Map<string, Record<string, number>>();
  for (const line of md.slice(start, end < 0 ? undefined : end).split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 9 || cells[1] === '' || /^-+:?$/.test(cells[2] ?? '') || cells[2] === 'main') continue;
    const rec: Record<string, number> = {};
    COLUMNS.forEach((k, i) => (rec[k] = Number(cells[i + 2] || 0)));
    rows.set(cells[1] as string, rec);
  }
  return rows;
}

/** Área privada das fontes de símbolos (U+F000–U+F0FF): não pode sobrar no texto convertido. */
const SYMBOL_PUA = /[\uF000-\uF0FF]/;

interface Stats {
  chars: number;
  runs: number;
  tinyRuns: number;
  tinyInData: number;
  dataRuns: number;
  tabRuns: number;
  tabRunsWithSize: number;
  puaLeft: number;
  wingdingsSymRuns: number;
  dialogueInherited: number;
  dialogueInheritedWhite: number;
  /** Trechos com link de clique cuja ação não foi resolvida (`unsupported`). */
  unresolvedRunLinks: number;
  /** Trechos com link de clique com a aparência do PowerPoint (cor `hlink` do tema + sublinhado). */
  runLinksWithLook: number;
  /** Fontes do fim de parágrafos SEM texto (corpos vazios = alvos de `setText`, linhas em branco). */
  emptyParaFonts: Set<string>;
  invalid: string[];
  fonts: Map<string, number>;
  warnings: Map<string, number>;
  /** Contadores com o NOME da linha do censo (tabelas text_effect, text_body, autofit, text_style, bullets). */
  census: Map<string, number>;
}

function codePoints(s: string): number {
  return [...s].length;
}

/** Converte todos os corpos de texto de um original (caminho real: mídia pré-carregada) e coleta as medidas. */
async function measure(src: Source): Promise<Stats> {
  const pkg = await openPackage(src.file);
  const ctx = createImportContext({
    projectId: 'medida',
    title: 'medida',
    sources: [],
    outDir: '',
    profile: loadBuiltinProfile('generic'),
    write: false,
  });
  const file = await createFileContext(ctx, { chapter: src.chapter, file: src.file }, pkg);
  const st: Stats = {
    chars: 0,
    runs: 0,
    tinyRuns: 0,
    tinyInData: 0,
    dataRuns: 0,
    tabRuns: 0,
    tabRunsWithSize: 0,
    puaLeft: 0,
    wingdingsSymRuns: 0,
    dialogueInherited: 0,
    dialogueInheritedWhite: 0,
    unresolvedRunLinks: 0,
    runLinksWithLook: 0,
    emptyParaFonts: new Set(),
    invalid: [],
    fonts: new Map(),
    warnings: new Map(),
    census: new Map(),
  };
  const count = (row: string): void => void st.census.set(row, (st.census.get(row) ?? 0) + 1);
  const visit = (sctx: SlideContext, shape: XElement, tx: XElement): void => {
    const res = convertTextBodyDetailed(tx, { slide: sctx, ancestors: [] }, textInheritanceFor(shape, sctx));
    if (!res) return;
    const v = validateSlide({
      id: 'm.s1',
      hidden: false,
      background: { type: 'none' },
      advance: { onClick: false },
      objects: [
        {
          id: 'm.s1/1',
          name: 'n',
          kind: 'shape',
          x: 0,
          y: 0,
          w: 1,
          h: 1,
          geometry: { preset: 'rect' },
          fill: { type: 'none' },
          text: res.body,
        },
      ],
    });
    if (!v.ok && st.invalid.length < 3) st.invalid.push(`${sctx.slideId}: ${JSON.stringify(v.errors.slice(0, 2))}`);
    const body: TextBody = res.body;
    // Corpo (tabelas text_body, text_effect e autofit do censo).
    count('txBody');
    if (!body.wrap) count('wrap=none');
    if (body.vert) count(`vert=${body.vert}`);
    if (body.autofit === 'shape') count('spAutoFit');
    if (body.autofit === 'none' && child(child(tx, NS.a, 'bodyPr'), NS.a, 'noAutofit')) count('noAutofit');
    if (body.scene3d) count('bodyPr scene3d');
    if (res.lost.includes('txBody/a:sp3d')) count('bodyPr sp3d');
    const name = attr(child(elements(shape)[0], NS.p, 'cNvPr'), 'name');
    const sources: XElement[] = [];
    for (const p of elements(tx)) {
      if (p.local !== 'p') continue;
      for (const it of elements(p)) if (it.local === 'r' || it.local === 'fld') sources.push(it);
    }
    let k = 0;
    for (const para of body.paragraphs) {
      if (para.bullet?.type === 'char') count('buChar');
      for (const run of para.runs) {
        if (/^\n+$/.test(run.text)) continue; // a:br sozinho (o censo não conta)
        const xml = sources[k++];
        st.runs++;
        st.chars += codePoints(run.text.replace(/\n/g, ''));
        const sz = Number(attr(child(xml, NS.a, 'rPr'), 'sz') ?? NaN);
        const tiny = sz <= 200;
        if (tiny) st.tinyRuns++;
        if (body.role === 'data' && run.text.trim()) {
          st.dataRuns++;
          if (tiny) st.tinyInData++;
        }
        if (run.text.includes('\t')) {
          st.tabRuns++;
          if (para.tabSize) st.tabRunsWithSize++;
        }
        if (SYMBOL_PUA.test(run.text)) st.puaLeft++;
        if (run.fontSym === 'Wingdings') st.wingdingsSymRuns++;
        // Efeitos e estilos de trecho (tabelas text_effect e text_style do censo).
        if (run.color.length === 9 && !run.color.endsWith('FF')) count('semi-transparent text (alpha)');
        if (run.outline) count('outline a:ln (stroke text)');
        if (run.shadow) count('run effect outerShdw');
        if (run.glow) count('run effect glow');
        if (run.highlight) count('highlight');
        if (run.fill?.type === 'gradient') count('a:gradFill text');
        if (run.fill?.type === 'image') count('a:blipFill text');
        if (run.bold) count('b');
        if (run.italic) count('i');
        if (run.spacing) count('spc');
        // O censo conta o `u` do XML; o sublinhado que o link de clique impõe (sem `u`) fica fora.
        const linkUnderline = !!run.link?.click && attr(child(xml, NS.a, 'rPr'), 'u') === undefined;
        if (run.underline && !linkUnderline) count(`u=${run.underline}`);
        if (run.strike === 'sng') count('strike=sngStrike');
        if (run.link?.click) {
          count('CLICK text-run');
          if (run.link.click.some((a) => a.do === 'unsupported')) st.unresolvedRunLinks++;
          // Aparência de link do PowerPoint (renders: #0563C1 sublinhado): cor hlink do tema pelo mapa.
          const hlink = `#${sctx.theme.colors[sctx.theme.colorMap.hlink ?? 'hlink'] ?? '?'}`.toUpperCase();
          if (run.color === hlink && run.underline === 'sng') st.runLinksWithLook++;
        }
        if (name === 'Dialogue') {
          const rPr = child(xml, NS.a, 'rPr');
          const explicit = rPr && elements(rPr).some((e) => /^(solid|grad|no|blip|patt)Fill$/.test(e.local));
          if (!explicit && run.text.trim()) {
            st.dialogueInherited++;
            if (run.color === '#FFFFFF') st.dialogueInheritedWhite++;
          }
        }
      }
      if (!para.runs.some((x) => x.text.replace(/\n/g, '') !== '') && para.endStyle) {
        st.emptyParaFonts.add(para.endStyle.font);
      }
    }
  };
  for (const entry of pkg.presentation.slides) {
    const sctx = await createSlideContext(file, entry);
    await preloadSlideMedia(sctx); // como no convertSlide: imagem de texto (blipFill) resolvida
    const walk = (parent: XElement | undefined): void => {
      if (!parent) return;
      for (const el of elementsResolved(parent)) {
        if (el.uri !== NS.p) continue;
        if (el.local === 'grpSp') walk(el);
        const tx = child(el, NS.p, 'txBody');
        if (tx) visit(sctx, el, tx);
      }
    };
    walk(child(child(sctx.xml, NS.p, 'cSld'), NS.p, 'spTree'));
  }
  for (const f of ctx.fonts.usage()) st.fonts.set(f.family, f.chars);
  for (const w of ctx.warnings.list) st.warnings.set(w.code, (st.warnings.get(w.code) ?? 0) + 1);
  await pkg.close();
  return st;
}

const available = existsSync(CATALOG) && existsSync(CENSUS) && catalogSources().every((s) => existsSync(s.file));
// Sem os originais o describe é pulado; o item de reserva só evita um it.each vazio na coleta.
const SOURCES: Source[] = available ? catalogSources() : [{ key: 'sem-originais', chapter: '', file: '' }];
const MD = available ? readFileSync(CENSUS, 'utf8').replace(/\r\n/g, '\n') : '';

/** Linhas do censo conferidas 1:1 com o contador do mesmo nome (tabelas inteiras ou linhas escolhidas). */
const CENSUS_ROWS: readonly { table: string; rows?: readonly string[] }[] = [
  { table: 'text_effect' },
  { table: 'text_body', rows: ['txBody', 'wrap=none', 'vert=vert', 'vert=vert270'] },
  { table: 'autofit' },
  { table: 'text_style' },
  { table: 'bullets', rows: ['buChar'] },
];

describe.skipIf(!available)('IMPORTER-TEXT × originais (censo)', () => {
  const within = (a: number, b: number, tol = 0.005): boolean => Math.abs(a - b) <= Math.max(1, b * tol);

  it.each(SOURCES.map((s): [string, Source] => [s.key, s]))(
    '%s: caracteres, trechos, fontes, texto-dado, tabulação, símbolos, efeitos, links e caixa de fala BRANCA = censo',
    async (k, src) => {
      const textRun = censusTable(MD, 'text_run');
      const fontTable = censusTable(MD, 'fonts');
      const st = await measure(src);
      expect(st.invalid, k).toEqual([]);
      // Caracteres e trechos: ±0,5 % do censo (medido: exatos).
      expect(within(st.chars, textRun.get('chars')?.[k] ?? -1), `${k} chars ${st.chars}`).toBe(true);
      expect(within(st.runs, textRun.get('runs')?.[k] ?? -1), `${k} runs ${st.runs}`).toBe(true);
      // Fontes explícitas = censo; "(inherited)" vira a fonte resolvida (Calibri, menor do tema).
      for (const [family, row] of fontTable) {
        if (family === 'Calibri') continue;
        const expected = family === '(inherited)' ? row[k]! + (fontTable.get('Calibri')?.[k] ?? 0) : row[k]!;
        const got = family === '(inherited)' ? (st.fonts.get('Calibri') ?? 0) : (st.fonts.get(family) ?? 0);
        expect(within(got, expected), `${k} fonte ${family}: ${got} vs ${expected}`).toBe(true);
      }
      // Texto-dado: todo trecho ≤ 2 pt do censo está num corpo `role: data`; o total inclui os
      // números invisíveis (alpha 0) em tamanho normal que o VBA também usa como dado — e é
      // exatamente a linha "semi-transparent text (alpha)" do censo (294/113/14/875).
      const tiny = textRun.get('tiny text <=2pt (data storage?)')?.[k] ?? 0;
      expect(st.tinyRuns, `${k} tiny`).toBe(tiny);
      expect(st.tinyInData, `${k} tiny em data`).toBe(tiny);
      expect(st.dataRuns, `${k} data`).toBe(censusTable(MD, 'text_effect').get('semi-transparent text (alpha)')?.[k]);
      // Tabulação: todo trecho com \t está num parágrafo com tabSize (ep2: 31).
      expect(st.tabRunsWithSize, k).toBe(st.tabRuns);
      if (k === 'sub_ep2') expect(st.tabRuns).toBe(31);
      // Símbolos: nenhum PUA cru; Salve: 16 trechos Wingdings (a:sym) convertidos.
      expect(st.puaLeft, k).toBe(0);
      if (k === 'salve') {
        expect(st.wingdingsSymRuns).toBe(16);
        expect(st.warnings.get('text.symbolFont')).toBe(16);
      }
      // Efeitos/estilos de trecho, corpo e autofit: cada linha do censo = contador de mesmo nome.
      for (const { table, rows } of CENSUS_ROWS) {
        for (const [row, cols] of censusTable(MD, table)) {
          if (rows && !rows.includes(row)) continue;
          expect(st.census.get(row) ?? 0, `${k} ${table}: ${row}`).toBe(cols[k]);
        }
      }
      // Links de trecho (tabela actions: linhas "CLICK text-run …"): todos convertidos.
      let runLinks = 0;
      for (const [row, cols] of censusTable(MD, 'actions')) if (row.startsWith('CLICK text-run')) runLinks += cols[k]!;
      expect(st.census.get('CLICK text-run') ?? 0, `${k} links de trecho`).toBe(runLinks);
      expect(st.unresolvedRunLinks, k).toBe(0);
      // ... e com a aparência de link do PowerPoint (cor hlink + sublinhado), como nos renders.
      expect(st.runLinksWithLook, `${k} aparência de link`).toBe(runLinks);
      // Fonte de parágrafo sem texto (alvo de setText) também é relatada em ctx.fonts.
      expect(
        [...st.emptyParaFonts].filter((f) => !st.fonts.has(f)),
        k,
      ).toEqual([]);
      // Caixa de fala do SUB: trechos (não brancos) SEM cor própria herdam o branco do fontRef.
      expect(st.dialogueInheritedWhite, k).toBe(st.dialogueInherited);
      const dialogueInherited: Record<string, number> = { sub_ep1: 0, sub_ep2: 9, sub_ep3: 7 };
      if (k in dialogueInherited) expect(st.dialogueInherited, k).toBe(dialogueInherited[k]);
    },
    180_000,
  );
});
