/**
 * O foco nas janelas do editor (arquiteto do editor da F7, W15).
 *
 * **Janelas EMPILHADAS** ("Publicar → Contas de publicação → voltar"): uma janela do Fluent aberta pelo store (sem
 * `DialogTrigger`) não devolve o foco a quem a abriu; por cima de OUTRA janela modal, o foco caía no `<body>` ao
 * fechar — a janela de baixo ficava sem foco (o Esc seguinte não chegava a ela) e, no Edge, o tabster não a reativava
 * (continuava `aria-hidden` para os leitores de tela — o mesmo achado da L11 com a pergunta de confiança).
 *
 * `useReturnFocus()`: guarda o elemento com foco NA PRIMEIRA RENDERIZAÇÃO da janela (antes de ela pegar o foco) e, ao
 * desmontar, devolve o foco a ele — se ainda estiver na página. Aberta por um ITEM DE MENU (que some quando o menu
 * fecha — "Publicar ▾ › Contas de publicação…"), o foco volta ao GATILHO desse menu (a seta), como no Office.
 *
 * `useKeepFocusInside()` (correção final da W15): a janela que troca de conteúdo SEM fechar (o Publicar: parada →
 * configuração, publicando → pronto, "Mudar destino ▾ › …") tira de baixo do foco o elemento focado (a barra do
 * destino, o botão que ficou desabilitado, o gatilho do menu que saiu) e o navegador manda o foco ao `<body>`: o Esc
 * (que o Fluent trata na superfície da janela) não fecha mais e o leitor de tela fica fora dela. Enquanto a janela for
 * a de CIMA, o foco perdido volta à própria superfície (`tabIndex=-1`, com o nome da janela; o Tab segue para o 1º
 * controle) — o que o Fluent faz ao abrir uma janela sem nada focável. Nunca tira o foco de um campo: só age com o foco
 * perdido (no `<body>` ou num botão que ficou desabilitado).
 */
import { useEffect, useState } from 'react';

/** O gatilho do menu de um item (`MenuList` do Fluent: `aria-labelledby` = o `id` do gatilho). */
function menuTriggerOf(el: HTMLElement): HTMLElement | null {
  const list = el.closest('[role="menu"]');
  const id = list?.getAttribute('aria-labelledby');
  const trigger = id ? el.ownerDocument.getElementById(id) : null;
  return trigger instanceof HTMLElement ? trigger : null;
}

export function useReturnFocus(): void {
  const [before] = useState<{ el: HTMLElement; trigger: HTMLElement | null } | null>(() => {
    const el = typeof document === 'undefined' ? null : document.activeElement;
    return el instanceof HTMLElement && el !== document.body ? { el, trigger: menuTriggerOf(el) } : null;
  });
  useEffect(
    () => () => {
      if (!before) return;
      // depois da limpeza do Fluent (que manda o foco ao `<body>` quando a janela sai)
      setTimeout(() => {
        if (before.el.isConnected) before.el.focus();
        else if (before.trigger?.isConnected) before.trigger.focus();
      }, 0);
    },
    [before],
  );
}

/** O foco está PERDIDO (no `<body>`, em nada, num elemento que saiu da página ou num botão que ficou desabilitado)? */
function focusLost(doc: Document): boolean {
  const a = doc.activeElement;
  return !a || a === doc.body || a === doc.documentElement || !a.isConnected || a.matches(':disabled');
}

/** A janela é a modal de CIMA (os portais do Fluent entram no fim do `<body>`, na ordem em que abrem)? */
function isTopModal(el: HTMLElement): boolean {
  const modals = el.ownerDocument.querySelectorAll('[aria-modal="true"]');
  return modals[modals.length - 1] === el;
}

/**
 * Ref da SUPERFÍCIE da janela (`<DialogSurface ref={…}>`): o foco perdido enquanto ela está aberta e por cima volta a
 * ela. Observa a página (o elemento focado pode sair de dentro da janela ou de um menu dela, num portal) e confere
 * depois do quadro de tarefas atual — o Fluent/tabster devolvem o foco ao gatilho de um menu antes; o que já achou
 * lugar fica onde está.
 */
export function useKeepFocusInside<T extends HTMLElement>(): (el: T | null) => void {
  // ref de FUNÇÃO: a superfície entra num portal do Fluent, que pode montar depois do efeito da janela
  const [el, setEl] = useState<T | null>(null);
  useEffect(() => {
    const doc = el?.ownerDocument;
    if (!el || !doc || typeof MutationObserver !== 'function') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = (): void => {
      timer = null;
      if (el.isConnected && focusLost(doc) && isTopModal(el)) el.focus();
    };
    const mo = new MutationObserver(() => {
      if (timer === null && focusLost(doc)) timer = setTimeout(check, 0);
    });
    mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    return () => {
      mo.disconnect();
      if (timer !== null) clearTimeout(timer);
    };
  }, [el]);
  return setEl;
}
