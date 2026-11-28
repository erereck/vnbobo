/**
 * Textos da "Versão nova do VNbobo" (pt-BR, sem jargão). Puro.
 */
import type { AvailableUpdate, UpdateJob, UpdateStatus } from './protocol.ts';

/** "0.9" quando o último número é 0 (como a barra mostra); senão a versão inteira. */
export function shortVersion(v: string): string {
  return v.endsWith('.0') ? v.slice(0, -2) : v;
}

/** Tamanho em MB com vírgula (base 1000, como o Explorador mostra em MB): "1,3 MB", "41 MB", "850 KB". */
export function formatMB(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  const mb = bytes / 1_000_000;
  return `${mb < 10 ? mb.toFixed(1).replace('.', ',') : Math.round(mb)} MB`;
}

const MONTHS = ['jan.', 'fev.', 'mar.', 'abr.', 'maio', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];

/** "2 de nov. de 2026" de `AAAA-MM-DD`. */
export function formatDate(iso: string | null): string | null {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!m) return null;
  return `${Number(m[3])} de ${MONTHS[Number(m[2]) - 1] ?? m[2]} de ${m[1]}`;
}

/** Texto da barra de status com versão nova: "Versão nova (0.9)". */
export function availableLabel(a: AvailableUpdate): string {
  return `Versão nova (${shortVersion(a.version)})`;
}

/** O que vai ser baixado: "1,3 MB (só o editor)" / "41 MB (editor e Node.js)". */
export function downloadSummary(a: AvailableUpdate): string {
  const changed = a.parts.filter((p) => p.changed).map((p) => p.label);
  if (changed.length === 0) return 'nada a baixar';
  const which =
    changed.length === 1 ? `só o ${changed[0]}` : `${changed.slice(0, -1).join(', ')} e ${changed.at(-1) ?? ''}`;
  return `${formatMB(a.downloadBytes)} (${which})`;
}

const PHASE: Readonly<Record<UpdateJob['phase'], string>> = {
  montando: 'Conferindo o que não mudou',
  baixando: 'Baixando',
  conferindo: 'Conferindo a versão nova',
  trocando: 'Trocando de versão',
};

/** "Baixando 0,6 de 1,3 MB (46 %)". */
export function jobLabel(job: UpdateJob): string {
  const what = job.kind === 'rollback' ? 'Voltando à versão anterior' : PHASE[job.phase];
  if (job.phase === 'baixando' && job.totalBytes > 0) {
    const pct = Math.min(100, Math.round((job.doneBytes / job.totalBytes) * 100));
    return `${what} ${formatMB(job.doneBytes)} de ${formatMB(job.totalBytes)} (${pct} %)`;
  }
  return `${what}…`;
}

/** Fração 0–1 para a barra de progresso (`undefined` = sem medida: barra animada). */
export function jobFraction(job: UpdateJob): number | undefined {
  return job.phase === 'baixando' && job.totalBytes > 0 ? Math.min(1, job.doneBytes / job.totalBytes) : undefined;
}

/** Tem o que mostrar na barra/tela inicial? */
export function hasNotice(s: UpdateStatus | null): boolean {
  return !!s && s.mode === 'portable' && (!!s.available || !!s.job || !!s.restarting);
}
