/**
 * Organizar › **Alinhar ▾** (dono: E06 — o controle planejado `arrange.align`): Alinhar à
 * Esquerda/Centralizar/à Direita/Parte Superior/no Meio/Parte Inferior, Distribuir Horizontalmente/
 * Verticalmente e "Alinhar ao Slide" × "Alinhar Objetos Selecionados", como no PowerPoint. Cada item
 * é um `UiCommand` (`commands-ui/arrange.commands.ts`): habilitado/marcado vêm dele.
 *
 * O botão não assina o store (a faixa não redesenha a cada clique — pedido 7 do E03): os itens só
 * leem o estado enquanto o menu está ABERTO.
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuDivider,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { AlignLeftRegular } from '@fluentui/react-icons/svg/align-left';
import { CheckmarkRegular } from '@fluentui/react-icons/svg/checkmark';
import { Fragment } from 'react';
import { useEditor, useUiRegistries } from '../../app/env.tsx';
import { createRegistry } from '../../commands-ui/builtin.ts';
import type { UiCommandRegistry } from '../../commands-ui/registry.ts';
import type { RibbonControlDef, RibbonControlProps } from '../../ribbon/controls.ts';

const useStyles = makeStyles({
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
  check: { width: '16px', display: 'inline-flex' },
});

/** Grupos do menu (separador entre eles). */
export const ALIGN_MENU_GROUPS: readonly (readonly string[])[] = [
  ['align.left', 'align.center', 'align.right'],
  ['align.top', 'align.middle', 'align.bottom'],
  ['align.distributeH', 'align.distributeV'],
  ['align.toSlide', 'align.toSelection'],
];

let shared: UiCommandRegistry | null = null;

function useRegistry(): UiCommandRegistry {
  const app = useUiRegistries()?.commands;
  return app ?? (shared ??= createRegistry());
}

/** Itens (montados só com o menu aberto: assinam a seleção e a visão enquanto isso). */
function AlignItems({ env, reg }: Pick<RibbonControlProps, 'env'> & { reg: UiCommandRegistry }) {
  const styles = useStyles();
  useEditor((s) => s.selection);
  useEditor((s) => s.view.ext);
  const groups = ALIGN_MENU_GROUPS.map((g) => g.map((id) => reg.get(id)).filter((c) => c !== undefined)).filter(
    (g) => g.length,
  );
  return (
    <MenuList>
      {groups.map((g, i) => (
        <Fragment key={g[0]?.id ?? i}>
          {i > 0 ? <MenuDivider /> : null}
          {g.map((cmd) => {
            const checked = cmd.checked?.(env) ?? false;
            const Icon = cmd.icon;
            return (
              <MenuItem
                key={cmd.id}
                data-command={cmd.id}
                disabled={!reg.isEnabled(cmd, env)}
                icon={checked ? <CheckmarkRegular /> : Icon ? <Icon /> : <span className={styles.check} />}
                onClick={() => void reg.run(cmd.id, env)}
              >
                {cmd.label}
              </MenuItem>
            );
          })}
        </Fragment>
      ))}
    </MenuList>
  );
}

function AlignMenu({ env, size, iconOnly = false }: RibbonControlProps) {
  const styles = useStyles();
  const reg = useRegistry();
  const tip = 'Alinhar e distribuir os objetos selecionados (ao slide ou entre eles).';
  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip content={tip} relationship="description" withArrow>
          <Button
            appearance="subtle"
            size="small"
            className={iconOnly ? styles.iconOnly : size === 'large' ? styles.large : styles.small}
            icon={<AlignLeftRegular />}
            aria-label="Alinhar"
            data-control="arrange.align"
            // como os botões da faixa: clicar não tira o foco do palco/miniaturas
            onMouseDown={(e) => e.preventDefault()}
          >
            {iconOnly ? null : 'Alinhar ▾'}
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <AlignItems env={env} reg={reg} />
      </MenuPopover>
    </Menu>
  );
}

// `icon` declarado: a faixa adaptativa encolhe para "só ícone" o controle que tem ícone (pedido 2 do E03)
export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  { id: 'arrange.align', label: 'Alinhar', kind: 'menu', icon: AlignLeftRegular, component: AlignMenu },
];
