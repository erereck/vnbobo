/**
 * Comandos de interface de PERSONAGENS (dono: V04 — docs/PLANO_F5.md V04; arquivo NOVO, dono pelo nome): **Criar
 * personagem a partir desta fala** (nome da etiqueta, cor do contorno, retrato — imagens do projeto), **Falante…**
 * (o falante das falas selecionadas numa entrada, ou narração), **Expressão da fala…** (a expressão das falas
 * selecionadas numa entrada — também com a vaga de retrato fora do palco) e **Trocar pose…** (abre o Formatar na
 * Pose ▾ do sprite). Sem lugar na faixa (pedido ao arquiteto do editor): menus de contexto das miniaturas e do
 * objeto (`src/characters/characters.menu.ts`) e a pesquisa de comandos. Nenhuma tecla nova (Ctrl+1..9 continuam
 * do Falante da fala).
 */
import { EmojiEditRegular } from '@fluentui/react-icons/svg/emoji-edit';
import { PeopleEditRegular } from '@fluentui/react-icons/svg/people-edit';
import { PersonAddRegular } from '@fluentui/react-icons/svg/person-add';
import { PersonSwapRegular } from '@fluentui/react-icons/svg/person-swap';
import type { SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { openAssign, openExpression, selectedSlides, showCharacter } from '../characters/state.ts';
import {
  createCharacterFromLine,
  lineExpressionTarget,
  nameKey,
  poseTargetOf,
  proposeCharacter,
} from '../doc/commands/characters.ts';
import { speechPartsOf } from '../doc/commands/speech.ts';
import { readObject } from '../doc/slide-view.ts';
import { openFormatPane } from '../panes/format/view.ts';
import { st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

/** O que "Criar personagem a partir desta fala" criaria (nome novo, ainda não personagem). */
function proposal(env: EditorEnv) {
  const s = st(env);
  const slide = s.selection.slide;
  if (!s.doc || !slide || !s.doc.slides[slide]) return null;
  const p = proposeCharacter(s.doc, slide, s.selection.objects);
  if (!p.name || !p.fromLabel) return null;
  const key = nameKey(p.name);
  return s.doc.project.characters.some((c) => nameKey(c.name) === key) ? null : { slide, p };
}

/** Os slides selecionados que têm fala (com layout ou da Fala v0). */
function speakingSlides(env: EditorEnv): string[] {
  const s = st(env);
  const doc = s.doc;
  if (!doc || !doc.project.characters.length) return [];
  return selectedSlides(env).filter((id) => {
    const raw = doc.slides[id];
    if (!raw) return false;
    if (raw.line) return true;
    const parts = speechPartsOf(doc, id);
    return parts.dialogue.length > 0 || parts.speaker.length > 0;
  });
}

/** O objeto selecionado (um só) com POSE de sprite a oferecer (o kit da fala dá a Expressão, não a Pose). */
function poseObject(env: EditorEnv) {
  const s = st(env);
  const slide = s.selection.slide;
  if (!s.doc || !slide || s.selection.objects.length !== 1) return null;
  const id = s.selection.objects[0] as string;
  return poseTargetOf(s.doc, slide, id)?.mode === 'sprite' ? { slide, id, o: readObject(s.doc, slide, id) } : null;
}

/**
 * As falas da **Expressão da fala…**: na faixa de miniaturas (foco nos slides), as selecionadas com fala da F5 e
 * falante com imagens — todas do MESMO personagem (as imagens são as dele); no palco, a fala do slide com um
 * objeto do kit dela selecionado (ou nada). `null` = nada a oferecer.
 */
function expressionSlides(env: EditorEnv): SlideId[] | null {
  const s = st(env);
  const doc = s.doc;
  const slide = s.selection.slide;
  if (!doc || !slide || !doc.project.characters.length) return null;
  let ids: SlideId[];
  if (s.view.focus === 'slides') ids = selectedSlides(env).filter((id) => !!doc.slides[id]?.line);
  else {
    const objs = s.selection.objects;
    if (objs.length > 1) return null;
    if (objs.length === 1 && poseTargetOf(doc, slide, objs[0] as string)?.mode !== 'portrait') return null;
    ids = [slide];
  }
  if (!ids.length) return null;
  let who: string | null = null;
  for (const id of ids) {
    const c = lineExpressionTarget(doc, id)?.characters[0];
    if (!c || (who !== null && c.id !== who)) return null;
    who = c.id;
  }
  return ids;
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'character.fromLine',
    label: 'Criar personagem a partir desta fala',
    tip: 'Novo personagem com o nome da etiqueta, a cor do contorno da caixa e o retrato da fala (imagens que já estão no projeto).',
    icon: PersonAddRegular,
    describe: (env) => {
      const hit = proposal(env);
      return hit ? `Criar personagem "${hit.p.name}" a partir desta fala` : 'Criar personagem a partir desta fala';
    },
    enabled: (env) => proposal(env) !== null,
    run: (env) => {
      const hit = proposal(env);
      if (!hit) return;
      const s = st(env);
      s.flushPending();
      const before = new Set(s.doc?.project.characters.map((c) => c.id));
      if (!s.dispatch(createCharacterFromLine, { slide: hit.slide, objects: [...s.selection.objects] })) return;
      const made = st(env).doc?.project.characters.find((c) => !before.has(c.id));
      if (made) showCharacter(env.store, made.id);
    },
  },
  {
    id: 'character.assign',
    label: 'Falante…',
    tip: 'Escolhe quem fala nas falas selecionadas (ou narração), numa só alteração: nome, cor, retrato e lado vêm do personagem.',
    icon: PeopleEditRegular,
    enabled: (env) => speakingSlides(env).length > 0,
    run: (env) => {
      const slides = speakingSlides(env);
      if (slides.length) openAssign(env.store, slides);
    },
  },
  {
    id: 'character.expression',
    label: 'Expressão da fala…',
    tip: 'Escolhe a expressão (o retrato) das falas selecionadas, numa só alteração — também quando o retrato ainda não aparece no palco.',
    icon: EmojiEditRegular,
    enabled: (env) => expressionSlides(env) !== null,
    run: (env) => {
      const slides = expressionSlides(env);
      if (slides) openExpression(env.store, slides);
    },
  },
  {
    id: 'character.pose',
    label: 'Trocar pose…',
    tip: 'Mostra outra imagem do mesmo personagem neste sprite (Formatar › Pose).',
    icon: PersonSwapRegular,
    enabled: (env) => poseObject(env) !== null,
    run: (env) => {
      const hit = poseObject(env);
      if (!hit) return;
      openFormatPane(env, { mode: 'object', tab: hit.o?.kind === 'image' ? 'picture' : 'fill' });
    },
  },
];
