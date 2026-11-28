/**
 * "Arquivo › Atualizar do roteiro" (F8.03c — PLANO_F8, EDITOR §8.4): a conversa entre o editor (navegador) e a rota
 * `/__vnbobo/screenplay/…` do servidor local (`dev/screenplay-route.ts`). PURO: tipos, a validação das respostas e os
 * TEXTOS para quem não programa. O navegador NUNCA carrega o compilador do roteiro — quem gera é o servidor, com o
 * MESMO núcleo do `vnbobo roteiro` (`packages/cli/src/screenplay/generate.ts`).
 *
 *   GET  /__vnbobo/screenplay/status/<raiz>/<id>   o projeto foi gerado por um roteiro? (a marca `.vnbobo-roteiro.json`)
 *   POST /__vnbobo/screenplay/update/<raiz>/<id>   { folder } → gera de novo no lugar (= `vnbobo roteiro <folder> --dir <projeto>`)
 *
 * Dono: F8.03c.
 */

export const SCREENPLAY_ROUTE_PREFIX = 'screenplay';

/** O que o editor sabe do projeto aberto. */
export interface ScreenplayStatus {
  /** Tem a marca do gerador (`.vnbobo-roteiro.json`) legível. */
  readonly generated: boolean;
  /** A marca existe mas não dá para ler. */
  readonly markInvalid: boolean;
  /** ID do roteiro (`projeto.id` do `roteiro.json`) que gerou o projeto. */
  readonly roteiro: string | null;
  /** `editor.json` (`null` = ainda não existe). */
  readonly state: 'migrating' | 'owned' | null;
  /** Pasta do roteiro lembrada (última usada neste computador) ou achada ao lado do projeto. */
  readonly folder: string | null;
  /** `folder` foi achada ao lado do projeto (não lembrada). */
  readonly folderGuessed: boolean;
  /** Uma atualização deste projeto está rodando agora. */
  readonly busy: boolean;
  /** Raiz que aceita gravação (a dos exemplos é só leitura). */
  readonly writable: boolean;
}

export interface ScreenplayUpdateRequest {
  /** Pasta do roteiro (caminho completo neste computador). */
  readonly folder: string;
}

/** Por que a atualização não aconteceu (nada foi gravado no projeto). */
export type ScreenplayRefusalCode =
  /** projeto sem a marca do gerador */
  | 'not-generated'
  /** a marca existe mas está ilegível */
  | 'mark-invalid'
  /** migração concluída no editor (`editor.json` "owned") */
  | 'owned'
  /** arquivos mudaram fora do gerador e fora dos ajustes guardados (a recusa da CLI sem `--force`) */
  | 'changed-outside'
  /**
   * slides ou objetos incluídos/apagados aqui (fora do roteiro) que a atualização desfaria — a guarda de estrutura da
   * CLI (`packages/cli/src/screenplay/structure.ts`); os detalhes dizem quais ("incluído no editor: slide … em …")
   */
  | 'structure-changed'
  /** a pasta é de OUTRO roteiro */
  | 'other-screenplay'
  /** outra geração/integração rodando (a trava) */
  | 'busy'
  /** pasta do roteiro inválida */
  | 'folder'
  /** erro no roteiro (compilação, dados, regras) */
  | 'compile'
  /** projeto de uma raiz só de leitura */
  | 'read-only'
  /** outro erro (mensagem do gerador) */
  | 'error';

export interface ScreenplayUpdateDone {
  readonly ok: true;
  readonly slides: number;
  readonly chapters: number;
  /** Arquivos regravados (relativos ao projeto; `-arquivo` = apagado). */
  readonly written: readonly string[];
  /** Ajustes do editor reaplicados (`patches/*.json`). */
  readonly patches: { readonly applied: number; readonly total: number };
  /** O Verificar sobre o projeto gravado. */
  readonly verify: { readonly errors: number; readonly warnings: number };
  /** Avisos do gerador (linhas). */
  readonly warnings: readonly string[];
  readonly ms: number;
}

export interface ScreenplayUpdateRefused {
  readonly ok: false;
  readonly code: ScreenplayRefusalCode;
  /** Detalhes (linhas): erros do roteiro com arquivo:linha, arquivos mudados, quem está gerando… */
  readonly details: readonly string[];
}

export type ScreenplayUpdateReply = ScreenplayUpdateDone | ScreenplayUpdateRefused;

const CODES: ReadonlySet<string> = new Set<ScreenplayRefusalCode>([
  'not-generated',
  'mark-invalid',
  'owned',
  'changed-outside',
  'structure-changed',
  'other-screenplay',
  'busy',
  'folder',
  'compile',
  'read-only',
  'error',
]);

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Resposta do servidor → resposta tipada (algo fora do protocolo vira `error`). */
export function parseUpdateReply(json: unknown): ScreenplayUpdateReply {
  const j = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  if (j['ok'] === true) {
    const p = (j['patches'] ?? {}) as Record<string, unknown>;
    const v = (j['verify'] ?? {}) as Record<string, unknown>;
    return {
      ok: true,
      slides: num(j['slides']),
      chapters: num(j['chapters']),
      written: strings(j['written']),
      patches: { applied: num(p['applied']), total: num(p['total']) },
      verify: { errors: num(v['errors']), warnings: num(v['warnings']) },
      warnings: strings(j['warnings']),
      ms: num(j['ms']),
    };
  }
  const code = typeof j['code'] === 'string' && CODES.has(j['code']) ? (j['code'] as ScreenplayRefusalCode) : 'error';
  return { ok: false, code, details: strings(j['details']) };
}

/** Resposta do status → tipada. */
export function parseStatus(json: unknown): ScreenplayStatus {
  const j = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const state = j['state'] === 'migrating' || j['state'] === 'owned' ? j['state'] : null;
  return {
    generated: j['generated'] === true,
    markInvalid: j['markInvalid'] === true,
    roteiro: typeof j['roteiro'] === 'string' ? j['roteiro'] : null,
    state,
    folder: typeof j['folder'] === 'string' && j['folder'] ? j['folder'] : null,
    folderGuessed: j['folderGuessed'] === true,
    busy: j['busy'] === true,
    writable: j['writable'] === true,
  };
}

// --- textos (pt-BR, para quem não programa: sem "patch", "SHA-256", "--force", "marca", "JSON") -----------------------

/** O "em migração" de um projeto GERADO pelo roteiro (EDITOR §8.4) — a página e a barra de status dizem o mesmo. */
export const GENERATED_MIGRATING_TEXT =
  'Este projeto foi gerado a partir de um roteiro em texto (os arquivos .vnr) e está "em migração": o roteiro é a fonte. ' +
  'Os ajustes que você faz aqui em slides e objetos que já existem — posição, tamanho, cores, efeitos — ficam guardados ' +
  'à parte e são refeitos a cada atualização do roteiro. Slides ou objetos incluídos ou apagados aqui não sobrevivem: ' +
  'faça essas mudanças no roteiro.';

/** Rótulo curto da barra de status. */
export const GENERATED_STATUS_LABEL = 'Gerado do roteiro · em migração';

/** Projeto gerado cuja migração foi concluída: o roteiro não o atualiza mais. */
export const GENERATED_OWNED_TEXT =
  'Este projeto veio de um roteiro em texto, mas a migração foi concluída aqui no editor: ele agora é só do editor e o ' +
  'roteiro não o atualiza mais. Para continuar escrevendo pelo roteiro, gere o projeto em outra pasta.';

export const NOT_GENERATED_TEXT =
  'Este projeto não foi gerado a partir de um roteiro em texto, então não há roteiro para atualizar.';

export const NOT_SERVER_TEXT =
  'Atualizar do roteiro só funciona com projetos abertos pela lista de projetos do VNbobo (não com uma pasta aberta ' +
  'direto pelo navegador).';

/** Título e explicação de cada recusa. Nada foi gravado em nenhum caso. */
export function refusalText(code: ScreenplayRefusalCode): { title: string; text: string } {
  switch (code) {
    case 'not-generated':
      return { title: 'Não há roteiro para atualizar', text: NOT_GENERATED_TEXT };
    case 'mark-invalid':
      return {
        title: 'Não deu para saber o que o roteiro gerou',
        text:
          'O arquivo em que o VNbobo anota o que veio do roteiro está danificado, então atualizar poderia apagar ' +
          'trabalho seu. Nada foi mudado. Gere o projeto de novo em outra pasta.',
      };
    case 'owned':
      return { title: 'O roteiro não atualiza mais este projeto', text: GENERATED_OWNED_TEXT };
    case 'changed-outside':
      return {
        title: 'Há mudanças que o roteiro não sabe refazer',
        text:
          'Alguns arquivos do projeto mudaram de um jeito que o roteiro não consegue refazer — por exemplo slides ou ' +
          'objetos incluídos ou apagados aqui, ou um arquivo mexido fora do VNbobo. Atualizar agora apagaria essas ' +
          'mudanças, então nada foi feito. Leve a mudança para o roteiro e desfaça-a aqui, ou conclua a migração ' +
          '(Arquivo › Concluir migração) para o projeto ficar só do editor.',
      };
    case 'structure-changed':
      return {
        title: 'Há slides ou objetos incluídos ou apagados aqui',
        text:
          'Desde a última atualização, slides ou objetos foram incluídos ou apagados aqui no editor (a lista está ' +
          'abaixo). O roteiro não sabe dessas mudanças: atualizar agora desfaria todas elas, então nada foi feito. ' +
          'Para manter uma inclusão ou exclusão, faça a mesma mudança no roteiro e desfaça-a aqui; depois atualize de ' +
          'novo. Se quiser o projeto só do editor, conclua a migração (Arquivo › Concluir migração).',
      };
    case 'other-screenplay':
      return {
        title: 'Esta pasta é de outro roteiro',
        text: 'O projeto foi gerado por outro roteiro. Confira se escolheu a pasta certa. Nada foi mudado.',
      };
    case 'busy':
      return {
        title: 'O roteiro está sendo gerado agora',
        text:
          'Outra geração deste roteiro (ou deste projeto) está em andamento. Espere ela terminar e tente de novo. ' +
          'Nada foi mudado.',
      };
    case 'folder':
      return {
        title: 'Pasta do roteiro não encontrada',
        text: 'Escreva o caminho completo da pasta onde estão os arquivos .vnr do roteiro (e o roteiro.json).',
      };
    case 'compile':
      return {
        title: 'O roteiro tem erros',
        text: 'Corrija as linhas indicadas abaixo nos arquivos do roteiro e atualize de novo. Nada foi mudado no projeto.',
      };
    case 'read-only':
      return { title: 'Projeto só de leitura', text: 'Os exemplos não podem ser mudados. Nada foi feito.' };
    default:
      return { title: 'Não foi possível atualizar', text: 'Algo deu errado ao gerar o projeto. Nada foi mudado.' };
  }
}

/** Resumo de uma atualização que deu certo (a barra de mensagens). */
export function doneText(r: ScreenplayUpdateDone): string {
  const kept = r.patches.total
    ? r.patches.applied === r.patches.total
      ? ` Seus ajustes feitos aqui foram mantidos (${r.patches.applied}).`
      : ` ${r.patches.applied} de ${r.patches.total} ajustes feitos aqui foram mantidos; os outros eram de falas ou objetos que mudaram de lugar ou saíram do roteiro.`
    : '';
  const changed = r.written.length ? '' : ' Nada tinha mudado no roteiro.';
  return `Projeto atualizado do roteiro: ${r.slides} slide(s) em ${r.chapters} capítulo(s).${kept}${changed}`;
}
