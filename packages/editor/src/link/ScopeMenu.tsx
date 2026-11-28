/**
 * O seletor de ALCANCE ("Aplicar a: Daqui em diante ▾") — um componente só para a barra de status
 * (`scope.status.tsx`), a faixa (Jogo › Fala, `scope.ribbon.tsx`) e o Painel de Fala da V03. Mostra
 * SEMPRE o valor atual (PLANO_F5 regra 7) e, no menu, o que cada alcance faz; "Todas as falas com o
 * layout X" só vale com um layout no slide. Aparece em todo projeto que usa a F5 (sem vínculo nenhum
 * no projeto ele não tem o que dizer e não ocupa a barra).
 */
import {
  Button,
  makeStyles,
  mergeClasses,
  Menu,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
  Tooltip,
  type MenuProps,
} from '@fluentui/react-components';
import { LinkMultipleRegular } from '@fluentui/react-icons/svg/link-multiple';
import { useEditor } from '../app/env.tsx';
import { usesF5 } from '../doc/commands/link.ts';
import { EDIT_SCOPES, type EditScope } from '../doc/slide-view.ts';
import type { EditorStore } from '../doc/store.ts';
import { linkScope, SCOPE_TIPS, scopeContext, scopeLabel, setLinkScope } from './scope.ts';

const useStyles = makeStyles({
  // (nunca encolhe nem quebra: numa janela estreita o texto saía cortado dos dois lados, "icar a: Daqui em diante")
  status: {
    flexShrink: 0,
    whiteSpace: 'nowrap',
    minWidth: 'auto',
    height: '22px',
    padding: '0 6px',
    fontWeight: tokens.fontWeightRegular,
    fontSize: tokens.fontSizeBase200,
  },
  small: {
    justifyContent: 'flex-start',
    height: '22px',
    minWidth: 'auto',
    padding: '0 6px',
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
  },
  large: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    height: '66px',
    minWidth: '48px',
    padding: '2px 4px',
    fontSize: tokens.fontSizeBase200,
  },
  iconOnly: { minWidth: '26px', width: '26px', height: '24px', padding: '0' },
  // Painel de Fala BAIXO (a altura padrão da área de baixo): uma linha que nunca quebra — antes, com o
  // "Aplicar a: Daqui em diante ▾" da barra de status, o texto quebrava em duas linhas num botão de 22 px e só
  // dava para ler aumentando a área (achado do Erick, 27/10). Ícone + valor; janela estreita = só o ícone
  // (o rótulo inteiro fica na dica e no nome acessível).
  compact: {
    flexShrink: 0,
    height: '100%',
    maxHeight: '26px',
    minHeight: 0,
    minWidth: 'auto',
    padding: '0 6px',
    whiteSpace: 'nowrap',
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
    // no toque, por CIMA da área de toque estendida do seletor da barra de status (ela cresce 22 px para cima)
    '@media (pointer: coarse)': { maxHeight: '44px', minWidth: '44px', position: 'relative', zIndex: 2 },
  },
  compactText: { '@media (max-width: 899px)': { display: 'none' } },
  off: { color: tokens.colorNeutralForeground3 },
  tip: {
    display: 'block',
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase100,
    whiteSpace: 'normal',
  },
  // alvo de toque ≥ 44 px em tela de toque (mobile-first)
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
  // na barra de status (26 px, a do PowerPoint, do arquiteto) o botão continua com 22 px à vista e a ÁREA
  // de toque cresce para 44 px — para CIMA (embaixo é a borda da janela); o botão do Fluent corta o que
  // passa da caixa (`overflow: hidden`), então aqui ele deixa passar
  coarseStatus: {
    '@media (pointer: coarse)': {
      position: 'relative',
      overflow: 'visible',
      zIndex: 1,
      '::before': { content: '""', position: 'absolute', left: 0, right: 0, top: '-22px', bottom: '-2px' },
    },
  },
});

export interface ScopeMenuProps {
  store: EditorStore;
  /**
   * `status` (barra de status), `small`/`large` (faixa), `iconOnly` (faixa encolhida), `compact` (Painel de Fala
   * baixo: ícone + valor, sem quebrar linha).
   */
  look: 'status' | 'small' | 'large' | 'iconOnly' | 'compact';
  /** Mostra mesmo sem a F5 no projeto (o Painel de Fala decide). */
  always?: boolean;
}

/** Seletor de alcance. */
export function ScopeMenu({ store, look, always = false }: ScopeMenuProps) {
  const styles = useStyles();
  const scope = useEditor((s) => linkScope(s.view));
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  if (!doc || (!always && !usesF5(doc))) return null;
  const ctx = scopeContext(doc, selection);
  const label = scopeLabel(scope, ctx.layout?.name);
  const onChange: MenuProps['onCheckedValueChange'] = (_e, data) => {
    const v = data.checkedItems[0] as EditScope | undefined;
    if (v) setLinkScope(store, v);
  };
  const tip = `Alcance da edição numa fala vinculada: ${label}. ${ctx.hint} O texto e o falante de uma fala valem sempre só nela.`;
  const className =
    look === 'status'
      ? styles.status
      : look === 'large'
        ? styles.large
        : look === 'iconOnly'
          ? styles.iconOnly
          : look === 'compact'
            ? styles.compact
            : styles.small;
  return (
    <Menu checkedValues={{ scope: [scope] }} onCheckedValueChange={onChange}>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip content={tip} relationship="description" withArrow>
          <Button
            appearance="subtle"
            size="small"
            // (mergeClasses: entre classes do Griffel, a última vence — não a ordem na folha de estilo)
            className={mergeClasses(
              className,
              look === 'status' ? styles.coarseStatus : look === 'compact' ? undefined : styles.coarse,
              !ctx.linked && styles.off,
            )}
            {...(look === 'status' ? {} : { icon: <LinkMultipleRegular /> })}
            aria-label={`Aplicar a: ${label}`}
            data-control="link.scope"
            data-scope={scope}
            onMouseDown={(e) => e.preventDefault()}
          >
            {look === 'iconOnly' ? null : look === 'large' ? (
              'Aplicar a ▾'
            ) : look === 'compact' ? (
              <span className={styles.compactText}>{label} ▾</span>
            ) : (
              `Aplicar a: ${label} ▾`
            )}
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          {EDIT_SCOPES.map((s) => (
            <MenuItemRadio
              key={s}
              name="scope"
              value={s}
              data-scope-item={s}
              disabled={s === 'layout' && !ctx.layout}
              className={styles.coarse}
            >
              {scopeLabel(s, ctx.layout?.name)}
              <span className={styles.tip}>{SCOPE_TIPS[s]}</span>
            </MenuItemRadio>
          ))}
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
