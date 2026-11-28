/**
 * Botão "▾" da faixa com o painel suspenso LARGO da galeria (o `DropButton` do Formatar limita o painel a 420 px — a
 * galeria grande tem até ~600 px e rola por dentro). Mesmo visual (grande, pequeno, só ícone) e o mesmo "clicar na
 * faixa não tira o foco do palco". Fechar o painel tira a prévia do palco.
 */
import {
  Button,
  makeStyles,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { useState, type ReactNode } from 'react';
import type { IconComponent } from '../commands-ui/registry.ts';
import { keepFocus } from '../panes/format/ui.tsx';
import { endPreview } from './stage-preview.ts';

const useStyles = makeStyles({
  large: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    height: '66px',
    minWidth: '48px',
    maxWidth: '80px',
    padding: '2px 4px',
    fontSize: tokens.fontSizeBase200,
    lineHeight: '14px',
    whiteSpace: 'normal',
    textAlign: 'center',
  },
  largeIcon: { fontSize: '28px' },
  small: {
    justifyContent: 'flex-start',
    height: '22px',
    minWidth: 'auto',
    padding: '0 6px',
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
  },
  iconOnly: { minWidth: '26px', width: '26px', height: '24px', padding: '0' },
  surface: { padding: '4px', maxWidth: 'calc(100vw - 16px)' },
});

export function GalleryDropButton({
  id,
  label,
  tip,
  icon: Icon,
  size,
  iconOnly,
  disabled,
  content,
}: {
  id: string;
  label: string;
  tip: string;
  icon: IconComponent;
  size: 'large' | 'small';
  iconOnly?: boolean | undefined;
  disabled?: boolean;
  content: (close: () => void) => ReactNode;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const compact = !!iconOnly;
  const change = (next: boolean): void => {
    if (!next) endPreview();
    setOpen(next);
  };
  return (
    <Popover open={open} onOpenChange={(_, d) => change(d.open)} positioning="below-start" withArrow>
      <PopoverTrigger disableButtonEnhancement>
        <Tooltip content={tip} relationship="description" withArrow>
          <Button
            {...keepFocus}
            appearance="subtle"
            size="small"
            className={compact ? styles.iconOnly : size === 'large' ? styles.large : styles.small}
            disabledFocusable={!!disabled}
            aria-label={label}
            aria-haspopup="true"
            data-control={id}
            icon={<Icon {...(size === 'large' && !compact ? { className: styles.largeIcon } : {})} />}
          >
            {compact ? null : `${label} ▾`}
          </Button>
        </Tooltip>
      </PopoverTrigger>
      <PopoverSurface className={styles.surface} aria-label={label} data-control-popover={id}>
        {open ? content(() => change(false)) : null}
      </PopoverSurface>
    </Popover>
  );
}
