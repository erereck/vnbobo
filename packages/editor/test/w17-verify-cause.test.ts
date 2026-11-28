// @vitest-environment node
/**
 * W17 (erick-08; pedido 1 do grupo pipeline, `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W17 — conserto do grupo
 * pipeline") — o PAINEL do Verificar Jogo com a CAUSA do verificador (`VerifyIssue.cause`): os slides inalcançáveis
 * com a mesma causa viram UM achado, no slide da causa (o lugar da correção), com a sequência em `alsoIn` e a frase do
 * que fazer. Projeto SINTÉTICO no formato do achado (o caso do verificador, `verify/test/w17-unreachable-cause.test.ts`).
 */
import { verifyProject } from '@vnbobo/verify';
import { describe, expect, it } from 'vitest';
// W18 (correção final do grupo editor): os módulos do caso da Tela de derrota entram AQUI, na carga do arquivo (como
// em `w17-newline-choice.test.ts`), e não por `await import` dentro do caso: o `component.overlay.tsx` leva ~35 s para
// carregar no Node e, com a máquina disputada, passava dos 60 s do `testTimeout` — o portão do editor ficava vermelho
// sem nada errado (a carga do arquivo não tem esse limite)
import { componentApplyArgs } from '../src/components/form/component.overlay.tsx';
import { componentDef } from '../src/components/registry.ts';
import { runCommand } from '../src/doc/command.ts';
import { applyComponent } from '../src/doc/commands/components.ts';
import { stageOf } from '../src/doc/commands/insert.ts';
import { createDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { alsoInNote, findingsFrom, groupFindings } from '../src/verify/findings.ts';
import { build, button, go, slide } from '../../verify/test/build.ts';
import { syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const talk = (id: string, tapActions?: unknown[]) =>
  slide(id, { advance: { onClick: false, tapAnywhere: true, ...(tapActions ? { tapActions } : {}) } } as never);

const resultOf = (b: ReturnType<typeof build>, slides: number) => {
  const r = verifyProject(b.project, b.sections, { now: () => new Date(0) });
  return {
    issues: r.issues,
    integrity: [],
    chapters: [],
    slides,
    missing: 0,
    ms: { build: 0, verify: 0, integrity: 0 },
  };
};
const names = (id: string) => `Slide ${id.split('.s')[1]}`;
const unreachable = (res: ReturnType<typeof resultOf>) =>
  findingsFrom(res as never, () => true, names).filter((f) => f.code === 'flow.unreachable');

describe('W17 erick-08 — o Verificar aponta o slide da causa', () => {
  it('um achado por causa, no slide da causa, com a sequência em alsoIn e a frase do que fazer', () => {
    const news = Array.from({ length: 12 }, (_, k) => talk(`a.s${k + 10}`));
    const b = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', { objects: [button('a.s1/2', [go('a.s3')])] }),
          talk('a.s2'),
          talk('a.s3'),
          talk('a.s4', [{ do: 'completeChapter' }, { do: 'endShow' }] as never),
          ...news,
        ],
      },
    ]);
    const f = unreachable(resultOf(b, 16));
    expect(f.map((x) => x.slide)).toEqual(['a.s1', 'a.s4']);
    const [jump, end] = f;
    expect(jump?.alsoIn).toEqual(['a.s2']);
    expect(jump?.message).toMatch(
      /^Este slide sempre vai para Slide 3 e nunca segue para o slide seguinte \(Slide 2\)/,
    );
    expect(end?.alsoIn).toHaveLength(12);
    expect(end?.message).toMatch(/^Aqui o jogo termina \("Finalizar apresentação" ao tocar na fala\)/);
    expect(end?.message).toContain('nunca segue para os 12 slides seguintes (Slide 10, Slide 11, Slide 12 e mais 9)');
    expect(alsoInNote(end?.alsoIn)).toContain('mais 12 slides');
    expect(new Set(f.map((x) => x.level))).toEqual(new Set(['warning']));
    expect(groupFindings(f).map((g) => g.title)).toEqual(['Slides que o jogador nunca alcança']);
  });

  it('"Tentar de novo" como única saída não vira "o jogo termina"', () => {
    const b = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', { objects: [button('a.s1/2', [{ do: 'retry' }] as never)] }),
          talk('a.s2', [{ do: 'endShow' }] as never),
        ],
      },
    ]);
    const f = unreachable(resultOf(b, 2));
    expect(f).toHaveLength(1);
    expect(f[0]?.slide).toBe('a.s1');
    expect(f[0]?.message).toMatch(/^Este slide só vai para um lugar que o jogo decide na hora \("Tentar de novo"/);
  });

  it('oculto sem caminho continua como antes (sem causa)', () => {
    const b = build([
      { id: 'a', slides: [talk('a.s1', [{ do: 'endShow' }] as never), slide('a.s2', { hidden: true })] },
    ]);
    const f = unreachable(resultOf(b, 2));
    expect(f[0]?.message).toBe('Slide oculto que nenhum botão ou ação abre (rascunho?).');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pedido do grupo player (AMIGO-01): o "Tentar de novo" da Tela de derrota não volta para o slide que DECIDE a derrota
// ---------------------------------------------------------------------------------------------------------------

describe('W17 (pedido do grupo player) — checkpoint da Tela de derrota', () => {
  it('o começo da cena decide a derrota no "Ao entrar": o checkpoint vai ao slide jogável de antes, e a barra diz', () => {
    const { project, sections } = syntheticProject();
    const hub = sections.flatMap((s) => s.slides).find((s) => s.id === 'a.s5')!;
    hub.onEnter = [{ do: 'if', cond: 'true', then: [{ do: 'gameOver' }] }] as never;
    const doc = createDoc(project, sections);
    const d = componentDef('gameover')!;
    const ctx = { doc, slide: 'a.s7', stage: stageOf(doc), selected: [], root: null };
    const value = d.create(ctx as never);
    const args = componentApplyArgs(d, ctx as never, null, value, value);
    const r = runCommand(doc, applyComponent, args as never, {
      selection: EMPTY_SELECTION,
      newUlid: seqUlid(),
      now: 0,
    });
    const withCheckpoint = Object.values(r.doc.slides).filter((s) => s.onEnter?.some((a) => a.do === 'checkpoint'));
    expect(withCheckpoint.map((s) => s.id)).toEqual(['a.s4']);
    expect(r.messages.join(' ')).toMatch(/decide a derrota no "Ao entrar": o "Tentar de novo" volta ao slide/);
  });
});
