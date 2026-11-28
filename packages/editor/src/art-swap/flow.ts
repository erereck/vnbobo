/**
 * **Aplicar** a troca de artes (A1): a guarda do projeto "em migração" + os bytes no `PendingAssets` + o comando
 * `asset.swapArt` (UMA entrada de desfazer). A janela chama isto; os testes também (com as dependências injetadas).
 *
 * - `ok`: aplica — com o texto das tabelas/scripts lido da fonte (`readUsageTexts`), as imagens antigas que ficarem
 *   sem uso saem do projeto na mesma entrada (`dropUnused`; ao salvar, o arquivo delas sai da pasta do projeto) — a
 *   não ser que a pessoa peça para MANTER as antigas (`keepOld`). `dropped` diz quantas saíram. Com `keepOld`, a
 *   imagem nova leva `derivedFrom: { op: 'replace' }` (de qual antiga saiu — F7, W15, G13: `withReplaceDerivations`).
 * - `migrating` SEM escolha: NÃO grava nada (nem bytes pendentes, nem comando) e devolve `needsChoice` — a janela
 *   mostra "Concluir migração e trocar" / "Trocar numa cópia do projeto…".
 * - `conclude`: Arquivo › Concluir migração (a pergunta de sempre, que grava o `editor.json` como `owned`); se a
 *   pessoa desistir, nada muda.
 * - `copy`: Arquivo › Salvar como… (a cópia já sai `owned` e passa a ser o projeto aberto); depois aplica nela.
 * - só leitura / carregando / sem projeto: recusa com a frase.
 */
import { uiConcludeMigration } from '../app/backstage/actions.ts';
import { openForm } from '../app/backstage/dialogs.ts';
import type { EditorEnv } from '../app/env.tsx';
import { swapArt } from '../doc/commands/art-swap.ts';
import { assetUsageFiles, type ExternalAssetTexts } from '../doc/commands/assets.ts';
import { pendingAssetsOf } from '../io/pending-assets.ts';
import { ioView } from '../io/view.ts';
import { withReplaceDerivations, type SwapPlan } from './apply.ts';
import { artSwapGate, GATE_TEXT } from './state.ts';

export type ApplyChoice = 'conclude' | 'copy';

export type ApplyStatus =
  /** Aplicada (o comando entrou na história). */
  | 'applied'
  /** Projeto em migração: escolha antes (nada foi gravado). */
  | 'needsChoice'
  /** A pessoa desistiu da migração/cópia (nada foi gravado). */
  | 'cancelled'
  /** Recusada (só leitura, carregando, sem projeto, comando recusado). */
  | 'refused';

export interface ApplyResult {
  readonly status: ApplyStatus;
  readonly message?: string;
  /** Aplicada: quantas imagens antigas saíram do projeto (sem uso). */
  readonly dropped?: number;
}

export interface ApplyOptions {
  /** Manter as imagens antigas no projeto mesmo sem uso (padrão: as sem uso saem). */
  readonly keepOld?: boolean;
}

/** O que a escolha chama (injetável nos testes). */
export interface ApplyDeps {
  conclude(env: EditorEnv): Promise<void>;
  saveAsCopy(env: EditorEnv): Promise<void>;
}

export const DEFAULT_APPLY_DEPS: ApplyDeps = {
  conclude: (env) => uiConcludeMigration(env),
  saveAsCopy: (env) => openForm(env.store, 'saveAs'),
};

const gateOf = (env: EditorEnv) => artSwapGate(env.store.getState().doc, ioView(env.store.getState()));

/**
 * O texto das tabelas e scripts do projeto (o que o "Limpar mídia não usada" exige para afirmar "sem uso"), lido da
 * fonte. Algum arquivo que não abre = `null` (as imagens antigas ficam no projeto).
 */
export async function readUsageTexts(env: EditorEnv): Promise<ExternalAssetTexts | null> {
  const doc = env.store.getState().doc;
  const fs = env.source?.fs;
  if (!doc || !fs) return null;
  const dec = new TextDecoder();
  const files: Record<string, string> = {};
  for (const f of assetUsageFiles(doc.project)) {
    const bytes = await fs.read(f).catch(() => null);
    if (!bytes) return null;
    files[f] = dec.decode(bytes);
  }
  return { files };
}

/** Aplica o plano (regras no topo). */
export async function applyArtSwap(
  env: EditorEnv,
  plan: SwapPlan,
  choice?: ApplyChoice,
  deps: ApplyDeps = DEFAULT_APPLY_DEPS,
  opts: ApplyOptions = {},
): Promise<ApplyResult> {
  if (!plan.args.swaps.length) return { status: 'refused', message: 'Marque pelo menos uma imagem para trocar.' };
  let gate = gateOf(env);
  if (gate === 'migrating') {
    if (!choice) return { status: 'needsChoice' };
    if (choice === 'conclude') await deps.conclude(env);
    else await deps.saveAsCopy(env);
    gate = gateOf(env);
    if (gate === 'migrating') return { status: 'cancelled' };
  }
  if (gate !== 'ok') return { status: 'refused', message: GATE_TEXT[gate] };
  const usage = opts.keepOld ? null : await readUsageTexts(env);
  const st = env.store.getState();
  const pending = pendingAssetsOf(env.store);
  // só os bytes que o projeto (gravado ou pendente) ainda não tem: mesmo hash = mesmo arquivo
  const fresh = plan.media.filter((m) => !st.doc?.project.assets[m.id] && !pending.has(m.id));
  for (const m of fresh) {
    pending.put(m.id, m.entry.file, new Blob([m.bytes as Uint8Array<ArrayBuffer>], { type: m.entry.mime }));
  }
  // W15 (G13): mantendo as antigas, a nova diz de qual saiu (`derivedFrom` 'replace'); sem manter, as sem uso saem
  const args = opts.keepOld ? withReplaceDerivations(plan.args, st.doc?.project.assets ?? {}) : plan.args;
  const ok = st.dispatch(swapArt, usage ? { ...args, dropUnused: usage } : args);
  if (!ok) {
    if (fresh.length) pending.delete(fresh.map((m) => m.id));
    return { status: 'refused', message: 'A troca foi recusada (veja a mensagem na barra).' };
  }
  const after = env.store.getState().doc?.project.assets ?? {};
  return { status: 'applied', dropped: plan.args.swaps.filter((s) => !after[s.from]).length };
}
