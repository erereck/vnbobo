/**
 * Jogo › Verificar e Publicar: **Publicar ▾** (F7, G6 do PLANO_F7 §2.2 — W15), o botão DIVIDIDO da publicação com 1
 * clique, como o "Colar" do PowerPoint:
 *
 * - o botão (`data-command="game.publish"`, nome acessível "Publicar") = **Publicar**: grava e segue para o destino
 *   lembrado — na internet, gera o site e PARA no resumo; o envio só acontece em "Publicar agora" (nunca daqui);
 * - a seta ("Publicar ▾") = o menu: **Publicar em** — os destinos (`DESTINATIONS` de `targets.ts`: GitHub Pages,
 *   Cloudflare, Vercel, pacote para o itch.io, .zip, só a pasta), o atual marcado — e **Contas de publicação…**
 *   (`deploy.accounts`). Escolher um destino abre a janela do Publicar NELE (`chooseDestination`: o configurado vira o
 *   lembrado; o que falta configurar abre a configuração) — também nunca publica.
 *
 * Grande (como desenhado): o ícone em cima é o botão; "Publicar ▾" embaixo abre o menu. Pequeno/só ícone (faixa
 * apertada): o `SplitButton` do Fluent. O controle não assina o store (a faixa não redesenha a cada comando): o estado
 * do botão é o do comando (habilitado, "publicando…"), e os itens leem o destino só com o menu ABERTO.
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuDivider,
  MenuGroup,
  MenuGroupHeader,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  SplitButton,
  tokens,
  Tooltip,
  type ButtonProps,
  type MenuButtonProps,
} from '@fluentui/react-components';
import { CheckmarkRegular } from '@fluentui/react-icons/svg/checkmark';
import { GlobeArrowUpRegular } from '@fluentui/react-icons/svg/globe-arrow-up';
import type { MouseEvent } from 'react';
import { useEditor, useUiRegistries, type EditorEnv } from '../app/env.tsx';
import { createRegistry } from '../commands-ui/builtin.ts';
import type { UiCommandRegistry } from '../commands-ui/registry.ts';
import { openPublishWindow, publishView } from '../publish/flow.ts';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { chooseDestination, currentDestination, loadDeploySettings } from './flow.ts';
import type { FOLDER_DESTINATION, TargetKind } from './protocol.ts';
import { DESTINATIONS } from './targets.ts';

/** ID do controle (o comando do botão continua `game.publish`). */
export const PUBLISH_MENU_CONTROL = 'game.publishMenu';
/** Comandos que o controle mostra (a Pesquisar diz que moram aqui). */
export const PUBLISH_MENU_COMMANDS = ['game.publish', 'deploy.publish', 'deploy.accounts'] as const;

const useStyles = makeStyles({
  // grande: a coluna do Office (ícone em cima = o botão; rótulo + seta embaixo = o menu)
  largeWrap: { display: 'flex', flexDirection: 'column', alignItems: 'stretch', height: '66px', minWidth: '52px' },
  largeTop: { height: '36px', minWidth: '52px', padding: '0', borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  largeIcon: { fontSize: '28px' },
  largeBottom: {
    height: '30px',
    minWidth: '52px',
    padding: '0 4px',
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
    lineHeight: '14px',
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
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
  menu: { maxWidth: 'min(480px, calc(100vw - 32px))' },
  // o item do Fluent para em 290 px: a dica numa linha (como o "Mudar destino" da janela)
  item: { maxWidth: 'none', '@media (pointer: coarse)': { minHeight: '44px' } },
  hint: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  noCheck: { display: 'inline-block', width: '16px' },
});

let fallback: UiCommandRegistry | null = null;
/** O registro de comandos do APP (o mesmo da faixa); fora do App (controle testado sozinho), um registro próprio. */
function useCommands(): UiCommandRegistry {
  return useUiRegistries()?.commands ?? (fallback ??= createRegistry());
}

/** "Publicar ▾ › <destino>": abre a janela do Publicar NESSE destino (nada é gerado nem enviado). */
export async function pickDestination(
  env: Pick<EditorEnv, 'store' | 'source'>,
  id: TargetKind | typeof FOLDER_DESTINATION,
): Promise<void> {
  await openPublishWindow(env);
  if (!publishView(env.store.getState()).settings) await loadDeploySettings(env);
  await chooseDestination(env, id);
}

/** Os itens do menu (montados só com o menu ABERTO: leem o destino atual e as contas). */
function PublishMenuItems({ env, reg }: { env: EditorEnv; reg: UiCommandRegistry }) {
  const styles = useStyles();
  const hasDoc = useEditor((s) => s.doc !== null);
  const v = useEditor((s) => publishView(s));
  const kind = (() => {
    const dest = currentDestination(v);
    const t = v.settings?.file?.targets.find((x) => x.id === dest);
    return t ? t.kind : dest;
  })();
  const accounts = reg.get('deploy.accounts');
  return (
    <MenuList>
      <MenuGroup>
        <MenuGroupHeader>Publicar em</MenuGroupHeader>
        {DESTINATIONS.map((d) => (
          <MenuItem
            key={d.id}
            className={styles.item}
            disabled={!hasDoc}
            icon={kind === d.id ? <CheckmarkRegular /> : <span className={styles.noCheck} />}
            data-destination={d.id}
            onClick={() => void pickDestination(env, d.id)}
          >
            <div>
              <div>{d.label}</div>
              <div className={styles.hint}>{d.hint}</div>
            </div>
          </MenuItem>
        ))}
      </MenuGroup>
      <MenuDivider />
      <MenuItem
        className={styles.item}
        data-command="deploy.accounts"
        disabled={!accounts || !reg.isEnabled(accounts, env)}
        onClick={() => void reg.run('deploy.accounts', env)}
      >
        Contas de publicação…
      </MenuItem>
    </MenuList>
  );
}

const TIP_MAIN =
  'Publicar (1 clique): salva e publica no destino escolhido. Na internet, mostra um resumo e só envia quando você clica em "Publicar agora".';
const TIP_MENU = 'Escolher onde publicar (GitHub Pages, Cloudflare, Vercel, itch.io, .zip ou só a pasta) e as contas.';

function PublishSplit({ env, size, iconOnly = false }: RibbonControlProps) {
  const styles = useStyles();
  const reg = useCommands();
  const cmd = reg.get('game.publish');
  // o botão assina só o estado do COMANDO (habilitado, "publicando…"), como os botões comuns da faixa
  useEditor(() => (cmd ? `${reg.isEnabled(cmd, env) ? 1 : 0}|${cmd.describe?.(env) ?? ''}` : ''));
  const enabled = !!cmd && reg.isEnabled(cmd, env);
  const label = cmd?.describe?.(env) ?? 'Publicar';
  const run = (): void => void reg.run('game.publish', env);
  // o destino atual e as contas, ao ABRIR o menu (sem custo quando ele está fechado)
  const onOpen = (open: boolean): void => {
    if (open && env.store.getState().doc && !publishView(env.store.getState()).settings) void loadDeploySettings(env);
  };
  const keep = (e: MouseEvent): void => e.preventDefault(); // clicar na faixa não tira o foco do palco
  if (size === 'large' && !iconOnly) {
    return (
      <div className={styles.largeWrap} data-control={PUBLISH_MENU_CONTROL}>
        <Tooltip content={label === 'Publicar' ? TIP_MAIN : label} relationship="description" withArrow>
          <Button
            appearance="subtle"
            size="small"
            className={styles.largeTop}
            icon={<GlobeArrowUpRegular className={styles.largeIcon} />}
            aria-label="Publicar"
            data-command="game.publish"
            disabledFocusable={!enabled}
            onMouseDown={keep}
            onClick={run}
          />
        </Tooltip>
        <Menu
          positioning={{ position: 'below', align: 'start', autoSize: 'height' }}
          onOpenChange={(_, d) => onOpen(d.open)}
        >
          <MenuTrigger disableButtonEnhancement>
            <Tooltip content={TIP_MENU} relationship="description" withArrow>
              <Button
                appearance="subtle"
                size="small"
                className={styles.largeBottom}
                aria-label="Mais opções de Publicar"
                aria-haspopup="menu"
                onMouseDown={keep}
              >
                Publicar ▾
              </Button>
            </Tooltip>
          </MenuTrigger>
          <MenuPopover className={styles.menu}>
            <PublishMenuItems env={env} reg={reg} />
          </MenuPopover>
        </Menu>
      </div>
    );
  }
  return (
    <Menu positioning={{ position: 'below', align: 'end', autoSize: 'height' }} onOpenChange={(_, d) => onOpen(d.open)}>
      <MenuTrigger disableButtonEnhancement>
        {(triggerProps) => (
          <SplitButton
            appearance="subtle"
            size="small"
            className={styles.split}
            icon={<GlobeArrowUpRegular />}
            data-control={PUBLISH_MENU_CONTROL}
            menuButton={
              {
                ...(triggerProps as MenuButtonProps),
                'aria-label': 'Mais opções de Publicar',
                title: TIP_MENU,
              } as MenuButtonProps
            }
            primaryActionButton={
              {
                title: label === 'Publicar' ? TIP_MAIN : label,
                'aria-label': 'Publicar',
                'data-command': 'game.publish',
                onClick: run,
                onMouseDown: keep,
                disabledFocusable: !enabled,
              } as ButtonProps
            }
          >
            {iconOnly ? null : 'Publicar'}
          </SplitButton>
        )}
      </MenuTrigger>
      <MenuPopover className={styles.menu}>
        <PublishMenuItems env={env} reg={reg} />
      </MenuPopover>
    </Menu>
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: PUBLISH_MENU_CONTROL,
    label: 'Publicar',
    kind: 'split',
    icon: GlobeArrowUpRegular,
    tip: 'Publicar com 1 clique no destino lembrado; a seta escolhe o destino (GitHub Pages, Cloudflare, Vercel, itch.io, .zip, só a pasta) e abre as Contas de publicação.',
    keywords: ['publicar em', 'destino', 'github', 'cloudflare', 'vercel', 'itch', 'zip', 'contas', 'token'],
    commands: PUBLISH_MENU_COMMANDS,
    component: PublishSplit,
  },
];
