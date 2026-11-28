/**
 * REGISTRO dos componentes por formulário (dono: L07 — PLANO_F6 L07 marco 1). Cada componente mora numa pasta
 * `src/components/<tipo>/` com um `component.tsx` exportando `COMPONENT` (o contrato em `form/def.ts`) — recolhido aqui
 * por `import.meta.glob`, como os outros pontos de extensão do editor: a L08 entrega Barra, Temporizador, Inventário e
 * Deck/Loja sem editar este arquivo, a galeria (`gallery.ribbon.tsx`), os comandos (`commands-ui/components.commands.ts`)
 * nem a janela (`form/component.overlay.tsx`).
 *
 * A galeria Componentes ▾ lista na ordem `order`; `type` repetido ou versão inválida = erro (duas tarefas não entregam o
 * mesmo componente sem saber uma da outra).
 */
import type { ObjectId, SceneObject } from '@vnbobo/format';
import { componentRootOf } from '../doc/f6.ts';
import type { ReadonlyObject } from '../doc/slide-view.ts';
import type { AnyComponentDef, ComponentModule } from './form/def.ts';

/** As definições de `modules` (resultado de um `import.meta.glob(…, { eager: true })`), ordenadas. Puro (testes). */
export function collectComponents(modules: Readonly<Record<string, unknown>>): AnyComponentDef[] {
  const out: AnyComponentDef[] = [];
  const seen = new Map<string, string>();
  for (const path of Object.keys(modules).sort()) {
    const def = (modules[path] as ComponentModule | undefined)?.COMPONENT;
    if (!def) continue;
    if (typeof def.type !== 'string' || !def.type) throw new Error(`Componentes: ${path} sem tipo`);
    if (!Number.isInteger(def.version) || def.version < 1)
      throw new Error(`Componentes: ${path} com versão inválida (${String(def.version)})`);
    const other = seen.get(def.type);
    if (other) throw new Error(`Componentes: tipo repetido "${def.type}" (${other} e ${path})`);
    seen.set(def.type, path);
    out.push(def);
  }
  return out.sort((a, b) => a.order - b.order || a.type.localeCompare(b.type));
}

let cache: AnyComponentDef[] | null = null;

/** Os componentes do editor (as pastas `src/components/<tipo>/component.tsx`). */
export function componentDefs(): readonly AnyComponentDef[] {
  return (cache ??= collectComponents(import.meta.glob('./*/component.tsx', { eager: true })));
}

/** O componente de um tipo, ou `undefined` (tipo de um VNbobo mais novo: o editor só oferece Converter em Formas). */
export function componentDef(type: string | undefined): AnyComponentDef | undefined {
  return type === undefined ? undefined : componentDefs().find((d) => d.type === type);
}

/** A raiz do componente de que `id` faz parte (ou `null`) — o mesmo critério da guia contextual Componente. */
export function componentRootIn(objects: readonly SceneObject[] | readonly ReadonlyObject[], id: ObjectId) {
  return componentRootOf(objects as readonly SceneObject[], id);
}
