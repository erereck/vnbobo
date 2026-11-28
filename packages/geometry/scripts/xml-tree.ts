/**
 * Árvore XML mínima (saxes) para o GERADOR de presets e para os testes com dados reais.
 *
 * Não é usada em runtime pelo pacote (o `src/` não depende de XML). Nomes ficam como no
 * documento (sem resolver namespaces): o `presetShapeDefinitions.xml` usa só o namespace
 * padrão e, nos slides reais, os testes procuram `a:custGeom` pelo nome qualificado.
 */
import { SaxesParser } from 'saxes';

export interface XmlNode {
  /** Nome como no documento (`gd`, `a:gd`). */
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: XmlNode[];
}

/** Analisa um documento XML inteiro e devolve o elemento raiz. Lança em XML malformado. */
export function parseXmlTree(xml: string): XmlNode {
  const parser = new SaxesParser();
  const stack: XmlNode[] = [];
  let root: XmlNode | undefined;
  let failure: Error | undefined;
  parser.on('error', (err) => {
    failure ??= err;
  });
  parser.on('opentag', (tag) => {
    const attrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(tag.attributes)) attrs[k] = String(v);
    const node: XmlNode = { name: tag.name, attrs, children: [] };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else root ??= node;
    stack.push(node);
  });
  parser.on('closetag', () => {
    stack.pop();
  });
  parser.write(xml).close();
  if (failure) throw failure;
  if (!root) throw new Error('XML sem elemento raiz');
  return root;
}

/** Nome local (sem prefixo) de um nome qualificado: `a:gd` → `gd`. */
export function localName(name: string): string {
  const i = name.indexOf(':');
  return i < 0 ? name : name.slice(i + 1);
}

/** Primeiro filho com o nome local dado. */
export function childByLocal(node: XmlNode, local: string): XmlNode | undefined {
  return node.children.find((c) => localName(c.name) === local);
}

/** Todos os filhos com o nome local dado. */
export function childrenByLocal(node: XmlNode, local: string): XmlNode[] {
  return node.children.filter((c) => localName(c.name) === local);
}

/** Percorre a árvore em profundidade (pré-ordem). */
export function* walkXml(node: XmlNode): Generator<XmlNode> {
  yield node;
  for (const c of node.children) yield* walkXml(c);
}
