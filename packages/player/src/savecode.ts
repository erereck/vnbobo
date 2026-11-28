/**
 * Código de save e arquivo de save na INTERFACE do player (DECISOES #9; G7 — PLANO_F2). O código em
 * si é do runtime (`encodeSaveCode`/`decodeSaveCode`: `NV1.` + base64url(deflate(JSON)), recusa
 * save de outro jogo); aqui ficam a leitura tolerante do que o jogador colar/abrir e as mensagens
 * claras para ele.
 *
 * ARQUIVO exportado = texto (`<jogo>-slot<n>.txt`): uma linha de cabeçalho legível e o código na
 * linha seguinte. Abrir aceita esse arquivo, um texto com o código no meio (mensageiros quebram
 * linhas e acrescentam texto) ou um JSON de `SaveData` (ferramentas).
 */
import { FormatError, assertValidSave, migrateSave, type Project, type SaveData } from '@vnbobo/format';
import { RUNTIME_CONFIG, decodeSaveCode, encodeSaveCode } from '@vnbobo/runtime';

/** Erro com texto para o JOGADOR (sem jargão). */
export class SaveImportError extends Error {
  readonly reason: 'empty' | 'notCode' | 'corrupt' | 'otherGame' | 'tooBig';
  constructor(message: string, reason: SaveImportError['reason']) {
    super(message);
    this.name = 'SaveImportError';
    this.reason = reason;
  }
}

export { encodeSaveCode };

/**
 * W18 (MAL-02): o maior texto colado/arquivo aberto que ainda é lido como save (caracteres/bytes). O código tem no máximo
 * `RUNTIME_CONFIG.saveCodeMaxChars`, o JSON de um `SaveData` no máximo `saveMaxBytes`; a folga cobre o texto que o
 * mensageiro põe em volta do código. Acima disso: recusa na hora, sem ler nem inflar (um "save" feito de propósito por
 * outra pessoa travava ou derrubava a aba — 1,4 MB colados inflavam 1 GB).
 */
export const SAVE_TEXT_MAX_CHARS = Math.max(RUNTIME_CONFIG.saveCodeMaxChars, RUNTIME_CONFIG.saveMaxBytes) + 64 * 1024;

/** W18 (MAL-02): a mensagem do texto/arquivo grande demais para ser um save. */
export const SAVE_TOO_BIG_TEXT = 'Isto é grande demais para ser um save deste jogo.';

const CODE_CHARS = /[A-Za-z0-9_-]/;

/** Acha o código `NV1.…` num texto qualquer (espaços e quebras de linha no meio são ignorados). */
export function extractSaveCode(text: string): string | null {
  const prefix = RUNTIME_CONFIG.saveCodePrefix;
  const flat = text.replace(/\s+/g, '');
  const at = flat.indexOf(prefix);
  if (at < 0) return null;
  let end = at + prefix.length;
  while (end < flat.length && CODE_CHARS.test(flat[end] as string)) end++;
  return end > at + prefix.length ? flat.slice(at, end) : null;
}

/**
 * Texto colado ou arquivo aberto → `SaveData` do jogo `projectId`. Lança `SaveImportError` com a
 * mensagem para o jogador.
 */
export function parseSaveText(text: string, projectId: string, projectTitle = 'este jogo'): SaveData {
  if (text.length > SAVE_TEXT_MAX_CHARS) throw new SaveImportError(SAVE_TOO_BIG_TEXT, 'tooBig');
  const t = text.trim();
  if (!t) throw new SaveImportError('Cole o código do save (ele começa com NV1.).', 'empty');
  if (t.startsWith('{')) {
    let save: SaveData;
    try {
      save = assertValidSave(migrateSave(JSON.parse(t) as unknown).save);
    } catch {
      throw new SaveImportError('Este arquivo não é um save válido.', 'corrupt');
    }
    if (save.projectId !== projectId)
      throw new SaveImportError(`Este save é de outro jogo — não dá para usar em ${projectTitle}.`, 'otherGame');
    return save;
  }
  const code = extractSaveCode(t);
  if (!code) throw new SaveImportError('Isso não parece um código de save. O código começa com NV1.', 'notCode');
  try {
    return decodeSaveCode(code, projectId);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof FormatError && /outro jogo/i.test(msg))
      throw new SaveImportError(`Este código é de outro jogo — não dá para usar em ${projectTitle}.`, 'otherGame');
    if (e instanceof FormatError && /grande demais/i.test(msg)) throw new SaveImportError(SAVE_TOO_BIG_TEXT, 'tooBig');
    throw new SaveImportError('O código está incompleto ou foi alterado. Copie de novo, inteiro.', 'corrupt');
  }
}

/** Nome do arquivo exportado (só letras/números; sem acento). */
export function saveFileName(project: Pick<Project, 'id'>, slot: string): string {
  const safe = (s: string): string =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase();
  const slotPart = /^\d+$/.test(slot) ? `slot${slot}` : safe(slot);
  return `${safe(project.id) || 'save'}-${slotPart}.txt`;
}

/** Conteúdo do arquivo exportado: cabeçalho legível + o código. */
export function saveFileText(project: Pick<Project, 'title'>, save: SaveData, code: string): string {
  return `Save de ${project.title} (${save.label ?? save.slideId}, ${save.timestamp.slice(0, 10)}) — abra no jogo em Carregar → Importar arquivo\n${code}\n`;
}

/** Baixa um texto como arquivo (Blob + `<a download>`). */
export function downloadText(doc: Document, fileName: string, text: string): void {
  const win = doc.defaultView;
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = win?.URL.createObjectURL(blob) ?? '';
  const a = doc.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => win?.URL.revokeObjectURL(url), 10_000);
}

/** Copia um texto (Clipboard API; sem ela, a seleção + `execCommand`). Devolve se conseguiu. */
export async function copyText(
  doc: Document,
  text: string,
  field?: HTMLTextAreaElement | HTMLInputElement,
): Promise<boolean> {
  const nav = doc.defaultView?.navigator;
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
      return true;
    }
  } catch {
    // permissão negada / contexto inseguro: cai para a seleção
  }
  if (!field) return false;
  try {
    field.focus();
    field.select();
    return doc.execCommand?.('copy') === true;
  } catch {
    return false;
  }
}
