/**
 * PE22 (ROTEIRO v0.5, §9.1): as chaves CONHECIDAS de cada objeto de chaves fixas do `roteiro.json` e o aviso de chave
 * desconhecida (`roteiro.chave`, com o caminho e, quando há uma conhecida parecida, "quis dizer …?"). Antes da v0.5 uma
 * chave escrita errado (`contentWarnig`) era ignorada CALADA. Comentários não são avisados: chave começando com `_`
 * (ex. `"_leia"`) ou `$` (ex. `"$schema"`). Os mapas livres (`marcarVistos`, `desbloqueios`, `convencoes`) e os objetos
 * do formato (`variaveis` — `VariableDef`, validado pelo formato; `opcoes`) não passam por aqui. Puro. Dono: F8.03a.
 */
import type { ScreenplayDiagnostic } from './types.ts';

/** Código do aviso de chave desconhecida no `roteiro.json`. */
export const CONFIG_UNKNOWN_KEY = 'roteiro.chave';

/** Chaves do topo do `roteiro.json` (ROTEIRO §9.1). */
export const CONFIG_TOP_KEYS: readonly string[] = Object.freeze([
  'formato',
  'sintaxe',
  'projeto',
  'granularidade',
  'arquivos',
  'marcarVistos',
  'desbloqueios',
  'inventario',
  'variaveis',
  'opcoes',
  'capitulos',
  'aoTerminar',
  'inicio',
  'convencoes',
  // v0.6 (PE27, PE35)
  'titulo',
  'jogador',
  'pausa',
]);

/** Chaves de `projeto`. */
export const CONFIG_PROJECT_KEYS: readonly string[] = Object.freeze(['id', 'titulo']);

/** Chaves de `arquivos` (PE01: `raiz`). */
export const CONFIG_FILES_KEYS: readonly string[] = Object.freeze(['raiz', 'elenco', 'catalogo', 'palco', 'regras']);

/** Chaves de um capítulo (`capitulos[]`; PE14: `aoTerminar`; PE22: `contentWarning`; PE40: `gravar`). */
export const CONFIG_CHAPTER_KEYS: readonly string[] = Object.freeze([
  'id',
  'titulo',
  'tituloBloqueado',
  'tipo',
  'gerar',
  'unlockWhen',
  'pausa',
  'aoTerminar',
  'contentWarning',
  'gravar',
  'cenas',
]);

/** Chave de comentário (não avisada): começa com `_` ou `$`. */
export const isCommentKey = (key: string): boolean => key.startsWith('_') || key.startsWith('$');

/** Distância de edição (Damerau restrita: troca de vizinhas conta 1), para o "quis dizer". */
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  return d[a.length]![b.length]!;
}

/** A chave conhecida mais parecida (sem diferenciar maiúsculas; até 1 erro em chaves curtas, 2 nas de 6+ letras). */
export function suggestKey(key: string, known: readonly string[]): string | undefined {
  const k = key.toLowerCase();
  let best: string | undefined;
  let bestD = Infinity;
  for (const cand of known) {
    const dist = editDistance(k, cand.toLowerCase());
    if (dist < bestD) {
      bestD = dist;
      best = cand;
    }
  }
  const limit = Math.min(key.length, best?.length ?? 0) >= 6 ? 2 : 1;
  return best !== undefined && bestD <= limit ? best : undefined;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Avisa as chaves desconhecidas de UM objeto (`path` = o caminho dele, `''` no topo). Não-objeto: nada (quem lê o
 * valor já trata o tipo errado). Ordem do arquivo (a ordem das chaves do JSON).
 */
export function checkObjectKeys(
  obj: unknown,
  known: readonly string[],
  path: string,
  diag: (d: ScreenplayDiagnostic) => void,
): void {
  if (!isObject(obj)) return;
  for (const key of Object.keys(obj)) {
    if (known.includes(key) || isCommentKey(key)) continue;
    const near = suggestKey(key, known);
    diag({
      severity: 'warning',
      code: CONFIG_UNKNOWN_KEY,
      message: `${path ? `${path}.` : ''}${key}: chave desconhecida${near ? ` — quis dizer ${near}?` : ' (ignorada; para um comentário, comece a chave com "_")'}`,
      at: { file: 'roteiro.json', line: 1, column: 1 },
    });
  }
}

/** O caminho de um capítulo nos avisos: `capitulos.<id>` (ou `capitulos[<i>]` sem ID de texto). */
export function chapterPath(c: unknown, index: number): string {
  const id = isObject(c) ? c['id'] : undefined;
  return typeof id === 'string' && id.trim() ? `capitulos.${id}` : `capitulos[${index}]`;
}

/** Todas as chaves desconhecidas do `roteiro.json`: topo, `projeto`, `arquivos` e cada capítulo. */
export function checkConfigKeys(config: unknown, diag: (d: ScreenplayDiagnostic) => void): void {
  if (!isObject(config)) return;
  checkObjectKeys(config, CONFIG_TOP_KEYS, '', diag);
  checkObjectKeys(config['projeto'], CONFIG_PROJECT_KEYS, 'projeto', diag);
  checkObjectKeys(config['arquivos'], CONFIG_FILES_KEYS, 'arquivos', diag);
  const chapters = config['capitulos'];
  if (Array.isArray(chapters))
    chapters.forEach((c, i) => checkObjectKeys(c, CONFIG_CHAPTER_KEYS, chapterPath(c, i), diag));
}

/** Código do aviso de `contentWarning` inválido (vazio ou não texto). */
export const CONFIG_CONTENT_WARNING = 'roteiro.contentWarning';

/**
 * PE22: `capitulos[].contentWarning` (texto) → `Chapter.contentWarning` (F8.15: a caixa de aviso na 1ª entrada do
 * capítulo). Texto aparado; vazio ou outro tipo = aviso com o caminho e nada no projeto. Ausente/`null` = sem aviso.
 */
export function contentWarningOf(
  v: unknown,
  path: string,
  diag: (d: ScreenplayDiagnostic) => void,
): { contentWarning?: string } {
  if (v === undefined || v === null) return {};
  if (typeof v === 'string' && v.trim()) return { contentWarning: v.trim() };
  diag({
    severity: 'warning',
    code: CONFIG_CONTENT_WARNING,
    message: `${path}.contentWarning: ${typeof v === 'string' ? 'texto vazio' : `precisa ser texto (veio ${JSON.stringify(v)})`} — ignorado, o capítulo fica sem aviso de conteúdo`,
    at: { file: 'roteiro.json', line: 1, column: 1 },
  });
  return {};
}

/**
 * ROTEIRO v0.7 (PE40): `capitulos[].gravar` (`true`/`false`) → `Chapter.saveable` (o jogo grava com o jogo neste
 * capítulo?). Sem a chave (ou `null`): nada no projeto — vale a regra do formato (`isChapterSaveable`: um `launcher`
 * num projeto com título desenhado não grava; o resto grava). Outro tipo = aviso `roteiro.chave` com o caminho e nada
 * no projeto.
 */
export function saveableOf(v: unknown, path: string, diag: (d: ScreenplayDiagnostic) => void): { saveable?: boolean } {
  if (v === undefined || v === null) return {};
  if (typeof v === 'boolean') return { saveable: v };
  diag({
    severity: 'warning',
    code: CONFIG_UNKNOWN_KEY,
    message: `${path}.gravar: precisa ser true ou false (veio ${JSON.stringify(v)}) — ignorado, vale a regra padrão (um launcher num jogo com título desenhado não grava; o resto grava)`,
    at: { file: 'roteiro.json', line: 1, column: 1 },
  });
  return {};
}
