/**
 * Controles da faixa da área de miniaturas/Localizar (dono: E04 — PLANO_F4 §1.3):
 *
 * - **Seção ▾** (Página Inicial › Slides): Adicionar Seção, Renomear Seção, Remover Seção, Remover
 *   Seção e Slides, Mover Seção para Cima/Baixo, Recolher Tudo, Expandir Tudo — sobre a seção do
 *   cabeçalho clicado por último ou a do slide ativo.
 * - **Substituir ▾** (Página Inicial › Edição): botão dividido — Substituir… (Ctrl+U no perfil
 *   português, Ctrl+H) e Substituir Fontes….
 *
 * Cada item é um `UiCommand` (habilitado/atalho/dica vêm dele).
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
  SplitButton,
  tokens,
  Tooltip,
  type MenuButtonProps,
} from '@fluentui/react-components';
import { ArrowSwapRegular } from '@fluentui/react-icons/svg/arrow-swap';
import { TabRegular } from '@fluentui/react-icons/svg/tab';
import { Fragment, type MouseEvent } from 'react';
import { useEditor, useUiRegistries } from '../app/env.tsx';
import { createRegistry } from '../commands-ui/builtin.ts';
import type { UiCommandRegistry } from '../commands-ui/registry.ts';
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
  split: {
    height: '22px',
    '& button': {
      height: '22px',
      minWidth: 'auto',
      fontSize: tokens.fontSizeBase200,
      fontWeight: tokens.fontWeightRegular,
    },
  },
  keys: { marginLeft: 'auto', paddingLeft: '16px', color: tokens.colorNeutralForeground3 },
});

let fallback: UiCommandRegistry | null = null;
/**
 * O registro de comandos do APP (o mesmo da faixa e dos atalhos, com o perfil de teclado em uso);
 * fora do App (controle testado sozinho), um registro próprio.
 */
function useCommands(): UiCommandRegistry {
  const app = useUiRegistries()?.commands;
  const profile = useEditor((s) => s.view.keyboardProfile);
  if (app) return app;
  const reg = (fallback ??= createRegistry());
  reg.setProfile(profile);
  return reg;
}

/** Itens de menu a partir de grupos de IDs de `UiCommand` (separador entre grupos). */
function CommandItems({ env, groups }: { env: RibbonControlProps['env']; groups: readonly (readonly string[])[] }) {
  const styles = useStyles();
  const reg = useCommands();
  // habilitado dos itens com a seleção/visão/projeto do momento — SÓ com o menu aberto (antes o BOTÃO assinava isso
  // e redesenhava a cada mudança da visão; pendência da onda A, medida pelo E14)
  useEditor((s) => s.selection);
  useEditor((s) => s.view.ext);
  useEditor((s) => s.doc?.project);
  return (
    <>
      {groups.map((g, gi) => (
        <Fragment key={g.join('|')}>
          {gi > 0 ? <MenuDivider /> : null}
          {g.map((id) => {
            const cmd = reg.get(id);
            if (!cmd) return null;
            const Icon = cmd.icon;
            const keys = reg.keysOf(cmd)[0];
            return (
              <MenuItem
                key={id}
                {...(Icon ? { icon: <Icon /> } : {})}
                disabled={!reg.isEnabled(cmd, env)}
                data-command={id}
                onClick={() => void reg.run(id, env)}
              >
                {cmd.label}
                {keys ? <span className={styles.keys}>{keys}</span> : null}
              </MenuItem>
            );
          })}
        </Fragment>
      ))}
    </>
  );
}

const SECTION_GROUPS = [
  ['section.add', 'section.rename'],
  ['section.remove', 'section.removeWithSlides'],
  ['section.moveUp', 'section.moveDown'],
  ['chapter.new', 'chapter.rename'],
  ['section.collapseAll', 'section.expandAll'],
] as const;

function SectionMenu({ env }: RibbonControlProps) {
  const styles = useStyles();
  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip
          content="Seção: adicionar, renomear, remover, mover, recolher e expandir seções; criar e renomear capítulos."
          relationship="description"
          withArrow
        >
          <Button
            appearance="subtle"
            size="small"
            className={styles.small}
            icon={<TabRegular />}
            data-control="section.menu"
            aria-label="Seção"
            onMouseDown={(e) => e.preventDefault()}
          >
            Seção ▾
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          <CommandItems env={env} groups={SECTION_GROUPS} />
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}

function ReplaceSplit({ env }: RibbonControlProps) {
  const styles = useStyles();
  useEditor((s) => s.doc !== null);
  const reg = useCommands();
  const main = reg.get('find.replace');
  const keys = main ? reg.keysOf(main)[0] : undefined;
  return (
    <Menu positioning="below-end">
      <MenuTrigger disableButtonEnhancement>
        {(triggerProps) => (
          <SplitButton
            appearance="subtle"
            size="small"
            className={styles.split}
            icon={<ArrowSwapRegular />}
            data-control="find.replaceMenu"
            menuButton={{ ...(triggerProps as MenuButtonProps), 'aria-label': 'Mais opções de Substituir' }}
            primaryActionButton={{
              title: `Substituir${keys ? ` (${keys})` : ''}. ${main?.tip ?? ''}`,
              onClick: () => void reg.run('find.replace', env),
              onMouseDown: (e: MouseEvent) => e.preventDefault(),
              disabled: !main || !reg.isEnabled(main, env),
            }}
          >
            Substituir
          </SplitButton>
        )}
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          <CommandItems env={env} groups={[['find.replace', 'find.replaceFonts']]} />
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'section.menu',
    label: 'Seção',
    kind: 'menu',
    tip: 'Adicionar, renomear, remover, mover, recolher seções.',
    component: SectionMenu,
  },
  {
    id: 'find.replaceMenu',
    label: 'Substituir',
    kind: 'split',
    tip: 'Substituir texto e Substituir Fontes.',
    component: ReplaceSplit,
  },
];
