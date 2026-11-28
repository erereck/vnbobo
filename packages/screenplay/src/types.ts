/**
 * Tipos comuns do roteiro (F8_DESENHO §3; especificação: `docs/ROTEIRO.md`). Dono: F8.03a. Campos novos são aditivos;
 * renomear = avisar a 03b e a 03d, que leem estes tipos pelo barril.
 */
import type { JsonValue, VariableDef } from '@vnbobo/format';

/** Posição no arquivo do USUÁRIO: nome relativo à pasta do roteiro, nunca o caminho absoluto (§3.10). */
export interface SourceLocation {
  readonly file: string;
  /** 1-based. */
  readonly line: number;
  /** 1-based. */
  readonly column: number;
}

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

/** Erro/aviso do analisador, do compilador ou das regras, com arquivo:linha:coluna. */
export interface ScreenplayDiagnostic {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly message: string;
  readonly at?: SourceLocation;
}

/** Um arquivo do roteiro já lido (o disco é da CLI — `packages/cli/src/screenplay/**`). */
export interface ScreenplaySource {
  /** Nome relativo à pasta do roteiro (ex.: `abertura.vnr`, `cap1/parque.vnr`). */
  readonly name: string;
  readonly text: string;
}

/** `arquivo:linha:coluna` de uma posição (mensagens e relatórios). */
export function formatLocation(at: SourceLocation | undefined): string {
  return at ? `${at.file}:${at.line}:${at.column}` : '';
}

/** Diagnóstico numa linha legível: `arquivo:linha:coluna: erro [código] mensagem`. */
export function formatDiagnostic(d: ScreenplayDiagnostic): string {
  const sev = d.severity === 'error' ? 'erro' : d.severity === 'warning' ? 'aviso' : 'nota';
  const where = formatLocation(d.at);
  return `${where ? `${where}: ` : ''}${sev} [${d.code}] ${d.message}`;
}

// ---------------------------------------------------------------------------
// Dados do roteiro (ROTEIRO.md §9) — a forma LIDA (o compilador normaliza em `data.ts`)
// ---------------------------------------------------------------------------

/** Um capítulo do `roteiro.json`. */
export interface ScreenplayChapterConfig {
  readonly id: string;
  readonly titulo?: string;
  readonly tituloBloqueado?: string;
  readonly tipo?: 'story' | 'launcher';
  readonly gerar?: boolean;
  readonly unlockWhen?: string | null;
  /** Cena cujo 1º slide é a pausa do capítulo. */
  readonly pausa?: string | null;
  /** Caminhos relativos dos `.vnr`, na ordem. */
  readonly cenas: readonly string[];
  /**
   * PE14: o que acontece quando este capítulo de HISTÓRIA termina — `"titulo"` (volta à tela de título: o fim de
   * antes), `"proximo"` (segue para o começo do próximo capítulo story gerado) ou o ID de um capítulo gerado (segue
   * para o começo dele). Ausente = o `aoTerminar` do topo do `roteiro.json`. Num `launcher`: ignorado (aviso).
   */
  readonly aoTerminar?: string;
  /**
   * PE22: aviso de conteúdo do capítulo (texto) → `Chapter.contentWarning` (F8.15: a caixa na 1ª entrada do capítulo).
   * Vazio ou outro tipo = aviso `roteiro.contentWarning`. Vale também num `launcher` (o player mostra na 1ª entrada em
   * qualquer slide do capítulo).
   */
  readonly contentWarning?: string;
  /**
   * ROTEIRO v0.7 (PE40): o jogo grava neste capítulo? → `Chapter.saveable`. Ausente = a regra do formato (um
   * `launcher` num jogo com título desenhado não grava; o resto grava). Não booleano = aviso `roteiro.chave`.
   */
  readonly gravar?: boolean;
}

/** `roteiro.json` (ROTEIRO.md §9.1). Chave desconhecida = aviso `roteiro.chave` (v0.5, `config-keys.ts`); comentário = chave com `_`/`$`. */
export interface ScreenplayConfig {
  readonly formato?: string;
  readonly sintaxe?: string;
  readonly projeto?: { readonly id?: string; readonly titulo?: string };
  readonly granularidade?: 'cena' | 'capitulo';
  readonly arquivos?: {
    /**
     * F8.03a-fix (PE01): a raiz do que pode ser LIDO (relativa à pasta do roteiro; pode subir com `..`). Com ela, os
     * arquivos de dados declarados aqui e as imagens do catálogo podem ficar fora da pasta do roteiro, desde que dentro
     * da raiz. Sem ela: os arquivos declarados aqui aceitam `..`; as imagens ficam dentro da pasta do roteiro.
     * Nada é gravado fora do `--dir` (e do `--cache`/`--relatorio`).
     */
    readonly raiz?: string;
    readonly elenco?: string;
    readonly catalogo?: string;
    readonly palco?: string | readonly string[];
    readonly regras?: string;
  };
  readonly marcarVistos?: Readonly<Record<string, string>>;
  readonly desbloqueios?: Readonly<Record<string, string>>;
  readonly inventario?: string;
  readonly variaveis?: readonly VariableDef[];
  readonly opcoes?: readonly JsonValue[];
  readonly capitulos?: readonly ScreenplayChapterConfig[];
  /**
   * F8.03a-fix (rodada 3, PE04): onde o jogo começa (`Project.start`) — o ID de um capítulo (o começo dele) ou de uma
   * cena (o começo dela). Sem a chave: o começo do 1º capítulo `story` da lista.
   */
  readonly inicio?: string;
  /**
   * PE14: o padrão do projeto para o fim dos capítulos story que não dizem o seu — `"titulo"` ou `"proximo"`. Sem a
   * chave: `"titulo"`, o padrão da engine (o fim de antes do PE14: nenhum projeto gerado muda sem pedir).
   */
  readonly aoTerminar?: string;
  readonly convencoes?: Readonly<Record<string, JsonValue>>;
  /** v0.6 (PE27): a cena cujo 1º slide é o título desenhado (`Project.titleSlide`). */
  readonly titulo?: string;
  /** v0.6 (PE27): configurações do player sem efeito de história (`PlayerSettings`, os nomes do formato). */
  readonly jogador?: Readonly<Record<string, JsonValue>>;
  /** v0.6 (PE35): a cena da pausa PADRÃO dos capítulos story sem `pausa` própria (`null` no capítulo = nativa). */
  readonly pausa?: string;
}

/** Um personagem do `elenco.json`. */
export interface ScreenplayCharacterConfig {
  readonly nome?: string;
  readonly cor?: string;
  readonly lado?: string;
  readonly arcoPadrao?: string;
  /** `"<arco>/<expressão>"`, `"<arco>"` ou `"<expressão>"` → alias do catálogo. */
  readonly sprites?: Readonly<Record<string, string>>;
  readonly icone?: string;
  /**
   * F8.03a-fix (PE08): deslocamento da linha dos olhos do personagem em TODA vaga (pt do palco; positivo DESCE — um
   * personagem mais baixo —, negativo sobe). Ausente = 0.
   */
  readonly estatura?: number;
}

/** `elenco.json` (ROTEIRO.md §9.2). */
export interface ScreenplayCast {
  readonly personagens?: Readonly<Record<string, ScreenplayCharacterConfig>>;
  readonly familias?: Readonly<Record<string, { readonly modelo?: string; readonly individuos?: readonly string[] }>>;
  readonly [key: string]: unknown;
}

/** Uma imagem (ou som) do `catalogo.json` (ROTEIRO.md §9.3). Chaves de texto desconhecidas = etiquetas. */
export interface ScreenplayCatalogEntry {
  readonly arquivo?: string;
  readonly sha256?: string;
  readonly largura?: number;
  readonly altura?: number;
  readonly alfa?: boolean;
  readonly bytes?: number;
  /** Caixa da arte útil em px: `[x, y, l, a]` ou `{ x, y, w, h }`. */
  readonly arteUtil?:
    readonly number[] | { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Linha dos olhos em px a partir do topo da imagem (ou `[x, y]`). */
  readonly olhos?: number | readonly number[];
  readonly ancoras?: Readonly<Record<string, readonly number[]>>;
  readonly regioes?: Readonly<Record<string, readonly number[]>>;
  readonly etiquetas?: Readonly<Record<string, string>>;
  readonly ausente?: boolean;
  readonly [key: string]: unknown;
}

/** `catalogo.json` (ROTEIRO.md §9.3). */
export interface ScreenplayCatalog {
  readonly formato?: string;
  readonly imagens?: Readonly<Record<string, ScreenplayCatalogEntry>>;
  readonly [key: string]: unknown;
}

/** Uma vaga do palco (pt). */
export interface StageSlotConfig {
  readonly x: number;
  readonly olhos: number;
  readonly alturaUtil: number;
  readonly espelhar?: boolean;
}

/** Uma primitiva de animação do `palco*.json > anim`. */
export interface AnimPrimitiveConfig {
  readonly primitiva: string;
  readonly de?: number;
  readonly para?: number;
  readonly dx?: number;
  readonly dy?: number;
  readonly graus?: number;
  readonly ms?: number;
  readonly atraso?: number;
  readonly repetir?: number | 'sempre';
  readonly vaiEVolta?: boolean;
  /**
   * v0.1 (ROTEIRO.md §9.4): este `move` é um DESLOCAMENTO — chegada nas diretivas que põem o objeto, partida (que
   * termina escondida) no `@sai`. Sem ele, o `move` é ênfase relativa, como na v0.
   */
  readonly deslocamento?: boolean;
}

/** Estilo de texto de `@objeto texto`/`@botao` (`palco*.json > estilos`). */
export interface TextStyleConfig {
  readonly fonte?: string;
  readonly tamanho?: number;
  readonly cor?: string;
  readonly negrito?: boolean;
  readonly italico?: boolean;
  readonly alinhamento?: 'esquerda' | 'centro' | 'direita';
  readonly fundo?: string;
  readonly borda?: string;
  /**
   * v0.6 (PE32): o texto do `@objeto texto` com este estilo segue o tamanho do texto do jogador (`TextBody.readingScale`:
   * aumenta e reajusta dentro da caixa). Ausente/false = tamanho fixo (como antes). Sem efeito no `@botao`.
   */
  readonly escalaLeitura?: boolean;
}

/** Um `palco*.json` (ROTEIRO.md §9.4). Chaves de topo desconhecidas ficam para a extensão. */
export interface StageConfig {
  readonly palco?: { readonly w: number; readonly h: number };
  readonly vagas?: Readonly<Record<string, StageSlotConfig>>;
  readonly camadas?: readonly string[];
  readonly layouts?: Readonly<Record<string, unknown>>;
  readonly anim?: Readonly<Record<string, readonly AnimPrimitiveConfig[]>>;
  readonly estilos?: Readonly<Record<string, TextStyleConfig>>;
  readonly [key: string]: unknown;
}
