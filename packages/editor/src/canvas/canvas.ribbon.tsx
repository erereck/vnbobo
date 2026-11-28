/**
 * Controles da faixa do PALCO (dono: E05 — PLANO_F4 §1.3): os menus **Girar ▾** (Organizar:
 * Girar 90° para a Direita/Esquerda, Inverter Verticalmente/Horizontalmente) e **Selecionar ▾**
 * (Edição: Selecionar Tudo, Selecionar Objetos, Painel de Seleção). Cada item é um `UiCommand`
 * (habilitado/marcado/atalho vêm dele). Outras tarefas acrescentam itens pelos menus de
 * contribuição `rotateMenu`/`selectMenu` (`*.menu.ts` — o E06 põe "Selecionar Semelhantes em
 * Todos os Slides" no Selecionar ▾).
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
import { CheckmarkRegular } from '@fluentui/react-icons/svg/checkmark';
import { RotateRightRegular } from '@fluentui/react-icons/svg/rotate-right';
import { SelectAllOnRegular } from '@fluentui/react-icons/svg/select-all-on';
import { Fragment, useMemo } from 'react';
import { useEditor, useUiRegistries } from '../app/env.tsx';
import { menuItems, type MenuId } from '../app/menus/contrib.ts';
import { createRegistry } from '../commands-ui/builtin.ts';
import type { IconComponent, UiCommandRegistry } from '../commands-ui/registry.ts';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';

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
  /** Faixa encolhida (etapa "só ícone" da faixa adaptativa): o rótulo vai para a dica. */
  iconOnly: { minWidth: '26px', width: '26px', height: '24px', padding: '0' },
  check: { width: '16px', display: 'inline-flex' },
});

let shared: UiCommandRegistry | null = null;

/**
 * Registro dos comandos: o do App (`useUiRegistries`, que já segue o perfil de teclado); fora
 * dele (controle testado sozinho), um registro próprio com os mesmos comandos, no perfil da visão.
 */
function useRegistry(profile: UiCommandRegistry['profile']): UiCommandRegistry {
  const app = useUiRegistries()?.commands;
  if (app) return app;
  const own = (shared ??= createRegistry());
  if (own.profile !== profile) own.setProfile(profile);
  return own;
}

/** Grupos de itens de um menu: os fixos e as contribuições (`*.menu.ts`) de outras tarefas. */
function itemsOf(fixed: readonly (readonly string[])[], contrib: MenuId): string[][] {
  const extra = menuItems(contrib);
  const groups = fixed.map((g) => [...g]);
  const byGroup = new Map<string, string[]>();
  for (const it of extra) byGroup.set(it.group, [...(byGroup.get(it.group) ?? []), it.command]);
  return [...groups, ...byGroup.values()];
}

function CommandMenu({
  env,
  size,
  iconOnly = false,
  id,
  label,
  tip,
  icon: Icon,
  groups,
}: RibbonControlProps & {
  id: string;
  label: string;
  tip: string;
  icon: IconComponent;
  groups: readonly (readonly string[])[];
}) {
  const styles = useStyles();
  // o BOTÃO só depende do perfil de teclado; os itens (habilitado/marcado) assinam a seleção e a visão SÓ com o menu
  // aberto (`CommandMenuItems`) — antes o controle assinava a visão INTEIRA e redesenhava a cada mudança dela
  // (pendência da onda A, medida pelo E14)
  const profile = useEditor((s) => s.view.keyboardProfile);
  const reg = useRegistry(profile);
  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip content={tip} relationship="description" withArrow>
          <Button
            appearance="subtle"
            size="small"
            className={iconOnly ? styles.iconOnly : size === 'large' ? styles.large : styles.small}
            icon={<Icon />}
            aria-label={label}
            data-control={id}
            // como os botões da faixa: clicar não tira o foco do palco/miniaturas
            onMouseDown={(e) => e.preventDefault()}
          >
            {iconOnly ? null : `${label} ▾`}
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          <CommandMenuItems env={env} reg={reg} groups={groups} />
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}

/** Itens do menu aberto: reavaliados com a seleção e a visão do momento (montados só enquanto o menu está aberto). */
function CommandMenuItems({
  env,
  reg,
  groups,
}: {
  env: RibbonControlProps['env'];
  reg: UiCommandRegistry;
  groups: readonly (readonly string[])[];
}) {
  const styles = useStyles();
  useEditor((s) => s.selection);
  useEditor((s) => s.view);
  const resolved = useMemo(
    () => groups.map((g) => g.map((c) => reg.get(c)).filter((c) => c !== undefined)).filter((g) => g.length),
    [groups, reg],
  );
  return (
    <>
      {resolved.map((g, i) => (
        <Fragment key={g[0]?.id ?? i}>
          {i > 0 ? <MenuDivider /> : null}
          {g.map((cmd) => {
            const keys = reg.keysOf(cmd)[0];
            const checked = cmd.checked?.(env) ?? false;
            const ItemIcon = cmd.icon;
            return (
              <MenuItem
                key={cmd.id}
                data-command={cmd.id}
                disabled={!reg.isEnabled(cmd, env)}
                icon={checked ? <CheckmarkRegular /> : ItemIcon ? <ItemIcon /> : <span className={styles.check} />}
                {...(keys ? { secondaryContent: keys } : {})}
                onClick={() => void reg.run(cmd.id, env)}
              >
                {cmd.label}
              </MenuItem>
            );
          })}
        </Fragment>
      ))}
    </>
  );
}

const ROTATE_GROUPS = itemsOf(
  [['object.rotate90Right', 'object.rotate90Left', 'object.flipVertical', 'object.flipHorizontal']],
  'rotateMenu',
);
const SELECT_GROUPS = itemsOf([['object.selectAll', 'select.objects'], ['view.selectionPane']], 'selectMenu');

function RotateMenu(props: RibbonControlProps) {
  return (
    <CommandMenu
      {...props}
      id="arrange.rotate"
      label="Girar"
      tip="Girar 90° ou inverter os objetos selecionados (Alt+←/→ gira 15°)."
      icon={RotateRightRegular}
      groups={ROTATE_GROUPS}
    />
  );
}

function SelectMenu(props: RibbonControlProps) {
  return (
    <CommandMenu
      {...props}
      id="select.menu"
      label="Selecionar"
      tip="Selecionar Tudo, Selecionar Objetos (retângulo de seleção) e Painel de Seleção."
      icon={SelectAllOnRegular}
      groups={SELECT_GROUPS}
    />
  );
}

// `icon` declarado: a faixa adaptativa só encolhe para "só ícone" o controle que tem ícone (pedido 2 do E03)
export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  { id: 'arrange.rotate', label: 'Girar', kind: 'menu', icon: RotateRightRegular, component: RotateMenu },
  { id: 'select.menu', label: 'Selecionar', kind: 'menu', icon: SelectAllOnRegular, component: SelectMenu },
];
