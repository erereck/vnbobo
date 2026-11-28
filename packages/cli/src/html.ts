/**
 * Montagem de HTML a partir de dados do projeto (W18, MAL-01). Puro, sem Node.
 *
 * `String.prototype.replace` com TEXTO de substituição interpreta `$'` (o resto do documento), `` $` `` (o começo),
 * `$&` (o trecho achado), `$$`, `$1` e `$<nome>`. Um título de jogo com `$'` publicava um `index.html` cujo `<title>`
 * engolia o resto da página — o site ficava em "Carregando…" para sempre, sem nenhum aviso no build. Toda troca que
 * leva dado do autor (título, descrição, idioma, mensagens do verificador com nomes de slide) passa por aqui: com a
 * FUNÇÃO de substituição, o texto entra exatamente como está.
 */

/** Troca a 1ª ocorrência de `pattern` (ou todas, com regex `g`) por `text` LITERAL — nenhum `$` é interpretado. */
export function replaceLiteral(s: string, pattern: string | RegExp, text: string): string {
  return s.replace(pattern, () => text);
}
