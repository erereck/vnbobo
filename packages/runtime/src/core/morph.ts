/**
 * Casamento de objetos para a transição Morph (PURO).
 *
 * Considera só objetos VISÍVEIS no estado efetivo (mundo + `visibleWhen` + `hidden` base —
 * o chamador fornece `visible`): um NPC escondido pelo mundo não casa nem faz fade.
 * Ordem de tentativa (análise §5.4.2):
 *   0. mesmo `ObjectId` (slides vinculados na F5 compartilham IDs herdados);
 *   1. mesma identidade EFETIVA (`effectiveIdentity`: a `identity`; sem ela, a raiz da linhagem
 *      `aliases` de uma cópia desvinculada — F5; sem nada, o ID);
 *   2. nome com prefixo `!!` igual (convenção do PowerPoint);
 *   3. mesmo nome + mesmo conteúdo (hash da imagem ou do texto);
 *   4. só o mesmo conteúdo.
 * Só objetos de TOPO casam; um grupo casa como UNIDADE (os filhos acompanham o grupo).
 * Cada objeto casa no máximo uma vez. O que não casa faz transição de opacidade.
 * Interpola posição, tamanho, rotação, opacidade e espelhamento.
 *
 * Implementação (T07): as regras são aplicadas em PASSADAS globais, na ordem de prioridade
 * (todas as de mesmo ID antes de qualquer `identity`, etc.), percorrendo o slide novo na
 * ordem de desenho e escolhendo o 1º candidato livre do slide antigo na ordem de desenho —
 * um casamento de regra forte nunca é "roubado" por um de regra fraca. Regras 3 e 4 exigem
 * o mesmo `kind`. CONTEÚDO = imagem (asset + recorte), texto simples não vazio, mídia
 * (asset), `raster`, rótulo de controle; forma sem texto = geometria + preenchimento; grupo =
 * conteúdo dos filhos. `hotspot` não tem conteúdo.
 */
import { effectiveIdentity, type ObjectId, type SceneObject, type Slide } from '@vnbobo/format';

export interface MorphPair {
  from: ObjectId;
  to: ObjectId;
  /** Regra que casou (para depuração e testes). */
  rule: 'sameId' | 'identity' | 'forcedName' | 'nameAndContent' | 'content';
}

export interface MorphPlan {
  pairs: MorphPair[];
  /** Só no slide antigo: somem com fade. */
  fadeOut: ObjectId[];
  /** Só no slide novo: aparecem com fade. */
  fadeIn: ObjectId[];
}

/**
 * Assinatura de conteúdo (null = sem conteúdo comparável). O conteúdo de um GRUPO são os conteúdos dos filhos SEM a
 * ordem de desenho (partes ordenadas): reordenar dentro de um grupo não o faz esmaecer — pedido 1 do E10 (W6),
 * medido nos 3 jogos: 0 pares mudam em 1.010 conferências (`editor/test/transition-morph-key.test.ts`).
 */
export function morphContentKey(o: SceneObject): string | null {
  switch (o.kind) {
    case 'image':
      return `img:${o.image.asset}:${JSON.stringify(o.image.crop ?? null)}`;
    case 'media':
      return `media:${o.media.asset}`;
    case 'shape': {
      if (o.raster && !o.raster.stale) return `raster:${o.raster.asset}`;
      const text = o.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') ?? '';
      if (text.trim()) return `txt:${text}`;
      if (o.fill.type === 'image') return `img:${o.fill.image.asset}`;
      return `shape:${JSON.stringify(o.geometry)}:${JSON.stringify(o.fill)}`;
    }
    case 'group': {
      if (o.raster && !o.raster.stale) return `raster:${o.raster.asset}`;
      const parts = o.children.map(morphContentKey);
      return parts.some((p) => p !== null) ? `group:[${[...parts].sort().join('|')}]` : null;
    }
    case 'control':
      return o.control.type === 'label' ? `label:${o.control.text}` : null;
    case 'hotspot':
      return null;
  }
}

type Rule = MorphPair['rule'];

const RULES: readonly { rule: Rule; match: (a: SceneObject, b: SceneObject) => boolean }[] = [
  { rule: 'sameId', match: (a, b) => a.id === b.id },
  // F5 (FORMATO §7.4): identidade EFETIVA — a `identity`, senão a raiz da linhagem (`aliases`): a cópia
  // desvinculada (e a cópia da cópia) casa com o original; sem as duas é o próprio ID (a regra 0 já casou)
  { rule: 'identity', match: (a, b) => effectiveIdentity(a) === effectiveIdentity(b) },
  { rule: 'forcedName', match: (a, b) => a.name.startsWith('!!') && a.name === b.name },
  {
    rule: 'nameAndContent',
    match: (a, b) => a.kind === b.kind && a.name === b.name && sameContent(a, b),
  },
  { rule: 'content', match: (a, b) => a.kind === b.kind && sameContent(a, b) },
];

const contentKeys = new WeakMap<SceneObject, string | null>();
function contentOf(o: SceneObject): string | null {
  if (!contentKeys.has(o)) contentKeys.set(o, morphContentKey(o));
  return contentKeys.get(o) ?? null;
}

function sameContent(a: SceneObject, b: SceneObject): boolean {
  const ka = contentOf(a);
  return ka !== null && ka === contentOf(b);
}

/** `visible(id)` = visibilidade efetiva do objeto no slide a que pertence (mundo + visibleWhen + base). */
export function planMorph(from: Slide, to: Slide, visible: (id: ObjectId) => boolean): MorphPlan {
  const olds = from.objects.filter((o) => visible(o.id));
  const news = to.objects.filter((o) => visible(o.id));
  const usedOld = new Set<SceneObject>();
  const usedNew = new Set<SceneObject>();
  const pairs: MorphPair[] = [];
  for (const { rule, match } of RULES) {
    for (const n of news) {
      if (usedNew.has(n)) continue;
      const o = olds.find((c) => !usedOld.has(c) && match(c, n));
      if (!o) continue;
      usedOld.add(o);
      usedNew.add(n);
      pairs.push({ from: o.id, to: n.id, rule });
    }
  }
  const order = new Map(news.map((n, i) => [n.id, i]));
  pairs.sort((p, q) => (order.get(p.to) ?? 0) - (order.get(q.to) ?? 0));
  return {
    pairs,
    fadeOut: olds.filter((o) => !usedOld.has(o)).map((o) => o.id),
    fadeIn: news.filter((n) => !usedNew.has(n)).map((n) => n.id),
  };
}
