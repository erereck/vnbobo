/**
 * Página Inicial › Slides: **Novo Slide ▾** (`slide.newMenu`) e **Layout ▾** (`slide.layout`) — os controles
 * planejados pelo arquiteto do editor, entregues pela V05 (docs/PLANO_F5.md).
 *
 * - Novo Slide ▾: Novo Slide, Nova Fala, **Nova Fala na cena…**, Novo passo de movimento e "Slide com o
 *   layout X" (um por layout do projeto — a fala vazia já aparece na caixa).
 * - Layout ▾: troca o layout do slide (ou dos selecionados na faixa): cada layout do projeto, "Nenhum" e, numa
 *   fala vinculada, "O da base"; o atual marcado; "Slide Mestre…" no fim.
 *
 * Como o Falante ▾: o botão não assina o store (a faixa não redesenha a cada comando); os itens leem o estado
 * só com o menu ABERTO. Os itens de layout ficam desabilitados onde a interface dos layouts ainda não vale
 * (`layoutsAvailable`, a ordem das ondas).
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuDivider,
  MenuGroupHeader,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { CheckmarkRegular } from '@fluentui/react-icons/svg/checkmark';
import { SlideAddRegular } from '@fluentui/react-icons/svg/slide-add';
import { SlideLayoutRegular } from '@fluentui/react-icons/svg/slide-layout';
import type { LayoutBehavior, LayoutId } from '@vnbobo/format';
import { useEditor, useUiRegistries } from '../app/env.tsx';
import { createRegistry } from '../commands-ui/builtin.ts';
import type { UiCommandRegistry } from '../commands-ui/registry.ts';
import { explicitLayoutOf, inheritsFromBase, newSlideWithLayout, setSlideLayout } from '../doc/commands/layouts.ts';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { effectiveLayout, LAYOUTS_LATER, layoutsAvailable } from './state.ts';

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
  hint: { marginLeft: '12px', color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  item: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

/** Rótulo curto do comportamento (os itens dos menus). */
export const BEHAVIOR_LABELS: Readonly<Record<LayoutBehavior, string>> = {
  adv: 'uma fala por vez',
  nvl: 'narração acumulada',
  chat: 'conversa de celular',
  balloon: 'balão sobre o personagem',
  inline: '"Nome: fala" no texto',
};

let shared: UiCommandRegistry | null = null;

function useRegistry(): UiCommandRegistry {
  return useUiRegistries()?.commands ?? (shared ??= createRegistry());
}

/** Os slides do gesto: os selecionados na faixa (ou o ativo). */
function targetSlides(env: RibbonControlProps['env']): string[] {
  const s = env.store.getState();
  return s.selection.slides.length ? [...s.selection.slides] : s.selection.slide ? [s.selection.slide] : [];
}

function NewSlideItems({ env, reg }: Pick<RibbonControlProps, 'env'> & { reg: UiCommandRegistry }) {
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const active = useEditor((s) => s.selection.slide);
  const can = layoutsAvailable(doc);
  const cmd = (id: string, label: string) => {
    const c = reg.get(id);
    return (
      <MenuItem
        key={id}
        className={styles.item}
        data-command={id}
        disabled={!c || !reg.isEnabled(c, env)}
        onClick={() => void reg.run(id, env)}
      >
        {label}
      </MenuItem>
    );
  };
  const layouts = doc?.project.layouts ?? [];
  return (
    <MenuList>
      {cmd('slide.new', 'Novo Slide')}
      {cmd('speech.newLine', 'Nova Fala')}
      {cmd('layout.newLineInScene', 'Nova Fala na cena…')}
      {cmd('speech.newStep', 'Novo passo de movimento')}
      {layouts.length ? <MenuDivider /> : null}
      {layouts.length ? <MenuGroupHeader>Slide com o layout</MenuGroupHeader> : null}
      {layouts.map((l) => (
        <MenuItem
          key={l.id}
          className={styles.item}
          data-new-with-layout={l.id}
          disabled={!can || !active}
          onClick={() => {
            if (active) env.store.getState().dispatch(newSlideWithLayout, { after: active, layout: l.id });
          }}
        >
          {l.name}
          <span className={styles.hint}>{BEHAVIOR_LABELS[l.behavior ?? 'adv']}</span>
        </MenuItem>
      ))}
    </MenuList>
  );
}

function NewSlideMenu({ env, size, iconOnly = false }: RibbonControlProps) {
  const styles = useStyles();
  const reg = useRegistry();
  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip
          content="Novo Slide, Nova Fala, Nova Fala na cena…, Novo passo de movimento ou um slide com um layout de jogo."
          relationship="description"
          withArrow
        >
          <Button
            appearance="subtle"
            size="small"
            className={iconOnly ? styles.iconOnly : size === 'large' ? styles.large : styles.small}
            icon={<SlideAddRegular />}
            aria-label="Novo Slide: mais opções"
            data-control="slide.newMenu"
            onMouseDown={(e) => e.preventDefault()}
          >
            {iconOnly ? null : 'Novo Slide ▾'}
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <NewSlideItems env={env} reg={reg} />
      </MenuPopover>
    </Menu>
  );
}

function LayoutItems({ env, reg }: Pick<RibbonControlProps, 'env'> & { reg: UiCommandRegistry }) {
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const active = useEditor((s) => s.selection.slide);
  useEditor((s) => s.selection.slides);
  const can = layoutsAvailable(doc) && !!active;
  const current = effectiveLayout(doc, active);
  const inherits = inheritsFromBase(doc, active);
  const apply = (layout: LayoutId | null | 'inherit'): void => {
    const slides = targetSlides(env);
    if (slides.length) env.store.getState().dispatch(setSlideLayout, { slides, layout });
  };
  const check = (on: boolean) => (on ? <CheckmarkRegular /> : <span style={{ display: 'inline-block', width: 16 }} />);
  const layouts = doc?.project.layouts ?? [];
  return (
    <MenuList>
      {!layoutsAvailable(doc) ? <MenuGroupHeader>{LAYOUTS_LATER}</MenuGroupHeader> : null}
      {layouts.map((l) => (
        <MenuItem
          key={l.id}
          className={styles.item}
          data-layout-option={l.id}
          disabled={!can}
          icon={check(current === l.id)}
          onClick={() => apply(l.id)}
        >
          {l.name}
          <span className={styles.hint}>{BEHAVIOR_LABELS[l.behavior ?? 'adv']}</span>
        </MenuItem>
      ))}
      <MenuItem
        className={styles.item}
        data-layout-option="none"
        disabled={!can}
        icon={check(current === null && !!active)}
        onClick={() => apply(null)}
      >
        Nenhum
      </MenuItem>
      {inherits ? (
        <MenuItem
          className={styles.item}
          data-layout-option="inherit"
          disabled={!can}
          icon={check(explicitLayoutOf(doc, active) === undefined)}
          onClick={() => apply('inherit')}
        >
          O da base
        </MenuItem>
      ) : null}
      <MenuDivider />
      <MenuItem
        className={styles.item}
        data-command="view.master"
        disabled={!layoutsAvailable(doc)}
        onClick={() => void reg.run('view.master', env)}
      >
        Slide Mestre…
      </MenuItem>
    </MenuList>
  );
}

function LayoutMenu({ env, size, iconOnly = false }: RibbonControlProps) {
  const styles = useStyles();
  const reg = useRegistry();
  // projeto que ainda não usa a camada de VN: o botão fica como o planejado (desabilitado, com a explicação)
  const can = useEditor((s) => layoutsAvailable(s.doc));
  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip
          content={
            can
              ? 'Layout de jogo do slide (caixa de fala, nome, retrato): escolha outro, nenhum ou o da base.'
              : LAYOUTS_LATER
          }
          relationship="description"
          withArrow
        >
          <Button
            appearance="subtle"
            size="small"
            className={iconOnly ? styles.iconOnly : size === 'large' ? styles.large : styles.small}
            icon={<SlideLayoutRegular />}
            aria-label="Layout"
            data-control="slide.layout"
            disabledFocusable={!can}
            onMouseDown={(e) => e.preventDefault()}
          >
            {iconOnly ? null : 'Layout ▾'}
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <LayoutItems env={env} reg={reg} />
      </MenuPopover>
    </Menu>
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'slide.newMenu',
    label: 'Novo Slide',
    kind: 'menu',
    icon: SlideAddRegular,
    tip: 'Novo Slide, Nova Fala, Nova Fala na cena…, Novo passo de movimento ou um slide com um layout de jogo.',
    component: NewSlideMenu,
  },
  {
    id: 'slide.layout',
    label: 'Layout',
    kind: 'menu',
    icon: SlideLayoutRegular,
    tip: 'Layout de jogo do slide (caixa de fala, nome, retrato).',
    component: LayoutMenu,
  },
];
