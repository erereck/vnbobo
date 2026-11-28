/**
 * Junta as diretivas do NÚCLEO (03a — compiladas por `scene.ts`, nomes em `CORE_DIRECTIVES`) e as da VITRINE (03d,
 * que só REGISTRA pela API de `extension.ts`: `registerDirective`/`registerAttribute`). Dono: F8.03a.
 *
 * Protocolo da vitrine (F8.03d): crie `src/directives/vitrine/index.ts` com `export function registerVitrine(reg:
 * DirectiveRegistry): void` (que só chama `reg.registerDirective`/`reg.registerAttribute`) e peça à 03a (Pedidos do
 * CONTRACT.md) a linha que o chama aqui. Até lá, o registro padrão tem só o núcleo.
 */
import { createRegistry, defaultRegistry, type DirectiveRegistry } from '../extension.ts';
import { finalizeVitrine } from './vitrine/finalize.ts';
import { hasVitrine, registerVitrine } from './vitrine/index.ts';
import { createVitrineSession, VITRINE_DATA_KEY, type VitrineSession } from './vitrine/session.ts';

/**
 * A vitrine com o pós-passo (pedidos 1 e 2 da F8.03d, ligados pela F8.03a-fix). O finalizador CONSOME a sessão
 * (esvazia itens e remendos): um `finalizeVitrine` repetido sobre ela — o `compileVitrine`, que finaliza por conta
 * própria — devolve o resultado igual, sem aplicar duas vezes. Quando a 03d registrar o finalizador no próprio
 * `registerVitrine`, esta função passa a ser só `registerVitrine`.
 */
function vitrinePlugin(reg: DirectiveRegistry): void {
  if (!hasVitrine(reg)) registerVitrine(reg);
  if (reg.finalizers.some((f) => f.key === VITRINE_DATA_KEY)) return;
  reg.registerFinalizer({
    owner: 'F8.03d (vitrine)',
    key: VITRINE_DATA_KEY,
    create: createVitrineSession,
    finalize(result, { session }) {
      const s = session as VitrineSession;
      const out = finalizeVitrine(result, { session: s });
      s.items.clear();
      s.patches.length = 0;
      return out;
    },
  });
}

/** Registradores de fora do núcleo. */
const PLUGINS: readonly ((reg: DirectiveRegistry) => void)[] = [vitrinePlugin];

let installed = false;

/** O registro padrão com todas as extensões da engine instaladas (uma vez). */
export function engineRegistry(): DirectiveRegistry {
  const reg = defaultRegistry();
  if (!installed) {
    installed = true;
    for (const p of PLUGINS) p(reg);
  }
  return reg;
}

/** Um registro NOVO com as extensões da engine (testes que querem isolar registros próprios). */
export function freshEngineRegistry(): DirectiveRegistry {
  const reg = createRegistry();
  for (const p of PLUGINS) p(reg);
  return reg;
}
