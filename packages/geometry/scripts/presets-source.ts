/**
 * Núcleo do gerador de presets (puro, testável): lê o `presetShapeDefinitions.xml` do
 * ECMA-376, valida cada definição e produz o texto de `src/presets.data.ts`.
 *
 * Usado por `gen-presets.ts` (escreve o arquivo) e pelo teste de deriva
 * (`test/presets-data.test.ts`: o arquivo commitado é igual ao que o gerador produz hoje).
 *
 * Fonte: pacote npm `modern-openxml` (MIT), export `modern-openxml/presetShapeDefinitions` —
 * uma string com o XML do padrão (raiz `presetShapeDefinitons`, com o erro de grafia original).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import presetShapeDefinitions from 'modern-openxml/presetShapeDefinitions';
import { BUILTIN_GUIDE_NAMES, compileFormula, isNumericToken } from '../src/formula.ts';
import type { PathFillMode, PresetCommand, PresetDefinition, PresetPathDefinition, PresetValue } from '../src/types.ts';
import { childByLocal, childrenByLocal, localName, parseXmlTree, type XmlNode } from './xml-tree.ts';

/** Quantidade de valores de `ST_ShapeType` no ECMA-376 (todos precisam existir nos dados). */
export const ST_SHAPE_TYPE_COUNT = 187;

/**
 * ERRATA da fonte: o `modern-openxml@1.13.4` traz `upDownArrow` DUAS vezes (idênticas) e não
 * traz `upArrow` (valor de `ST_ShapeType`). Definição de `upArrow` transcrita do
 * `presetShapeDefinitions.xml` do ECMA-376 (mesma forma que LibreOffice/Apache POI usam):
 * é o espelho vertical exato de `downArrow` — conferido por teste
 * (`test/presets.test.ts`, "upArrow = downArrow espelhada").
 */
export const ERRATA_PRESETS_XML = `<presetShapeDefinitons><upArrow>
<avLst><gd name="adj1" fmla="val 50000" /><gd name="adj2" fmla="val 50000" /></avLst>
<gdLst>
<gd name="maxAdj2" fmla="*/ 100000 h ss" />
<gd name="a1" fmla="pin 0 adj1 100000" />
<gd name="a2" fmla="pin 0 adj2 maxAdj2" />
<gd name="dy2" fmla="*/ ss a2 100000" />
<gd name="y2" fmla="+- t dy2 0" />
<gd name="dx1" fmla="*/ w a1 200000" />
<gd name="x1" fmla="+- hc 0 dx1" />
<gd name="x2" fmla="+- hc dx1 0" />
<gd name="dy1" fmla="*/ x1 dy2 wd2" />
<gd name="y1" fmla="+- y2 0 dy1" />
</gdLst>
<rect l="x1" t="y1" r="x2" b="b" />
<pathLst><path>
<moveTo><pt x="l" y="y2" /></moveTo>
<lnTo><pt x="hc" y="t" /></lnTo>
<lnTo><pt x="r" y="y2" /></lnTo>
<lnTo><pt x="x2" y="y2" /></lnTo>
<lnTo><pt x="x2" y="b" /></lnTo>
<lnTo><pt x="x1" y="b" /></lnTo>
<lnTo><pt x="x1" y="y2" /></lnTo>
<close />
</path></pathLst>
</upArrow></presetShapeDefinitons>`;

export interface PresetSourceInfo {
  /** Pacote npm de onde veio o XML. */
  readonly package: string;
  readonly version: string;
  readonly license: string;
  /** Especificador de import usado. */
  readonly specifier: string;
  /** SHA-256 (hex) do XML (string UTF-8) da fonte. */
  readonly sha256: string;
}

export interface ParsedPresets {
  /** Definições por nome, em ordem alfabética. */
  readonly definitions: ReadonlyMap<string, PresetDefinition>;
  /** Notas de proveniência (errata aplicada, duplicatas). */
  readonly notes: readonly string[];
}

const FILL_MODES: ReadonlySet<string> = new Set(['norm', 'none', 'lighten', 'lightenLess', 'darken', 'darkenLess']);

function value(raw: string | undefined, where: string): PresetValue {
  if (raw === undefined || raw.trim() === '') throw new Error(`${where}: valor ausente`);
  const t = raw.trim();
  return isNumericToken(t) ? Number(t) : t;
}

function guides(list: XmlNode | undefined, where: string): [string, string][] {
  if (!list) return [];
  return childrenByLocal(list, 'gd').map((gd, i) => {
    const name = gd.attrs['name'];
    const fmla = gd.attrs['fmla'];
    if (!name || !fmla) throw new Error(`${where}: gd #${i} sem name/fmla`);
    return [name, fmla.trim().replace(/\s+/g, ' ')];
  });
}

function point(cmd: XmlNode, where: string): XmlNode[] {
  return childrenByLocal(cmd, 'pt').map((pt, i) => {
    if (pt.attrs['x'] === undefined || pt.attrs['y'] === undefined) throw new Error(`${where}: pt #${i} sem x/y`);
    return pt;
  });
}

function pathCommand(cmd: XmlNode, where: string): PresetCommand {
  const n = localName(cmd.name);
  const pts = point(cmd, where);
  const xy = (i: number): [PresetValue, PresetValue] => {
    const pt = pts[i];
    if (!pt) throw new Error(`${where}: ${n} sem o ponto ${i + 1}`);
    return [value(pt.attrs['x'], where), value(pt.attrs['y'], where)];
  };
  switch (n) {
    case 'moveTo':
      return ['M', ...xy(0)];
    case 'lnTo':
      return ['L', ...xy(0)];
    case 'cubicBezTo':
      return ['C', ...xy(0), ...xy(1), ...xy(2)];
    case 'quadBezTo':
      return ['Q', ...xy(0), ...xy(1)];
    case 'arcTo':
      return [
        'A',
        value(cmd.attrs['wR'], where),
        value(cmd.attrs['hR'], where),
        value(cmd.attrs['stAng'], where),
        value(cmd.attrs['swAng'], where),
      ];
    case 'close':
      return ['Z'];
    default:
      throw new Error(`${where}: comando de caminho desconhecido <${cmd.name}>`);
  }
}

function pathDefinition(path: XmlNode, where: string): PresetPathDefinition {
  const out: {
    w?: number;
    h?: number;
    fill?: Exclude<PathFillMode, 'norm'>;
    stroke?: false;
    cmds: PresetCommand[];
  } = { cmds: [] };
  const w = Number(path.attrs['w'] ?? 0);
  const h = Number(path.attrs['h'] ?? 0);
  if (w > 0) out.w = w;
  if (h > 0) out.h = h;
  const fill = path.attrs['fill'];
  if (fill !== undefined) {
    if (!FILL_MODES.has(fill)) throw new Error(`${where}: fill desconhecido "${fill}"`);
    if (fill !== 'norm') out.fill = fill as Exclude<PathFillMode, 'norm'>;
  }
  const stroke = path.attrs['stroke'];
  if (stroke === 'false' || stroke === '0') out.stroke = false;
  out.cmds = path.children.map((c, i) => pathCommand(c, `${where} cmd #${i}`));
  return out;
}

function presetDefinition(node: XmlNode): PresetDefinition {
  const where = node.name;
  const rectNode = childByLocal(node, 'rect');
  const pathLst = childByLocal(node, 'pathLst');
  const def: {
    av: [string, string][];
    gd: [string, string][];
    rect?: [PresetValue, PresetValue, PresetValue, PresetValue];
    paths: PresetPathDefinition[];
  } = {
    av: guides(childByLocal(node, 'avLst'), `${where} avLst`),
    gd: guides(childByLocal(node, 'gdLst'), `${where} gdLst`),
    paths: pathLst ? childrenByLocal(pathLst, 'path').map((p, i) => pathDefinition(p, `${where} path #${i}`)) : [],
  };
  if (rectNode) {
    const a = rectNode.attrs;
    def.rect = [value(a['l'], where), value(a['t'], where), value(a['r'], where), value(a['b'], where)];
  }
  return def;
}

/** Lista os problemas de uma definição (vazio = válida). */
export function validatePresetDefinition(name: string, def: PresetDefinition): string[] {
  const problems: string[] = [];
  const known = new Set<string>(BUILTIN_GUIDE_NAMES);
  const checkRef = (v: PresetValue, where: string, scope: ReadonlySet<string>): void => {
    if (typeof v === 'string' && !scope.has(v)) problems.push(`${name}: ${where} usa guia indefinida "${v}"`);
  };
  for (const [kind, list] of [
    ['av', def.av],
    ['gd', def.gd],
  ] as const) {
    for (const [gName, fmla] of list) {
      if (BUILTIN_GUIDE_NAMES.has(gName)) problems.push(`${name}: ${kind} "${gName}" sobrepõe guia embutida`);
      try {
        const f = compileFormula(fmla);
        if (kind === 'av' && f.op !== 'val') problems.push(`${name}: ajuste "${gName}" não é "val N" (${fmla})`);
        for (const arg of f.args) checkRef(arg, `${kind} "${gName}"`, known);
      } catch (err) {
        problems.push(`${name}: ${kind} "${gName}": ${(err as Error).message}`);
      }
      known.add(gName);
    }
  }
  if (def.rect) for (const v of def.rect) checkRef(v, 'rect', known);
  if (def.paths.length === 0) problems.push(`${name}: sem caminhos`);
  def.paths.forEach((p, i) => {
    if (p.cmds.length === 0) problems.push(`${name}: caminho #${i} vazio`);
    for (const c of p.cmds) for (const v of c.slice(1) as PresetValue[]) checkRef(v, `caminho #${i} ${c[0]}`, known);
  });
  return problems;
}

/** Converte o XML do padrão (+ errata) em definições validadas. Lança na primeira inconsistência. */
export function parsePresetDefinitions(xml: string, errataXml: string = ERRATA_PRESETS_XML): ParsedPresets {
  const notes: string[] = [];
  const defs = new Map<string, PresetDefinition>();
  const root = parseXmlTree(xml);
  for (const node of root.children) {
    const def = presetDefinition(node);
    const prev = defs.get(node.name);
    if (prev) {
      if (JSON.stringify(prev) !== JSON.stringify(def)) {
        throw new Error(`preset "${node.name}" duplicado na fonte com definições DIFERENTES`);
      }
      notes.push(`"${node.name}" aparece duplicado (idêntico) na fonte; mantido uma vez.`);
      continue;
    }
    defs.set(node.name, def);
  }
  for (const node of parseXmlTree(errataXml).children) {
    if (defs.has(node.name)) {
      notes.push(`errata "${node.name}" ignorada: a fonte já traz a definição.`);
      continue;
    }
    defs.set(node.name, presetDefinition(node));
    notes.push(
      `"${node.name}" ausente na fonte; transcrito do ECMA-376 (errata em scripts/presets-source.ts, conferida por teste).`,
    );
  }
  const problems = [...defs].flatMap(([name, def]) => validatePresetDefinition(name, def));
  if (problems.length) throw new Error(`definições de preset inválidas:\n  ${problems.join('\n  ')}`);
  const surplus: string[] = [];
  for (const [name, def] of defs) {
    for (const [gName, fmla] of def.gd) if (compileFormula(fmla).extra.length) surplus.push(`${name}.${gName}`);
  }
  if (surplus.length) {
    notes.push(
      `fórmulas com argumento a mais na fonte (o excedente é ignorado, como no PowerPoint): ${surplus.join(', ')}.`,
    );
  }
  if (defs.size !== ST_SHAPE_TYPE_COUNT) {
    throw new Error(`esperados ${ST_SHAPE_TYPE_COUNT} presets (ST_ShapeType), obtidos ${defs.size}`);
  }
  const sorted = new Map([...defs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return { definitions: sorted, notes };
}

/** XML da fonte e sua proveniência (versão do pacote, licença, hash). */
export function loadPresetSource(): { xml: string; info: PresetSourceInfo } {
  const pkgUrl = import.meta.resolve('modern-openxml/package.json');
  const pkg = JSON.parse(readFileSync(fileURLToPath(pkgUrl), 'utf8')) as {
    name: string;
    version: string;
    license: string;
  };
  const xml = presetShapeDefinitions;
  return {
    xml,
    info: {
      package: pkg.name,
      version: pkg.version,
      license: pkg.license,
      specifier: 'modern-openxml/presetShapeDefinitions',
      sha256: createHash('sha256').update(xml, 'utf8').digest('hex'),
    },
  };
}

const json = (v: unknown): string => JSON.stringify(v);

/** `rect l t r b` = caixa inteira = mesmo que ausente (omitido para encurtar os dados). */
function isWholeBox(rect: readonly PresetValue[]): boolean {
  return rect[0] === 'l' && rect[1] === 't' && rect[2] === 'r' && rect[3] === 'b';
}

/** Quebra um texto em linhas de até `width` caracteres (nos espaços). */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

/** Texto completo de `src/presets.data.ts` (determinístico: sem data). */
export function renderPresetsModule(parsed: ParsedPresets, info: PresetSourceInfo): string {
  const lines: string[] = [
    '/**',
    ' * GERADO por `packages/geometry/scripts/gen-presets.ts` — NÃO EDITE À MÃO',
    ' * (regenere com `npm run gen:presets -w @vnbobo/geometry`; o teste de deriva compara).',
    ' *',
    ' * Proveniência:',
    ' * - Definições: ECMA-376 Part 1 (Office Open XML, DrawingML), `presetShapeDefinitions.xml` —',
    ' *   uma definição por valor de `ST_ShapeType` (avLst, gdLst, rect, pathLst).',
    ` * - Obtidas do pacote npm \`${info.package}@${info.version}\` (licença ${info.license}),`,
    ` *   export \`${info.specifier}\` (string com o XML), sem baixar nada.`,
    ` * - SHA-256 do XML da fonte: ${info.sha256}`,
    ' * - Omitidos de propósito: `ahLst` (alças, F4) e `cxnLst` (pontos de conexão), sem uso no player.',
    ' * Notas da conversão:',
    ...parsed.notes.flatMap((n) => wrap(n, 96).map((l, i) => (i === 0 ? ` * - ${l}` : ` *   ${l}`))),
    ' *',
    ' * Formato: `av`/`gd` = [nome, fórmula]; `rect` = [l, t, r, b] (omitido quando é `l t r b`,',
    ' * a caixa inteira); comandos `M L C Q A Z` com nomes de guia ou literais (ângulos do `A` em',
    ' * 1/60 000 de grau, como no XML).',
    ' */',
    "import type { PresetDefinition } from './types.ts';",
    '',
    '/** Proveniência dos dados (ver cabeçalho). */',
    `export const PRESET_SOURCE = ${json({ ...info, presets: parsed.definitions.size })} as const;`,
    '',
    `/** As ${parsed.definitions.size} definições de preset, por nome \`ST_ShapeType\`. */`,
    'export const PRESET_DEFINITIONS: Readonly<Record<string, PresetDefinition>> = {',
  ];
  for (const [name, def] of parsed.definitions) {
    lines.push(`  ${json(name)}: {`);
    lines.push(`    av: ${json(def.av)},`);
    lines.push(`    gd: ${json(def.gd)},`);
    if (def.rect && !isWholeBox(def.rect)) lines.push(`    rect: ${json(def.rect)},`);
    lines.push(`    paths: [`);
    for (const p of def.paths) {
      const head: string[] = [];
      if (p.w !== undefined) head.push(`w: ${p.w}`);
      if (p.h !== undefined) head.push(`h: ${p.h}`);
      if (p.fill !== undefined) head.push(`fill: ${json(p.fill)}`);
      if (p.stroke === false) head.push('stroke: false');
      head.push(`cmds: ${json(p.cmds)}`);
      lines.push(`      { ${head.join(', ')} },`);
    }
    lines.push('    ],');
    lines.push('  },');
  }
  lines.push('};', '');
  return lines.join('\n');
}
