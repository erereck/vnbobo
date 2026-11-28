/**
 * R1 (F7) — `index.html` aberto direto do arquivo (`file://`): o Edge/Chrome BLOQUEIAM o módulo do player e o CSS do
 * bundle (origem `null`, CORS — medido), e a página ficava BRANCA. A mensagem não pode vir do código do player (é ele
 * que não carrega): é um bloco HTML ESTÁTICO no `player/index.html` (pedido à L04 da F6 — PLANO_F7 §2.1), sem script
 * embutido (compatível com a CSP `script-src 'self'`):
 * - o bloco começa INVISÍVEL e um `<style>` embutido o revela com uma animação CSS com atraso (`FILE_NOTICE_DELAY_S`);
 * - o CSS do BUNDLE (este módulo importa `file-notice.css`) o esconde de vez: por `http(s)://` o CSS do bundle carrega
 *   antes da 1ª pintura (é bloqueante), então o bloco nunca aparece — nem com o JS lento numa rede de celular;
 * - o módulo do player o REMOVE ao iniciar (`removeFileNotice`, chamado no `main.ts` — gancho pedido).
 * Por `file://` nada disso carrega: depois do atraso a mensagem aparece.
 *
 * `FILE_NOTICE_HEAD` e `FILE_NOTICE_BODY` são o texto EXATO do pedido (o teste confere o `index.html` quando o gancho
 * estiver aplicado, e o e2e aplica os dois no build para provar o comportamento antes disso).
 */
import './file-notice.css';

export const FILE_NOTICE_ID = 'nvp-file-notice';
/** Atraso (s) antes de a mensagem aparecer por `file://` (o módulo por `http` a tira bem antes). */
export const FILE_NOTICE_DELAY_S = 1.5;

/** Para o `<head>` do `player/index.html` (antes do `<!--vnbobo:head …-->`). */
export const FILE_NOTICE_HEAD = `    <style>
      /* aberto direto do arquivo (file://): o player não carrega; este aviso aparece depois de ${FILE_NOTICE_DELAY_S} s (R1, F7) */
      .nvp-file-notice {
        position: fixed;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
        padding: 24px;
        background: #000;
        color: #fff;
        font-family: system-ui, sans-serif;
        font-size: 18px;
        line-height: 1.4;
        text-align: center;
        visibility: hidden;
        animation: nvp-file-notice 0s linear ${FILE_NOTICE_DELAY_S}s forwards;
      }
      .nvp-file-notice h1 {
        margin: 0;
        font-size: 22px;
      }
      .nvp-file-notice p {
        margin: 0;
        max-width: 36em;
      }
      @keyframes nvp-file-notice {
        to {
          visibility: visible;
        }
      }
    </style>
`;

/** Para o `<body>` do `player/index.html` (antes do `<div id="app">`). */
export const FILE_NOTICE_BODY = `    <div id="${FILE_NOTICE_ID}" class="nvp-file-notice" role="alert">
      <h1>Este jogo não abre direto do arquivo</h1>
      <p>Ele precisa de um endereço da internet (http:// ou https://).</p>
      <p>No computador, use o “Testar no navegador” do VNbobo.</p>
      <p>Para jogar no celular ou mandar para alguém, publique o jogo.</p>
    </div>
`;

/** Tira o aviso do `file://` (o módulo carregou: a página está num endereço de verdade). Devolve se havia aviso. */
export function removeFileNotice(doc: Document): boolean {
  const el = doc.getElementById(FILE_NOTICE_ID);
  el?.remove();
  return !!el;
}

/**
 * W17 (J09): o "Carregando…" ESTÁTICO do `player/index.html` — aparece JÁ na 1ª pintura, antes do JavaScript do
 * player (numa rede lenta de celular o módulo leva segundos: a tela ficava TODA PRETA, 12 s no Slow 3G medido). Bloco
 * HTML + `<style>` embutido, sem script (CSP `script-src 'self'`), ANTES do aviso do `file://` (que o cobre por
 * `file://`). O `main.ts` o tira logo depois de o player montar a tela "Carregando…" dele (`removeBootNotice`).
 */
export const BOOT_NOTICE_ID = 'nvp-boot';

/** Para o `<head>` do `player/index.html` (depois do estilo do aviso do `file://`). */
export const BOOT_NOTICE_HEAD = `    <style>
      /* "Carregando…" antes do JavaScript do player (W17, J09); o player o tira ao começar */
      html,
      body {
        margin: 0;
        background: #000;
      }
      .nvp-boot {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #000;
        color: #ccc;
        font-family: system-ui, sans-serif;
        font-size: 16px;
      }
    </style>
`;

/** Para o `<body>` do `player/index.html` (antes do aviso do `file://`). */
export const BOOT_NOTICE_BODY = `    <div id="${BOOT_NOTICE_ID}" class="nvp-boot" role="status">Carregando…</div>
`;

/** Tira o "Carregando…" estático (o player já montou o dele). Devolve se havia. */
export function removeBootNotice(doc: Document): boolean {
  const el = doc.getElementById(BOOT_NOTICE_ID);
  el?.remove();
  return !!el;
}
