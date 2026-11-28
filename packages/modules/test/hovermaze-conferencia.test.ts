/**
 * CONFERÊNCIA da G5 (`docs/PLANO_F2.md` §G5) contra os slides REAIS e o VBA ORIGINAL — pulado sem `local/`;
 * dono: G5. O que a G5 conferiu e NÃO virou módulo (dungeon da casa assombrada do ep1, teclado e dica do ep1
 * 547, o PC do ep3, os links mortos da pendência 4 da F2a) fica preso aqui como regressão: cada regra do VBA
 * (`local/extract/<ep>/vba.txt`, lido em tempo de teste) → as ações importadas. Códigos, senhas e textos do
 * jogo são lidos do VBA/dos dados na hora e NUNCA escritos aqui (CLAUDE.md #2/#3). A jogabilidade de verdade
 * (toques no Edge) está na seção G5 do CONTRACT. Os nomes abaixo são os nomes estruturais do PowerPoint (os
 * mesmos do perfil e do VBA), não conteúdo.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Action, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { forEachObject } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { hasNavigation } from '../src/hovermaze/index.ts';
import { LOCAL_PROJECTS, REPO_ROOT, hasLocalProject, readLocalProject } from './support/real.ts';

const TIMEOUT_MS = 120_000;
const HAS = hasLocalProject('subteste') && existsSync(join(REPO_ROOT, 'local', 'extract', 'sub_ep1', 'vba.txt'));

// ---------------------------------------------------------------------------------------------
// leitura (uma vez por arquivo: as seções do SUB têm ~44 MB)
// ---------------------------------------------------------------------------------------------
let cache: { project: Project; byChapter: Map<string, Slide[]> } | null = null;
function sub(): { project: Project; byChapter: Map<string, Slide[]> } {
  if (cache) return cache;
  const project = readLocalProject('subteste');
  const byChapter = new Map<string, Slide[]>();
  for (const c of project.chapters) {
    const byId = new Map<string, Slide>();
    for (const s of c.sections) {
      const sec = JSON.parse(readFileSync(join(LOCAL_PROJECTS, 'subteste', s.file), 'utf8')) as SectionFile;
      for (const sl of sec.slides) byId.set(sl.id, sl);
    }
    byChapter.set(
      c.id,
      c.sections.flatMap((s) => s.slides.map((id) => byId.get(id) as Slide)),
    );
  }
  return (cache = { project, byChapter });
}
/** Slide pela POSIÇÃO 1-based contando ocultos (a numeração do VBA). */
function at(chapter: string, pos: number): Slide {
  const s = sub().byChapter.get(chapter)?.[pos - 1];
  if (!s) throw new Error(`${chapter} ${pos} não existe`);
  return s;
}
function posOf(chapter: string, id: string): number {
  return (
    (sub()
      .byChapter.get(chapter)
      ?.findIndex((s) => s.id === id) ?? -2) + 1
  );
}
function objects(slide: Slide): SceneObject[] {
  const out: SceneObject[] = [];
  forEachObject(slide.objects, (o) => {
    out.push(o);
  });
  return out;
}
function named(slide: Slide, name: string): SceneObject {
  const o = objects(slide).find((x) => x.name === name);
  if (!o) throw new Error(`${slide.id}: sem "${name}"`);
  return o;
}
function textOf(o: SceneObject): string {
  return o.kind === 'shape' && o.text
    ? o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
    : '';
}
function vba(key: string): string {
  return readFileSync(join(REPO_ROOT, 'local', 'extract', key, 'vba.txt'), 'utf8');
}
/** Corpo de um `Sub`/`Function` do VBA. */
function proc(src: string, name: string): string {
  const m = new RegExp(`(?:Sub|Function) ${name}\\b[\\s\\S]*?End (?:Sub|Function)`).exec(src);
  if (!m) throw new Error(`VBA sem ${name}`);
  return m[0];
}
const lit = (s: string): string => JSON.stringify(s);
const gotoPos = (chapter: string, a: Action | undefined): number =>
  a?.do === 'goto' ? posOf(chapter, a.slide) : a?.do === 'next' ? -1 : -2;
/** Slide de destino de uma lista que termina em `goto`/`next` (posição VBA). */
function destPos(chapter: string, from: Slide, list: readonly Action[] | undefined): number {
  const last = list?.at(-1);
  if (last?.do === 'next') return posOf(chapter, from.id) + 1;
  return gotoPos(chapter, last);
}
/** px de tela a 800×360 (o palco de 960×540 pt vira 640×360 px). */
const px = (pt: number): number => (pt * 360) / 540;

describe('conferência G5 — slides REAIS × VBA', () => {
  it.skipIf(!HAS)(
    'ep1 547, teclado (DungeonCore.DigitarNumero/LimparLetras): limite, código e destino do VBA; 12 teclas ≥ 44 px',
    () => {
      const body = proc(vba('sub_ep1'), 'DigitarNumero');
      const limit = Number(/Len\(Ad\.Shapes\("Texto"\)\.TextEffect\.Text\) < (\d+)/.exec(body)?.[1]);
      const m = /= "([^"]+)" Then GoToSlide (\d+)/.exec(body);
      const code = m?.[1] ?? '';
      const target = Number(m?.[2]);
      expect(limit).toBe(13);
      expect(code.length).toBe(limit);
      const slide = at('ep1', 547);
      const field = named(slide, 'Texto').id;
      const keys = new Map<string, SceneObject>();
      for (const o of objects(slide)) {
        const [append, check] = o.on?.click ?? [];
        if (append?.do !== 'if' || append.cond !== `len(textOf(${lit(field)})) < ${limit}`) continue;
        const set = append.then[0];
        expect(set?.do).toBe('setText');
        const ch = set?.do === 'setText' ? set.text.replace(`{textOf(${lit(field)})}`, '') : '';
        expect(ch.length, o.name).toBe(1);
        // a tecla mostra o caractere que digita (como o `oShp.TextEffect.Text` do VBA)
        expect(textOf(o).trim()).toBe(ch);
        expect(check?.do === 'if' && check.cond).toBe(`textOf(${lit(field)}) == ${lit(code)}`);
        expect(check?.do === 'if' ? gotoPos('ep1', check.then[0]) : 0).toBe(target);
        expect(Math.min(px(o.w), px(o.h)), `${o.name}: alvo de toque`).toBeGreaterThanOrEqual(44);
        keys.set(ch, o);
      }
      expect([...keys.keys()].sort().join('')).toBe('123456789ABC');
      // todo caractere do código existe numa tecla (dá para digitar)
      for (const ch of code) expect(keys.has(ch)).toBe(true);
      expect(proc(vba('sub_ep1'), 'LimparLetras')).toContain('= ""');
      expect(named(slide, 'Limpar').on?.click).toEqual([{ do: 'setText', target: field, text: '' }]);
    },
    TIMEOUT_MS,
  );

  it.skipIf(!HAS)(
    'ep1 547, dica que alterna (DungeonCore.Alternar): cod1 ↔ cod2; a COR do interruptor alterna (patch) ou o buraco está anotado',
    () => {
      const body = proc(vba('sub_ep1'), 'Alternar');
      expect(body).toContain('RGB(11, 63, 175)');
      expect(body).toContain('RGB(255, 255, 255)');
      const slide = at('ep1', 547);
      const alt = named(slide, 'Alterno');
      const cod1 = named(slide, 'cod1');
      const cod2 = named(slide, 'cod2');
      expect(alt.kind === 'shape' && alt.fill).toEqual({ type: 'solid', color: '#0B3FAF' }); // RGB(11, 63, 175)
      expect(cod1.hidden ?? false).toBe(false);
      expect(cod2.hidden).toBe(true);
      const sw = alt.on?.click?.[0];
      if (sw?.do !== 'if') throw new Error('Alterno sem if');
      expect(sw.cond).toBe(`visible(${lit(cod1.id)})`);
      const targetsOf = (list: readonly Action[], op: 'show' | 'hide'): string[] =>
        list.flatMap((a) => (a.do === op ? a.targets.map((t) => (typeof t === 'string' ? t : JSON.stringify(t))) : []));
      expect(targetsOf(sw.then, 'hide')).toContain(cod1.id);
      expect(targetsOf(sw.then, 'show')).toContain(cod2.id);
      expect(targetsOf(sw.else ?? [], 'show')).toContain(cod1.id);
      expect(targetsOf(sw.else ?? [], 'hide')).toContain(cod2.id);
      // a cor: gêmeo BRANCO por cima, sem toque, mostrado com o cod2 (patch proposto à G7) — ou o buraco anotado
      const twin = objects(slide).find(
        (o) =>
          o.id !== alt.id &&
          o.kind === 'shape' &&
          o.fill.type === 'solid' &&
          o.fill.color === '#FFFFFF' &&
          targetsOf(sw.then, 'show').includes(o.id),
      );
      if (twin) {
        expect(twin.hidden).toBe(true);
        expect(twin.hit).toBe('none');
        expect([twin.x, twin.y, twin.w, twin.h]).toEqual([alt.x, alt.y, alt.w, alt.h]);
        expect(targetsOf(sw.else ?? [], 'hide')).toContain(twin.id);
        expect(slide.objects.indexOf(twin)).toBeGreaterThan(slide.objects.indexOf(alt));
      } else expect(sw.note ?? '').toMatch(/cor/);
    },
    TIMEOUT_MS,
  );

  it.skipIf(!HAS)(
    'ep1 casa assombrada (EntrarDungeon/Assassinar/VerificarCasaAssombrada/CompletarDungeon): entrada, 3 inimigos, recompensa',
    () => {
      const src = vba('sub_ep1');
      // VerificarCasaAssombrada: os inimigos (slide, shape) e o destino
      const check = proc(src, 'VerificarCasaAssombrada');
      const pairs = [...check.matchAll(/CSS\((\d+), "([^"]+)"\)\.Visible = False/g)].map((x) => ({
        pos: Number(x[1]),
        shape: x[2] as string,
      }));
      const done = Number(/GoToSlide (\d+)/.exec(check)?.[1]);
      expect(pairs.length).toBe(4);
      const identities = new Set(pairs.map((p) => `ep1:${p.shape}`));
      expect(identities.size).toBe(3);
      for (const p of pairs) {
        const o = objects(at('ep1', p.pos)).find((x) => x.name === p.shape);
        expect(o?.identity, `${p.pos} "${p.shape}"`).toBe(`ep1:${p.shape}`);
      }
      // os overlays de vitória (Assassinar: "<shape>.<destino>.<slides…>") e as voltas com a verificação
      const battles: { slide: Slide; overlay: SceneObject; back: number }[] = [];
      for (const s of sub().byChapter.get('ep1') ?? [])
        for (const o of objects(s)) {
          const m = /^([^.]+)\.(\d+)((?:\.\d+)+)$/.exec(o.name);
          if (!m || !identities.has(`ep1:${m[1]}`) || o.origin?.macro !== 'Assassinar') continue;
          const back = Number(m[2]);
          // W6 (G8): o clique do pegador saiu (o módulo `battle` controla o overlay `Vitória`); o Assassinar
          // (hide + destino) é a navegação do `onWin` do desafio — vale para o módulo e para o cartão
          const list = o.on?.click ?? s.challenge?.onWin.filter((a) => a.do !== 'setVar');
          expect(list?.[0]).toEqual({ do: 'hide', targets: [{ identity: `ep1:${m[1]}` }] });
          expect(destPos('ep1', s, list)).toBe(back);
          battles.push({ slide: s, overlay: o, back });
        }
      expect(battles.length).toBe(3);
      for (const b of battles) {
        expect(b.slide.challenge?.module, b.slide.id).toBe('battle');
        // a volta (246/261/268) verifica os 3 inimigos ao entrar → 269
        const back = at('ep1', b.back);
        const enter = back.onEnter?.[0];
        if (enter?.do !== 'if') throw new Error(`${back.id}: sem a verificação`);
        for (const id of identities) expect(enter.cond).toContain(`!visible(${lit(id)})`);
        expect(gotoPos('ep1', enter.then[0])).toBe(done);
        // vencer pelo desafio chega no MESMO slide que o overlay (`next` do onWin)
        expect(destPos('ep1', b.slide, b.slide.challenge?.onWin)).toBe(b.back);
      }
      // entrada (EntrarDungeon "187.CasaAbandonada") e recompensa (CompletarDungeon "185.200.CasaAbandonada")
      // o aviso de "já completou" é LIDO do VBA (`Avisar "…"`), nunca escrito aqui (texto do jogo — CLAUDE.md #3)
      const warn = /Avisar "([^"]+)"/.exec(proc(src, 'EntrarDungeon'))?.[1];
      expect(warn?.length).toBeGreaterThan(0);
      const door = objects(at('ep1', 186)).find((o) => o.origin?.macro === 'EntrarDungeon');
      const enterIf = door?.on?.click?.[0];
      if (enterIf?.do !== 'if') throw new Error('porta sem if');
      expect(enterIf.cond).toBe('!CasaAbandonada');
      expect(gotoPos('ep1', enterIf.then[0])).toBe(187);
      expect(enterIf.else?.[0]).toMatchObject({ do: 'message', text: warn });
      const prize = objects(at('ep1', 283)).find((o) => o.origin?.macro === 'CompletarDungeon');
      const [, back, money, flag] = /^(\d+)\.(\d+)\.(\w+)$/.exec(prize?.name ?? '') ?? [];
      expect(back).toBe('185');
      expect(prize?.on?.click).toEqual([
        { do: 'setVar', name: 'Dinheiro', op: 'add', value: money },
        { do: 'setVar', name: flag, op: 'set', value: 'true' },
        { do: 'goto', slide: at('ep1', 185).id },
      ]);
      const vars = sub().project.variables;
      expect(vars.find((v) => v.name === flag)).toMatchObject({ type: 'boolean', initial: false, scope: 'series' });
      expect(vars.find((v) => v.name === 'Dinheiro')?.scope).toBe('series');
    },
    TIMEOUT_MS,
  );

  it.skipIf(!HAS)(
    'ep1 casa assombrada: VENCER a batalha (cartão ou módulo) esconde o inimigo — pedido G1/G5 à G8 (feito na W6)',
    () => {
      const pending: string[] = [];
      let n = 0;
      for (const s of sub().byChapter.get('ep1') ?? []) {
        if (!s.challenge) continue;
        // o esconder vem do NOME do Assassinar ("<shape>.<destino>.<slides…>"): o clique do pegador saiu (W6)
        const hides = objects(s).flatMap((o) => {
          const shape = o.origin?.macro === 'Assassinar' ? /^([^.]+)\./.exec(o.name)?.[1] : undefined;
          return shape ? [{ do: 'hide', targets: [{ identity: `ep1:${shape}` }] }] : [];
        });
        for (const h of hides) {
          n++;
          if (!JSON.stringify(s.challenge.onWin).includes(JSON.stringify(h)))
            pending.push(`${posOf('ep1', s.id)} ${s.id}: ${JSON.stringify(h)}`);
        }
      }
      expect(n).toBe(4);
      expect(pending).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it.skipIf(!HAS || !existsSync(join(REPO_ROOT, 'local', 'extract', 'sub_ep3', 'vba.txt')))(
    'ep3 PC (PcCore): menu iniciar, Jasmin, chave mestra, pesquisa, os 3 teclados embaralhados',
    () => {
      const src = vba('sub_ep3');
      // AbrirFecharIniciar: o botão GW alterna o grupo Virus (por identidade)
      for (const pos of [125, 126]) {
        const gw = named(at('ep3', pos), 'GW').on?.click?.[0];
        expect(gw).toEqual({
          do: 'if',
          cond: 'visible("ep3:Virus")',
          then: [{ do: 'hide', targets: [{ identity: 'ep3:Virus' }] }],
          else: [{ do: 'show', targets: [{ identity: 'ep3:Virus' }] }],
        });
      }
      // JasminIa: a mensagem do VBA
      const jasmin = /MsgBox "([^"]+)"/.exec(proc(src, 'JasminIa'))?.[1];
      const msg = objects(at('ep3', 126)).find((o) => o.origin?.macro === 'JasminIa')?.on?.click?.[0];
      expect(msg).toEqual({ do: 'message', style: 'modal', text: jasmin });
      // InserirChaveMestra: campo → variável; botão compara com a chave do VBA → 175
      const key = /TextBox2\.Text = "([^"]+)" Then GoToSlide (\d+)/.exec(proc(src, 'InserirChaveMestra'));
      const s129 = at('ep3', 129);
      const box2 = objects(s129).find((o) => o.kind === 'control');
      expect(box2?.kind === 'control' && box2.control).toEqual({ type: 'textInput', variable: 'ep3_TextBox2' });
      const ok = objects(s129).find((o) => o.origin?.macro === 'InserirChaveMestra')?.on?.click?.[0];
      if (ok?.do !== 'if') throw new Error('chave sem if');
      expect(ok.cond).toBe(`ep3_TextBox2 == ${lit(key?.[1] ?? '?')}`);
      expect(gotoPos('ep3', ok.then[0])).toBe(Number(key?.[2]));
      // Pesquisar: certa → seguinte; errada → a mensagem do VBA
      const pb = proc(src, 'Pesquisar');
      const word = /TextBox1\.Text = "([^"]+)"/.exec(pb)?.[1] ?? '?';
      const s153 = at('ep3', 153);
      const go = objects(s153).find((o) => o.origin?.macro === 'Pesquisar')?.on?.click?.[0];
      if (go?.do !== 'if') throw new Error('pesquisa sem if');
      expect(go.cond).toContain(lit(word));
      expect(go.cond).toContain('ep3_TextBox1');
      expect(go.then).toEqual([{ do: 'next' }]);
      expect(go.else).toEqual([{ do: 'message', style: 'modal', text: /MsgBox "([^"]+)"/.exec(pb)?.[1] }]);
      // InserirCrip/Apagar/Verificar: cada tecla digita o que MOSTRA (embaralhadas); o código dá para digitar
      for (const pos of [148, 156, 172]) {
        const s = at('ep3', pos);
        const load = named(s, 'Load');
        const confere = named(s, 'Confere');
        const typed = new Set<string>();
        for (const o of objects(s)) {
          const a = o.on?.click?.[0];
          if (o.origin?.macro === 'InserirCrip') {
            expect(a).toEqual({ do: 'setText', target: load.id, text: `{textOf(${lit(load.id)})}${textOf(o).trim()}` });
            typed.add(textOf(o).trim());
            expect(Math.min(px(o.w), px(o.h)), `${pos} ${o.name}`).toBeGreaterThanOrEqual(30);
          } else if (o.origin?.macro === 'Apagar') expect(a).toEqual({ do: 'setText', target: load.id, text: '' });
          else if (o.origin?.macro === 'Verificar')
            expect(a).toEqual({
              do: 'if',
              cond: `textOf(${lit(load.id)}) == textOf(${lit(confere.id)})`,
              then: [{ do: 'next' }],
            });
        }
        expect(typed.size, `${pos}: teclas`).toBe(10);
        const target = textOf(confere).trim();
        expect(target.length).toBeGreaterThan(0);
        for (const ch of target) expect(typed.has(ch), `${pos}: "${ch}" sem tecla`).toBe(true);
      }
    },
    TIMEOUT_MS,
  );

  it.skipIf(!HAS)(
    'pendência F2a 4: as macros descartadas eram links MORTOS no original e nenhum slide fica sem saída',
    () => {
      const sources = ['sub_ep1', 'sub_ep2', 'sub_ep3'].map(vba).join('\n');
      // não existem no VBA (o PowerPoint dava erro de macro): Slide2.PassarCarta (hover) e VaiPro105 (clique)
      expect(sources).not.toMatch(/Sub PassarCarta\b/);
      expect(sources).not.toMatch(/Sub VaiPro105\b/);
      // PassarSld/PassarSldPC: `GoToSlide CLng(oShp.Name)` — nome que não é número (nem Next/Previous/5) dá erro
      expect(proc(vba('sub_ep1'), 'PassarSld')).toContain('GoToSlide CLng(oShp.Name), True');
      expect(proc(vba('sub_ep3'), 'PassarSldPC')).toContain('PassarSld oShp');
      const counts: Record<string, number> = {};
      const stranded: string[] = [];
      for (const [chapter, slides] of sub().byChapter) {
        for (const s of slides) {
          // W6 (G8): os overlays de vitória/morte que o MÓDULO controla perderam o clique de propósito
          // (`action.dropped` — `params.moduleControlled` do perfil), não são links mortos do original
          const controlled = new Set<string>();
          if (['battle', 'heli', 'bird'].includes(s.challenge?.module ?? s.module?.module ?? ''))
            forEachObject(s.objects, (o, anc) => {
              if ([...anc, o].some((x) => /^(Vitória|[45])$/.test(x.name))) controlled.add(o.id);
            });
          const dead: SceneObject[] = [];
          let exits = 0;
          if (s.advance.afterMs !== undefined || s.advance.tapAnywhere) exits++;
          if (s.challenge || s.module || hasNavigation(s.onEnter)) exits++;
          for (const o of objects(s)) {
            const m = o.origin?.macro;
            const hm = o.origin?.hoverMacro;
            const deadClick =
              !!m && /^(PassarSld|PassarSldPC|VaiPro105)$/.test(m) && !o.on?.click && !controlled.has(o.id);
            const deadHover = !!hm && /PassarCarta$/.test(hm) && !o.on?.hover;
            if (deadClick || deadHover) {
              dead.push(o);
              const k = `${chapter}:${deadHover ? hm : m}`;
              counts[k] = (counts[k] ?? 0) + 1;
              if (deadClick && m !== 'VaiPro105')
                expect(o.name, `${s.id} ${o.name}`).not.toMatch(/^(\d+|Next|Previous)$/);
            } else if (hasNavigation(o.on?.click) || hasNavigation(o.on?.hover)) exits++;
            if (o.kind === 'shape' && o.text)
              for (const p of o.text.paragraphs)
                for (const r of p.runs) if (hasNavigation(r.link?.click) || hasNavigation(r.link?.hover)) exits++;
          }
          if (dead.length && exits === 0) stranded.push(`${chapter} ${posOf(chapter, s.id)} ${s.id}`);
        }
      }
      expect(stranded).toEqual([]);
      // os números da F2a (PLANO_F0 §3.2): 72 PassarCarta (56 ep1 + 16 ep2), PassarSld do ep2 e PassarSldPC do ep3
      expect((counts['ep1:Slide2.PassarCarta'] ?? 0) + (counts['ep2:Slide2.PassarCarta'] ?? 0)).toBe(72);
      expect(counts['ep2:PassarSld']).toBeGreaterThanOrEqual(53);
      expect(counts['ep3:PassarSldPC']).toBeGreaterThanOrEqual(6);
    },
    TIMEOUT_MS,
  );
});
