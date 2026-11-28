/**
 * Formato da Imagem › Tamanho › **Proporção ▾** (M1 — controle `picture.cropRatio` da faixa): Cortar para Proporção
 * 1:1, 4:3, 3:4, 16:9 e 9:16, como o "Cortar ▾ › Proporção" do PowerPoint — o `picture.crop` do Cortar que já existe
 * (E05), numa entrada de desfazer (`cropSelectionToRatio`, a mesma lógica dos comandos `picture.cropRatio.<id>`).
 *
 * **Ainda não recolhido** (a faixa só lê `src/**\/*.ribbon.tsx`): o GANCHO pedido (CONTRACT, seção M1, Pedido 3) é um
 * arquivo novo de UMA linha — `src/image-tools/image-tools.ribbon.tsx`:
 *
 *     export { IMAGE_TOOLS_RIBBON_CONTROLS as RIBBON_CONTROLS } from './crop-ratio-control.tsx';
 *
 * + o item `CS('picture.cropRatio')` no grupo Tamanho de `src/ribbon/tabs.ts`. Como o Alinhar ▾, o botão não assina o
 * store (a faixa não redesenha a cada clique): os itens só leem a seleção com o menu ABERTO.
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  mergeClasses,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { CropRegular } from '@fluentui/react-icons/svg/crop';
import type { EditorEnv } from '../app/env.tsx';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { CROP_RATIOS } from './crop-ratio.ts';
import { canCropToRatio, cropSelectionToRatio } from './ui-commands.ts';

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
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

const TIP = 'Cortar para Proporção: o maior pedaço da imagem na proporção escolhida, no meio do que aparece hoje.';

function RatioItems({ env }: { env: EditorEnv }) {
  // lido ao ABRIR o menu (o botão não assina o store)
  const enabled = canCropToRatio(env);
  return (
    <MenuList>
      {CROP_RATIOS.map((r) => (
        <MenuItem
          key={r.id}
          disabled={!enabled}
          data-crop-ratio={r.id}
          onClick={() => void cropSelectionToRatio(env, r.value)}
        >
          {r.label}
        </MenuItem>
      ))}
    </MenuList>
  );
}

function CropRatioMenu({ env, size, iconOnly = false }: RibbonControlProps) {
  const styles = useStyles();
  const look = iconOnly ? styles.iconOnly : size === 'large' ? styles.large : styles.small;
  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Tooltip content={TIP} relationship="description" withArrow>
          <Button
            appearance="subtle"
            size="small"
            className={mergeClasses(look, styles.coarse)}
            icon={<CropRegular />}
            aria-label="Proporção"
            data-control="picture.cropRatio"
            // como os botões da faixa: clicar não tira o foco do palco/miniaturas
            onMouseDown={(e) => e.preventDefault()}
          >
            {iconOnly ? null : 'Proporção ▾'}
          </Button>
        </Tooltip>
      </MenuTrigger>
      <MenuPopover>
        <RatioItems env={env} />
      </MenuPopover>
    </Menu>
  );
}

// `icon` declarado: a faixa adaptativa encolhe para "só ícone" o controle que tem ícone
export const IMAGE_TOOLS_RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'picture.cropRatio',
    label: 'Proporção',
    kind: 'menu',
    icon: CropRegular,
    tip: TIP,
    keywords: ['cortar', 'recortar', 'quadrado', '16:9', '4:3', 'proporção'],
    component: CropRatioMenu,
  },
];
