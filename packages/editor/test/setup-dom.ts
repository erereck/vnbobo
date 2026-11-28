/**
 * Preparo dos testes do editor (configuração do pacote: `vitest.config.ts` → `setupFiles`; do arquiteto).
 *
 * happy-dom: `Animation.cancel()` rejeita o `animation.finished` com `AbortError` SEM marcar a promessa como
 * tratada — a especificação (Web Animations, "cancel an animation") manda pôr `[[PromiseIsHandled]]` = true,
 * e no navegador nada aparece. O Fluent (`@fluentui/react-motion`) cancela as animações de presença ao
 * desmontar e escuta `onfinish`/`oncancel`, nunca o `finished`: no happy-dom o Vitest acusava "Unhandled
 * Rejection: AbortError: The animation was canceled." (ex.: `app.test.tsx`, trocar de aba da faixa) e o
 * portão de QUALQUER tarefa do editor ficava vermelho com todos os testes verdes (W9, fim da onda 2).
 * Aqui o `finished` de cada animação cancelada fica tratado, como no navegador. Ambiente Node: nada muda.
 */
const AnimationClass = (globalThis as { Animation?: { prototype: Animation } }).Animation;
if (AnimationClass) {
  const proto = AnimationClass.prototype;
  const cancel = proto.cancel;
  proto.cancel = function (this: Animation): void {
    this.finished?.catch(() => undefined);
    cancel.call(this);
  };
}
