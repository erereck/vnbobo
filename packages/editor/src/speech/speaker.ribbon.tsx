/**
 * Jogo › Fala › **Falante ▾** (dono: E15 — o controle planejado `speech.speaker`): a lista dos
 * personagens com a cor e o atalho (Ctrl+1..9), o de agora marcado, e "Personagens…" no fim. Cada item
 * é o `UiCommand` `speech.speakerN` (habilitado/marcado/rodar vêm dele).
 *
 * O botão não assina o store (a faixa não redesenha a cada comando — pedido 7 do E03): os itens só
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
import { CheckmarkRegular } from '@fluentui/react-icons/svg/checkmark';
import { PersonChatRegular } from '@fluentui/react-icons/svg/person-chat';
import { useEditor, useUiRegistries } from '../app/env.tsx';
import { createRegistry } from '../commands-ui/builtin.ts';
import type { UiCommandRegistry } from '../commands-ui/registry.ts';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { SPEAKER_KEYS } from './ids.ts';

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
  dot: {
    display: 'inline-block',
    width: '12px',
    height: '12px',
    borderRadius: '50%',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
  },
  key: { marginLeft: '12px', color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
});

let shared: UiCommandRegistry | null = null;

function useRegistry(): UiCommandRegistry {
  const app = useUiRegistries()?.commands;
  return app ?? (shared ??= createRegistry());
}

/** Itens (montados só com o menu aberto: assinam o documento e a seleção enquanto isso). */
function SpeakerItems({ env, reg }: Pick<RibbonControlProps, 'env'> & { reg: UiCommandRegistry }) {
  const styles = useStyles();
  const characters = useEditor((s) => s.doc?.project.characters);
  useEditor((s) => s.selection);
  useEditor((s) => s.doc);
  const list = (characters ?? []).slice(0, SPEAKER_KEYS);
  return (
    <MenuList>
      {list.map((c, i) => {
        const cmd = reg.get(`speech.speaker${i + 1}`);
        if (!cmd) return null;
        const checked = cmd.checked?.(env) ?? false;
        return (
          <MenuItem
            key={c.id}
            data-command={cmd.id}
            disabled={!reg.isEnabled(cmd, env)}
            icon={
              checked ? (
                <CheckmarkRegular />
              ) : (
                <span className={styles.dot} style={{ backgroundColor: c.color ?? 'transparent' }} />
              )
            }
            onClick={() => void reg.run(cmd.id, env)}
          >
            {c.name}
            <span className={styles.key}>Ctrl+{i + 1}</span>
          </MenuItem>
        );
      })}
      {list.length ? <MenuDivider /> : null}
      <MenuItem data-command="speech.characters" onClick={() => void reg.run('speech.characters', env)}>
        Personagens…
      </MenuItem>
    </MenuList>
  );
}

function SpeakerMenu({ env, size, iconOnly = false }: RibbonControlProps) {
  const styles = useStyles();
  const reg = useRegistry();
  const tip = 'Troca o falante da fala: nome, cores da caixa e ícone de uma vez (Ctrl+1..9).';
  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip content={tip} relationship="description" withArrow>
          <Button
            appearance="subtle"
            size="small"
            className={iconOnly ? styles.iconOnly : size === 'large' ? styles.large : styles.small}
            icon={<PersonChatRegular />}
            aria-label="Falante"
            data-control="speech.speaker"
            // como os botões da faixa: clicar não tira o foco do palco/miniaturas/aba Fala
            onMouseDown={(e) => e.preventDefault()}
          >
            {iconOnly ? null : 'Falante ▾'}
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <SpeakerItems env={env} reg={reg} />
      </MenuPopover>
    </Menu>
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  { id: 'speech.speaker', label: 'Falante', kind: 'menu', icon: PersonChatRegular, component: SpeakerMenu },
];
