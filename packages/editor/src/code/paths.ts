/**
 * Caminhos e nomes pequenos da guia Desenvolvedor (dono: L10), num módulo SEM dependências: o que entra no JS
 * principal do editor (a lista de exportações que a L06 recolhe, o carregador da prévia) não pode puxar a
 * documentação da API nem o CodeMirror (critério L10 (h): JS principal +≤ 1 %).
 */

/** Arquivos de TIPOS que o editor gera em `scripts/` (`dts.ts`). */
export const TYPES_FILE = 'scripts/vnbobo.d.ts';
export const KIT_TYPES_FILE = 'scripts/vnbobo-kit.d.ts';
export const SCRIPTS_TSCONFIG_FILE = 'scripts/tsconfig.json';
/**
 * W19 (rename): os arquivos de tipos que o editor gerava ANTES de 24/10/2026 (o VNbobo se chamava Novelo). Continuam
 * sendo "gerados" (só leitura na janela, fora do empacotador) até o editor regravar os tipos — aí saem.
 */
export const LEGACY_TYPES_FILES: readonly string[] = ['scripts/novelo.d.ts', 'scripts/novelo-kit.d.ts'];

/** Os arquivos gerados não são scripts do autor (o editor os mostra só para ler; o empacotador os ignora). */
export function isGeneratedTypesFile(path: string): boolean {
  return (
    path === TYPES_FILE ||
    path === KIT_TYPES_FILE ||
    path === SCRIPTS_TSCONFIG_FILE ||
    LEGACY_TYPES_FILES.includes(path)
  );
}

/** Script do AUTOR (não um `.d.ts`). */
export function isAuthorScript(path: string): boolean {
  return !isGeneratedTypesFile(path) && !path.endsWith('.d.ts');
}

/** Prefixo da rota dos scripts no servidor local (`dev/scripts-route.ts`) — o contrato mora em `protocol.ts`. */
export { SCRIPTS_API } from './protocol.ts';
