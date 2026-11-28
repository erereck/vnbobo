/**
 * PE24 — a publicação de um projeto GERADO com patches próprios (ROTEIRO.md §11.3): quem reaplica os `patches/*.json`
 * é o `vnbobo roteiro`, em toda geração — o projeto não é importado e não tem `import/report.json`. A geração registra
 * na marca (`.vnbobo-roteiro.json`, campo `situacaoPatches`) a situação de cada patch OBRIGATÓRIO (os de
 * `patches/editor.json` ficam de fora: são correções do próprio editor, nunca bloqueiam — F7 B1) com o SHA-256 do patch
 * e o mesmo vocabulário dos importados (`applied`/`lost`/`skipped`); a conferência de publicação (`checkPublishable`)
 * aceita quando cada patch obrigatório de agora é o da marca (mesmo SHA-256) E está `applied`.
 *
 * Módulo FOLHA de propósito: só `node:` e tipos — a conferência de publicação (`config.ts`) o importa sem puxar o
 * gerador (e sem ciclo: `mark.ts` importa `config.ts`). O campo só existe quando há patch obrigatório: um projeto
 * gerado sem patches (ou só com `patches/editor.json`) tem a marca com os MESMOS bytes de antes. Dono: PE24.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Patch } from '@vnbobo/format';
import type { PatchDir } from '../config.ts';

/** O mesmo nome de `mark.ts` (`MARK_FILE`/`MARK_FORMAT`): repetido aqui para o módulo seguir folha. */
const MARK_FILE_NAME = '.vnbobo-roteiro.json';
const MARK_FORMAT_ID = 'vnbobo-roteiro/1';
/** O mesmo de `config.ts` (`EDITOR_PATCH_FILE`). */
const EDITOR_FILE = 'editor.json';

/** Situação de um patch obrigatório na ÚLTIMA geração (campo `situacaoPatches` da marca). */
export interface GeneratedPatchStatus {
  /** Arquivo em `patches/` (só o nome). */
  readonly arquivo: string;
  readonly id: string;
  /** SHA-256 do patch como lido (`JSON.stringify` do objeto validado): patch editado depois da geração = outro SHA. */
  readonly sha: string;
  /** O vocabulário do importador (`PatchResult.status`). */
  readonly status: 'applied' | 'lost' | 'skipped';
  readonly detalhe?: string;
}

/** SHA-256 de um patch (o objeto validado de `loadPatchDir`; a mesma leitura dá o mesmo texto). */
export const patchSha = (p: Patch): string => createHash('sha256').update(JSON.stringify(p), 'utf8').digest('hex');

/** Os patches OBRIGATÓRIOS de uma pasta lida (`loadPatchDir`), na ordem do arquivo e da lista: fora o do editor. */
export function mandatoryPatches(pd: PatchDir): { arquivo: string; patch: Patch }[] {
  const out: { arquivo: string; patch: Patch }[] = [];
  pd.patchFiles.forEach((f, i) => {
    const arquivo = pd.files[i] as string;
    if (arquivo !== EDITOR_FILE) for (const patch of f.patches) out.push({ arquivo, patch });
  });
  return out;
}

/**
 * A situação de cada patch obrigatório nesta geração, para a marca (`[]` = nenhum: a marca fica sem o campo).
 * `results` = o que o `applyPatches` devolveu; `kept` = IDs não reaplicados por estarem em seção mantida pelo escopo
 * (`--cenas`/`--capitulos`): herdam a situação da marca ANTERIOR quando o patch é o mesmo (mesmo SHA-256); senão ficam
 * `skipped` (o patch novo/alterado não chegou à seção mantida).
 */
export function generatedPatchStatuses(
  pd: PatchDir | undefined,
  results: readonly { id: string; status: 'applied' | 'lost' | 'skipped'; detail?: string }[],
  kept: ReadonlySet<string>,
  previous: readonly GeneratedPatchStatus[] | undefined,
): GeneratedPatchStatus[] {
  if (!pd) return [];
  const byId = new Map(results.map((r) => [r.id, r]));
  const prev = new Map((previous ?? []).map((p) => [p.id, p]));
  return mandatoryPatches(pd).map(({ arquivo, patch }): GeneratedPatchStatus => {
    const sha = patchSha(patch);
    const r = byId.get(patch.id);
    if (r) return { arquivo, id: patch.id, sha, status: r.status, ...(r.detail ? { detalhe: r.detail } : {}) };
    const old = prev.get(patch.id);
    if (kept.has(patch.id) && old && old.sha === sha)
      return { arquivo, id: patch.id, sha, status: old.status, ...(old.detalhe ? { detalhe: old.detalhe } : {}) };
    return {
      arquivo,
      id: patch.id,
      sha,
      status: 'skipped',
      detalhe: kept.has(patch.id)
        ? 'na seção mantida pelo escopo (--cenas/--capitulos): gere o projeto inteiro para aplicá-lo'
        : 'não reaplicado nesta geração',
    };
  });
}

const STATUSES: ReadonlySet<string> = new Set(['applied', 'lost', 'skipped']);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Lê `situacaoPatches` de uma marca já lida (ausente/inválido → `undefined`). */
export function readPatchStatuses(mark: unknown): GeneratedPatchStatus[] | undefined {
  if (!isObj(mark)) return undefined;
  const list = mark['situacaoPatches'];
  if (!Array.isArray(list)) return undefined;
  const ok = list.every(
    (e) =>
      isObj(e) &&
      typeof e['arquivo'] === 'string' &&
      typeof e['id'] === 'string' &&
      typeof e['sha'] === 'string' &&
      typeof e['status'] === 'string' &&
      STATUSES.has(e['status']) &&
      (e['detalhe'] === undefined || typeof e['detalhe'] === 'string'),
  );
  return ok ? (list as GeneratedPatchStatus[]) : undefined;
}

/** Um motivo de bloqueio (o `config.ts` põe o `kind: 'patches'`). */
export interface GeneratedPatchBlocker {
  readonly message: string;
  readonly details: string[];
}

/** O comando que regenera (a pasta do roteiro não fica na marca: o autor sabe qual é). */
export const regenerateHint = (dir: string): string => `gere de novo: vnbobo roteiro <pasta-do-roteiro> --dir ${dir}`;

/**
 * A conferência dos patches de um projeto com a marca do gerador. `null` = a pasta NÃO tem a marca (siga a conferência
 * dos importados); `[]` = nada a bloquear. `label` = `patchStatusLabel` (pt-BR da situação).
 */
export function checkGeneratedPatches(
  dir: string,
  pd: PatchDir,
  label: (status: string) => string,
): GeneratedPatchBlocker[] | null {
  const file = join(dir, MARK_FILE_NAME);
  if (!existsSync(file)) return null;
  const fmt = (n: number): string => n.toLocaleString('pt-BR');
  let mark: unknown;
  try {
    mark = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    mark = undefined;
  }
  const mandatory = mandatoryPatches(pd);
  if (!mandatory.length) return [];
  if (!isObj(mark) || mark['formato'] !== MARK_FORMAT_ID)
    return [
      {
        message: `${MARK_FILE_NAME} ilegível: não dá para conferir se os ${fmt(mandatory.length)} patch(es) de patches/ foram aplicados na geração`,
        details: [regenerateHint(dir)],
      },
    ];
  const recorded = readPatchStatuses(mark);
  const byId = new Map((recorded ?? []).map((p) => [p.id, p]));
  const stale: string[] = [];
  const bad: string[] = [];
  for (const { arquivo, patch } of mandatory) {
    const rec = byId.get(patch.id);
    const where = `${patch.id} (patches/${arquivo})`;
    if (!rec)
      stale.push(
        recorded
          ? `${where}: novo depois da última geração do roteiro`
          : `${where}: sem registro na marca (gerado antes do registro dos patches)`,
      );
    else if (rec.sha !== patchSha(patch)) stale.push(`${where}: alterado depois da última geração do roteiro`);
    else if (rec.status !== 'applied')
      bad.push(`${where}: ${label(rec.status)}${rec.detalhe ? ` — ${rec.detalhe}` : ''}`);
  }
  const blockers: GeneratedPatchBlocker[] = [];
  if (stale.length)
    blockers.push({
      message: `${fmt(stale.length)} de ${fmt(mandatory.length)} patch(es) de patches/ mudaram depois da última geração do roteiro: ainda não estão no projeto`,
      details: [...stale, regenerateHint(dir)],
    });
  if (bad.length)
    blockers.push({
      message: `${fmt(bad.length)} de ${fmt(mandatory.length)} patch(es) obrigatório(s) NÃO aplicado(s) na última geração do roteiro: o jogo iria ao ar sem a correção (DECISOES #10)`,
      details: [...bad, `corrija patches/*.json (alvo, test) e ${regenerateHint(dir)}`],
    });
  return blockers;
}
