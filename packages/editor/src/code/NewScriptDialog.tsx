/**
 * Janela **Novo Script** (Desenvolvedor › Novo Script ▾ — dono: L10; PLANO_F6 L10; F6_DESENHO §D7.2): o tipo
 * (**Minigame (módulo)**, **Função para "Executar macro"**, **Vazio**) e o NOME — que vira o arquivo
 * `scripts/<nome>.ts` e o ID do módulo (a regra do empacotador: letras sem acento, números, "-" e "_"; único sem
 * diferenciar maiúsculas). Criar = UMA entrada de desfazer (`code.newScript`); o Editor de Scripts abre no arquivo.
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
  Radio,
  RadioGroup,
} from '@fluentui/react-components';
import { useEffect, useMemo, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { listScripts } from '../io/doc-files.ts';
import { newScript, takenScriptNames } from './doc-commands.ts';
import { scriptNameProblem, SCRIPT_KINDS, templateFor, type ScriptKind } from './templates.ts';
import { trustCreatedHere } from './trust.ts';
import { closeNewScript, codeExt, NEW_SCRIPT_MODAL, openScripts } from './view.ts';

/** Nome sugerido livre (`minigame1`, `macros1`, `script1`…). */
export function suggestName(kind: ScriptKind, taken: readonly string[]): string {
  const base = kind === 'minigame' ? 'minigame' : kind === 'macro' ? 'funcoes' : 'util';
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  for (let i = 1; ; i++) if (!lower.has(`${base}${i}`)) return `${base}${i}`;
}

export default function NewScriptDialog() {
  const env = useEditorEnv();
  const store = env.store;
  const req = useEditor((s) => codeExt(s.view).newScript);
  const doc = useEditor((s) => s.doc);
  const [kind, setKind] = useState<ScriptKind>(req?.kind ?? 'minigame');
  const [disk, setDisk] = useState<string[]>([]);
  const taken = useMemo(() => (doc ? takenScriptNames(doc, disk) : []), [doc, disk]);
  // o nome sugerido JÁ no 1º desenho (o do disco pode mudar a sugestão quando a lista chega)
  const [name, setName] = useState(() => (doc ? suggestName(req?.kind ?? 'minigame', takenScriptNames(doc)) : ''));
  const [touched, setTouched] = useState(false);

  useEffect(() => store.getState().openModal(NEW_SCRIPT_MODAL), [store]);
  useEffect(() => {
    void listScripts(store).then(setDisk);
  }, [store]);
  useEffect(() => {
    if (!touched) setName(suggestName(kind, taken));
  }, [kind, taken, touched]);

  const problem = name ? scriptNameProblem(name, taken) : 'Dê um nome ao script.';
  const close = (): void => closeNewScript(store);
  const create = (): void => {
    if (problem || !doc) return;
    const n = name.trim();
    const hadScripts = (doc.project.modules ?? []).some((m) => m.entry.startsWith('scripts/'));
    const ok = store
      .getState()
      .dispatch(newScript, { name: n, text: templateFor(kind, n), module: kind !== 'empty', onDisk: disk });
    if (!ok) return;
    if (!hadScripts) trustCreatedHere(store);
    close();
    openScripts(store, `scripts/${n}.ts`);
    if (kind === 'minigame')
      store
        .getState()
        .notify('info', `Minigame "${n}" criado. Selecione um slide e use "Usar neste slide" para jogar com F5.`);
  };

  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (!d.open ? close() : undefined)}>
      <DialogSurface aria-label="Novo Script" data-testid="code-new-script">
        <DialogBody>
          <DialogTitle>Novo Script</DialogTitle>
          <DialogContent>
            <RadioGroup value={kind} onChange={(_, d) => setKind(d.value as ScriptKind)} aria-label="Tipo de script">
              {SCRIPT_KINDS.map((k) => (
                <Radio key={k.kind} value={k.kind} label={`${k.label} — ${k.tip}`} />
              ))}
            </RadioGroup>
            <Field
              label="Nome (vira o arquivo scripts/<nome>.ts)"
              validationState={touched && problem ? 'error' : 'none'}
              {...(touched && problem ? { validationMessage: problem } : {})}
              style={{ marginTop: '12px' }}
            >
              <Input
                value={name}
                onChange={(_, d) => {
                  setTouched(true);
                  setName(d.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') create();
                }}
              />
            </Field>
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" disabled={!!problem} onClick={create}>
              Criar
            </Button>
            <Button onClick={close}>Cancelar</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
