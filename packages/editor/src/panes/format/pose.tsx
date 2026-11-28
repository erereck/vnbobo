/**
 * Formatar › **Pose ▾** e **Expressão da fala** (dono: V04 — docs/PLANO_F5.md V04, ponto de extensão do esqueleto
 * da F5), no começo das guias Imagem e Preenchimento:
 *
 * - **Pose** de um SPRITE do palco cuja imagem é de um personagem (asset no `icon`/`sprites` dele — Jogo ›
 *   Personagens): o menu **Pose ▾** (todas, por arco) e a faixa (um clique troca). Num slide vinculado a troca
 *   segue o seletor **Aplicar a** (Só nesta fala / Daqui em diante / Sequência toda: `overrides.image` — V02), à
 *   vista aqui;
 * - **Expressão da fala** (`line.expression`, só nesta fala): com QUALQUER objeto do kit da fala selecionado (a
 *   vaga do retrato, da fala, do nome, a caixa, o ▶) ou com NADA selecionado (o Formatar mostra o plano de fundo:
 *   a seção vem em cima). Não depende da vaga de retrato estar à vista — com um personagem sem imagem padrão e a
 *   fala sem expressão, a vaga some do palco, e a expressão continua a UM clique: com o Formatar aberto, ir à fala
 *   (miniatura) e clicar na imagem.
 *
 * A faixa mostra TODAS as imagens até `QUICK_ALL_MAX` (3 arcos × 4 expressões cabem), em linhas por arco; acima
 * disso, o arco atual + o padrão de cada outro arco (`quickImageKeys`).
 */
import {
  makeStyles,
  Menu,
  MenuButton,
  MenuGroup,
  MenuGroupHeader,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
  type MenuProps,
} from '@fluentui/react-components';
import type { Character } from '@vnbobo/format';
import { useState } from 'react';
import { ExpressionStrip } from '../../characters/ExpressionStrip.tsx';
import { imageSrc } from '../../characters/state.ts';
import {
  characterImages,
  imageLabel,
  lineExpressionTarget,
  poseTargetOf,
  quickImageKeys,
  setLineExpression,
  setPose,
  type CharacterImage,
  type PoseTarget,
} from '../../doc/commands/characters.ts';
import { usesF5 } from '../../doc/commands/link.ts';
import { objectLink, type ReadonlyObject } from '../../doc/slide-view.ts';
import { ScopeMenu } from '../../link/ScopeMenu.tsx';
import type { FormatSectionContext, FormatSectionDef, FormatSectionProps } from './ext.ts';

const useStyles = makeStyles({
  box: { display: 'flex', flexDirection: 'column', gap: '6px', fontSize: tokens.fontSizeBase200 },
  row: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
  muted: { color: tokens.colorNeutralForeground3 },
  thumb: { width: '20px', height: '20px', objectFit: 'contain' },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
  who: { display: 'flex', gap: '4px', flexWrap: 'wrap' },
});

/** O alvo da seção: o objeto (um só) com pose/expressão, ou — sem seleção — a expressão da fala do slide. */
function target(ctx: FormatSectionContext): { o: ReadonlyObject | null; t: PoseTarget | null } | null {
  if (ctx.background) return { o: null, t: lineExpressionTarget(ctx.doc, ctx.slideId) };
  const o = ctx.objects.length === 1 ? ctx.objects[0] : undefined;
  return o ? { o, t: poseTargetOf(ctx.doc, ctx.slideId, o.id) } : null;
}

/** Agrupa as imagens por arco (sem arco primeiro). */
function byArc(images: readonly CharacterImage[]): [string | null, CharacterImage[]][] {
  const out = new Map<string | null, CharacterImage[]>();
  for (const i of images) {
    const k = i.key === null ? null : i.arc;
    out.set(k, [...(out.get(k) ?? []), i]);
  }
  return [...out.entries()];
}

function Pose({ ctx }: FormatSectionProps) {
  const styles = useStyles();
  const hit = target(ctx);
  const [who, setWho] = useState<string | null>(null);
  if (!hit?.t) return null;
  const { o, t } = hit;
  const c: Character = t.characters.find((x) => x.id === who) ?? (t.characters[0] as Character);
  const images = characterImages(c);
  const current = t.current(c);
  const now = images.find((i) => current.includes(i.key)) ?? null;
  const quick = quickImageKeys(c, current);
  const pick = (key: string | null): void => {
    const st = ctx.env.store.getState();
    // a expressão é DADO da fala (só nesta fala); a pose do sprite vai pelo alcance do seletor
    if (t.mode === 'portrait') void st.dispatch(setLineExpression, { slides: [ctx.slideId], expression: key });
    else if (o) void st.dispatch(setPose, { slide: ctx.slideId, object: o.id, character: c.id, key });
  };
  const onMenu: MenuProps['onCheckedValueChange'] = (_e, d) => {
    const v = d.checkedItems[0];
    if (v !== undefined) pick(v === '' ? null : v);
  };
  const link = o ? objectLink(ctx.doc, ctx.slideId, o.id) : null;
  const kit = o?.tags?.includes('speaker-icon') === true;
  const scoped =
    t.mode === 'sprite' &&
    !kit &&
    usesF5(ctx.doc) &&
    (link?.origin === 'inherited' || (link?.origin === 'own' && link.dependents > 0));
  return (
    <div className={styles.box} data-testid="format-pose" data-pose-mode={t.mode}>
      {t.characters.length > 1 ? (
        <div className={styles.who} role="group" aria-label="De quem é a imagem">
          {t.characters.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={x.id === c.id}
              className={styles.coarse}
              onClick={() => setWho(x.id)}
            >
              {x.name}
            </button>
          ))}
        </div>
      ) : null}
      <div className={styles.row}>
        <span>{t.mode === 'portrait' ? `Expressão de ${c.name} nesta fala` : `Imagem de ${c.name}`}</span>
        <Menu checkedValues={{ pose: [now?.key ?? (now ? '' : '\u0000')] }} onCheckedValueChange={onMenu}>
          <MenuTrigger disableButtonEnhancement>
            <MenuButton size="small" className={styles.coarse} data-testid="pose-menu">
              {`${t.mode === 'portrait' ? 'Expressão' : 'Pose'}: ${now ? imageLabel(now) : 'outra'}`}
            </MenuButton>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              {byArc(images).map(([a, list]) => (
                <MenuGroup key={a ?? ''}>
                  <MenuGroupHeader>{a === null ? 'Sem arco' : a}</MenuGroupHeader>
                  {list.map((i) => {
                    const src = imageSrc(ctx.env, i.asset, 20);
                    return (
                      <MenuItemRadio
                        key={i.key ?? ''}
                        name="pose"
                        value={i.key ?? ''}
                        className={styles.coarse}
                        data-pose-item={i.key ?? ''}
                        {...(src ? { icon: <img className={styles.thumb} src={src} alt="" /> } : {})}
                      >
                        {imageLabel(i)}
                      </MenuItemRadio>
                    );
                  })}
                </MenuGroup>
              ))}
            </MenuList>
          </MenuPopover>
        </Menu>
      </div>
      <ExpressionStrip
        character={c}
        keys={quick}
        current={current}
        onPick={pick}
        label={t.mode === 'portrait' ? `Expressões de ${c.name}` : `Poses de ${c.name}`}
      />
      {scoped ? (
        <div className={styles.row}>
          <ScopeMenu store={ctx.env.store} look="small" always />
        </div>
      ) : (
        <span className={styles.muted}>
          {t.mode === 'portrait'
            ? 'O retrato da fala vem do falante: a expressão vale só nesta fala.'
            : kit
              ? 'Ícone da fala: a troca vale só nesta fala.'
              : 'As imagens são as de Jogo › Personagens.'}
        </span>
      )}
    </div>
  );
}

export const FORMAT_SECTIONS: readonly FormatSectionDef[] = [
  {
    id: 'character.pose',
    order: 0,
    title: 'Pose',
    tabs: ['picture', 'fill'],
    placement: 'start',
    when: (ctx) => target(ctx)?.t?.mode === 'sprite',
    component: Pose,
  },
  {
    id: 'character.expression',
    order: 0,
    title: 'Expressão da fala',
    tabs: ['picture', 'fill'],
    placement: 'start',
    when: (ctx) => target(ctx)?.t?.mode === 'portrait',
    component: Pose,
  },
];
