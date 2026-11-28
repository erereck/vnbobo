// @vitest-environment happy-dom
/**
 * Arquivo › Atualizar do roteiro LIGADO (arquiteto do editor, F8 depois do fechamento — pedidos 2 e 3 da F8.03c),
 * projeto SINTÉTICO `minimal`:
 * - `BackstagePageDef.when`: a página só aparece quando ele diz que sim (também por `Promise`; erro esconde);
 * - `requestBackstagePage`: um comando abre o Arquivo direto na página pedida (antes de montar e com ele aberto);
 * - `file.screenplayUpdate`: está na lista de comandos (Pesquisar comandos/Acesso Rápido), desabilitado fora de projeto
 *   gerado, e rodar pede a página `screenplay.update`;
 * - a página do roteiro declara `when` (só projeto gerado).
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Backstage } from '../src/app/backstage/Backstage.tsx';
import { onBackstageRequest, requestBackstagePage, type BackstagePageDef } from '../src/app/backstage/pages.ts';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { BACKSTAGE_PAGES } from '../src/screenplay/screenplay.backstage.tsx';
import { isKnownGenerated, loadScreenplayStatus } from '../src/screenplay/generated.ts';
import { fixtureStore } from './support.ts';

const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});
afterEach(cleanup);

const page = (id: string, extra: Partial<BackstagePageDef> = {}): BackstagePageDef => ({
  id,
  label: `Página ${id}`,
  order: 10,
  needsDoc: true,
  component: () => <p data-testid={`content-${id}`}>conteúdo {id}</p>,
  ...extra,
});

function mount(store: EditorEnv['store'], pages: readonly BackstagePageDef[]): void {
  const env: EditorEnv = { store, source: null, assets: null };
  const registries = { commands: createRegistry(), controls: createControlRegistry() };
  const fetcher = (async () => new Response('[]', { status: 200 })) as unknown as typeof fetch;
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>
          <Backstage onOpenDev={() => undefined} onClose={() => undefined} fetcher={fetcher} pages={pages} />
        </UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
}

describe('ponto do Arquivo: when e pedido de página', () => {
  it('when: sem when aparece; false some; Promise true aparece depois; erro esconde', async () => {
    const { store } = fixtureStore();
    let release!: (v: boolean) => void;
    const later = new Promise<boolean>((r) => (release = r));
    mount(store, [
      page('a.sempre'),
      page('b.nunca', { when: () => false }),
      page('c.depois', { when: () => later }),
      page('d.erro', {
        when: () => {
          throw new Error('x');
        },
      }),
    ]);
    expect(screen.getByTestId('backstage-page-a.sempre')).toBeTruthy();
    expect(screen.queryByTestId('backstage-page-b.nunca')).toBeNull();
    expect(screen.queryByTestId('backstage-page-c.depois')).toBeNull();
    await act(async () => release(true));
    await waitFor(() => expect(screen.getByTestId('backstage-page-c.depois')).toBeTruthy());
    expect(screen.queryByTestId('backstage-page-b.nunca')).toBeNull();
    expect(screen.queryByTestId('backstage-page-d.erro')).toBeNull();
  });

  it('pedido ANTES de montar abre na página; pedido com o Arquivo aberto troca de página', async () => {
    const { store } = fixtureStore();
    const heard: string[] = [];
    const off = onBackstageRequest(store, (id) => heard.push(id));
    requestBackstagePage(store, 'b.dois');
    expect(heard).toEqual(['b.dois']); // o App ouve e abre o Arquivo
    off();
    mount(store, [page('a.um'), page('b.dois', { order: 20 })]);
    expect(await screen.findByTestId('content-b.dois')).toBeTruthy();
    act(() => requestBackstagePage(store, 'a.um'));
    expect(await screen.findByTestId('content-a.um')).toBeTruthy();
    expect(screen.queryByTestId('content-b.dois')).toBeNull();
  });
});

describe('Atualizar do roteiro: página e comando', () => {
  it('a página do roteiro só aparece em projeto gerado (when); fora do servidor local = escondida', async () => {
    const { store } = fixtureStore();
    const def = BACKSTAGE_PAGES.find((p) => p.id === 'screenplay.update');
    expect(def?.when).toBeTypeOf('function');
    const env: EditorEnv = { store, source: null, assets: null };
    expect(await def!.when!(env)).toBe(false); // projeto aberto da memória (sem servidor)
    expect(await loadScreenplayStatus(store)).toBeNull();
  });

  it('file.screenplayUpdate: na lista de comandos, desabilitado fora de projeto gerado, abre a página pedida', async () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const cmd = reg.get('file.screenplayUpdate');
    expect(cmd?.label).toBe('Atualizar do roteiro');
    expect(cmd?.keywords).toContain('roteiro');
    const env: EditorEnv = { store, source: null, assets: null };
    await loadScreenplayStatus(store);
    expect(isKnownGenerated(store)).toBe(false);
    expect(reg.isEnabled(cmd!, env)).toBe(false);
    const heard: string[] = [];
    const off = onBackstageRequest(store, (id) => heard.push(id));
    void cmd!.run(env); // (o registro não roda comando desabilitado; aqui o run direto)
    off();
    expect(heard).toEqual(['screenplay.update']);
  });
});
