# Regras de continuidade como dados (`regras.json`) — especificação

> F8.03b (dono: `packages/screenplay/src/rules/**`). Desenho: `docs/F8_DESENHO.md` §3.11. Sintaxe do roteiro:
> `docs/ROTEIRO.md`. Exemplos com personagens e objetos INVENTADOS (ANA, CAIO, LIA; uma luneta, uma boina, gaivotas).

O `regras.json` (opcional, na pasta do roteiro ou em `roteiro.json > arquivos.regras`) descreve o que NÃO pode
acontecer na história — qual imagem só vale depois de certa cena, o que é proibido num estado, que termo não pode
aparecer no texto — e o `vnbobo roteiro` confere tudo a cada geração, sem jogar. Violação de severidade **erro**
impede a gravação (como um erro de sintaxe); **aviso** só vai ao terminal e ao relatório. `vnbobo roteiro <pasta>
--verificar` compila e avalia sem gravar nada e sai com código ≠ 0 se houver violação de erro.

## 1. Como o avaliador vê o roteiro

- **Um quadro por slide** (ROTEIRO §6): as imagens visíveis (fundo, personagens, objetos, efeitos, tela cheia), o
  **retrato da placa** (quando o layout tem vaga de retrato), o espelhamento, o modo (`@modo`), o estado narrativo e o
  texto da caixa. As diretivas de um mesmo passo valem juntas no quadro: **a ordem delas não muda o veredito**.
- **Ordem:** as cenas na ordem do `roteiro.json` (capítulo a capítulo); dentro da cena, a ordem do arquivo. Os ramos
  de uma escolha ou de um `@se` são avaliados na ordem em que estão escritos (o caminho a caminho é da `vnbobo
caminhos`, F8.13b).
- **Estado narrativo** de cada quadro = o valor da MÁQUINA (`estado`, abaixo) no começo da cena, sobreposto pelo
  `@estado` escrito na própria cena — no cabeçalho vale desde o 1º slide; no meio, do slide seguinte em diante.
- **Uma violação por entrada:** a imagem proibida que fica dez falas no palco dá UMA violação, no 1º quadro em que ela
  passa a violar — inclusive quando quem muda é o estado, no meio da cena. O retrato da placa (que vai e volta a cada
  troca de falante) dá uma por cena.
- Cada violação traz `arquivo:linha:coluna` (a caixa do slide), a cena, a regra, o motivo e o caminho da regra no
  arquivo (`proibicoes[0]`).

## 2. As regras

```jsonc
{
  "janelas": [{ "imagens": ["caio_jaqueta*"], "desde": "regata", "ate": null, "motivo": "…" }],
  "estado": {
    "luneta": { "inicial": "inteira", "transicoes": [{ "em": "mirante", "para": "desmontada" }] },
  },
  "proibicoes": [
    {
      "quando": "luneta == 'desmontada' && modo == 'presente'",
      "imagens": ["ana_luneta*"],
      "motivo": "…",
    },
  ],
  "insertos": [
    { "proibido_sobre": "segura", "motivo": "não duplicar o objeto que a imagem já mostra" },
  ],
  "sem_espelhar": ["caio_*"],
  "termos": [
    { "termo": "luneta inteira", "quando": "luneta == 'desmontada'" },
    { "termo": "orvalho", "desde": "regata" },
  ],
  "momento": { "etiqueta": "luz", "cenas": { "mirante": "noite", "regata": "dia" } },
  "sequencias": [{ "imagens": ["gaivota_1", "gaivota_2", "gaivota_3"] }],
  "figurino": { "etiqueta": "figurino", "trocas": { "regata": ["ANA"] } },
  "verificacoes": { "mesma_pessoa": "erro", "rosto_coberto": "aviso", "figurino": "aviso" },
}
```

| Chave                        | Confere                                                                                                                                                                                                                                                                                                                                  | Severidade padrão |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `janelas`                    | imagem (no palco ou no retrato da placa) fora das cenas `desde`…`ate` (inclusive; `null` = sem limite). `quando` opcional restringe a janela (ex. só no presente)                                                                                                                                                                        | erro              |
| `estado`                     | `@estado var=valor` que contradiz a máquina: na cena só valem o valor corrente e, na cena da transição (`em`), o `para`. Só no modo `presente` (a memória mostra o passado)                                                                                                                                                              | erro              |
| `proibicoes`                 | imagem proibida quando a condição vale — inclusive o retrato da placa e a mudança de estado no meio da cena                                                                                                                                                                                                                              | erro              |
| `insertos`                   | objeto de imagem (`@objeto imagem … de=COD`, ou sobreposto ao personagem sem `de=`) cuja etiqueta `proibido_sobre` tem o MESMO valor da imagem do dono (a imagem já mostra o objeto)                                                                                                                                                     | aviso             |
| `sem_espelhar`               | imagem coberta pedida com `espelhar` (no `@entra` ou na vaga). Sem a chave, tudo pode ser espelhado                                                                                                                                                                                                                                      | erro              |
| `termos`                     | termo no TEXTO das caixas (sem caixa, sem acento, palavra inteira) quando `quando` vale e/ou fora da janela `desde`/`ate` (com os dois, precisa dos dois)                                                                                                                                                                                | aviso             |
| `momento`                    | imagem cuja etiqueta (`luz` por padrão) não combina com o momento da cena. O momento é o valor esperado quando ele existe como valor da etiqueta no catálogo; senão `luz: { momento: valor }` traduz; sem tradução, a 1ª imagem etiquetada de uma cena desse momento fixa o valor e as cenas do mesmo momento com valor diferente violam | aviso             |
| `sequencias`                 | quadro que aparece antes do anterior da lista nunca ter aparecido, ou que volta para trás na mesma cena (só no presente)                                                                                                                                                                                                                 | erro              |
| `figurino`                   | linha do figurino por personagem (etiqueta `figurino` das imagens dele, só no presente) e a troca entre cenas vizinhas da linha SEM marca: `@meta troca=ANA` (ou `troca=sim`, todos) na cena nova, ou `trocas` aqui                                                                                                                      | aviso             |
| `verificacoes.mesma_pessoa`  | a mesma pessoa duas vezes no palco: personagem + uma imagem dela como objeto (pelos `sprites` do elenco), ou um indivíduo de uma família + o modelo de grupo dela (`elenco.json > familias`)                                                                                                                                             | erro              |
| `verificacoes.rosto_coberto` | efeito ou objeto de camada ACIMA dos personagens (e abaixo da tela cheia) cobrindo a linha dos olhos CALIBRADA (`olhos` no catálogo) de um personagem presente, no terço central da arte útil                                                                                                                                            | aviso             |

- **Imagens:** aliases do catálogo com curinhas `*` (qualquer sequência) e `?` (um caractere); sem curinha = o alias
  exato.
- **Condições** (`quando`): a linguagem de expressões do formato (`==`, `!=`, `&&`, `||`, `!`, textos com `'…'`). Os
  nomes são os estados (`luneta`), `modo`, `cena`, `capitulo` e `falante`; nome desconhecido vale `null` (com aviso).
- **Severidade:** `"severidade": "erro" | "aviso"` em cada entrada (e em cada máquina de `estado`, em `momento`);
  `verificacoes` aceita também `"desligada"`.
- **Etiquetas** vêm do `catalogo.json` (`etiquetas` e as chaves de texto desconhecidas, ROTEIRO §9.3).

## 3. O que não é ignorado em silêncio

Chave desconhecida (no topo E dentro de cada entrada: janela, máquina de `estado`, transição, proibição, inserto, termo,
`momento`, sequência, `figurino`, `verificacoes`), lista ou objeto vazio de 1º nível (`janelas`, `proibicoes`,
`insertos`, `sem_espelhar`, `termos`, `sequencias`, `estado`, `momento.cenas`), expressão inválida, severidade errada,
sequência de uma imagem só e janela sem limite viram violação `regras.dados` (erro) apontando `regras.json:1:1` e o
caminho (`proibicoes[0].quando`, `janelas[0].até`). A chave desconhecida traz a sugestão da conhecida mais parecida
(sem acento e sem caixa, ou até duas letras de diferença): `"até"` → quis dizer `"ate"`. Cena citada que
não existe no roteiro e nome desconhecido numa condição viram `regras.dados` de aviso (a parte da regra que depende
dela fica de fora). Uma condição que falha ao avaliar (ex. comparar texto com número) desliga a regra com erro.

## 4. API (`@vnbobo/screenplay`)

- `checkContinuity(frames, regras, catálogo, elenco, opções?) → ContinuityViolation[]` — o comando chama com
  `CompileResult.frames`. Opções: `scenes` (o `CompileResult.scenes`, de onde saem as marcas `@meta troca=`),
  `sceneOrder` (todas as cenas na ordem, para a geração com escopo; com ela, a sequência não acusa "aparece antes do
  anterior" numa cena precedida por cena fora dos quadros, porque o anterior pode ter aparecido lá), `layers` (a ordem das camadas do palco) e
  `rulesFile` (o nome nas mensagens).
- `evaluateContinuity(…) → { violations, costume }` e `formatCostumeLine(costume)` — a linha do figurino para o
  relatório (uma linha por personagem; as trocas, marcadas ou `TROCA SEM MARCA`, com arquivo:linha).
- `normalizeRules(regras) → { rules, problems }` — a leitura conferida, sem avaliar.

Puro e determinístico (mesma entrada, mesmas violações, na mesma ordem). Medido: o roteiro sintético de ~10 mil falas
com todas as regras e 20 termos em ~0,25 s de mediana (`test/rules-dados.test.ts`; cada texto é dobrado uma vez, o
custo dos termos não multiplica pelos quadros).
