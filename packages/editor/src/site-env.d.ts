/**
 * W20: o modo do editor fixado no build (`editorConfig({ site: true })` → `define`). Nos pontos onde o código SÓ DO
 * SITE precisa sair do build normal pelo tree-shaking, o teste é escrito no próprio lugar:
 * `typeof __VNBOBO_SITE__ !== 'undefined' && __VNBOBO_SITE__ === true` (o Vite troca o identificador pelo literal e o
 * minificador corta o ramo). Sem o `define` (Vitest), é lido do `globalThis` — `setHostModeForTests` (`app/host.ts`).
 */
declare const __VNBOBO_SITE__: boolean | undefined;
