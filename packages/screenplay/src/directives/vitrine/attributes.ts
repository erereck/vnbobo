/**
 * Atributos da vitrine nas diretivas do NÚCLEO (F8.03d; `docs/ROTEIRO_VITRINE.md` §7): parâmetros de transição
 * (`direcao=`, `pelo-preto=`, `morph=` em `@fundo`/`@tela`), entrada com filtro (`entra=` em `@entra`/`@objeto`/`@fx`),
 * texto por letra (`letra=`), cor/tamanho/modelo do texto (`cor=`, `tamanho=`, `modelo=` em `@objeto`/`@botao` —
 * PE09), deslocamento vertical na vaga (`dy=` em `@entra` — PE08) e a posição do menu (`posicao=` em `@escolha` —
 * PE07). Registrados por `registerAttribute` (o núcleo recusa nome repetido). Puro. Dono: F8.03d.
 */
import type { ArgToken } from '../../args.ts';
import type { AttributeDef, CompileContext, MenuPlacement } from '../../extension.ts';
import type { DirectiveNode } from '../../parse.ts';
import { MENU_POSITIONS, MENU_STACKS, type VitrineTextStyle } from './presets.ts';
import { sessionOf, type ItemSpec } from './session.ts';
import { textStyleOf } from './stage.ts';
import { DIRECTIONS, filterString, parseColor, parseLength, parseMs, parseNum, r6, VITRINE_CONFIG } from './util.ts';

const OWNER = 'F8.03d (vitrine)';

/** Junta campos de texto na anotação da identidade (vários atributos na mesma linha). */
function mergeText(
  ctx: CompileContext,
  identity: string,
  patch: Omit<Extract<ItemSpec, { type: 'texto' }>, 'type' | 'at'>,
): void {
  const s = sessionOf(ctx);
  const prev = s.items.get(identity);
  const base = prev?.type === 'texto' ? prev : { type: 'texto' as const, at: ctx.at };
  s.items.set(identity, { ...base, ...patch });
}

function transitionAttr(on: 'fundo' | 'tela', key: 'direcao' | 'pelo-preto' | 'morph'): AttributeDef {
  return {
    on,
    key,
    owner: OWNER,
    compile(ctx, value) {
      const s = sessionOf(ctx);
      if (key === 'direcao') {
        const d = DIRECTIONS[value];
        if (!d) {
          ctx.error(`direcao= desconhecida "${value}" (conhecidas: ${Object.keys(DIRECTIONS).join(', ')})`);
          return;
        }
        s.patches.push({ scene: ctx.scene, at: ctx.at, kind: 'transicao', transition: { dir: d.dir } });
      } else if (key === 'pelo-preto') {
        if (value !== 'sim' && value !== 'nao') {
          ctx.error(`pelo-preto= espera sim ou nao (veio "${value}")`);
          return;
        }
        s.patches.push({
          scene: ctx.scene,
          at: ctx.at,
          kind: 'transicao',
          transition: { throughBlack: value === 'sim' },
        });
      } else {
        const M: Record<string, 'object' | 'word' | 'char'> = { objeto: 'object', palavra: 'word', letra: 'char' };
        const m = M[value];
        if (!m) {
          ctx.error(`morph= desconhecido "${value}" (objeto, palavra, letra)`);
          return;
        }
        s.patches.push({ scene: ctx.scene, at: ctx.at, kind: 'transicao', transition: { morph: m } });
      }
    },
  };
}

/** `entra=<filtro>[:<direção>][:<ms>]` — entrada com um filtro que o runtime desenha. */
function entryAttr(on: 'entra' | 'objeto' | 'fx'): AttributeDef {
  return {
    on,
    key: 'entra',
    owner: OWNER,
    compile(ctx, value) {
      if (!ctx.target) {
        ctx.error('entra= sem item (a diretiva falhou antes)');
        return;
      }
      const [name, second, third] = value.split(':');
      const msWord = [second, third].find((p) => p !== undefined && parseMs(p) !== null);
      const dirWord = [second, third].find((p) => p !== undefined && parseMs(p) === null);
      const filter = filterString(name ?? '', dirWord);
      if (!filter) {
        ctx.error(
          `entra= desconhecido "${value}" (esmaecer, apagar:esquerda|direita|cima|baixo, circulo|caixa|losango:dentro|fora, barras:horizontal|vertical; :ms opcional)`,
        );
        return;
      }
      const ms = msWord ? (parseMs(msWord) as number) : VITRINE_CONFIG.entradaMs;
      ctx.addEffect({
        identity: ctx.target,
        behaviors: [
          { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
          { type: 'animEffect', transition: 'in', filter, delay: 0, dur: ms },
        ],
        effectClass: 'entr',
      });
    },
  };
}

/** `letra=<ms>` / `palavra=<ms>`: o texto entra por letra/palavra (esmaecer iterado). */
function iterateAttr(key: 'letra' | 'palavra'): AttributeDef {
  return {
    on: 'objeto',
    key,
    owner: OWNER,
    compile(ctx, value, node) {
      if (!ctx.target) return;
      const item = ctx.stage.get(ctx.target);
      if (item?.kind !== 'text') {
        ctx.error(`${key}= só vale em @objeto texto`);
        return;
      }
      const ms = parseMs(value);
      if (ms === null || ms <= 0) {
        ctx.error(`${key}= espera o intervalo em ms entre as partes (veio "${value}")`);
        return;
      }
      const hasEntry = (node as { args?: readonly { key?: string }[] }).args?.some(
        (a) => a.key === 'entra' || a.key === 'anim',
      );
      if (!hasEntry)
        ctx.addEffect({
          identity: ctx.target,
          behaviors: [
            { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
            { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: Math.max(60, ms * 2) },
          ],
          effectClass: 'entr',
        });
      sessionOf(ctx).patches.push({
        scene: ctx.scene,
        at: ctx.at,
        kind: 'iteracao',
        identity: ctx.target,
        iterate: { type: key === 'letra' ? 'letter' : 'word', interval: { ms } },
      });
    },
  };
}

function textAttr(on: 'objeto' | 'botao', key: 'cor' | 'tamanho' | 'modelo'): AttributeDef {
  return {
    on,
    key,
    owner: OWNER,
    compile(ctx, value) {
      if (!ctx.target) return;
      const item = ctx.stage.get(ctx.target);
      if (item?.kind !== 'text' && item?.kind !== 'button') {
        ctx.error(`${key}= só vale em texto (@objeto texto, @botao)`);
        return;
      }
      if (key === 'cor') {
        const c = parseColor(value);
        if (!c) ctx.error(`cor= inválida "${value}" (#RRGGBB)`);
        else mergeText(ctx, ctx.target, { color: c });
      } else if (key === 'tamanho') {
        const n = parseNum(value);
        if (n === null || n <= 0) ctx.error(`tamanho= espera pt > 0 (veio "${value}")`);
        else mergeText(ctx, ctx.target, { size: n });
      } else {
        const st: VitrineTextStyle | null = textStyleOf(ctx, value);
        if (!st) return;
        const k = ctx.resolve.stageSize.h / 540;
        mergeText(ctx, ctx.target, {
          font: st.fonte,
          size: r6(st.tamanho * k),
          color: st.cor,
          ...(st.negrito ? { bold: true } : {}),
          ...(st.italico ? { italic: true } : {}),
          ...(st.fundo ? { fill: { type: 'solid', color: st.fundo.toUpperCase() } } : {}),
          ...(st.borda ? { line: { color: st.borda.toUpperCase(), width: st.larguraBorda ?? 1.5 } } : {}),
          ...(st.rot ? { rot: st.rot } : {}),
        });
      }
    },
  };
}

/** `dy=<pt|%>` em `@entra`: desloca o personagem na vaga (sentar, abaixar-se). `%` = da altura da imagem dele. */
const dyAttr: AttributeDef = {
  on: 'entra',
  key: 'dy',
  owner: OWNER,
  compile(ctx, value) {
    if (!ctx.target) return;
    const item = ctx.stage.get(ctx.target);
    if (!item) return;
    const dy = parseLength(value, item.box.h);
    if (dy === null) {
      ctx.error(`dy= espera pt ou % (veio "${value}")`);
      return;
    }
    // `offsetY`: o núcleo mantém o deslocamento na troca de expressão (`@expr`) — plantão, fechamento da 2b
    ctx.stage.update(ctx.target, { box: { ...item.box, y: r6(item.box.y + dy) }, offsetY: (item.offsetY ?? 0) + dy });
    sessionOf(ctx).offsets.set(`${ctx.scene}|${ctx.target}`, dy);
  },
};

/** `posicao=alto|baixo|esquerda|direita` em `@escolha` (PE07). */
const posicaoAttr: AttributeDef = {
  on: 'escolha',
  key: 'posicao',
  owner: OWNER,
  compile(ctx, value, node) {
    const p = MENU_POSITIONS[value];
    if (!p) {
      ctx.error(`posicao= desconhecida "${value}" (conhecidas: ${Object.keys(MENU_POSITIONS).join(', ')})`);
      return;
    }
    // v0.4 (PE18): faixa= na mesma linha vence posicao=, em qualquer ordem
    if (hasNamedArg(node, 'faixa')) {
      ctx.warn(`posicao=${value} sem efeito: faixa= na mesma linha vence`);
      return;
    }
    // gancho (a) da F8.03a-fix: a posição das opções do @escolha corrente (o da linha vence o padrão do palco)
    ctx.placeMenu(p);
  },
};

/** O nó tem o atributo nomeado `key=`? (`DirectiveNode.args`, sem depender do tipo do núcleo.) */
function hasNamedArg(node: unknown, key: string): boolean {
  const args = (node as Partial<DirectiveNode> | null)?.args;
  return Array.isArray(args) && args.some((a: ArgToken) => a.kind === 'named' && a.key === key);
}

/**
 * `faixa=topo,base[,largura][,alinhamento]` em `@escolha` (v0.4, PE18): os campos da chave `menu` do `palco*.json`
 * só para este menu — números com `%` = fração do palco; sem `%`, ≤ 1 = fração e > 1 = pt (como a chave `menu`).
 * Vence a chave `menu` e `posicao=`; o campo omitido fica o do palco (ou o padrão do núcleo).
 */
const faixaAttr: AttributeDef = {
  on: 'escolha',
  key: 'faixa',
  owner: OWNER,
  compile(ctx, value) {
    const p = parseMenuBand(value, ctx.resolve.stageSize);
    if (typeof p === 'string') {
      ctx.error(`faixa= ${p} (veio "${value}"; use faixa=topo%,base%[,largura%][,esquerda|centro|direita])`);
      return;
    }
    ctx.placeMenu(p);
  },
};

/**
 * `pilha=topo|centro|base` em `@escolha` (ROTEIRO v0.6, PE33): a pilha de opções encostada no alto/pé da faixa (ou
 * centrada) e, no player, as VISÍVEIS reempilhadas a partir dali quando há escondidas (`ChoiceMenu.align`). Vence
 * `menu.pilha` do `palco*.json`; combina com `posicao=`/`faixa=`.
 */
const pilhaAttr: AttributeDef = {
  on: 'escolha',
  key: 'pilha',
  owner: OWNER,
  compile(ctx, value) {
    const stack = Object.hasOwn(MENU_STACKS, value) ? MENU_STACKS[value] : undefined;
    if (!stack) {
      ctx.error(`pilha= desconhecida "${value}" (conhecidas: ${Object.keys(MENU_STACKS).join(', ')})`);
      return;
    }
    ctx.placeMenu({ stack });
  },
};

/** `faixa=` → a posição do gancho (a) (frações), ou a mensagem do defeito. Puro (exportado para os testes). */
export function parseMenuBand(value: string, stage: { w: number; h: number }): MenuPlacement | string {
  const parts = value.split(',').map((s) => s.trim());
  let align: MenuPlacement['align'];
  const last = parts[parts.length - 1];
  if (last === 'esquerda' || last === 'centro' || last === 'direita') {
    align = last;
    parts.pop();
  }
  if (parts.length < 2 || parts.length > 3) return 'precisa de topo e base (e, se quiser, largura e alinhamento)';
  const frac = (s: string, ref: number): number | undefined => {
    const pct = s.endsWith('%');
    const n = Number((pct ? s.slice(0, -1) : s).replace(',', '.'));
    if (!s || !Number.isFinite(n) || n < 0) return undefined;
    const f = pct ? n / 100 : n <= 1 ? n : n / ref;
    return f <= 1 ? f : undefined;
  };
  const top = frac(parts[0] as string, stage.h);
  const bottom = frac(parts[1] as string, stage.h);
  const width = parts[2] !== undefined ? frac(parts[2], stage.w) : undefined;
  if (top === undefined || bottom === undefined) return 'com topo ou base fora do palco (0–100 %)';
  if (parts[2] !== undefined && (width === undefined || width <= 0)) return 'com largura fora do palco (0–100 %)';
  if (bottom <= top) return 'com a base acima do topo';
  return { top, bottom, ...(width !== undefined ? { width } : {}), ...(align ? { align } : {}) };
}

/** Os atributos da vitrine. */
export const VITRINE_ATTRIBUTES: readonly AttributeDef[] = [
  transitionAttr('fundo', 'direcao'),
  transitionAttr('fundo', 'pelo-preto'),
  transitionAttr('fundo', 'morph'),
  transitionAttr('tela', 'direcao'),
  transitionAttr('tela', 'pelo-preto'),
  transitionAttr('tela', 'morph'),
  entryAttr('entra'),
  entryAttr('objeto'),
  entryAttr('fx'),
  iterateAttr('letra'),
  iterateAttr('palavra'),
  textAttr('objeto', 'cor'),
  textAttr('objeto', 'tamanho'),
  textAttr('objeto', 'modelo'),
  textAttr('botao', 'cor'),
  textAttr('botao', 'tamanho'),
  textAttr('botao', 'modelo'),
  dyAttr,
  posicaoAttr,
  faixaAttr,
  pilhaAttr,
];
