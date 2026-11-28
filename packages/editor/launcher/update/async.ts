/**
 * Ajudantes para o trabalho pesado da atualização NÃO segurar o laço de eventos do servidor do editor (a página
 * pergunta o progresso enquanto a versão nova é montada; outras janelas e imagens continuam sendo servidas).
 */

/** Cede a vez ao laço de eventos. */
export const yieldToEventLoop = (): Promise<void> => new Promise((ok) => setImmediate(ok));

/** Roda `fn` em cada item, no máximo `n` ao mesmo tempo; o 1º erro para tudo (espera os que já começaram). */
export async function inPool<T>(items: readonly T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const errors: unknown[] = [];
  const worker = async (): Promise<void> => {
    while (errors.length === 0 && next < items.length) {
      const item = items[next++] as T;
      try {
        await fn(item);
      } catch (e) {
        errors.push(e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, n), items.length) }, worker));
  if (errors.length) throw errors[0];
}
