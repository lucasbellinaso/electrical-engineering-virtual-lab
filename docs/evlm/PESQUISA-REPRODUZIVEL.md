# Pesquisa reproduzível: publicar, abrir por link, proteger e reproduzir

Estado em 23/12/2026: **concluído e na `main`** (#807, que reuniu as PRs #766 a #804). As versões do EEVL ficam no Zenodo, com DOI, e não são publicadas no navegador (D6). Pedido pelo autor em
22/12/2026, em três partes: publicação de modelos EVLM por link, proteção do modelo publicado e a mesma infraestrutura no EEVL Scripts.

**Já implementado** (o uso está na ajuda, e não aqui):

| Etapa | O que faz | PR |
|---|---|---|
| R2 | abrir `.evlm` por link com `?model=` e `sha256`: [Abrir por link](../FAST-SIM.md#abrir-por-link) | #670 |
| R3 | janela **Compartilhar modelo**, com link fixo e textos para README e artigo | #679 |
| P1, P2 | [Modo protegido](../FAST-SIM.md#modo-protegido), cópia, parâmetros liberados com `open=true`, Restaurar; exemplos protegidos | #690, #699 |
| V1 | **Registrar versão testada**: versão do EEVL, data e todos os ajustes da simulação no modelo | #742 |
| R7, R8 | **Cenários** com parâmetros, componentes, CSV de entrada e resultado de cada um; ligação com a figura do artigo; `match` contra dados de referência: [Cenários](../FAST-SIM.md#cenários) | #743, #760, #764, #770, #776 |
| R4 | autores, versão, licença e publicação no modelo; **Citar** em três partes | #766 |
| P3 | falha do script final preserva os sinais; **Minha análise**, isolada | #773 |
| P4 | corrente de indutor, também do trifásico, lida dentro do motor | #734, #801 |
| S1, S2, S3 | EEVL Scripts: abrir por link, metadados em `.m`, script protegido e análise própria, dados em subpastas | #784, #790, #785 |
| R5 | arquivos ao lado do modelo e do script, iguais por link e por pasta; pacote único | #797 |
| E1 | exemplos oficiais como referência, com `sha256`, números e versões | #798 |
| R6 e estados da seção 7 | outra versão do EEVL, estado em relação ao publicado e origem dos resultados salvos | #799 |

A situação de cada etapa e o que ficou fora estão na [seção 13](#13-plano-de-implementação).

> Um arquivo, um link e uma pesquisa reproduzível.

**Marcas:** **[Existe]** está na `main` (auditoria em `a2b9d76`, atualizada em 23/12/2026); **[Adaptar]** existe e precisa de mudança; **[Futuro]** não existe; **[Aprovado]** decisão do
autor neste pedido; **[Decisão]** depende do autor (seção 16). Sem marca, é proposta.

Continua as etapas 14, 15 e 17 do [plano da EVLM](PLANO.md) (bibliotecas locais e pacote único, arquivos por link, abrir por link), já descritas na
[linguagem](README.md) e na [proposta de padronização](PROPOSTA-PADRONIZACAO.md). Regras gerais em [AGENTS.md](../../AGENTS.md).

## 1. Resumo executivo

1. **O leitor clica e simula.** **[Existe]** `?model=<link>` abre no FastSim um `.evlm` do repositório do pesquisador, sem conta, servidor nem download manual.
2. **O modelo aberto por link vem protegido.** **[Existe]** O leitor roda, mede e analisa. Para mudar o circuito, cria uma cópia. A proteção evita acidentes; não
   esconde o código.
3. **Medir pode mudar o resultado.** Sondas de tensão não alteram nada, mas a de corrente entra em série e mudou sinais de dois exemplos do repositório, em até 8,3%
   (seção 2.3). A corrente de indutor já é lida de dentro do motor; as outras são recusadas no modelo protegido.
4. **A análise do leitor roda à parte**, depois dos scripts do autor, com variáveis e figuras próprias, e um erro num script final não descarta mais os sinais (#773).
5. **O link de artigo fixa o *commit* do arquivo; o modelo diz a versão do EEVL** e a data em que foi testado (**[Existe]**). No ar fica só a versão
   atual; as anteriores são baixadas do Zenodo pelo DOI.
6. **EEVL Scripts usa a mesma base:** link, proteção, metadados e citação. Muda só o que é próprio dele: Workspace, funções e arquivos.
7. **Versões antigas ficam no Zenodo**, com DOI, a cada Release que o autor fizer (D6).

![Fluxo do link](../images/pesquisa-reproduzivel/fluxo.svg)

## 2. Auditoria da infraestrutura atual

### 2.1 O que existe

| Tema | Situação | Onde |
|---|---|---|
| Ler link: GitHub Raw, Gist, jsDelivr e página do arquivo no GitHub; `#sha256=`; limite de 2 MiB; sem credenciais | **[Existe]** para `.evlib` e `.evlm` | `remote-file.js` |
| `?model=<link>`, «Abrir de link» e «Compartilhar modelo» | **[Existe]** no FastSim | `ui/open-link-dialog.js`, `ui/share-link-dialog.js` |
| Abrir modelo em aba nova, sem tocar no projeto atual | **[Existe]** | `openModelText`, `projectTabs` |
| Abrir não executa scripts; `init` e `post` só rodam ao simular | **[Existe]** | `fastsim/runner.js` |
| Submodelos dentro do arquivo | **[Existe]** | EVLM |
| `component('x.evlm')` em arquivo ao lado, com limites (32 arquivos, 8 níveis) e barreira de pasta | **[Existe]** no EEVL Scripts, na linha de comando e, juntado ao abrir, no FastSim (#797) | `evlm/files.js`, `evlm/pack.js` |
| `library('…')` | lido e **não simulado** (E116) | etapa 14 |
| `files` com `remote(..., sha256=, commit=)` | lido, sem efeito | etapa 15 |
| Título, descrição e `references` do modelo | **[Existe]** | EVLM |
| Autores, licença, versão, DOI do trabalho | **[Existe]** no `.evlm` (#766) e no `.evlib` | [EVLIB.md](../EVLIB.md) |
| Botão Citar: aplicativo e trabalhos dos componentes, sem repetir DOI | **[Existe]** | `citation.js`, `cite-button.js` |
| `checks` com tolerância | **[Existe]** para valores e, com `match`, para curvas (#776) | `evlm/checks.js` |
| CSV experimental | **[Existe]**: `from_file` guarda a tabela no modelo, até cerca de 2 MB | `signal-file.js` |
| Trocar parâmetros sem editar o arquivo | **[Existe]**: AI Connection, Scripts e linha de comando | `evlm/run.js` |
| Comparar simulações salvas; exportar figura científica | **[Existe]** | `ui/compare-panel.js`, `graphics/scientific-export.js` |
| Modo protegido, cadeado, cópia e parâmetros liberados | **[Existe]** no FastSim e, para scripts de link, no EEVL Scripts (#790); **[Futuro]** no Spice | `fast-sim/protection.js`, `scripts/research-core.js` |
| QR Code | **[Futuro]**: não há gerador no repositório | |

### 2.2 EEVL Scripts

| Tema | Situação |
|---|---|
| Abrir por link | **[Existe]** (#784): `?script=`; a CSP aceita também as três origens de links |
| Semântica de valor com cópia só na escrita | **[Existe]**, testada em `tests/script-copy-on-write.test.mjs` |
| Nomes das funções do EEVL protegidos contra atribuição | **[Existe]** (`protectedName`) |
| `global` e `try` | não suportados na v1; `global` deixa de ser um caminho de interferência |
| Gerador aleatório | **[Existe]**: recomeça da semente 0; mesma sequência com `rng(s)`, diferente da do MATLAB |
| `parfor` | **[Existe]**; aleatoriedade, arquivos e gráficos são recusados dentro dele |
| Função em outro arquivo `.m` | **[Existe]**: já funcionava com a pasta aberta (a primeira versão deste plano dizia o contrário); por link, com `% @file` (#797) |
| Dados em subpasta (`data/x.csv`) | **[Existe]** (#785) |

### 2.3 Medições feitas para este plano

Duas execuções iguais do mesmo modelo, na mesma máquina, deram resultados idênticos. Depois, foi acrescentada **uma** sonda por vez a três exemplos do repositório:

| Exemplo | Sonda de tensão | Sonda de corrente |
|---|---|---|
| `rectifier-12-pulse` | nada muda | os 4 sinais mudam em todos os seis diodos; diferença eficaz de **1,1 a 2,3%** |
| `inverter-motor` | nada muda | em cinco dos seis componentes, até `2e-10`; no `R1`, **8,3%** eficaz em `AM4` |
| `dab-battery` | nada muda | até `3e-10` |

As diferenças são eficazes, relativas ao próprio sinal. A causa é conhecida no código: a corrente da sonda é lida por um amperímetro **em série**, que
cria um nó e muda a ordem de comutação do motor. Não foi estudado qual das duas respostas está mais próxima da exata.

**Depois da #734**, a sonda num pino de indutor lê a corrente no terminal, já calculada pelo motor. Com uma sonda em cada indutor, todos os sinais ficaram idênticos em `inverter-motor`,
`buck-submodel`, `rectifier-12-pulse-scr` e `rl-pi`. Os outros componentes continuam como na tabela.

Num Buck síncrono simples, voltímetro, amperímetro em série e sondas deram resultado idêntico. Um circuito simples, portanto, não serve de prova.

Outros três comportamentos confirmados:

- **Script final com erro:** a execução termina em erro e os sinais já calculados não são devolvidos.
- **Figuras:** `figure(1)` de um segundo script substitui a do primeiro, e `close all` a fecha.
- **Sonda de fluxo num pino de submodelo** (`X1.vo`) não gravava nada nem avisava. Corrigido na #696.

### 2.4 Valores omitidos

O texto salvo pelo FastSim **omite parâmetros iguais ao padrão**. Isso deixa o arquivo limpo, mas o liga à versão: se um padrão mudar, o modelo publicado
muda junto, sem erro. Vale para componentes, ajustes numéricos e Região SEP.

## 3. Requisitos

**Funcionais**

- Abrir um `.evlm` ou `.m` externo por link, sem instalação, conta ou download manual.
- Gerar o link a partir do endereço público, em versão atual ou fixa.
- Proteger o original e permitir medir, analisar e, se o autor liberar, variar parâmetros.
- Reproduzir experimentos e figuras, e comparar com referência ou dado medido.
- Citar separadamente o EEVL, o trabalho e os componentes.

**Não funcionais**

- Sem servidor, sem envio de dados e sem novo formato de projeto.
- O arquivo convencional continua válido sem nenhum campo novo.
- Mesma regra em computador e celular, e funcionamento sem rede depois de baixado.
- Nenhuma promessa de igualdade bit a bit entre navegadores.

## 4. Arquitetura proposta

### 4.1 Módulos compartilhados

| Módulo | Papel | Origem |
|---|---|---|
| Leitor de links | origem, conversão, limite, resumo e mensagens | **[Existe]**: `remote-file.js` |
| Origem do documento | de onde veio, *commit*, `sha256`, versão do EEVL | novo, pequeno |
| Proteção de documento | política por origem, comandos permitidos, adições e restauração | **[Existe]** no FastSim: `protection.js` e `setGuard` |
| Citação | mais uma parte no botão atual | `citation.js` |
| Dependências relativas | resolve caminhos a partir da pasta ou do link | `evlm/files.js` |

Cada aplicativo entrega só o que é dele: o FastSim diz o que é instrumento; o Scripts, o que é Workspace; o Lecture, o que o aluno pode mexer.

### 4.2 As três camadas

![Camadas da proteção](../images/pesquisa-reproduzivel/camadas-protecao.svg)

1. **Original:** o texto publicado e o seu `sha256`. Nada escreve nele.
2. **Parâmetros liberados:** um conjunto pequeno de valores, entregue ao compilador como já fazem a AI Connection e a linha de comando.
3. **Adições do leitor:** sondas, gráficos e script próprio.

O original não é duplicado: as camadas 2 e 3 guardam só diferenças. Salvas na sessão, elas reabrem sobre o mesmo original, conferido pelo resumo.
Num arquivo, elas só existem numa **cópia editável**, que é um `.evlm` comum com a origem registrada.

### 4.3 Onde a proteção atua

**[Existe]** no FastSim. `setGuard`, em `assets/js/editor/commands.js`, recusa todo comando do diagrama, de qualquer origem; o que não passa por comandos (scripts, tabelas, ajustes,
texto, submodelos) confere o cadeado na página. Detalhes em [Modo protegido](../FAST-SIM.md#modo-protegido). A camada 3 ainda só tem as sondas: o script do leitor é a P3.

## 5. Exemplos de URLs

Endereço-base: `https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/fast-sim/`

| Uso | Consulta |
|---|---|
| Aula, versão atual | `?model=https%3A%2F%2Fraw.githubusercontent.com%2Fautor%2Frepo%2Fmain%2Fresearch.evlm` |
| Artigo, versão fixa | `?model=https%3A%2F%2Fraw.githubusercontent.com%2Fautor%2Frepo%2F<commit>%2Fresearch.evlm%23sha256%3D<resumo>` |
| Forma curta **[Futuro]** | `?model=github:autor/repo@<commit>/research.evlm`, já prevista na linguagem |
| Um cenário **[Futuro]** | `…&experiment=fig5` |
| EEVL Scripts **[Existe]** (#784) | `experiments/scripts/?script=<link>` |

- **Nome do parâmetro:** o pedido sugere `?url=`. A documentação da EVLM já usa `?model=`. Ficou um só, `?model=` (**D1**): o link publicado num artigo não poderá mudar depois.
- **Codificar é obrigatório.** Testado: sem codificação, o navegador corta o endereço em `#sha256=` e a conferência some sem aviso. A janela gera sempre
  o link codificado, e a página **recusa** um `sha256` que apareça fora do lugar.
- Um link fixo completo tem cerca de 285 caracteres. Cabe num hiperlink ou QR, mas é ruim impresso; daí a forma curta.

### Origens

| Origem | CSP do FastSim | Leitura por outro site (CORS) | Observação |
|---|---|---|---|
| GitHub Raw | liberada | usada pelas bibliotecas; **conferir com arquivo real** | recomendada; aceita *commit* |
| Página do arquivo no GitHub | convertida para Raw | idem | testada a conversão |
| Gist | liberada | idem | um arquivo só; endereço sem o nome do arquivo |
| jsDelivr | liberada | idem | aceita `@commit`; a versão de um ramo pode demorar a atualizar |
| Zenodo e outros | bloqueada | **desconhecida** | testar antes de liberar; o leitor atual recusa |

**Falta conferir com a rede real.** Os testes automáticos usam respostas simuladas, porque o ambiente de desenvolvimento não alcança esses sites. Antes de publicar um link num artigo, abrir um
arquivo real de cada origem usada.

## 6. Exemplos de sintaxe

### 6.1 Funciona hoje

```
evlm 1
model boost_research
  title = text(pt_BR='Controle de um conversor Boost', en='Boost converter control')
  description = text(pt_BR='Comparação entre dois controladores')
  references = works('AUTOR. Título. Ano. DOI: …')
```

`references` já significa «o que citar por quem usa o modelo» e continua assim.

### 6.2 Metadados do trabalho (proposta, menos `tested`)

```
  authors = [person('Nome Sobrenome', orcid='0000-0000-0000-0000', institution='Universidade'), 'Outra Pessoa']
  version = '1.0.0'
  license = 'CC-BY-4.0'
  publication = paper(title='…', year=2027, venue='…', doi='…', url='…', repository='https://github.com/autor/repo')
  tested = eevl(version='1.0.0', date='2026-12-23')   % [Existe]
```

`authors`, `version` e `license` têm o mesmo nome e sentido do `.evlib`, que passaria a aceitar `person(...)`. `tested` **[Existe]** (#742); a linha nova que falta é `publication`. Tudo é opcional.
Campos vazios não aparecem, e o EEVL não completa nem confere a autoria.

| Pedido | Campo |
|---|---|
| Título e descrição do modelo | `title`, `description` (existem) |
| Título, ano, periódico, DOI e URL do trabalho; repositório | `publication` |
| Autores, instituições, ORCID | `authors` |
| Licença e versão do modelo | `license`, `version` |
| Versão do simulador e data do teste | `tested` (existe) |
| Bibliografia | `references` (existe) |

O leitor atual **recusa** linhas desconhecidas no modelo (E102). Um EEVL sem rede e antigo não abriria um arquivo com esses campos, então o leitor
passa a aceitá-los uma versão antes de a janela Compartilhar gravá-los.

### 6.3 Parâmetros liberados **[Existe]**

```
  parameters
    Kp = param(0.05, min=0, max=1, open=true, label='Ganho proporcional')
    L = param(1e-3, unit='H', label='Indutância')          % fechado
  end
```

A permissão fica ao lado do parâmetro, com `min` e `max` já conferidos. Não há bloco `publication … mode … end`: o modo vem da **origem**, e não do arquivo. Um arquivo
externo nunca se declara livre, e um exemplo antigo, sem metadado, também abre protegido.

### 6.4 Experimentos (proposta; feito como `scenarios`, #743 e #776)

````
  experiments
    fig5 = experiment(title=text(pt_BR='Figura 5: degrau de referência'), values={Vref: 60}, runs={PI: {controller: 'pi'}, MRAC: {controller: 'mrac'}})
    fig6 = experiment(title=text(pt_BR='Figura 6: perturbação de carga'), values={Rl: 20}, tStop=0.2)
  end
  ```evls post experiment=fig5
  plot(t, PI.vo, t, MRAC.vo)
  ```
````

- Um experimento é o mesmo modelo com outros valores. Nunca copia o circuito.
- `runs` junta várias simulações numa figura.
- A cerca com atributo já passa pela gramática, mas **hoje o atributo é ignorado**; ela só poderá ser gravada quando o FastSim o entender.
- `experiments` é uma seção nova, que muda a gramática: deve entrar junto com os metadados na versão que os aceita.

### 6.5 Referência e dados (proposta; feito como `match`, #776)

````
  ```csv file=fig9.csv
  t,vo
  0,48.0
  ```
  checks
    c1 = match(vo, reference='fig9.csv', column='vo', abs=0.05, rel=0.01)
  end
````

A cerca `csv` segue as de `c` e `base64`. Serve a dados pequenos; os maiores ficam em `data/`. O número acima só ilustra o formato.

### 6.6 Metadados em `.m`

Comentários, para que MATLAB e GNU Octave leiam o arquivo sem mudança:

```matlab
% @title Comparação entre dois controladores
% @author Nome Sobrenome; orcid=0000-0000-0000-0000; institution=Universidade
% @license MIT
% @publication title=…; year=2027; doi=…
% @tested eevl=1.0.0; date=2026-12-23
% @file data/experimental.csv sha256=…
rng(1);
```

Só o bloco de comentários do começo do arquivo é lido. O texto nunca é executado nem vira marcação na página.

## 7. Fluxos de uso

**Pesquisador** **[Existe]**

1. Salva `research.evlm` no próprio repositório.
2. **Arquivo → Compartilhar modelo**, cola o endereço da página do arquivo no GitHub.
3. O EEVL baixa, valida e compara com o modelo aberto. Avisa se o publicado estiver diferente.
4. Escolhe **Versão fixa** ou **Versão atual**, copia o link e o texto para artigo e README.

Para a versão fixa, o endereço precisa ter o *commit*. No GitHub, a tecla `y` na página do arquivo troca o ramo pelo *commit*; a janela explica isso. Consultar a API do GitHub
faria sozinho, mas abre mais um endereço na CSP e tem limite de consultas (**D4**).

**Leitor** (abrir, medir e copiar: **[Existe]**; a barra mostra a versão testada; autor e análise própria: R4 e P3)

1. Clica. Vê autor, origem, versão e resumo conferido.
2. O modelo abre numa aba própria, protegido, sem executar nada.
3. Simula, mede, acrescenta análises.
4. Para mudar o circuito, cria uma cópia. O original segue na outra aba.

**Professor:** usa a versão atual, libera alguns parâmetros e manda um link. O aluno não estraga o exemplo.

![Janela Compartilhar e painel Experimentos](../images/pesquisa-reproduzivel/interface.svg)

### Proteção: modos e interface

| Modo | Quando | O que muda |
|---|---|---|
| **Protegido** | exemplos oficiais, link externo | nada do original |
| **Experimentação** | há parâmetros liberados | só eles; o original fica guardado |
| **Edição livre** | projeto próprio ou cópia | tudo, como hoje |

Um cadeado pequeno na barra mostra o estado. O projeto próprio pode ser **travado e destravado** pelo dono, sem criar cópia: útil em aula e defesa.

![Modelo protegido](../images/pesquisa-reproduzivel/modelo-protegido.svg)

### Matriz de permissões

Vale no FastSim. A identificação vai com a pasta e o `.zip` de resultados (`origem.txt`); um CSV ou PNG salvo sozinho sai sem ela.

| Ação | Protegido | Experimentação | Livre |
|---|:-:|:-:|:-:|
| Simular, pausar, parar | ✓ | ✓ | ✓ |
| Navegar, selecionar, ver propriedades, scripts e submodelos | ✓ | ✓ | ✓ |
| Copiar trecho para outro projeto | ✓ | ✓ | ✓ |
| Acrescentar, mover e apagar **as próprias** sondas e gráficos | ✓ | ✓ | ✓ |
| Acrescentar análise própria depois do script final | ✓ | ✓ | ✓ |
| Exportar figuras e resultados | ✓ com identificação | ✓ com identificação | ✓ |
| Mudar parâmetro com `open=true` | ✗ | ✓ | ✓ |
| Mudar outro parâmetro ou condição inicial | ✗ | ✗ | ✓ |
| Mover, girar, inserir, apagar ou ligar peças do original | ✗ | ✗ | ✓ |
| Mudar ajustes numéricos e tempo de simulação | ✗ | só com `open=true` em `transient(...)` (**D7**) | ✓ |
| Editar `init`, funções, C, script final original | ✗ | ✗ | ✓ |
| Apagar medidor ou figura do autor | ✗ | ✗ | ✓ |
| Editar o texto EVLM ou a netlist | ✗ | ✗ | ✓ |
| Atualizar componente a partir de biblioteca | ✗ | ✗ | ✓ |
| Ligar a saída de um medidor próprio a algo do original | ✗ | ✗ | ✓ |
| Salvar como cópia | ✓ | ✓ | ✓ |
| Desfazer e refazer | só as próprias ações | só as próprias ações | ✓ |

**Restaurar** oferece: parâmetros originais, remover minhas medições, limpar minhas análises e tudo. Como o original nunca é alterado, restaurar é descartar as camadas 2 e 3.

**Criar cópia** pergunta se leva as medições e análises, e grava no arquivo a origem: link, *commit*, `sha256`, autores, licença e trabalho. A cópia nunca se apresenta como o
original. A licença é informada, não interpretada.

**Estados exibidos:** Original publicado; + medições; + análises; Parâmetros modificados; Cópia editável; Integridade divergente; Outra versão do EEVL. Só os quatro últimos indicam que o
experimento pode não ser o publicado. As exportações levam o estado, a origem e a versão.

### Instrumentação sem interferência

| Grandeza | Como medir | Situação |
|---|---|---|
| Tensão, velocidade, temperatura e sinais | sonda no nó | **[Existe]**; sem diferença nos exemplos medidos (tensão) |
| Corrente no terminal de um indutor | sonda no pino: o motor já a calcula, com a resistência do enrolamento e a paralela | **[Existe]**; sinais idênticos com e sem a sonda |
| Corrente só do ramo indutivo | `measure=l`, propriedade do componente. Difere da corrente no terminal quando há resistência paralela | **[Existe]**, só para o autor |
| Corrente dos demais ramos, torque e fluxo de calor | hoje, sensor em série; proposta: **ler do motor** a corrente do elemento já resolvido | **[Futuro]** |
| Corrente num trecho de fio com derivação | exige escolher o pino; o fio não tem corrente única | recusar com explicação |
| Corrente entre nós de impedância nula | pode ser indeterminada | recusar com explicação |
| Potência, RMS, harmônicos | calcular depois, com os sinais gravados | **[Existe]** nas funções do Scripts |
| Portas trifásicas e Região SEP | por condutor, com a identidade das PRs #638, #646 e #662 | depende delas |
| Dentro de submodelo | caminho `X1/L1.p` | **[Existe]**; testado |

Regra: a corrente que só o sensor em série mede é recusada no modo protegido, com o motivo; ela pode ser medida numa cópia. A sonda própria não tem
saída, então não há como ligá-la ao controle.

### Script do leitor

**[Aprovado]** o script do autor fica intacto, e o leitor acrescenta o seu.

- **Duas execuções separadas.** A do autor termina e o resultado é entregue. A do leitor começa depois. Se falhar, só ela mostra erro.
- **Variáveis:** o leitor recebe as do autor. Os arrays são compartilhados e só o que for alterado é copiado, pela semântica de valor que já existe. Num teste, `Vo(2) = 99` e
  `M(1,1) = -1` numa segunda execução não mudaram as variáveis da primeira. `clear` vale só para as dele.
- **Figuras:** numeração própria (A1, A2…). `close all`, `clf` e `hold` só alcançam as dele. **Duplicar figura** cria uma cópia editável da do autor.
- **Arquivos:** o que ele grava vai para a área dele, com outro nome se já existir.
- **Memória:** o custo extra é o das variáveis novas ou alteradas. Medir com milhões de amostras antes de fixar limites.

### EEVL Scripts

A mesma proteção, com o Workspace no lugar do diagrama.

| Ação | O que faz |
|---|---|
| Executar original | sessão nova, só com o texto do autor, semente inicial e arquivos dele. Nunca vê código do leitor |
| Executar análises | parte do Workspace do original |
| Executar ambos | nessa ordem |
| Restaurar Workspace | volta às variáveis do original, sem executar de novo |
| Limpar análises, restaurar pesquisa, criar cópia, exportar | como no FastSim |

- **Workspace em duas partes.** A tabela marca cada variável como **do autor**, **sua** ou **do autor, alterada por você**. A alterada vive na camada do leitor, e o valor original
  continua consultável.
- **Command Window** funciona e escreve na camada do leitor.
- **Alterações indiretas:** elementos de matriz e campos de estrutura seguem a mesma regra. Referências a figuras apontam para a numeração do leitor. Falta conferir, com testes, estruturas aninhadas,
  objetos de sistema e propriedades gráficas; o teste deste plano cobriu só matrizes.
- **Funções:** o original resolve nomes só com o próprio texto. Uma função do leitor de mesmo nome vale apenas nas análises dele, com aviso.
- **Vários arquivos:** funções em outros `.m` e dados em subpastas funcionam (2.2).
- **Paralelismo:** `parfor` já recusa sorteio dentro dele. O sorteio é feito antes, com `rng`, e o resultado não depende do número de trabalhadores.
- **Escrita:** `writematrix` numa pesquisa aberta por link grava em memória e oferece baixar. Não toca a pasta do leitor.

## 8. Estratégia de reprodutibilidade

![Quatro níveis](../images/pesquisa-reproduzivel/niveis.svg)

| Informação | Hoje | Proposta |
|---|---|---|
| Versão da linguagem | `evlm 1` | igual |
| Versão do EEVL | `tested`, com versão e data, gravado por **Registrar versão testada**; Compartilhar avisa quando falta | igual |
| Revisão do arquivo | nenhuma | *commit* e `sha256` no link |
| Dependências | nenhuma na página | mesmo *commit*, ou `sha256` de cada uma |
| Parâmetros, condições iniciais, passo, duração, integração, eventos | parâmetros no arquivo, **sem os iguais ao padrão**; ajustes da simulação todos, depois do registro | os padrões dos componentes são cobertos por teste (abaixo) |
| Amostragem dos blocos | no arquivo | idem |
| Convergência e decimação | `maxSwitchIter`, `decimation` | idem |
| Sementes | `random(seed=)`; `rng` nos scripts | avisar, ao compartilhar, se houver sorteio sem semente |
| Scripts e funções | no arquivo | igual |
| Figuras | script final | experimentos (6.4) |
| Unidades e sinais | `unit=` e convenção de cada componente | descrição obrigatória da coluna em dado experimental |
| Tolerâncias | `checks` | `match` para curvas |

**Ajustes e padrões não são a mesma garantia.** Os ajustes da simulação (passo, método, duração, decimação) ficam **gravados no arquivo** pelo registro. Os valores padrão dos componentes não ficam:
o arquivo os omite, e `tests/fastsim-defaults.test.mjs` reprova uma mudança do EEVL que altere ou retire um deles. O teste protege a versão publicada seguinte; não registra nada no modelo.

**Sobre igualdade.** Na mesma máquina e versão, repetir deu o mesmo resultado. Entre navegadores, não se promete: [WASM-KERNELS.md](../WASM-KERNELS.md) já registra que `Math.pow` depende da
plataforma e que `Math.exp` e `Math.log` podem diferir. Conversores chaveados ampliam diferenças mínimas ao mudar o instante de uma comutação, como mostra a seção 2.3. Para eles, a comparação por
valor médio, eficaz ou envoltória costuma ser mais justa que ponto a ponto.

Todo resultado mostrado diz o que é: **calculado agora**, **referência guardada** ou **medido**.

## 9. Estratégia de versionamento

| | Link atual | Link científico |
|---|---|---|
| Arquivo | ramo (`main`) | *commit* e `sha256` |
| EEVL | o que estiver no ar | versão identificada |
| Uso | aula e desenvolvimento | artigo, dissertação e tese |

**Hoje há quatro números** para a versão: `1.0.0` no `package.json` e na única *tag* (`v1.0.0`), `1.1.183` nos endereços dos módulos, `2.0.0` na entrada de um aplicativo do catálogo e um resumo no
service worker. O link científico usa **um**: a versão publicada no GitHub, com DOI no Zenodo (**D5**), em `assets/js/eevl-version.js`. A página muda entre
duas publicações sem mudar esse número, e por isso o registro leva também a data. Versão e data não identificam o *commit* exato da página.

### Manter versões antigas

| Alternativa | A favor | Contra |
|---|---|---|
| *Tag* e Release | já existem; guardam o código | não abrem no navegador |
| Arquivo com DOI no Zenodo | já existe (`10.5281/zenodo.25506639`); preservação de longo prazo | é preciso baixar e servir localmente |
| Pasta por versão no mesmo site | clica e abre | cresce o repositório e divide o service worker |
| **Repositório separado de versões** | clica e abre; não pesa no principal | mais um repositório; exige isolar os dados salvos |
| Pacote portátil do FastSim | funciona fora da internet | mais um artefato a manter |

**Decidido (23/12/2026, D6):** Release com DOI no Zenodo, feito pelo autor de vez em quando. Abrir versões antigas no navegador não é necessário. A cada Release, `assets/js/eevl-version.js` recebe o número e o DOI novos,
e a versão anterior continua na lista, para o aviso de outra versão mostrar o DOI dela.

Se um dia for preciso **executar** uma versão antiga por link, a alternativa estudada é o repositório separado, só com marcos. O FastSim inteiro, pelo manifesto offline, tem 952 arquivos e
cerca de 17 MB sem compressão. Uma versão por marco é viável; uma por *commit*, não.

**Cuidado:** as páginas de um mesmo usuário do GitHub compartilham o armazenamento do navegador. Uma versão antiga não pode abrir nem migrar os projetos da atual; precisa de nomes próprios de banco.

**Se a versão pedida não existir**, a página diz qual foi pedida, oferece abrir na atual com o estado «Outra versão do EEVL» e mostra o DOI do arquivo. Nunca troca em silêncio. Informar a versão, por si só, não garante
que ela rode no futuro: navegadores mudam.

## 10. Segurança e privacidade

| Risco | Resposta |
|---|---|
| Conteúdo hostil | mesmo leitor e validador; dados, nunca marcação; CSP sem `unsafe-eval` |
| Execução ao abrir | nada roda antes de **Simular**; a primeira simulação de um arquivo externo com C ou binário pede confirmação |
| Origem enganosa | mostra dono, repositório e *commit* antes de simular; metadados são **declarados** pelo autor |
| Endereço estranho | lista fechada de origens, também depois de redirecionar |
| Dependências | só na mesma origem e no mesmo repositório e *commit*; nunca na pasta local |
| Excesso | limites atuais: 2 MiB por arquivo baixado, 32 arquivos, 8 níveis; falta um limite para o total |
| Ciclos | recusados com o caminho |
| Projeto aberto | aba nova sempre; recuperação de sessão separada |
| Arquivos do leitor | uma pesquisa aberta por link não enxerga a pasta aberta |
| Dados pessoais | sem credenciais nem referência de página; o site de origem ainda vê o endereço IP, como em qualquer acesso |
| Arquivo que se dá permissões | o modo vem da origem; o arquivo só pode **restringir** ou liberar os próprios parâmetros |

## 11. Alternativas comparadas

| Tema | Recomendada | Outras e por que não |
|---|---|---|
| Descrever a pesquisa | campos no `.evlm` | manifesto à parte: segundo arquivo a perder; `CITATION.cff`: bom no repositório, mas não viaja com o modelo |
| Experimentos | seção `experiments` | só um `comparison.m` com `simulate`: já funciona com pasta local, mas exige outro aplicativo; cópias do modelo: duplicam o circuito |
| Permissão | `open=true` no parâmetro | bloco `publication` com lista de nomes: dois lugares para manter iguais |
| Proteção | política nos comandos | esconder botões: atalhos e texto escapam; congelar objetos: quebra o editor |
| Adições | camada com diferenças | cópia completa do modelo: memória em dobro e origem confusa |
| Script do leitor | segunda execução | concatenar textos: variáveis, figuras e erros se misturam |
| Corrente | ler do motor | sensor em série com resistência zero: é o que já existe e altera a comutação |
| `.m` | comentários `% @` | função `metadata(...)`: quebra no MATLAB e no Octave |

## 12. Dependências

- **Componentes personalizados (PR #665):** se o controlador é escolhido **dentro de um submodelo**, a escolha por instância usa a F1 de lá, já feita. No modelo principal, `variants` já funciona.
- **Região SEP:** as PRs abertas mexem em `app.js`, `submodel.js` e `fastsim-view.js`. Aqui, o código novo fica em módulos próprios. A política em `commands.js` é pequena e aditiva, e precisa de
  regressão no EEVL Spice, que usa o mesmo arquivo.
- **EEVL Lecture:** consome a mesma política: uma atividade é um modelo protegido com parâmetros liberados.
- **AI Connection:** `evlm.simulate` já aceita parâmetros e devolve `checks`. Falta aceitar um experimento pelo nome. Baixar o arquivo continua com a IA, que o entrega como texto. Nenhum motor paralelo.
- **PWA:** links externos não passam pelo service worker. O último original aberto pode ser guardado junto com a sessão, para reabrir sem rede.

## 13. Plano de implementação

| PR | Conteúdo | Depende de | Situação |
|---|---|---|---|
| **R1** | Este documento | | feito |
| **R2** | Leitor de links compartilhado; **Abrir de link** e `?model=`; aba própria com a origem; teste real das três origens | | **feito** (#670); falta o teste com a rede real |
| **R3** | **Compartilhar modelo**: validar, versão atual ou fixa, `sha256`, copiar, texto para artigo e README | R2 | **feito** (#679) |
| **V1** | Versão única do EEVL; ajustes da simulação e `tested` gravados; padrões cobertos por teste | | **feito** (#742, #799) |
| **R4** | `authors`, `version`, `license`, `publication`; botão Citar em três partes | V1 | **feito** (#766) |
| **P1** | Política nos comandos e na escrita do modelo; cadeado; cópia editável; vale para exemplos e links | R2 | **feito** (#690) |
| **P2** | Parâmetros liberados, restauração e estados | P1 | **feito** (#690, #699, #799) |
| **P3** | Falha do script final preserva os sinais; análise do leitor isolada | P1 | **feito** (#773) |
| **P4** | Corrente lida do motor; camada de medições | P1 | **feito** (#734, #801): só indutores, por decisão (D9) |
| **S1** | EEVL Scripts: abrir por link, metadados em `.m`, Citar | R2, R4 | **feito** (#784) |
| **S2** | EEVL Scripts: proteção, Workspace em duas partes, ações | P1, P3 | **feito** (#790) |
| **S3** | EEVL Scripts: funções em outros arquivos e subpastas | | **feito** (#785) |
| **R5** | Dependências relativas iguais por link e por pasta; pacote único | R2 | **feito** (#797) |
| **R7** | Experimentos, figuras e painel | V1, R4 | **feito** (#743, #760, #764, #770, #776) |
| **R8** | `match`, dados de referência e comparação | R7 | **feito** (#776); no exemplo do artigo faltam os dados das curvas |
| **R6** | Repositório de versões e diagnóstico de versão ausente | V1 | **feito** (#799): diagnóstico de versão, com o DOI. O repositório de versões foi dispensado (D6) |
| **E1** | Integridade e regressão dos exemplos oficiais | | **feito** (#798) |

**Fica fora, sem decisão ou para depois:** versões antigas no navegador (dispensadas, D6), QR Code (D10), Zenodo como origem de link (D11), **Duplicar figura** do autor (seção 7), modo protegido no EEVL Spice e o teste com a rede real (R2).

**Mudanças na ordem pedida.** O versionamento foi dividido. **V1 veio antes** porque um link publicado com valores omitidos não tem conserto depois. A publicação de versões antigas (**R6**)
ficou para o fim e foi dispensada: o arquivo no Zenodo basta (D6). **P1 vem cedo**: sem ela, o modelo aberto por link é uma cópia livre, útil, mas fácil de estragar.
O primeiro pedaço da P3, não perder os sinais quando o script falha, serve a todos e pode sair antes.

**E1, exemplos oficiais** (#798; a regra está em [FAST-SIM.md](../FAST-SIM.md), e a linha sugerida para o AGENTS.md depende do autor): lista de exemplos de referência com `sha256`; teste numérico com tolerância escrita ao lado; mudança de um exemplo exige nova versão, com a
anterior guardada e o motivo registrado. Regra sugerida para o AGENTS.md: «um exemplo de referência não é alterado para esconder uma regressão».

## 14. Critérios de aceitação e testes

**Link:** os cinco formatos de endereço; `sha256` certo, errado e fora do lugar; arquivo ausente, grande, em HTML e com redirecionamento para fora da lista; projeto aberto intacto; Chrome no computador e no celular.

**Proteção:** os 17 critérios do pedido viram testes, agrupados:

1. Para cada caminho da seção 4.3, em mouse, toque, teclado e texto: o modelo compilado fica igual depois da tentativa.
2. Colocar e tirar sondas próprias, e nunca as do autor.
3. **Sinais idênticos** com e sem cada tipo de sonda permitido, nos exemplos da seção 2.3, incluindo `R1` de `inverter-motor`, com o mesmo
   solver, passo e condições iniciais. Tolerância zero: qualquer diferença reprova, e a medição só é liberada depois de passar.
4. Script do leitor com erro, `clear all`, `close all` e `figure(1)`: variáveis, figuras e sinais do autor iguais.
   **Isolamento, no FastSim e no Scripts:** executar a publicação; acrescentar uma análise que sobrescreva uma variável do autor e depois falhe; conferir
   que os sinais calculados continuam disponíveis; reabrir o original e conferir texto e referência; descartar a análise sem perder nenhuma linha do autor.
5. Restaurar devolve o texto original byte a byte; fechar e reabrir mantém o `sha256`.
6. Cópia: independente, com autoria, licença e referências.
7. Sem rede, no celular e com arquivos antigos.
8. Projetos comuns: suítes atuais do FastSim e do Spice sem mudança.

**Scripts:** executar o original dá o mesmo resultado antes e depois de qualquer código do leitor; matriz, estrutura e função de mesmo nome; arquivo gravado não substitui o do autor; o mesmo `.m`
com metadados roda no GNU Octave.

**Reprodução:** o mesmo experimento em dois navegadores, dentro da tolerância declarada, com a diferença medida e registrada.

**Desempenho:** abertura da página sem mudança mensurável quando não há link; memória com e sem camada do leitor.

### Caso de validação proposto

**Boost com PI e MRAC**, num só modelo:

| Parte | Como |
|---|---|
| Fonte | `pv_generator` com irradiância, ou fonte CC |
| Controladores | parâmetro `controller` com `variants` no modelo principal |
| Experimentos | degrau de referência, variação de irradiância, perturbação de carga e variação de parâmetro |
| Indicadores | sobressinal, acomodação e erro médio pelos `checks` e pelo script final |
| Figuras | uma por experimento, com as duas respostas |
| Dado experimental | CSV opcional, **só quando houver medição real** |

O [MRAC Design](../MRAC-DESIGN.md) já existe no EEVL e deve ser a base do controlador. Este plano não traz resultado, referência nem dado: tudo virá da implementação e do autor.

## 15. Riscos técnicos

| Risco | Resposta |
|---|---|
| Medição altera o experimento | só sondas comprovadas; o teste 3 é obrigatório |
| Ler a corrente do motor custa desempenho ou não cobre todos os elementos | começar por elementos com corrente já calculada; medir; recusar o resto |
| Caminho de edição esquecido | teste por comparação do modelo, e não por botão |
| Política afeta o EEVL Spice | aditiva, desligada por padrão |
| Repositório do pesquisador some | recomendar arquivo com DOI; o EEVL não hospeda |
| Origem muda as regras de acesso | mensagem clara e opção de abrir o arquivo baixado |
| Versão antiga quebra no navegador futuro | não prometer; código e DOI preservados |
| «Reproduzido» lido como «validado» | os textos dizem só que os valores coincidem na tolerância |
| Linguagem cresce | duas linhas, uma seção e um argumento novos; o resto reaproveita |

## 16. Decisões

**Já aprovadas pelo autor neste pedido:** sem servidor, conta ou envio; sem formato novo; arquivo no repositório do pesquisador; script final do autor preservado e extensível; edição estrutural só em cópia; proteção não é DRM; EEVL Scripts na mesma infraestrutura.

| | Decisão | Recomendação |
|---|---|---|
| **D1** | `?model=` ou `?url=` | **Feito:** `?model=` |
| **D2** | Campos `publication`, `person(...)`, `authors`, `version` e `license` | **Feito** (#766), como em 6.2; a publicação tem os próprios `authors`, que podem não ser os do modelo |
| **D3** | Permissão por `open=true` no parâmetro | **Decidido (22/12/2026): sim.** O leitor muda só o que o autor liberar |
| **D4** | Buscar o *commit* pela API do GitHub | **Feito sem a API:** a janela explica a tecla `y` |
| **D5** | Qual número identifica a versão do EEVL | **Decidido (23/12/2026): o do Release arquivado no Zenodo**, mais a data do teste |
| **D6** | Onde publicar versões antigas | **Decidido (23/12/2026): só no Zenodo**, com DOI, a cada Release do autor. Não abrem no navegador |
| **D7** | O leitor pode mudar o tempo de simulação no modo Experimentação? | **Decidido: só se o autor liberar**, com `open=true` em `transient(...)` |
| **D8** | Exemplos oficiais passam a abrir protegidos | **Decidido: sim**, com «Criar cópia» a um toque |
| **D9** | Corrente enquanto não houver leitura direta | **Decidido (23/12/2026): só a de indutores**, lida dentro do motor. As outras são recusadas no protegido, com explicação |
| **D10** | QR Code | depois; exige gerador próprio ou biblioteca nova |
| **D11** | Zenodo como origem | testar antes; não prometer |
| **D12** | Prefixo dos metadados em `.m` | **Feito** (#784): `% @` |

**Em aberto:** D10 e D11. Nenhuma segura uma etapa.
