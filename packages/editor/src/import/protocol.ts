/**
 * IMPORTAR DO POWERPOINT no editor (F7, I2 — PLANO_F7 I2, F7_DESENHO §11 e §18): a conversa entre a página e a rota
 * do servidor local `dev/import-route.ts` (prefixo `/__vnbobo/import/`). Só tipos, constantes e regras PURAS (a página
 * e o servidor usam as mesmas). O Worker de importação é o da I1 (`@vnbobo/importer` núcleo puro); o editor só hospeda.
 *
 *   GET  profile/<nome>                 perfil EMBUTIDO do importador (`generic` — "Genérico — recomendado")
 *   GET  local/<id>/info                o que a reimportação precisa: estado do `editor.json`, `project.import`,
 *                                       o perfil "do projeto" (resolvido NO SERVIDOR — nunca embutido no bundle) e os
 *                                       `patches/*.json` (na ordem do nome, validados — como a CLI)
 *   GET  local/<id>/report              `import/report.json` do projeto (o painel Relatório da importação)
 *   POST local/begin  {id, mode}        abre a gravação numa pasta TEMPORÁRIA `<id>.importando-<token>` → `{ token, have }`
 *   PUT  local/<token>/file/<caminho>   grava um arquivo do projeto na pasta temporária (só caminhos de projeto)
 *   POST local/<token>/finish           troca ATÔMICA: pasta nova = renomear; reimportação = troca de pastas que
 *                                       mantém `editor.json`, `patches/` e os `assets/` que já existiam
 *   POST local/<token>/abort            descarta a pasta temporária
 *
 * Toda escrita exige `isTrustedWrite` (cabeçalho `X-VNbobo-Editor: 1`, mesma origem) — hoje conferido pela própria
 * rota; quando o despachante do S0 negar por padrão, continua igual (F7_DESENHO §18).
 *
 * Dono: I2 (F7).
 */
import type { ImportInfo, MacroRuleProfile, PatchFile } from '@vnbobo/format';

/** Prefixo das rotas de importação. */
export const IMPORT_API = '/__vnbobo/import';
/** Cabeçalho que só o editor manda (o servidor recusa escrita sem ele). */
export const IMPORT_WRITE_HEADER = 'X-VNbobo-Editor';

/** Pasta temporária de uma importação em andamento: `<id>.importando-<token>` (fora da lista de projetos: tem `.`). */
export const TEMP_INFIX = '.importando-';
/** Pasta antiga durante a troca da reimportação: `<id>.antigo-<token>` (apagada logo depois). */
export const OLD_INFIX = '.antigo-';

/** Maior arquivo aceito numa importação (F7_DESENHO §11). */
export const MAX_IMPORT_FILE_BYTES = 512 * 1024 * 1024;
/** Maior arquivo de TEXTO (JSON, relatório, VBA) — a maior seção do SUB tem ~5,4 MB. */
export const MAX_IMPORT_TEXT_BYTES = 64 * 1024 * 1024;

export type ImportMode = 'new' | 'reimport';

export interface BeginRequest {
  /** ID do projeto (nome da pasta, slug). */
  id: string;
  mode: ImportMode;
}

export interface BeginResponse {
  token: string;
  id: string;
  mode: ImportMode;
  /**
   * Assets que o projeto JÁ tem (reimportação): `<assetId>.<ext>` → bytes. O mesmo nome (o SHA-256) com o mesmo
   * tamanho não precisa ser enviado de novo — a troca leva o arquivo que já está lá.
   */
  have: Record<string, number>;
}

/** Recusa de um pedido (`409`/`403`/`422` com corpo JSON). */
export interface ImportRefusal {
  code: RefusalCode;
  /** Frase pt-BR para a janela. */
  message: string;
  /** ID livre sugerido (`exists`). */
  suggestion?: string;
}

export type RefusalCode =
  /** Já existe um projeto com esse nome (importação nova). */
  | 'exists'
  /** O projeto não existe (reimportação). */
  | 'missing'
  /** Migração concluída (`editor.json` em `owned`): reimportar apagaria o trabalho do editor — "Importar como cópia". */
  | 'owned'
  /** O projeto não veio de uma importação (sem `project.import`). */
  | 'notImported'
  /** Outra importação deste projeto em andamento. */
  | 'busy'
  /** A pasta de destino parece a pasta de um jogo original (`.ppt*`/`.pps*` ou `Data/` com arquivos do jogo). */
  | 'unsafe'
  /** Pedido inválido (nome, caminho, conteúdo). */
  | 'invalid'
  /** A importação não mandou tudo (projeto, seção ou asset faltando) — nada foi trocado. */
  | 'incomplete';

export interface FinishResponse {
  id: string;
  mode: ImportMode;
  /** Arquivos gravados nesta importação e bytes. */
  files: number;
  bytes: number;
  /** Reimportação: arquivos mantidos da pasta anterior (`editor.json`, `patches/`, assets que já existiam…). */
  kept: number;
  ms: number;
}

/** O perfil "do projeto" resolvido no servidor (`info`). */
export interface ResolvedProfile {
  /** `project` = `import/profile.json` gravado na importação; `builtin` = embutido; `catalog` = `local/games.json`. */
  from: 'project' | 'builtin' | 'catalog';
  id: string;
  profile: MacroRuleProfile;
}

export interface ProjectImportInfo {
  id: string;
  exists: boolean;
  /** Estado do `editor.json` (`null` = ainda não gravado pelo editor). */
  state: 'migrating' | 'owned' | null;
  uid?: string;
  title?: string;
  /** `project.import` (fontes: nome do arquivo + tamanho). */
  import?: ImportInfo;
  /** Capítulos do projeto (id + título), na ordem. */
  chapters?: { id: string; title: string }[];
  /** Perfil "do projeto" (ausente = não foi possível resolver: `profileError`). */
  profile?: ResolvedProfile;
  profileError?: string;
  /** `patches/*.json` (ordem do nome, validados), para a reimportação reaplicar — como a CLI. */
  patches: PatchFile[];
  patchFiles: string[];
  /** Problema nos patches (arquivo inválido, ID repetido) — a reimportação recusa até corrigir. */
  patchError?: string;
}

// ---------------------------------------------------------------------------------------------
// Caminhos (as MESMAS regras na página e no servidor)
// ---------------------------------------------------------------------------------------------

/** ID de projeto (nome da pasta): o mesmo do servidor de projetos. */
export const PROJECT_ID_RE = /^[a-z0-9][a-z0-9_-]*$/;
/** Token de uma importação (hex). */
export const TOKEN_RE = /^[0-9a-f]{20}$/;
/** `assets/<16 hex>.<ext>` (o nome É o SHA-256 dos bytes; a extensão é a do importador — até 8 letras/dígitos). */
export const ASSET_PATH_RE = /^assets\/([0-9a-f]{16})\.([a-z0-9]{1,8})$/;
/** Extensões que nunca entram como asset (apresentações, executáveis, páginas). */
export const DENIED_ASSET_EXT_RE =
  /^(ppt|pptx|pptm|pps|ppsx|ppsm|pot|potx|potm|exe|dll|com|bat|cmd|ps1|vbs|js|mjs|html|htm|lnk)$/;

/** Extensões de apresentação do PowerPoint (os ORIGINAIS — nunca numa pasta de destino). */
export const PRESENTATION_FILE_RE = /\.(ppt|pptx|pptm|pps|ppsx|ppsm|pot|potx|potm)$/i;

/**
 * Caminho que uma importação pode gravar (F7_DESENHO §11: os de um projeto): `project.json`, `editor.json` (só na
 * importação NOVA — na reimportação o `editor.json` fica), `chapters/**.json`, `data/**.json`, `assets/<hash>.<ext>`,
 * `import/report.{json,html}`, `import/profile.json`, `import/vba/<capítulo>/<módulo>.bas`.
 */
export function isImportPath(rel: string, mode: ImportMode = 'new'): boolean {
  if (!isSafeRelPath(rel)) return false;
  if (rel === 'project.json') return true;
  if (rel === 'editor.json') return mode === 'new';
  if (/^(chapters|data)\/[^/]+(\/[^/]+)*\.json$/.test(rel)) return true;
  if (ASSET_PATH_RE.test(rel)) return true;
  if (rel === 'import/report.json' || rel === 'import/report.html' || rel === 'import/profile.json') return true;
  return /^import\/vba\/[^/]+\/[^/]+\.bas$/.test(rel);
}

/** Relativo, com `/`, sem `..`, `.`, `\`, `:`, byte nulo ou segmento vazio. */
export function isSafeRelPath(rel: string): boolean {
  if (!rel || rel.length > 400 || rel.startsWith('/')) return false;
  if (rel.includes('\\') || rel.includes(':') || rel.includes('\0')) return false;
  return rel.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..' && !/[<>"|?*]/.test(seg));
}

/** Caminho é TEXTO (JSON/HTML/VBA — gravado como veio) ou BINÁRIO (asset)? */
export function isTextImportPath(rel: string): boolean {
  return !ASSET_PATH_RE.test(rel);
}

/** URL de um arquivo dentro de uma importação em andamento. */
export function fileUrl(base: string, token: string, rel: string): string {
  return `${base}/local/${token}/file/${rel.split('/').map(encodeURIComponent).join('/')}`;
}

/** Nome da pasta temporária e da antiga. */
export const tempDirName = (id: string, token: string): string => `${id}${TEMP_INFIX}${token}`;
export const oldDirName = (id: string, token: string): string => `${id}${OLD_INFIX}${token}`;

/** `<id>.importando-<token>` / `<id>.antigo-<token>` → as partes (`null` = outro nome). */
export function parseWorkDir(name: string): { id: string; token: string; kind: 'temp' | 'old' } | null {
  const m = /^([a-z0-9][a-z0-9_-]*)\.(importando|antigo)-([0-9a-f]{20})$/.exec(name);
  if (!m) return null;
  return { id: m[1] as string, token: m[3] as string, kind: m[2] === 'importando' ? 'temp' : 'old' };
}
