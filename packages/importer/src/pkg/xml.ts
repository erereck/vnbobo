/**
 * XML → árvore leve, com ORDEM preservada e namespaces resolvidos por URI (saxes).
 *
 * Por que saxes + árvore própria (e não DOMParser/xmldom/fast-xml-parser):
 * - funciona igual em Node e no navegador (inclusive Web Worker, onde não há DOMParser);
 * - namespaces por URI (o prefixo pode variar entre arquivos; `mc:AlternateContent`
 *   precisa saber quais namespaces "entendemos");
 * - ordem dos filhos preservada (z-order dos shapes, ordem dos runs/efeitos);
 * - árvore mínima tipada (menos memória que um DOM completo; slides têm até ~1 MB).
 *
 * Implementado pelo arquiteto (infraestrutura compartilhada pelos agentes do importador).
 */
import { fnv1a64 } from '@vnbobo/format';
import { SaxesParser, type SaxesAttributeNS, type SaxesTagNS } from 'saxes';

/** Namespaces OOXML usados pelo importador. */
export const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  p14: 'http://schemas.microsoft.com/office/powerpoint/2010/main',
  p15: 'http://schemas.microsoft.com/office/powerpoint/2012/main',
  p159: 'http://schemas.microsoft.com/office/powerpoint/2015/09/main',
  a14: 'http://schemas.microsoft.com/office/drawing/2010/main',
  a16: 'http://schemas.microsoft.com/office/drawing/2014/main',
  asvg: 'http://schemas.microsoft.com/office/drawing/2016/SVG/main',
  pkgRels: 'http://schemas.openxmlformats.org/package/2006/relationships',
  contentTypes: 'http://schemas.openxmlformats.org/package/2006/content-types',
  vml: 'urn:schemas-microsoft-com:vml',
  ax: 'http://schemas.microsoft.com/office/2006/activeX',
} as const;

/**
 * Namespaces que o importador ENTENDE: um `mc:Choice` cujo `Requires` só cite estes é
 * escolhido; senão vale o `mc:Fallback` (ex.: VML de controles ActiveX → fallback com pic).
 */
export const UNDERSTOOD_NAMESPACES: ReadonlySet<string> = new Set([
  NS.a,
  NS.p,
  NS.r,
  NS.p14,
  NS.p15,
  NS.p159,
  NS.a14,
  NS.a16,
  NS.asvg,
]);

export interface XAttr {
  /** Nome qualificado como no documento (`r:embed`, `id`). */
  readonly name: string;
  readonly uri: string;
  readonly local: string;
  readonly value: string;
}

export interface XElement {
  readonly kind: 'element';
  /** Nome qualificado como no documento (`p:sp`). */
  readonly name: string;
  readonly uri: string;
  readonly local: string;
  readonly attrs: readonly XAttr[];
  readonly children: XNode[];
  readonly parent: XElement | null;
  /** Declarações `xmlns:*` feitas NESTE elemento (prefixo → URI; `''` = padrão). */
  readonly nsDecl?: Readonly<Record<string, string>>;
}

export interface XText {
  readonly kind: 'text';
  readonly text: string;
}

export type XNode = XElement | XText;

const decoder = new TextDecoder('utf-8');

/** Analisa um documento XML inteiro e devolve o elemento raiz. Lança em XML malformado. */
export function parseXml(input: string | Uint8Array): XElement {
  const text = typeof input === 'string' ? input : decoder.decode(input);
  const parser = new SaxesParser({ xmlns: true });
  let root: XElement | null = null;
  const stack: XElement[] = [];
  let error: Error | null = null;

  parser.on('error', (e) => {
    error ??= e;
  });
  parser.on('opentag', (tag: SaxesTagNS) => {
    const parent = stack[stack.length - 1] ?? null;
    const attrs: XAttr[] = [];
    for (const a of Object.values(tag.attributes) as SaxesAttributeNS[]) {
      if (a.prefix === 'xmlns' || a.name === 'xmlns') continue;
      attrs.push({ name: a.name, uri: a.uri, local: a.local, value: a.value });
    }
    const decl = tag.ns && Object.keys(tag.ns).length ? { ...tag.ns } : undefined;
    const el: XElement = {
      kind: 'element',
      name: tag.name,
      uri: tag.uri,
      local: tag.local,
      attrs,
      children: [],
      parent,
      ...(decl ? { nsDecl: decl } : {}),
    };
    if (parent) parent.children.push(el);
    else root = el;
    stack.push(el);
  });
  parser.on('closetag', () => {
    stack.pop();
  });
  parser.on('text', (t: string) => {
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push({ kind: 'text', text: t });
  });
  parser.on('cdata', (t: string) => {
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push({ kind: 'text', text: t });
  });

  parser.write(text).close();
  if (error) throw error;
  if (!root) throw new Error('XML sem elemento raiz');
  return root;
}

// ---------------------------------------------------------------------------
// Consulta
// ---------------------------------------------------------------------------

export function isElement(n: XNode | undefined): n is XElement {
  return n?.kind === 'element';
}

export function is(el: XElement | undefined, uri: string, local: string): boolean {
  return !!el && el.uri === uri && el.local === local;
}

/** Filhos-elemento (sem texto). */
export function elements(el: XElement): XElement[] {
  return el.children.filter(isElement);
}

/** Primeiro filho com namespace+nome. */
export function child(el: XElement | undefined, uri: string, local: string): XElement | undefined {
  if (!el) return undefined;
  for (const c of el.children) if (c.kind === 'element' && c.uri === uri && c.local === local) return c;
  return undefined;
}

/** Todos os filhos com namespace+nome (ou todos do namespace se `local` omitido). */
export function children(el: XElement | undefined, uri: string, local?: string): XElement[] {
  if (!el) return [];
  return el.children.filter(
    (c): c is XElement => c.kind === 'element' && c.uri === uri && (local === undefined || c.local === local),
  );
}

/** Caminho de filhos: `path(sp, [NS.p,'spPr'], [NS.a,'xfrm'])`. */
export function path(el: XElement | undefined, ...steps: readonly (readonly [string, string])[]): XElement | undefined {
  let cur = el;
  for (const [uri, local] of steps) cur = child(cur, uri, local);
  return cur;
}

/** Primeiro descendente (profundidade, ordem do documento). */
export function descendant(el: XElement | undefined, uri: string, local: string): XElement | undefined {
  if (!el) return undefined;
  for (const c of el.children) {
    if (c.kind !== 'element') continue;
    if (c.uri === uri && c.local === local) return c;
    const d = descendant(c, uri, local);
    if (d) return d;
  }
  return undefined;
}

/** Todos os descendentes com namespace+nome, em ordem do documento. */
export function descendants(el: XElement | undefined, uri: string, local: string, out: XElement[] = []): XElement[] {
  if (!el) return out;
  for (const c of el.children) {
    if (c.kind !== 'element') continue;
    if (c.uri === uri && c.local === local) out.push(c);
    descendants(c, uri, local, out);
  }
  return out;
}

/**
 * Atributo por nome local. Sem `uri` = atributo SEM namespace (`id`, `name`, `val`);
 * com `uri` = atributo com namespace (ex. `attr(blip, 'embed', NS.r)`).
 */
export function attr(el: XElement | undefined, local: string, uri = ''): string | undefined {
  if (!el) return undefined;
  for (const a of el.attrs) if (a.local === local && a.uri === uri) return a.value;
  return undefined;
}

export function attrNum(el: XElement | undefined, local: string, fallback?: number): number | undefined {
  const v = attr(el, local);
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Booleano OOXML: `1`/`true`/`on` = verdadeiro. */
export function attrBool(el: XElement | undefined, local: string, fallback = false): boolean {
  const v = attr(el, local);
  if (v === undefined) return fallback;
  return v === '1' || v === 'true' || v === 'on';
}

/** Texto concatenado de todos os nós de texto descendentes. */
export function textContent(el: XElement | undefined): string {
  if (!el) return '';
  let s = '';
  for (const c of el.children) s += c.kind === 'text' ? c.text : textContent(c);
  return s;
}

/** URI de um prefixo no escopo do elemento (sobe pelos pais). */
export function lookupNamespace(el: XElement | null, prefix: string): string | undefined {
  for (let cur = el; cur; cur = cur.parent) {
    const uri = cur.nsDecl?.[prefix];
    if (uri !== undefined) return uri;
  }
  return undefined;
}

/**
 * Resolve `mc:AlternateContent`: devolve os filhos-elemento do primeiro `mc:Choice` cujo
 * `Requires` só cite namespaces entendidos; senão os do `mc:Fallback`; senão nada.
 */
export function resolveAlternateContent(
  ac: XElement,
  understood: ReadonlySet<string> = UNDERSTOOD_NAMESPACES,
): XElement[] {
  for (const choice of children(ac, NS.mc, 'Choice')) {
    const requires = (attr(choice, 'Requires') ?? '').split(/\s+/).filter(Boolean);
    if (requires.every((pfx) => understood.has(lookupNamespace(choice, pfx) ?? ''))) return elements(choice);
  }
  const fb = child(ac, NS.mc, 'Fallback');
  return fb ? elements(fb) : [];
}

/** Filhos-elemento com cada `mc:AlternateContent` substituído pelo ramo escolhido. */
export function elementsResolved(el: XElement, understood: ReadonlySet<string> = UNDERSTOOD_NAMESPACES): XElement[] {
  const out: XElement[] = [];
  for (const c of elements(el)) {
    if (c.uri === NS.mc && c.local === 'AlternateContent') out.push(...resolveAlternateContent(c, understood));
    else out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Serialização canônica (origin.raw e sourceHash dos patches)
// ---------------------------------------------------------------------------

function escapeXml(s: string, attr: boolean): string {
  const out = s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return attr ? out.replaceAll('"', '&quot;') : out;
}

/**
 * XML CANÔNICO e minificado de um elemento: nomes qualificados como no documento, atributos
 * em ordem alfabética, sem declarações `xmlns`, sem texto só-de-espaços entre elementos
 * (o texto de `a:t` é preservado). Mesmo XML de origem → mesma string. Usado em
 * `ObjectOrigin.raw`/`SlideOrigin.raw` e no `Patch.sourceHash`.
 */
export function serializeXml(el: XElement): string {
  const attrs = [...el.attrs]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((a) => ` ${a.name}="${escapeXml(a.value, true)}"`)
    .join('');
  const hasElements = el.children.some(isElement);
  const inner = el.children
    .map((c) => (isElement(c) ? serializeXml(c) : hasElements && !c.text.trim() ? '' : escapeXml(c.text, false)))
    .join('');
  return inner ? `<${el.name}${attrs}>${inner}</${el.name}>` : `<${el.name}${attrs}/>`;
}

/** Hash (FNV-1a 64, 16 hex) do XML canônico — o `Patch.sourceHash` de um shape ou slide. */
export function xmlHash(el: XElement): string {
  return fnv1a64(serializeXml(el));
}
