/**
 * Ganchos de DIAGNÓSTICO para os cenários no Edge (`e2e/V02-link.ts`), pendurados em
 * `window.__vnboboEditor.link` pela barra de status (só quando o gancho de teste do app existe — o mesmo
 * do E00). Medem DENTRO da página, no build de produção, o que o PLANO_F5 V02 (i) pede: `viewSlide` de
 * um vinculado depois de mudar a base, mudar um objeto da base com N dependentes por um comando, a
 * Nova Fala. Nada aqui grava em disco nem muda o documento fora de comandos.
 */
import type { ObjectId, SceneObject, SlideId } from '@vnbobo/format';
import { defineCommand } from '../doc/command.ts';
import { unlink } from '../doc/commands/link.ts';
import { newLine } from '../doc/commands/speech.ts';
import type { EditorDoc } from '../doc/model.ts';
import { dependentsOf, patchObject, resolvedOf, viewSlide, type EditScope } from '../doc/slide-view.ts';
import type { EditorStore } from '../doc/store.ts';

const testPatch = defineCommand<{ slide: SlideId; id: ObjectId; patch: Record<string, unknown>; scope: EditScope }>({
  id: 'link.testPatch',
  label: 'Mover objeto',
  apply(draft, a) {
    patchObject(draft, a.slide, a.id, a.patch, undefined, { scope: a.scope });
  },
});

/** O palco resolvido sem IDs (posição no lugar do ID; linhagem fora) — para comparar antes × depois. */
function shapeOf(doc: EditorDoc | null, slide: SlideId): string | null {
  const s = viewSlide(doc, slide);
  if (!s) return null;
  const strip = (o: SceneObject): unknown => {
    const { id: _i, aliases: _a, ...rest } = o as SceneObject & { aliases?: unknown };
    return rest.kind === 'group'
      ? { ...rest, children: (rest as { children: SceneObject[] }).children.map(strip) }
      : rest;
  };
  return JSON.stringify({ background: s.background, objects: s.objects.map(strip) });
}

export function linkTestHooks(store: EditorStore) {
  const doc = () => store.getState().doc;
  return {
    /** Despacha uma mudança de chaves de topo com alcance; devolve o tempo do comando (ms). */
    patch(slide: SlideId, id: ObjectId, patch: Record<string, unknown>, scope: EditScope): number {
      const t0 = performance.now();
      store.getState().dispatch(testPatch, { slide, id, patch, scope });
      return performance.now() - t0;
    },
    /** `viewSlide` de cada slide (ms por chamada — a 1ª depois de uma mudança na cadeia recalcula). */
    viewMs(ids: readonly SlideId[]): number[] {
      const d = doc();
      return ids.map((id) => {
        const t0 = performance.now();
        viewSlide(d, id);
        return performance.now() - t0;
      });
    },
    /**
     * `viewSlide` FRIO de cada slide: num documento à parte (o do store com a `base` numa referência nova —
     * a cadeia de todos os dependentes deixa de bater no cache) e, em seguida, QUENTE
     * (a 2ª chamada). O store não muda.
     */
    viewColdMs(base: SlideId, ids: readonly SlideId[]): { cold: number[]; warm: number[] } {
      const d = doc();
      const raw = d?.slides[base];
      if (!d || !raw) return { cold: [], warm: [] };
      // a base numa referência NOVA (mesmo conteúdo): o cache do resolvedor confere a cadeia pelas referências
      const fresh: EditorDoc = { ...d, slides: { ...d.slides, [base]: { ...raw } } };
      const time = (): number[] =>
        ids.map((id) => {
          const t0 = performance.now();
          viewSlide(fresh, id);
          return performance.now() - t0;
        });
      const cold = time();
      return { cold, warm: time() };
    },
    /** Nova Fala vinculada a partir do ativo; devolve o tempo do comando (ms). */
    newLine(): number {
      const t0 = performance.now();
      store.getState().dispatch(newLine, { mode: 'linked' });
      return performance.now() - t0;
    },
    unlink(slide: SlideId): boolean {
      return store.getState().dispatch(unlink, { slide });
    },
    dependents(slide: SlideId): number {
      const d = doc();
      return d ? dependentsOf(d, slide).length : 0;
    },
    /** Profundidade da cadeia (saltos). */
    depth(slide: SlideId): number {
      return (resolvedOf(doc(), slide)?.chain.length ?? 1) - 1;
    },
    /** O palco resolvido de cada slide, sem IDs (`null` = não resolve/não existe). */
    stages(ids: readonly SlideId[]): (string | null)[] {
      const d = doc();
      return ids.map((id) => shapeOf(d, id));
    },
    /** A última mensagem da barra (o aviso de alcance entra nela). */
    lastMessage(): string | null {
      return store.getState().messages.at(-1)?.text ?? null;
    },
  };
}
