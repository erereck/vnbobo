/**
 * Comandos dos BLOCOS DE FALAS da faixa de miniaturas (dono: V09 — docs/PLANO_F5.md, V09; arquivo NOVO pela
 * convenção do PLANO_F4 §1.2 — o registro só recolhe `commands-ui/*.commands.ts`, como as zonas de música da V06):
 * o caminho pelo TECLADO e pelo menu (Shift+F10) do que a camada da faixa faz com o mouse
 * (`thumbnails/blocks/blocks.strip.tsx`). Valem para o bloco do slide ATIVO; só mudam a VISÃO (nada é gravado).
 *
 * - → / ← (foco nas miniaturas, modo Normal): abre / recolhe o bloco — como num item de árvore;
 * - ↓ / ↑ com um bloco RECOLHIDO no caminho: o bloco é UM item (como na faixa) — entrar nele seleciona o bloco (ativo
 *   = o último slide, para o Novo Slide/a Nova Fala nascerem depois dele) e sair dele vai ao slide de fora; sem bloco
 *   recolhido no caminho, a tecla é a de sempre (`nav.down`/`nav.up`, que vêm DEPOIS no registro: este arquivo é
 *   recolhido antes de `thumbnails.commands.ts`);
 * - Selecionar Bloco de Falas: os slides do bloco (aí Ctrl+↑/↓ move o bloco inteiro, Ctrl+D duplica a família…);
 * - Recolher/Expandir Todos os Blocos de Falas.
 */
import { TextCollapseRegular as CollapseIcon } from '@fluentui/react-icons/svg/text-collapse';
import { TextExpandRegular as ExpandIcon } from '@fluentui/react-icons/svg/text-expand';
import type { SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { orderedSlideIds } from '../doc/model.ts';
import { blockCount, blocksOf, collapsedKeys, isBlockCollapsed, type LineBlock } from '../thumbnails/blocks/model.ts';
import { collapsedBlocks, expandAllBlocks, selectBlock, setBlocksCollapsed } from '../thumbnails/blocks/state.ts';
import { slidesFocus, st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

/** O bloco do slide ativo (`null` = o ativo não está num bloco). */
export function activeBlock(env: EditorEnv): LineBlock | null {
  const s = st(env);
  const id = s.selection.slide;
  return s.doc && id ? (blocksOf(s.doc).bySlide.get(id) ?? null) : null;
}

const collapsedNow = (env: EditorEnv): ReadonlySet<string> =>
  collapsedBlocks(st(env).view, st(env).doc?.project.id ?? null);

const isCollapsed = (env: EditorEnv, b: LineBlock): boolean => isBlockCollapsed(b, collapsedNow(env));

/** As setas valem na FAIXA (foco nas miniaturas, modo Normal — a Classificação tem as setas dela). */
const inStrip = (env: EditorEnv): boolean => slidesFocus(env) && st(env).view.mode === 'normal';

function toggleActive(env: EditorEnv, collapse: boolean): void {
  const b = activeBlock(env);
  if (!b || isCollapsed(env, b) === collapse) return;
  if (setBlocksCollapsed(env.store, [b], collapse)) {
    const doc = st(env).doc;
    const count = doc ? blockCount(doc, b) : `${b.slides.length} slides`;
    st(env).notify(
      'info',
      collapse
        ? `Bloco de falas recolhido: ${count} numa linha só (→ abre).`
        : `Bloco de falas aberto: ${count} (← recolhe).`,
    );
  }
}

/** Para onde ↓ (`dir` 1) / ↑ (−1) vai quando há bloco RECOLHIDO no caminho (`null` = a tecla de sempre). */
type Step = { block: LineBlock } | { slide: SlideId } | { stay: true };

export function blockStep(env: EditorEnv, dir: 1 | -1): Step | null {
  const s = st(env);
  const doc = s.doc;
  const id = s.selection.slide;
  if (!doc || !id) return null;
  const index = blocksOf(doc);
  const keys = collapsedKeys(index, collapsedNow(env));
  if (!keys.size) return null;
  const order = orderedSlideIds(doc.project);
  const here = index.bySlide.get(id);
  const inside = here && keys.has(here.key) ? here : null;
  const from = inside
    ? order.indexOf((dir > 0 ? inside.slides[inside.slides.length - 1] : inside.slides[0]) as SlideId)
    : order.indexOf(id);
  if (from < 0) return null;
  const target = order[from + dir];
  if (target === undefined) return inside ? { stay: true } : null;
  const next = index.bySlide.get(target);
  if (next && keys.has(next.key)) return { block: next };
  return inside ? { slide: target } : null;
}

function step(env: EditorEnv, dir: 1 | -1): void {
  const r = blockStep(env, dir);
  if (!r || 'stay' in r) return;
  if ('block' in r) selectBlock(env, r.block, { collapsed: true });
  else st(env).select({ slide: r.slide, slides: [r.slide], objects: [] });
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'blocks.expand',
    label: 'Expandir Bloco de Falas',
    tip: 'Mostra cada slide do bloco de falas do slide atual na faixa de miniaturas (nada muda no projeto).',
    icon: ExpandIcon,
    keys: ['ArrowRight'],
    scope: 'slides',
    keyWhen: inStrip,
    enabled: (env) => {
      const b = activeBlock(env);
      return !!b && isCollapsed(env, b);
    },
    run: (env) => toggleActive(env, false),
  },
  {
    id: 'blocks.collapse',
    label: 'Recolher Bloco de Falas',
    tip: 'Mostra o bloco de falas do slide atual numa linha só na faixa de miniaturas, com a contagem e a 1ª fala (nada muda no projeto).',
    icon: CollapseIcon,
    keys: ['ArrowLeft'],
    scope: 'slides',
    keyWhen: inStrip,
    enabled: (env) => {
      const b = activeBlock(env);
      return !!b && !isCollapsed(env, b);
    },
    run: (env) => toggleActive(env, true),
  },
  {
    id: 'blocks.down',
    label: 'Próximo item da faixa',
    tip: 'Com um bloco de falas recolhido no caminho, ↓ passa por ele como um item só (seleciona o bloco inteiro).',
    keys: ['ArrowDown'],
    scope: 'slides',
    keyWhen: (env) => inStrip(env) && blockStep(env, 1) !== null,
    enabled: (env) => blockStep(env, 1) !== null,
    run: (env) => step(env, 1),
  },
  {
    id: 'blocks.up',
    label: 'Item anterior da faixa',
    tip: 'Com um bloco de falas recolhido no caminho, ↑ passa por ele como um item só (seleciona o bloco inteiro).',
    keys: ['ArrowUp'],
    scope: 'slides',
    keyWhen: (env) => inStrip(env) && blockStep(env, -1) !== null,
    enabled: (env) => blockStep(env, -1) !== null,
    run: (env) => step(env, -1),
  },
  {
    id: 'blocks.select',
    label: 'Selecionar Bloco de Falas',
    tip: 'Seleciona os slides do bloco de falas do slide atual (a base e o trecho das falas vinculadas a ela): Ctrl+↑/↓ move o bloco inteiro.',
    enabled: (env) => activeBlock(env) !== null,
    run: (env) => {
      const b = activeBlock(env);
      if (b) selectBlock(env, b, { collapsed: isCollapsed(env, b) });
    },
  },
  {
    id: 'blocks.collapseAll',
    label: 'Recolher Todos os Blocos de Falas',
    tip: 'Cada bloco de falas vira uma linha só na faixa de miniaturas (os que nascerem depois nascem abertos).',
    icon: CollapseIcon,
    enabled: (env) => {
      const doc = st(env).doc;
      if (!doc) return false;
      const done = collapsedNow(env);
      return blocksOf(doc).blocks.some((b) => !isBlockCollapsed(b, done));
    },
    run: (env) => {
      const doc = st(env).doc;
      if (!doc) return;
      const blocks = blocksOf(doc).blocks;
      if (setBlocksCollapsed(env.store, blocks, true)) {
        st(env).notify('info', `${blocks.length} blocos de falas recolhidos na faixa de miniaturas.`);
      }
    },
  },
  {
    id: 'blocks.expandAll',
    label: 'Expandir Todos os Blocos de Falas',
    tip: 'Mostra cada slide de todos os blocos de falas na faixa de miniaturas.',
    icon: ExpandIcon,
    enabled: (env) => {
      const doc = st(env).doc;
      if (!doc) return false;
      return collapsedKeys(blocksOf(doc), collapsedNow(env)).size > 0;
    },
    run: (env) => {
      expandAllBlocks(env.store);
    },
  },
];
