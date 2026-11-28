/**
 * Inserir › Jogo › **Componentes ▾** (`insert.component`, o controle planejado pela L01 — dono: L07, PLANO_F6 L07): a
 * galeria dos componentes por formulário, como a galeria do SmartArt do PowerPoint — cada item com o ícone, o nome e uma
 * frase; escolher abre o formulário (o comando `component.new.<tipo>` — o mesmo que a Pesquisar comandos roda). Os
 * componentes vêm do registro (`registry.ts`): os da L08 aparecem sozinhos.
 *
 * Como os outros menus da faixa, o botão não assina o store; os itens leem o estado só com o menu ABERTO.
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { PuzzlePieceRegular } from '@fluentui/react-icons/svg/puzzle-piece';
import { useState } from 'react';
import { useUiRegistries } from '../app/env.tsx';
import { createRegistry } from '../commands-ui/builtin.ts';
import { newComponentCommandId } from '../commands-ui/components.commands.ts';
import type { UiCommandRegistry } from '../commands-ui/registry.ts';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { componentDefs } from './registry.ts';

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
  item: { '@media (pointer: coarse)': { minHeight: '44px' } },
  list: { maxWidth: '420px' },
  hint: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
});

let shared: UiCommandRegistry | null = null;

function useRegistry(): UiCommandRegistry {
  return useUiRegistries()?.commands ?? (shared ??= createRegistry());
}

function GalleryItems({
  env,
  reg,
  pick,
}: Pick<RibbonControlProps, 'env'> & { reg: UiCommandRegistry; pick(id: string): void }) {
  const styles = useStyles();
  return (
    <MenuList className={styles.list}>
      {componentDefs().map((d) => {
        const id = newComponentCommandId(d.type);
        const cmd = reg.get(id);
        const Icon = d.icon;
        return (
          <MenuItem
            key={d.type}
            className={styles.item}
            data-component-type={d.type}
            data-command={id}
            icon={Icon ? <Icon /> : <PuzzlePieceRegular />}
            disabled={!cmd || !reg.isEnabled(cmd, env)}
            onClick={() => pick(id)}
          >
            <span style={{ display: 'flex', flexDirection: 'column' }}>
              <span>{d.label}</span>
              <span className={styles.hint}>{d.description}</span>
            </span>
          </MenuItem>
        );
      })}
    </MenuList>
  );
}

function ComponentGallery({ env, size, iconOnly = false }: RibbonControlProps) {
  const styles = useStyles();
  const reg = useRegistry();
  const [open, setOpen] = useState(false);
  // o formulário abre DEPOIS de o menu sair da tela: aberto no mesmo clique, o menu que fecha deixava a janela
  // escondida dos leitores de tela (`aria-hidden` do modal do menu)
  const pick = (id: string): void => {
    setOpen(false);
    setTimeout(() => void reg.run(id, env), 0);
  };
  return (
    <Menu open={open} onOpenChange={(_, d) => setOpen(d.open)}>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip
          content="Peças prontas de jogo por formulário: escolha, teclado de senha, campo de texto, contador, ponto de save, game over…"
          relationship="description"
          withArrow
        >
          <Button
            appearance="subtle"
            size="small"
            className={iconOnly ? styles.iconOnly : size === 'large' ? styles.large : styles.small}
            icon={<PuzzlePieceRegular />}
            aria-label="Componentes"
            data-control="insert.component"
            onMouseDown={(e) => e.preventDefault()}
          >
            {iconOnly ? null : 'Componentes ▾'}
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <GalleryItems env={env} reg={reg} pick={pick} />
      </MenuPopover>
    </Menu>
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'insert.component',
    label: 'Componentes',
    kind: 'gallery',
    tip: 'Peças prontas de jogo por formulário: escolha, teclado de senha, campo de texto, contador, ponto de save, game over…',
    icon: PuzzlePieceRegular,
    keywords: [
      'componente',
      'componentes',
      'placar',
      'pontos',
      'pontuacao',
      'contador',
      'vida',
      'barra',
      'energia',
      'mochila',
      'inventario',
      'itens',
      'tempo',
      'cronometro',
      'contagem',
      'qte',
      'senha',
      'codigo',
      'teclado',
      'escolha',
      'escolhas',
      'opcoes de escolha',
      'salvar o jogo',
      'save',
      'lixeira',
      'perder',
      'game over',
      'tentar de novo',
      'campo de texto',
    ],
    component: ComponentGallery,
  },
];
