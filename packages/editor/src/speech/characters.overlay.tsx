/**
 * Janela **Personagens** (Jogo › Fala › Personagens; E15 + V04 — docs/EDITOR.md §12.0 item 1 e §12.3,
 * docs/PLANO_F5.md V04): à esquerda a lista (a ORDEM é a dos atalhos — Ctrl+1 = o 1º); à direita o personagem
 * escolhido — nome, cor, **lado padrão**, a grade de **imagens por arco e expressão** (importar várias de uma
 * vez, imagem do projeto — `characters/ImageGrid.tsx`), as falas dele, **Atualizar falas já escritas** (Fala
 * v0) e **Excluir** (com falas: reatribuir ou virar narração). Embaixo: Novo personagem e **Criar a partir da
 * fala selecionada** (nome da etiqueta, cor do contorno, retrato — imagens do projeto, 0 arquivo).
 *
 * Cada mudança é um comando (desfazível depois de fechar): o nome pelo protocolo de edição pendente
 * (despacha após ~500 ms sem digitar, ao sair do campo, com Enter e no `flushPending`; coalescência por
 * personagem), a cor pelo seletor do sistema (coalescência enquanto arrasta). Modal pelo store
 * (`openModal`): os atalhos do documento param enquanto ela está aberta.
 *
 * Falas da F5 (com layout) acompanham sozinhas o nome, a cor, o lado e as imagens (o resolvedor); as da Fala
 * v0 guardam o nome ESCRITO na etiqueta — renomear/recolorir aqui mostra quantas ainda estão com o de antes
 * e oferece **Atualizar falas já escritas** (o Falante de novo nelas). O "antes" é o da 1ª vez que a janela viu o
 * personagem NESTA sessão (`sessionLook`): fechar e abrir a janela não o esquece. Nos textos da interface, a
 * Fala v0 é "fala sem layout de jogo" (nada de nome de documento na tela).
 *
 * Toque (`pointer: coarse`): todo controle com ≥ 44 px (os botões só de ícone do Fluent prendem a largura em
 * 24 px com `maxWidth` — a regra do toque troca as três medidas).
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Input,
  makeStyles,
  mergeClasses,
  Option,
  Radio,
  RadioGroup,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import { ArrowDownRegular } from '@fluentui/react-icons/svg/arrow-down';
import { ArrowSyncRegular } from '@fluentui/react-icons/svg/arrow-sync';
import { ArrowUpRegular } from '@fluentui/react-icons/svg/arrow-up';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import { PersonAddRegular } from '@fluentui/react-icons/svg/person-add';
import type { Character, CharacterId, SlideId } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { ImageGrid } from '../characters/ImageGrid.tsx';
import { charactersExt, imageSrc, sessionLook, takeCharacterFocus } from '../characters/state.ts';
import {
  createCharacterFromLine,
  deleteCharacterWithLines,
  linesOf,
  proposeCharacter,
  refreshSpokenLines,
  setCharacterSide,
  staleV0Lines,
  type PreviousLook,
} from '../doc/commands/characters.ts';
import { addCharacter, moveCharacter, updateCharacter } from '../doc/commands/project.ts';
import type { EditorDoc } from '../doc/model.ts';
import { resolvedOf } from '../doc/slide-view.ts';
import { CHARACTERS_MODAL, SPEAKER_KEYS } from './ids.ts';
import { refitAfter } from './refit.ts';
import { nextCharacterColor } from './palette.ts';
import { closeCharacters, speechExt } from './state.ts';

/** Espera sem digitar antes de despachar o nome (ms). */
const NAME_IDLE_MS = 500;
/** Cores dos personagens novos (W19, autor-10: `palette.ts` — sem repetir enquanto houver cor livre). */
export { CHARACTER_PALETTE } from './palette.ts';
const NO_CHARACTERS: readonly Character[] = Object.freeze([]);

const useStyles = makeStyles({
  surface: { width: '1000px', maxWidth: 'calc(100vw - 32px)' },
  split: { display: 'flex', gap: '12px', minHeight: '320px', maxHeight: '64vh' },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    width: '230px',
    flexShrink: 0,
    overflowY: 'auto',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    paddingRight: '8px',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    borderRadius: tokens.borderRadiusMedium,
    padding: '2px',
  },
  rowOn: { backgroundColor: tokens.colorBrandBackground2 },
  pick: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    flexGrow: 1,
    minWidth: 0,
    minHeight: '32px',
    padding: '2px 4px',
    border: 'none',
    background: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: tokens.colorNeutralForeground1,
    fontSize: tokens.fontSizeBase300,
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  pickName: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  key: { width: '42px', fontSize: tokens.fontSizeBase100, color: tokens.colorNeutralForeground3, flexShrink: 0 },
  dot: {
    width: '12px',
    height: '12px',
    borderRadius: '50%',
    flexShrink: 0,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
  },
  mini: { width: '24px', height: '24px', objectFit: 'contain', flexShrink: 0 },
  // o botão pequeno só de ícone do Fluent prende a LARGURA em 24 px (`maxWidth`): no toque, as três medidas
  tiny: {
    minWidth: '24px',
    width: '24px',
    height: '24px',
    padding: '0',
    '@media (pointer: coarse)': { width: '44px', minWidth: '44px', maxWidth: '44px', height: '44px' },
  },
  details: { flexGrow: 1, minWidth: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' },
  line: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
  label: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground2 },
  color: {
    width: '36px',
    height: '32px',
    padding: '0',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: 'transparent',
    cursor: 'pointer',
    flexShrink: 0,
    '@media (pointer: coarse)': { width: '44px', height: '44px' },
  },
  name: {
    flexGrow: 1,
    minWidth: '160px',
    maxWidth: '320px',
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  section: { display: 'flex', flexDirection: 'column', gap: '6px' },
  title: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase300 },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  banner: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
    fontSize: tokens.fontSizeBase200,
    backgroundColor: tokens.colorPaletteYellowBackground1,
    padding: '6px 8px',
    borderRadius: tokens.borderRadiusMedium,
  },
  danger: { color: tokens.colorPaletteRedForeground1 },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
  nowrap: { whiteSpace: 'nowrap', flexShrink: 0 },
});

/**
 * As falas do personagem `id` cujo texto MOSTRADO traz o nome dele — inline/NVL ("Nome: fala"), sem nome
 * mostrado próprio ("???" fica "???"): renomear muda o texto delas (W9, pedido 6 da V03).
 */
function linesShowingName(doc: EditorDoc, id: CharacterId): SlideId[] {
  const out: SlideId[] = [];
  for (const [sid, s] of Object.entries(doc.slides)) {
    if (s?.line?.speaker !== id || s.line.name !== undefined) continue;
    const behavior = resolvedOf(doc, sid)?.behavior;
    if (behavior === 'inline' || behavior === 'nvl') out.push(sid);
  }
  return out;
}

/** Nome com edição pendente (despacha ocioso/ao sair/Enter/`flushPending`). */
function NameField({ c, autoFocus }: { c: Character; autoFocus: boolean }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [value, setValue] = useState(c.name);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const field = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (pending.current === null) setValue(c.name);
  }, [c.name]);

  useEffect(() => {
    if (!autoFocus) return;
    field.current?.focus();
    field.current?.select();
  }, [autoFocus]);

  useEffect(() => {
    const store = env.store;
    const flush = (): void => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const name = pending.current;
      pending.current = null;
      if (name === null) return;
      const st = store.getState();
      const now = st.doc?.project.characters.find((x) => x.id === c.id);
      if (!now || now.name === name.trim()) return;
      // nome vazio é recusado pelo comando (mensagem na barra): o campo volta ao nome gravado
      const key = `character:${c.id}:name`;
      if (!st.dispatch(updateCharacter, { id: c.id, name }, { coalesceKey: key })) {
        setValue(now.name);
        return;
      }
      // o nome entra no texto MOSTRADO das falas inline/NVL ("Nome: fala"): o ajuste delas é medido de novo na
      // MESMA entrada (W9, pedido 6 da V03); num projeto só com ADV/balão/chat não há o que medir
      const after = store.getState().doc;
      const shown = after ? linesShowingName(after, c.id) : [];
      if (shown.length) refitAfter(env, shown, key);
    };
    const unregister = store.getState().registerFlush(flush);
    return () => {
      flush();
      unregister();
    };
  }, [env, c.id]);

  return (
    <Input
      input={{ ref: field }}
      className={styles.name}
      aria-label="Nome do personagem"
      data-testid={`character-name-${c.id}`}
      value={value}
      onChange={(_, d) => {
        setValue(d.value);
        pending.current = d.value;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => env.store.getState().flushPending(), NAME_IDLE_MS);
      }}
      onBlur={() => env.store.getState().flushPending()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') env.store.getState().flushPending();
      }}
    />
  );
}

/** Linha da lista: atalho, cor, ícone, nome (escolhe) e subir/descer. */
function CharacterRow({
  c,
  index,
  count,
  selected,
  onSelect,
}: {
  c: Character;
  index: number;
  count: number;
  selected: boolean;
  onSelect(): void;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const st = () => env.store.getState();
  const src = c.icon ? imageSrc(env, c.icon, 24) : null;
  return (
    <div className={mergeClasses(styles.row, selected && styles.rowOn)} data-testid={`character-row-${c.id}`}>
      <button
        type="button"
        className={styles.pick}
        aria-pressed={selected}
        aria-label={`${c.name}${index < SPEAKER_KEYS ? ` (Ctrl+${index + 1})` : ''}`}
        data-testid={`character-pick-${c.id}`}
        onClick={onSelect}
      >
        <span className={styles.key}>{index < SPEAKER_KEYS ? `Ctrl+${index + 1}` : ''}</span>
        <span className={styles.dot} style={{ backgroundColor: c.color ?? 'transparent' }} />
        {src ? <img className={styles.mini} src={src} alt="" draggable={false} /> : null}
        <span className={styles.pickName}>{c.name}</span>
      </button>
      <Button
        size="small"
        appearance="subtle"
        className={styles.tiny}
        icon={<ArrowUpRegular />}
        aria-label={`Subir ${c.name}`}
        disabled={index === 0}
        onClick={() => st().dispatch(moveCharacter, { id: c.id, index: index - 1 })}
      />
      <Button
        size="small"
        appearance="subtle"
        className={styles.tiny}
        icon={<ArrowDownRegular />}
        aria-label={`Descer ${c.name}`}
        disabled={index === count - 1}
        onClick={() => st().dispatch(moveCharacter, { id: c.id, index: index + 1 })}
      />
    </div>
  );
}

/** Excluir: sem falas da F5 = direto (Ctrl+Z desfaz); com falas = reatribuir ou virar narração. */
function DeleteCharacter({ c, doc, lines }: { c: Character; doc: EditorDoc; lines: number }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const others = doc.project.characters.filter((x) => x.id !== c.id);
  const [asking, setAsking] = useState(false);
  const [to, setTo] = useState<CharacterId | null>(others[0]?.id ?? null);
  const run = (reassign?: CharacterId | null): void => {
    env.store
      .getState()
      .dispatch(deleteCharacterWithLines, { id: c.id, ...(reassign !== undefined ? { reassign } : {}) });
  };
  if (!asking) {
    return (
      <Button
        size="small"
        appearance="subtle"
        icon={<DeleteRegular />}
        className={mergeClasses(styles.danger, styles.coarse)}
        aria-label={`Excluir ${c.name}`}
        data-testid={`character-delete-${c.id}`}
        onClick={() => (lines ? setAsking(true) : run())}
      >
        Excluir personagem…
      </Button>
    );
  }
  return (
    <div className={styles.banner} role="group" aria-label={`Excluir ${c.name}`} data-testid="character-delete-ask">
      <span>
        {c.name} fala em {lines === 1 ? '1 slide' : `${lines} slides`}. Quem fala no lugar?
      </span>
      {others.length ? (
        <>
          <Dropdown
            size="small"
            className={styles.coarse}
            data-testid="character-delete-to"
            aria-label="Quem fala no lugar"
            value={others.find((x) => x.id === to)?.name ?? ''}
            selectedOptions={to ? [to] : []}
            onOptionSelect={(_, d) => setTo(d.optionValue ?? null)}
          >
            {others.map((x) => (
              <Option key={x.id} value={x.id}>
                {x.name}
              </Option>
            ))}
          </Dropdown>
          <Button
            size="small"
            className={styles.coarse}
            disabled={!to}
            data-testid="character-delete-reassign"
            onClick={() => run(to)}
          >
            Passar as falas e excluir
          </Button>
        </>
      ) : null}
      <Button size="small" className={styles.coarse} data-testid="character-delete-narration" onClick={() => run(null)}>
        Virar narração e excluir
      </Button>
      <Button size="small" appearance="subtle" className={styles.coarse} onClick={() => setAsking(false)}>
        Cancelar
      </Button>
    </div>
  );
}

/** As falas do personagem e o "Atualizar falas já escritas" (as sem layout de jogo, com a etiqueta escrita). */
function Lines({ c, doc, before }: { c: Character; doc: EditorDoc; before: PreviousLook | undefined }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const f5 = useMemo(() => linesOf(doc, c.id).length, [doc, c.id]);
  // renomeado/recolorido NESTA sessão: quantas falas sem layout ainda não mostram o de agora (depois do desenho)
  const changed = !!before && (before.name !== c.name || (before.color ?? null) !== (c.color ?? null));
  const [stale, setStale] = useState<number | null>(null);
  useEffect(() => {
    if (!changed || !before) {
      setStale(null);
      return;
    }
    const t = setTimeout(() => setStale(staleV0Lines(doc, c.id, before).length), 0);
    return () => clearTimeout(t);
  }, [changed, before, doc, c.id]);
  const refresh = (): void => {
    const st = env.store.getState();
    const from = changed ? before : undefined;
    if (!staleV0Lines(doc, c.id, from).length) {
      st.notify('info', `As falas já escritas sem layout de jogo já mostram ${c.name} como está agora.`);
      return;
    }
    st.dispatch(refreshSpokenLines, { id: c.id, ...(from ? { from } : {}) });
  };
  return (
    <div className={styles.section}>
      <span className={styles.title}>Falas</span>
      <span className={styles.hint} data-testid={`character-lines-${c.id}`}>
        {f5
          ? `Fala em ${f5 === 1 ? '1 slide' : `${f5} slides`} com layout de jogo: o nome, a cor, o lado e as imagens daqui aparecem neles sozinhos.`
          : 'Nenhuma fala com layout de jogo ainda.'}
      </span>
      {stale ? (
        <div className={styles.banner} data-testid="character-stale">
          <span>
            {stale === 1 ? '1 fala já escrita' : `${stale} falas já escritas`} sem layout de jogo ainda{' '}
            {stale === 1 ? 'mostra' : 'mostram'}{' '}
            {before?.name !== c.name ? `o nome de antes ("${before?.name}") ou a cor de antes` : 'a cor de antes'}.
          </span>
          <Button size="small" icon={<ArrowSyncRegular />} className={styles.coarse} onClick={refresh}>
            Atualizar falas já escritas
          </Button>
        </div>
      ) : (
        <span className={styles.line}>
          <Tooltip
            content="Nas falas sem layout de jogo a etiqueta guarda o nome escrito: põe o nome e a cor de agora nas falas com o nome deste personagem."
            relationship="description"
          >
            <Button
              size="small"
              icon={<ArrowSyncRegular />}
              className={styles.coarse}
              data-testid={`character-refresh-${c.id}`}
              onClick={refresh}
            >
              Atualizar falas já escritas
            </Button>
          </Tooltip>
        </span>
      )}
    </div>
  );
}

function CharacterDetails({
  c,
  doc,
  fresh,
  before,
}: {
  c: Character;
  doc: EditorDoc;
  fresh: boolean;
  before: PreviousLook | undefined;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const st = () => env.store.getState();
  const lines = useMemo(() => linesOf(doc, c.id).length, [doc, c.id]);
  return (
    <div className={styles.details} data-testid={`character-details-${c.id}`}>
      <div className={styles.line}>
        <span className={styles.label}>Nome</span>
        <NameField c={c} autoFocus={fresh} />
        <span className={styles.label}>Cor</span>
        <Tooltip content="Cor do nome, do contorno da caixa de fala e do ▶" relationship="label">
          <input
            type="color"
            className={styles.color}
            data-testid={`character-color-${c.id}`}
            value={(c.color ?? '#808080').slice(0, 7).toLowerCase()}
            onChange={(e) =>
              st().dispatch(
                updateCharacter,
                { id: c.id, color: e.target.value },
                { coalesceKey: `character:${c.id}:color` },
              )
            }
          />
        </Tooltip>
      </div>
      <div className={styles.line}>
        <span className={styles.label}>Lado padrão</span>
        <RadioGroup
          layout="horizontal"
          aria-label="Lado padrão"
          data-testid={`character-side-${c.id}`}
          value={c.side ?? 'left'}
          onChange={(_, d) =>
            st().dispatch(setCharacterSide, { id: c.id, side: d.value === 'right' ? 'right' : 'left' })
          }
        >
          <Radio value="left" label="Esquerda" className={styles.coarse} />
          <Radio value="right" label="Direita" className={styles.coarse} />
        </RadioGroup>
        <span className={styles.hint}>retrato, nome e mensagem do chat ficam deste lado nas falas dele</span>
      </div>
      <div className={styles.section}>
        <span className={styles.title}>Imagens por arco e expressão</span>
        <ImageGrid key={c.id} character={c} />
      </div>
      <Lines c={c} doc={doc} before={before} />
      <div>
        <DeleteCharacter key={c.id} c={c} doc={doc} lines={lines} />
      </div>
    </div>
  );
}

function CharactersDialog() {
  const env = useEditorEnv();
  const styles = useStyles();
  const characters = useEditor((s) => s.doc?.project.characters ?? NO_CHARACTERS);
  const doc = useEditor((s) => s.doc);
  const slide = useEditor((s) => s.selection.slide);
  const objects = useEditor((s) => s.selection.objects);
  const [selected, setSelected] = useState<string | null>(
    () => charactersExt(env.store.getState().view).focus ?? characters[0]?.id ?? null,
  );
  const [fresh, setFresh] = useState<string | null>(null);
  // nome e cor de cada personagem quando a janela o viu pela 1ª vez NESTA sessão (renomear/recolorir →
  // "Atualizar falas"); fechar e abrir de novo não esquece
  const projectId = doc?.project.id ?? '';
  const seen: Record<string, PreviousLook> = {};
  for (const c of characters) seen[c.id] = sessionLook(env.store, projectId, c);
  useEffect(() => env.store.getState().openModal(CHARACTERS_MODAL), [env]);
  // o pedido "mostrar este personagem" (Criar a partir da fala, pelo menu) vale uma vez
  useEffect(() => {
    const asked = takeCharacterFocus(env.store);
    if (asked) setSelected(asked);
  }, [env]);
  useEffect(() => {
    if (!characters.some((c) => c.id === selected)) setSelected(characters[0]?.id ?? null);
  }, [characters, selected]);
  const close = (): void => {
    env.store.getState().flushPending();
    closeCharacters(env.store);
  };
  const add = (): void => {
    const st = env.store.getState();
    const n = characters.length;
    const before = new Set(characters.map((c) => c.id));
    const ok = st.dispatch(addCharacter, {
      name: `Personagem ${n + 1}`,
      color: nextCharacterColor(characters.map((c) => c.color)),
    });
    if (!ok) return;
    const made = env.store.getState().doc?.project.characters.find((c) => !before.has(c.id))?.id ?? null;
    setFresh(made);
    setSelected(made);
  };
  const proposal = useMemo(
    () => (doc && slide && doc.slides[slide] ? proposeCharacter(doc, slide, objects) : null),
    [doc, slide, objects],
  );
  const fromLine = (): void => {
    if (!slide) return;
    const st = env.store.getState();
    st.flushPending();
    const before = new Set(characters.map((c) => c.id));
    if (!st.dispatch(createCharacterFromLine, { slide, objects: [...objects] })) return;
    const made = env.store.getState().doc?.project.characters.find((c) => !before.has(c.id))?.id ?? null;
    setSelected(made);
  };
  const current = characters.find((c) => c.id === selected) ?? null;
  const fromLineTip = proposal?.name
    ? `Cria "${proposal.name}"${proposal.color ? ` com a cor ${proposal.color}` : ''}${proposal.icon ? ' e o retrato da fala (imagem que já está no projeto)' : ''}.`
    : proposal?.hiddenName
      ? 'Esta fala esconde o nome de quem fala ("???"): escolha uma fala em que o nome aparece.'
      : 'Selecione um slide de fala (ou a etiqueta do nome no palco) para criar o personagem a partir dela.';
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Personagens" data-testid="characters-dialog">
        <DialogBody>
          <DialogTitle>Personagens</DialogTitle>
          <DialogContent>
            <div className={styles.split}>
              <div className={styles.list} role="list" aria-label="Lista de personagens">
                {characters.length ? (
                  characters.map((c, i) => (
                    <CharacterRow
                      key={c.id}
                      c={c}
                      index={i}
                      count={characters.length}
                      selected={c.id === selected}
                      onSelect={() => setSelected(c.id)}
                    />
                  ))
                ) : (
                  <span className={styles.hint}>Nenhum personagem ainda.</span>
                )}
                {/* os atalhos valem em toda fala, com ou sem layout de jogo (desde a V03 — W9, pedido 3 da V03) */}
                <p className={styles.hint} data-testid="characters-keys-hint">
                  A ordem da lista é a dos atalhos do Falante (Ctrl+1…9).
                </p>
              </div>
              {current && doc ? (
                <CharacterDetails
                  key={current.id}
                  c={current}
                  doc={doc}
                  fresh={fresh === current.id}
                  before={seen[current.id]}
                />
              ) : (
                <div className={styles.details}>
                  <span className={styles.hint}>
                    Crie um personagem (Novo personagem) ou a partir de uma fala que já existe (selecione o slide da
                    fala e clique em Criar a partir da fala selecionada).
                  </span>
                </div>
              )}
            </div>
          </DialogContent>
          <DialogActions>
            <Button
              icon={<AddRegular />}
              onClick={add}
              data-testid="character-add"
              className={mergeClasses(styles.coarse, styles.nowrap)}
            >
              Novo personagem
            </Button>
            <Tooltip content={fromLineTip} relationship="description">
              <Button
                icon={<PersonAddRegular />}
                className={mergeClasses(styles.coarse, styles.nowrap)}
                disabled={!proposal?.name}
                data-testid="character-from-line"
                onClick={fromLine}
              >
                Criar a partir da fala selecionada
              </Button>
            </Tooltip>
            <Button
              appearance="primary"
              onClick={close}
              data-testid="characters-close"
              className={mergeClasses(styles.coarse, styles.nowrap)}
            >
              Fechar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function CharactersOverlay() {
  const open = useEditor((s) => speechExt(s.view).characters === true && s.doc !== null);
  return open ? <CharactersDialog /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: CHARACTERS_MODAL, order: 45, component: CharactersOverlay }];
