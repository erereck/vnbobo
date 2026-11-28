/**
 * CSP do site publicado (PLANO_F6 L04-A; F6_DESENHO §D7.6). Dono: L04 da F6.
 *
 * O site sai com `script-src 'self'; object-src 'none'; base-uri 'self'; worker-src 'self'`: só roda JS do próprio
 * site (o player e os `game/scripts/*.js` do `BuildManifest`), sem `eval`/`new Function`/`setTimeout("…")` (falta o
 * `unsafe-eval`), sem script embutido, sem `<object>`/`<embed>`, sem `<base>` de fora, worker só da mesma origem.
 * Estilos, imagens, fontes e conexões não são restringidos (o player usa `<style>`, `blob:` para baixar o código de
 * save e o service worker do próprio site).
 *
 * Onde entra: o `vnbobo build` põe a meta no `index.html` publicado (`withPlayerCsp`, logo depois do
 * `<meta charset>`, antes de qualquer script) e RECUSA publicar um `index.html` com script embutido, atributo `on…=`
 * ou link `javascript:` (`indexHtmlCspProblems`) — a CSP o quebraria. A prévia da CLI (`vnbobo preview`) usa a mesma
 * função (a prévia mostra o que vai ser publicado). Desde a L04-B a meta mora TAMBÉM no fonte do player
 * (`packages/player/index.html` — o "Jogar no Celular" do editor passou a servir o script de recarga como arquivo,
 * `__live.js`): com ela lá, `withPlayerCsp` não muda nada e a conferência continua valendo para qualquer player (um
 * bundle velho do cache ganha a meta aqui).
 */

/** A política do site publicado. */
export const PLAYER_CSP = "script-src 'self'; object-src 'none'; base-uri 'self'; worker-src 'self'";

/** A meta da política (como o `index.html` publicado a leva). */
export const PLAYER_CSP_META = `<meta http-equiv="Content-Security-Policy" content="${PLAYER_CSP}" />`;

/** Tipos de `<script>` que são DADOS (o navegador não executa; a CSP não se aplica). */
const DATA_SCRIPT_TYPES = new Set(['application/json', 'application/ld+json', 'text/plain', 'text/template']);

const cspMetas = (html: string): RegExpMatchArray[] => [
  ...html.matchAll(/<meta\b[^>]*\bhttp-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi),
];

const withoutComments = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, '');

/**
 * Põe a CSP do site logo depois do `<meta charset>` (ou no começo do `<head>`) — antes de qualquer `<script>`, que é
 * onde a meta vale. HTML que já tem uma CSP volta igual (quem confere é `indexHtmlCspProblems`).
 */
export function withPlayerCsp(html: string): string {
  if (cspMetas(withoutComments(html)).length) return html;
  const charset = /<meta\s+charset\s*=\s*["']?[^"'\s/>]+["']?\s*\/?>/i.exec(html);
  if (charset) {
    const at = charset.index + charset[0].length;
    return `${html.slice(0, at)}\n    ${PLAYER_CSP_META}${html.slice(at)}`;
  }
  const head = /<head\b[^>]*>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return `${html.slice(0, at)}\n    ${PLAYER_CSP_META}${html.slice(at)}`;
  }
  return `${PLAYER_CSP_META}\n${html}`;
}

/**
 * A CSP do site como o PRIMEIRO elemento do `<head>` — antes de qualquer `<script>`, inclusive um que outro passo já pôs
 * lá: o Vite de desenvolvimento (prévia da CLI) injeta o cliente dele LOGO depois do `<head>`, antes do `<meta charset>`
 * e da meta que o player traz no fonte (L04-B). As metas de CSP que já existiam saem (uma só, a do site). Sem `<head>` =
 * `withPlayerCsp`.
 */
export function withPlayerCspFirst(html: string): string {
  const head = /<head\b[^>]*>/i.exec(html);
  if (!head) return withPlayerCsp(html);
  const at = head.index + head[0].length;
  const rest = html
    .slice(at)
    .replace(/[ \t]*<meta\b[^>]*\bhttp-equiv\s*=\s*["']?content-security-policy["']?[^>]*>[ \t]*\r?\n?/gi, '');
  return `${html.slice(0, at)}\n    ${PLAYER_CSP_META}${rest}`;
}

const snippet = (s: string): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 80 ? `${t.slice(0, 79)}…` : t;
};

/**
 * O que, no `index.html` publicado, a CSP do site quebraria ou deixaria de proteger (vazio = ok): a meta ausente,
 * repetida, com outra política ou DEPOIS de um `<script>`; `<script>` embutido (que não seja de dados); atributo de
 * evento (`onclick=`…); link/ação `javascript:`.
 */
export function indexHtmlCspProblems(html: string): string[] {
  const out: string[] = [];
  const doc = withoutComments(html);
  const metas = cspMetas(doc);
  if (!metas.length) out.push('index.html sem a meta Content-Security-Policy do site');
  if (metas.length > 1) out.push(`index.html com ${metas.length} metas Content-Security-Policy (esperada 1)`);
  for (const m of metas) {
    const content = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(m[0]);
    const policy = (content?.[1] ?? content?.[2] ?? '').trim();
    if (policy !== PLAYER_CSP) out.push(`CSP diferente da do site: "${snippet(policy)}" (esperada "${PLAYER_CSP}")`);
  }
  const firstScript = doc.search(/<script\b/i);
  if (metas[0] && firstScript >= 0 && (metas[0].index ?? 0) > firstScript)
    out.push('a meta Content-Security-Policy vem DEPOIS de um <script> (só vale para o que vem depois dela)');
  for (const m of doc.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = m[1] ?? '';
    const body = m[2] ?? '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
    if (type && DATA_SCRIPT_TYPES.has(type)) continue;
    out.push(`script embutido (a CSP bloqueia): <script${snippet(attrs)}>${snippet(body)}</script>`);
  }
  const tags = doc.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '<style></style>');
  for (const m of tags.matchAll(/<[a-z][\w-]*\b[^>]*?\s(on[a-z]+)\s*=/gi))
    out.push(`atributo de evento embutido (a CSP bloqueia): ${m[1]}=`);
  if (/\b(?:href|src|action|formaction)\s*=\s*["']?\s*javascript:/i.test(tags))
    out.push('link javascript: (a CSP bloqueia)');
  return out;
}
