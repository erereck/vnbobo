/**
 * Depois da F8 (PE53, trilha OFFLINE) — o repro SINTÉTICO do "Baixar capítulo" com um lançador PESADO e da pose citada
 * só pela fala (o S0 do plantão f8l, reescrito). Nada de jogo de verdade: capítulos `cap1`/`cap2`, lançadores `menu`
 * (leve; abre os capítulos) e `bonus` (3 seções × 20 slides × 200 KB = 12 MB: galeria, cenas, créditos), personagem
 * `ana` (o layout `fala` SEM vaga de retrato: a pose `brava` só é CITADA pela fala de um slide do `cap2`).
 *
 * - `bonus/galeria` tem uma cena que REVÊ o `cap1` (`startChapter replay`): não é retorno;
 * - `menu/m` (2 slides, contém o `project.start`), `menu/ep` (1 slide cujo toque faz `startChapter cap1` — o retorno do
 *   `cap1`), `menu/sobre` (1 slide sem ação para capítulo nenhum: nunca entra no retorno);
 * - `cap1.a7` mostra a pose no palco; `cap1.a5` tem fala da `ana` sem expressão (o retrato = o `icon`);
 * - `cap1.a8` e `cap2.a4` mostram a imagem `shared`, e `cap2.a3` cita a pose pela fala: com a conta única
 *   (`playAssetIds`) o grupo `set:cap1,cap2` tem 2 arquivos (a pose e `shared`) → um pacote com as duas seções.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project } from '@vnbobo/format';
import { aid, makeSynthSite, type SynthSite, type SynthSlide } from './pe49-site.ts';

export const POSE = aid(0x9001);
export const ICON = aid(0x9000);
export const SHARED = aid(0x9002);

export function makePe53Site(): SynthSite {
  const images: Record<string, number> = { [ICON]: 30_000, [POSE]: 30_000, [SHARED]: 30_000 };
  const img = (n: number, bytes: number): string => {
    const a = aid(n);
    images[a] = bytes;
    return a;
  };
  const menu: { id: string; slides: SynthSlide[] }[] = [
    { id: 'm', slides: [0, 1].map((i) => ({ id: `menu.m${i}`, images: [img(0x100 + i, 30_000)] })) },
    {
      id: 'ep',
      slides: [
        {
          id: 'menu.ep0',
          images: [img(0x110, 30_000)],
          extra: { advance: { onClick: true, tapActions: [{ do: 'startChapter', chapter: 'cap1', mode: 'start' }] } },
        },
      ],
    },
    { id: 'sobre', slides: [{ id: 'menu.sobre0', images: [img(0x120, 30_000)] }] },
  ];
  const bonus = ['galeria', 'cenas', 'creditos'].map((sec, k) => ({
    id: sec,
    slides: [...Array(20).keys()].map((s): SynthSlide => ({
      id: `bonus.${sec}${s}`,
      images: [img(0x2000 + k * 100 + s, 200_000)],
      // a cena da galeria REVÊ o cap1 (`replay`): não faz da galeria um "retorno" do cap1
      ...(k === 0 && s === 0
        ? {
            extra: {
              advance: { onClick: true, tapActions: [{ do: 'startChapter', chapter: 'cap1', mode: 'replay' }] },
            },
          }
        : {}),
    })),
  }));
  const cap = (id: string, base: number) => ({
    id,
    sections: [
      {
        id: 'a',
        slides: [...Array(10).keys()].map((s): SynthSlide => {
          const own = [img(base + s, 40_000)];
          if (id === 'cap1' && s === 7) own.push(POSE);
          if ((id === 'cap1' && s === 8) || (id === 'cap2' && s === 4)) own.push(SHARED);
          return {
            id: `${id}.a${s}`,
            images: own,
            ...(id === 'cap1' && s === 5 ? { line: { speaker: 'ana' } } : {}),
            ...(id === 'cap2' && s === 3 ? { line: { speaker: 'ana', expression: 'brava' } } : {}),
          };
        }),
      },
    ],
  });
  const site = makeSynthSite({
    images,
    chapters: [
      { id: 'menu', kind: 'launcher', sections: menu },
      cap('cap1', 0x1000),
      cap('cap2', 0x1100),
      { id: 'bonus', kind: 'launcher', sections: bonus },
    ],
    characters: [{ id: 'ana', name: 'Ana', color: '#D2486C', icon: ICON, sprites: { brava: POSE }, side: 'left' }],
  });
  // o layout `fala` SEM as vagas de retrato (a pose não aparece no palco do cap2; só a fala a cita)
  const file = join(site.dir, 'game', 'project.json');
  const pj = JSON.parse(readFileSync(file, 'utf8')) as Project & { layouts: { slots: { role?: string }[] }[] };
  for (const l of pj.layouts) l.slots = l.slots.filter((s) => s.role !== 'portrait');
  writeFileSync(file, JSON.stringify(pj));
  return { ...site, project: pj };
}
