/**
 * Recolher contribuições de PONTOS DE EXTENSÃO (arquiteto do editor — molde do E00): cada ponto lê os
 * módulos das tarefas por `import.meta.glob` (eager) e passa o resultado por aqui. PURO (sem DOM nem
 * React): os testes dão módulos falsos e conferem a mesma regra que o app usa.
 *
 * Regra: módulos na ordem do CAMINHO (estável entre máquinas), definições pela `order` e depois pelo
 * `id`; ID repetido é erro (duas tarefas não podem entregar o mesmo item sem saber uma da outra); um
 * módulo sem a exportação esperada é ignorado (arquivo da tarefa ainda vazio).
 *
 * W20 (editor como site): uma definição com `needsServer: true` só existe com o servidor do VNbobo — sem ele
 * (`hasServer()`, `host.ts`) o `collect` a descarta (Contas de publicação, Atualizar do roteiro, Atualizações do
 * portátil…). Cada dono marca a sua; nenhum `if` espalhado pela interface.
 */
import { hasServer } from './host.ts';

/** O mínimo de toda definição recolhida. */
export interface ContributionDef {
  /** ID estável (`<área>.<nome>`). */
  readonly id: string;
  /** Ordem (menor primeiro). */
  readonly order: number;
  /** W20: só com o servidor do VNbobo (o modo site descarta). */
  readonly needsServer?: boolean;
}

/** W20: tira as definições `needsServer` quando não há o servidor do VNbobo (o modo site). */
export function withoutServerOnly<T extends { readonly needsServer?: boolean }>(list: readonly T[]): T[] {
  return hasServer() ? [...list] : list.filter((d) => !d.needsServer);
}

/**
 * Definições `key` de todos os `modules` (resultado de um `import.meta.glob(…, { eager: true })`),
 * ordenadas. `point` nomeia o ponto de extensão na mensagem de erro.
 */
export function collectContributions<T extends ContributionDef>(
  modules: Readonly<Record<string, unknown>>,
  key: string,
  point: string,
): T[] {
  const out: T[] = [];
  const seen = new Map<string, string>();
  for (const path of Object.keys(modules).sort()) {
    const mod = modules[path] as Record<string, unknown> | undefined;
    const list = mod?.[key];
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw new Error(`${point}: ${path} exporta ${key} que não é uma lista`);
    for (const def of list as T[]) {
      if (!def || typeof def.id !== 'string' || typeof def.order !== 'number')
        throw new Error(`${point}: ${path} exporta em ${key} um item sem id/order`);
      const other = seen.get(def.id);
      if (other) throw new Error(`${point}: ID repetido "${def.id}" (${other} e ${path})`);
      seen.set(def.id, path);
      if (def.needsServer && !hasServer()) continue;
      out.push(def);
    }
  }
  return out.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
