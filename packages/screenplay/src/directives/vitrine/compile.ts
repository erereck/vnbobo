/**
 * `compileVitrine(input)` — o compilador do núcleo com a vitrine instalada e o pós-passo aplicado (F8.03d). É o
 * CONTORNO até a F8.03a-fix ligar a vitrine no registro da engine (`src/directives/index.ts`, PLUGINS) e chamar o
 * pós-passo no fim do `compileScreenplay` (o gancho de pós-compilação pedido no `CONTRACT.md`): com os dois, um
 * `compileScreenplay` comum dá o mesmo resultado, byte a byte. Fica fora do `index.ts` da vitrine para não criar ciclo
 * de import (`compile.ts` → `directives/index.ts` → vitrine). Puro. Dono: F8.03d.
 */
import { compileScreenplay, type CompileInput, type CompileResult } from '../../compile.ts';
import { freshEngineRegistry } from '../index.ts';
import { finalizeVitrine } from './finalize.ts';
import { hasVitrine, registerVitrine } from './index.ts';
import { createVitrineSession, VITRINE_DATA_KEY } from './session.ts';

/** Compila com o registro da engine + a vitrine e aplica o pós-passo da vitrine. */
export function compileVitrine(input: CompileInput): CompileResult {
  const registry = input.registry ?? freshEngineRegistry();
  if (!hasVitrine(registry)) registerVitrine(registry);
  const session = createVitrineSession();
  const result = compileScreenplay({
    ...input,
    registry,
    data: { ...(input.data ?? {}), [VITRINE_DATA_KEY]: session },
  });
  return finalizeVitrine(result, { session });
}
