/**
 * Rota de ATUALIZAÇÃO do pacote portátil (F7, U1 — docs/F7_DESENHO.md §12 e §18): `/__vnbobo/update/<ação>`,
 * a conversa em `src/update/protocol.ts`. Quem faz o trabalho é o atualizador do pacote
 * (`launcher/update/updater.ts`); aqui só a porta HTTP:
 *
 * - `GET status` — lê (nunca dispara rede: a conferência automática é da abertura do pacote);
 * - `POST check` / `apply` / `rollback` / `settings` — SÓ com a guarda de gravação (`isTrustedWrite`: o próprio
 *   PC, mesma origem, `X-VNbobo-Editor: 1`) → senão 403 sem chamar o atualizador. A guarda vale nos DOIS
 *   lugares: o despachante do servidor nega por padrão desde a W14 (escrita sem a guarda nem chega aqui) e esta
 *   rota confere de novo.
 *
 * Fora do pacote com versões (repositório, `npm run dev`, pacote antigo) o `status` responde `mode: 'repo'` e
 * os pedidos de escrita são recusados — a página não mostra nada.
 *
 * Montagem (pedidos da U1 — ver `packages/editor/CONTRACT.md`, seção U1): `dev/project-server.ts` recolhe este
 * arquivo como recolhe `publish-route.ts`/`preview-route.ts`, e `launcher/package.ts` o embute no pacote.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { EditorRoute, RouteContext } from './project-server.ts';
import {
  REPO_STATUS,
  UPDATE_ROUTE_PREFIX,
  type UpdateFailure,
  type UpdateStartReply,
  type UpdateStatus,
} from '../src/update/protocol.ts';
import { updaterFor } from '../launcher/update/instance.ts';
import type { Updater } from '../launcher/update/updater.ts';

const JSON_TYPE = 'application/json; charset=utf-8';
const ACTIONS = new Set(['status', 'check', 'apply', 'rollback', 'settings']);

const notPortable = (action: UpdateFailure['action']): UpdateFailure => ({
  code: 'not-portable',
  message: 'A atualização automática só existe no VNbobo portátil.',
  at: new Date().toISOString(),
  action,
});

/** A rota com um atualizador escolhido por quem monta (testes); `ROUTE` usa o do pacote em uso. */
export function createUpdateRoute(resolveUpdater: (ctx: RouteContext) => Updater | null): EditorRoute {
  return {
    prefix: UPDATE_ROUTE_PREFIX,
    async handle(req: IncomingMessage, res: ServerResponse, ctx: RouteContext): Promise<void> {
      const action = ctx.parts[0] ?? '';
      if (ctx.parts.length !== 1 || !ACTIONS.has(action)) return ctx.send(404, 'rota desconhecida');
      const method = req.method ?? 'GET';
      const json = (status: number, body: unknown): void => ctx.send(status, JSON.stringify(body), JSON_TYPE);
      if (action === 'status') {
        if (method !== 'GET' && method !== 'HEAD') return ctx.send(405, 'operação não suportada');
        const status: UpdateStatus = resolveUpdater(ctx)?.status() ?? REPO_STATUS;
        return json(200, status);
      }
      if (method !== 'POST') return ctx.send(405, 'operação não suportada');
      // a guarda ANTES de qualquer coisa (nem o atualizador é criado para um pedido de outro site)
      if (!ctx.trusted) return ctx.send(403, 'só o editor aberto neste computador pode atualizar o VNbobo');
      const updater = resolveUpdater(ctx);
      if (action === 'settings') {
        let body: unknown;
        try {
          body = JSON.parse(new TextDecoder().decode(await ctx.body(1024)));
        } catch {
          return ctx.send(400, 'corpo inválido');
        }
        const enabled = (body as { enabled?: unknown } | null)?.enabled;
        if (typeof enabled !== 'boolean') return ctx.send(400, 'corpo inválido');
        if (!updater) return json(409, { started: false, error: notPortable('check'), status: REPO_STATUS });
        return json(200, updater.setEnabled(enabled));
      }
      if (!updater) {
        const reply: UpdateStartReply = {
          started: false,
          error: notPortable(action === 'check' ? 'check' : action === 'apply' ? 'update' : 'rollback'),
          status: REPO_STATUS,
        };
        return json(409, reply);
      }
      if (action === 'check') return json(200, await updater.checkNow());
      const r = action === 'apply' ? updater.apply() : updater.rollback();
      const reply: UpdateStartReply = r.started
        ? { started: true, status: updater.status() }
        : { started: false, error: r.error, status: updater.status() };
      return json(r.started ? 202 : 409, reply);
    },
  };
}

/** A rota do pacote em uso: no pacote, `ctx.repoRoot` é a pasta `versoes/<versão>`. */
export const ROUTE: EditorRoute = createUpdateRoute((ctx) => updaterFor(ctx.repoRoot, (m) => ctx.log(m)));
