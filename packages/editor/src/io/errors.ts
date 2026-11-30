/**
 * Erros de ENTRADA/SAÍDA em pt-BR para quem usa o editor (W17: erick-10, AMIGO-03, ROB-04). O `fetch` do navegador
 * diz só "Failed to fetch" quando o servidor do VNbobo (a janela preta do `VNbobo.cmd`, ou o terminal do
 * `npm run editor`) foi fechado; o Node diz "EPERM: operation not permitted, rename '<caminho absoluto>'…" quando
 * outro programa (antivírus, OneDrive, um editor de texto) está com o arquivo aberto. Aqui viram a causa e o que
 * fazer — sem jargão em inglês e sem caminho absoluto da máquina. PURO.
 */

/** A frase de quando o servidor local não responde (fechado, ou caiu). */
export const SERVER_DOWN_TEXT =
  'O VNbobo não está respondendo: a janela preta do VNbobo (VNbobo.cmd) — ou o terminal do "npm run editor" — foi fechada. Abra-o de novo e tente outra vez; o que você fez continua aqui no editor.';

/** Mensagem quando o navegador recusa gravar por falta de espaço. */
export const QUOTA_TEXT = 'Sem espaço neste navegador: exporte (.zip) e exclua projetos antigos.';

/** O erro é o de cota do navegador (`QuotaExceededError`, ou o NS_ERROR do Firefox)? */
export function isQuotaError(e: unknown): boolean {
  const o = e as { name?: string; message?: string } | null;
  return o?.name === 'QuotaExceededError' || /quota.?exceeded|NS_ERROR_FILE_NO_DEVICE_SPACE/i.test(o?.message ?? '');
}

/** O erro é o do `fetch` sem resposta (servidor fechado, conexão recusada/cortada)? */
export function isServerDown(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  if (e.name === 'AbortError') return false;
  // Chromium/Edge: "Failed to fetch"; Firefox: "NetworkError when attempting to fetch resource."; Safari: "Load
  // failed"; Node (undici): "fetch failed"
  return /failed to fetch|networkerror|load failed|fetch failed|network request failed|err_connection/i.test(e.message);
}

/** Código de erro do sistema de arquivos citado na mensagem (EPERM, EBUSY…), se houver. */
const LOCKED_CODES = /\b(EPERM|EBUSY|EACCES|ETXTBSY)\b/;

/** O arquivo do projeto (relativo) citado numa mensagem do Node, sem o caminho absoluto da máquina. */
function projectFileIn(text: string): string | null {
  // o caminho entre aspas depois do código ("rename 'C:\…\chapters\ep2\ch-2-parte-2.json.tmp' -> …")
  const m = /'([^']+)'/.exec(text);
  if (!m?.[1]) return null;
  const parts = m[1]
    .replace(/\\/g, '/')
    .replace(/\.tmp$/, '')
    .split('/');
  // do 1º pedaço que é uma pasta do projeto em diante (chapters/, assets/, data/, scripts/, patches/)
  const at = parts.findIndex((p) => /^(chapters|assets|data|scripts|patches)$/.test(p));
  if (at >= 0) return parts.slice(at).join('/');
  const last = parts.at(-1);
  return last && /\.(json|ts|js|png|jpe?g|webp|m4a|mp3|ogg)$/i.test(last) ? last : null;
}

/** Mensagem de um arquivo PRESO por outro programa (`null` se não for esse o caso). */
export function lockedFileText(text: string): string | null {
  if (!LOCKED_CODES.test(text)) return null;
  const file = projectFileIn(text);
  return `Outro programa (antivírus, OneDrive, um editor de texto…) está usando ${file ? `o arquivo ${file}` : 'um arquivo do projeto'}: feche-o (ou espere a sincronização terminar) e tente de novo.`;
}

/**
 * A causa de uma falha de leitura/gravação em pt-BR: servidor fechado, arquivo preso, ou a mensagem original (já em
 * pt-BR na maior parte), sem caminhos absolutos.
 */
export function friendlyIoError(e: unknown): string {
  // W20 (R1-01): navegador sem espaço (cota) — a frase clara, não a do navegador em inglês
  if (isQuotaError(e)) return QUOTA_TEXT;
  if (isServerDown(e)) return SERVER_DOWN_TEXT;
  const text = e instanceof Error ? e.message : String(e);
  // o servidor já traduziu o arquivo preso (`dev/project-write.ts` `diskErrorText`): só a frase dele
  const told = /Outro programa \(.*?tente de novo\./.exec(text);
  if (told) return told[0];
  return lockedFileText(text) ?? stripAbsolutePaths(text);
}

/** Tira caminhos absolutos do Windows/Unix de uma mensagem (privacidade e legibilidade). */
export function stripAbsolutePaths(text: string): string {
  return text
    .replace(/'[A-Za-z]:\\[^']*'/g, (p) => `'${tail(p.slice(1, -1))}'`)
    .replace(/'\/(?:[^'/]+\/)+[^']*'/g, (p) => `'${tail(p.slice(1, -1))}'`);
}

const tail = (path: string): string => path.replace(/\\/g, '/').split('/').slice(-2).join('/');
