/**
 * Conferência de SEGURANÇA de um SVG candidato (A1) antes de ele virar asset do projeto. PURO.
 *
 * Por quê: o SVG de uma PASTA qualquer (ou de um `.pptx` de outra pessoa) vira arquivo do projeto (`ImageRef.svg`) e o
 * servidor do projeto o serve na origem do editor como `image/svg+xml`. A troca só usa o SVG como `<img>` de URL
 * `blob:` (sem script), mas aberto como DOCUMENTO um SVG pode rodar script na origem do editor — e um script da mesma
 * origem pode gravar no projeto. Defesa em profundidade (o servidor mandar `Content-Security-Policy: sandbox` nos SVG é
 * pedido ao arquiteto — CONTRACT, seção A1): aqui o SVG com qualquer coisa ATIVA ou que BUSQUE fora é RECUSADO (não
 * se tenta "limpar": recusar é o que não falha aberto). Os SVG do PowerPoint (formas, degradês, recortes e imagens
 * embutidas `data:image/png`) passam.
 *
 * Recusado: entidades/DOCTYPE, folha de estilo por instrução de processamento, elementos ativos (`script`,
 * `foreignObject`, `iframe`, `embed`, `object`, `handler`, `listener`, `audio`, `video`, `frame`, `meta`, `link`,
 * `base`), atributos de evento (`on…=`), `href`/`src` que não sejam `#…` nem imagem raster embutida
 * (`data:image/png|jpeg|gif|webp|bmp`), `url(…)` de CSS para fora, `@import`, `javascript:`/`vbscript:`, animação que
 * mexe em `href` ou em evento, e o que não é texto UTF-8 simples (UTF-16, NUL).
 */

const ACTIVE_ELEMENT =
  /<\s*\/?\s*(?:[\w.-]+:)?(script|foreignobject|iframe|embed|object|handler|listener|audio|video|frame|frameset|meta|link|base)\b/i;
const EVENT_ATTR = /[\s"'/](?:[\w.-]+:)?on[a-z]+\s*=/i;
const REF_ATTR = /[\s"'/](?:[\w.-]+:)?(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
const SAFE_DATA = /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp)[;,]/i;
const ANIMATED_REF = /attributeName\s*=\s*["']\s*(?:[\w.-]+:)?(?:href|src|on[a-z]+)\b/i;

const localOrEmbedded = (v: string): boolean => {
  const t = v.trim();
  return t.startsWith('#') || SAFE_DATA.test(t);
};

/** Por que o SVG não pode entrar no projeto (`null` = pode). Texto curto, pt-BR. */
export function svgUnsafeReason(bytes: Uint8Array): string | null {
  if (bytes.length >= 2 && ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0xff && bytes[1] === 0xfe))) {
    return 'texto em UTF-16';
  }
  if (bytes.includes(0)) return 'bytes nulos no texto';
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return 'não é texto UTF-8';
  }
  if (/<!\s*(?:doctype|entity)/i.test(text)) return 'declara entidades (DOCTYPE)';
  if (/<\?\s*xml-stylesheet/i.test(text)) return 'folha de estilo externa';
  const el = ACTIVE_ELEMENT.exec(text);
  if (el) return `elemento ativo <${(el[1] as string).toLowerCase()}>`;
  if (EVENT_ATTR.test(text)) return 'atributo de evento (on…)';
  if (/(?:java|vb)script\s*:/i.test(text)) return 'endereço javascript:';
  if (/@import/i.test(text)) return 'CSS @import';
  if (ANIMATED_REF.test(text)) return 'animação que troca um link';
  for (const m of text.matchAll(REF_ATTR)) {
    if (!localOrEmbedded(m[1] ?? m[2] ?? m[3] ?? '')) return 'link para fora do arquivo';
  }
  for (const m of text.matchAll(CSS_URL)) {
    if (!localOrEmbedded(m[1] ?? m[2] ?? m[3] ?? '')) return 'url() para fora do arquivo';
  }
  return null;
}
