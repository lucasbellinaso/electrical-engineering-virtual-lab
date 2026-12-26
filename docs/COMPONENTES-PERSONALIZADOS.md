# Componentes personalizados: símbolos, seletores e catálogo de bibliotecas

Estado em 25/12/2026: **em parte implementado.** Na `main`: F0, F1, S1, S3, P1, C1 (#831), C2 (#830 e #852), C3 (#831) e a maior parte do S2 (#853 e #855, pela #858). Faltam o resto do S2 (S2c: moldura `icon`, uso no Spice) e P2, nessa ordem; L1 e as bibliotecas oficiais (B1, B2+) estão adiadas por decisão do autor (seção 8). Este documento fica em rascunho até o plano terminar. Pedido pelo autor em 22/12/2026. Estende as bibliotecas `.evlib`
([EVLIB.md](EVLIB.md), contrato; [BIBLIOTECAS-COMPONENTES.md](BIBLIOTECAS-COMPONENTES.md), decisões 1 a 22) para que um componente feito por
professores e pesquisadores tenha símbolo, seletores e ajuda como os do EEVL, sem mudar o código do simulador.

**Marcas usadas:** **[Existe]** lido ou executado na `main` `a2b9d76`; **[Parcial]** existe com limite; **[PR aberta]** ainda não está na
`main`; **[Proposta]** recomendação deste plano; **[Decisão]** depende do autor (seção 12).

Regras que já valem e não se repetem aqui: [AGENTS.md](../AGENTS.md), [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md),
[VISUAL-EDITOR.md](VISUAL-EDITOR.md), linguagem [EVLM](evlm/README.md), Região SEP ([SEP-REGION-CANVAS.md](SEP-REGION-CANVAS.md) e PR #643).

## 1. Resumo executivo

1. **A linguagem já tem quase tudo.** A seção `external` aceita tamanho, pinos e desenhos; `variants` troca a netlist; `param` tem opções,
   grupos e condições. O que falta é o FastSim **usar** o que o leitor aceita.
2. **Havia um problema a corrigir primeiro, já resolvido (F0 e F1, #671).** Na auditoria, o FastSim aceitava e **ignorava sem aviso** o tipo escolhido numa instância
   (`X1 = conversor(..., tipo='b')`), o parâmetro estrutural de uma instância e o valor de instância usado em `constants`. A simulação
   termina bem e o resultado é o do valor padrão (seção 2.2). Sem isso, nenhum seletor é confiável.
3. **Uma definição, quatro escolhas independentes:** tipo, nível de modelagem, símbolo e representação (seção 3). Um resolvedor único por
   instância entrega netlist, portas, símbolo, campos e avisos à paleta, ao Canvas, ao Inspetor e ao compilador.
4. **O símbolo é desenhado no Canvas que já existe**, com as ferramentas de desenho atuais, e gravado como dados em `external`. Sem
   SVG importado, sem JavaScript e sem editor separado, como na Decisão 19.
5. **Catálogo oficial** é uma pasta estática com índice, lida só ao abrir a aba. Instalação, armazenamento, atualização e link são os atuais.
6. **Ordem:** corrigir as escolhas por instância, depois símbolos, seletores e catálogo. SEP, HVDC e conversores detalhados vêm depois das PRs de SEP.

![Quatro escolhas independentes passam por um resolvedor único](images/componentes-personalizados/camadas.svg)

## 2. Auditoria do estado atual

### 2.1 O que existe

| Recurso | FastSim | EEVL Spice | Onde |
|---|---|---|---|
| Biblioteca `.evlib`: criar, exportar, instalar por arquivo e por link com `#sha256=` | [Existe] | [Existe] | `assets/js/component-library/` |
| Procedência, versão nova, atualização por ação explícita, `references` e botão Citar | [Existe] | [Existe] | [EVLIB.md](EVLIB.md) |
| Esconder grupos da paleta | [Existe] | [Existe] | `assets/js/ui/palette-categories.js` |
| Submodelo com portas, tamanho ajustável e parâmetros na janela | [Existe] | subcircuito | `assets/js/fastsim/submodel.js` |
| Campos com unidade, opções, grupo, limites e condição `when` | [Existe] | não | `assets/js/fastsim/param-window.js` |
| Seletor de tipo com miniaturas, nível do modelo, portas dinâmicas e troca que leva os fios | só tipos nativos | só tipos nativos | `variants`, `levels`, `portsFor`, `portCarry` em `assets/js/editor/document.js` |
| Desenhos no Canvas: caneta, linha, seta, caixa, círculo, imagem raster e nota com LaTeX | [Existe] | [Existe] | `assets/js/editor/drawing.js` |
| Exportar SVG vetorial da seleção ou de tudo | [Existe] | [Existe] | `assets/js/editor/view/canvas-export.js` |
| Símbolo e portas unifilares | só tipos nativos | não | `port-profile.js`, `view/unifilar-symbol.js` |

Dos 147 tipos registrados no FastSim, 54 têm seletor de variantes, 14 têm níveis e 51 têm portas dinâmicas. Os contratos existem e são
usados; faltam só aos submodelos e às bibliotecas.

### 2.2 Defeitos e lacunas medidos

Medidos na `main` `a2b9d76`, antes de F0 e F1. As escolhas por instância já funcionam.

Cada linha foi executada com `runEvlm` e `runModel`: fonte de 20 V e um componente com resistores, em regime.

| Caso | Esperado | Obtido hoje |
|---|---|---|
| `variants` no modelo principal, inclusive dois blocos independentes | 15 A e 1,5 A | certo |
| `variants` num submodelo, escolha pelo valor **padrão** | 1 A | certo |
| `X = v(..., tipo='b')`, escolha pela **instância** | 1 A | **10 A, sem erro nem aviso**; igual pelo editor |
| `X = f(..., N=3)`, com `N` estrutural e um `for` | 3 A | **1 A, sem aviso** |
| `constants` do submodelo calculada de um parâmetro, `X = d(..., P=40)` | 2 A | **0,5 A, sem aviso** |
| A mesma conta escrita no argumento ou no script `init` | 2 A | certo |
| `variants` escrito dentro de um `case` de outro `variants` | erro ou resultado certo | corrente nula, só o aviso W201 de parâmetro sem uso |

A causa das três primeiras falhas é comum: a elaboração gera **uma** versão de cada submodelo, com os valores padrão, e todas as instâncias
a usam. A linguagem ([README](evlm/README.md)) descreve o contrário, então isto é defeito, e não recurso futuro.

Outras lacunas:

- **Símbolo escrito e perdido.** `symbol = box(width=, height=)` e os desenhos de `external` passam no validador, mas
  `compile-fastsim.js` guarda só o rótulo e o lado e a ordem dos pinos. Copiar o componente para uma biblioteca **apaga** tamanho e desenhos.
- **Porta condicional** (`output(when=...)`) aparece no símbolo mesmo com a condição falsa.
- **Cópia para biblioteca** recusa, com aviso, `variants`, parâmetro estrutural e parâmetro de modelo ([EVLIB.md](EVLIB.md), seção 3).
- **Rótulo por idioma:** `label=text(...)` num parâmetro é aceito pelo leitor e descartado na cópia.
- **Cores de desenho** são só `#rrggbb`: um símbolo assim não acompanha o tema escuro.
- **Porta agrupada:** `electrical(size=3)` ainda não é simulada (E116).
- **Região SEP:** um componente personalizado conta como compatível com qualquer análise; `compatibility('sub.x', …)` devolve `ok`, até para fluxo
  de potência.
- **Campo novo no `.evlib`:** uma linha desconhecida no cabeçalho torna a **biblioteca inteira** ilegível. Todo campo novo precisa de regra de versão (4.4).

### 2.3 Infraestrutura a reutilizar

| Necessidade | Reutilizar | Não criar |
|---|---|---|
| Desenhar o símbolo | `drawing.js`, `canvas-drawing.js` e o formato `{elements, bbox, pins}` de `block-symbols.js` | outra linguagem gráfica |
| Ícone e miniatura | o próprio símbolo, reduzido | imagens soltas |
| Trocar tipo ou nível | contratos `variants`, `levels`, `portCarry` do registro | conversor paralelo |
| Transferir entre regiões | `transfer.js`, `transfer-apply.js` | regras próprias de componente personalizado |
| Representação | `port-profile.js` e a `representation` da região | segundo seletor de representação |
| pu e bases | `region-conversions.js` | unidades próprias da biblioteca |
| Distribuição | gerenciador, link e IndexedDB atuais | loja, conta ou servidor |

O [plano da EVLM](evlm/PLANO.md) já prevê parte disto: a etapa 11 (símbolo com `external`, desenhos e portas com `when=`) é a base de S1 e C1, e a
etapa 12 (`variants`, com a troca mudando a simulação) é o que F1 completa para as instâncias. Este documento detalha as duas e não abre outro caminho.

### 2.4 PRs abertas que se cruzam com este plano

Consulta de 22/12/2026.

| PRs | O que trazem | Consequência aqui |
|---|---|---|
| #643 e #663 (documentais) | paleta por contexto, botão Conversores, HVDC | decisões reutilizadas, sem reabrir |
| #647, #648, #649 | auditoria de compatibilidade, recusa na inserção, paleta acessível | P1 usa `classifyType`: hoje um componente personalizado é `unclassified`, aceito mas não verificado |
| #638, #646 | grupos ABC na EVLM e portas agrupadas de modelos | P1 e P2 dependem delas |
| #635, #641, #644, #645, #651 a #654, #656, #660 | falta, linha, barra, chaves, inserção por contexto, ZIP | mexem em `submodel.js` e `fastsim-view.js` |
| #636, #650 | pu e % no campo | P1 reutiliza |
| #662 | condutores CC e bases da zona CC | base dos perfis HVDC |
| #661, #537 | Lecture | consome o componente pronto; nenhuma mudança necessária |

Arquivos disputados: `fastsim-view.js` (#644, #645, #651, #654), `submodel.js` (#635, #641, #651, #654, #660), `compile-fastsim.js` (#636, #638,
#646) e `expand.js` (#638). A seção 8 põe o código novo em módulos próprios e deixa só a chamada nesses arquivos.

## 3. Arquitetura proposta

Toda esta seção é **[Proposta]**.

### 3.1 As quatro escolhas

| Escolha | Quem decide | Muda a netlist | Muda portas | Muda o resultado |
|---|---|:-:|:-:|:-:|
| 1. Tipo ou topologia | usuário | sim | pode | sim |
| 2. Nível de modelagem | usuário | sim | não | sim, dentro da validade do nível |
| 3. Variante do símbolo | usuário | não | só a posição | **nunca** |
| 4. Representação | a Região SEP | não | agrupa | **nunca** |

As duas primeiras usam o `variants` que já existe, **um bloco por escolha**, lado a lado. Dois blocos independentes já funcionam no modelo principal.
Quando a combinação não é livre (o NPC sem o nível detalhado, por exemplo), `requirements` declara a restrição e o Inspetor
desabilita a opção com a mensagem.

### 3.2 Resolvedor por instância

Uma função pura, sem DOM, em módulo novo (`assets/js/evlm/resolve-instance.js`, nome sugerido):

`resolver(definição, parâmetros, contexto) → {chave, netlist, portas, símbolo, campos, diagnósticos}`

- **Chave de elaboração:** só parâmetros que mudam a topologia entram nela. Duas instâncias com a mesma chave compartilham a mesma elaboração; os
  demais valores continuam numéricos, sem nova compilação.
- **A definição é uma só.** As versões elaboradas são derivadas, ficam em memória e nunca vão para o arquivo nem para a biblioteca.
- **`constants`** passa a ser avaliada com os valores de cada instância.
- **Limite** de versões por modelo, para que um `for` com tipos diferentes não esgote a memória.

### 3.3 Símbolo

- **Dados, e não código:** elementos com números finitos e lista fechada de tipos, criados com `createElementNS`. O texto do arquivo nunca vira marcação.
- **Mesmos elementos** no Canvas, na miniatura, na paleta e na exportação vetorial.
- **Cores por papel:** `ink`, `muted`, `accent` e `fill`, que seguem o tema. `#rrggbb` continua valendo para quem quer cor fixa.
- **Peças prontas:** `glyph('igbt', ...)` desenha o símbolo nativo dentro do símbolo do componente, para manter a mesma aparência e escrever menos.
- **Pinos** ficam na grade de 10 px. A posição explícita é opcional; sem ela vale o par lado e ordem de hoje.
- **Texto** pode citar parâmetros e LaTeX, pelo caminho de `display.text`, e continua de pé ao girar ou espelhar.
- **Símbolo ausente ou inválido** volta à caixa atual, com aviso. Nunca impede a simulação.

### 3.4 Edição do símbolo

**[Proposta, ver Decisão D2]** Dentro do submodelo, o Canvas ganha a alternância **Circuito | Símbolo**. No modo Símbolo aparecem a moldura, os pinos
arrastáveis e as ferramentas de desenho atuais; desfazer, copiar, alinhar à grade e exportar são os mesmos. Não há aplicativo novo.

### 3.5 Trocar uma opção sem perder trabalho

1. Portas de **mesmo nome** mantêm os fios. Para nomes diferentes, o autor declara a correspondência, como o `portCarry` dos nativos.
2. Porta que some com fio ligado: a troca avisa quais ligações sairão. **Desfazer** restaura tudo num passo.
3. Parâmetro que não vale na opção nova fica guardado e volta com ela.
4. Opção impossível fica visível, desabilitada e com o motivo.
5. Uma troca é um só comando, também quando feita em várias instâncias selecionadas.

![Maquete do Inspetor com seletores](images/componentes-personalizados/inspetor.svg)

### 3.6 Região SEP

- O componente **declara** onde pode ser usado, e a declaração é **conferida**: cada peça do `case` ativo precisa aceitar a análise.
  Uma declaração que as peças não sustentam é erro na biblioteca, e não confiança no autor.
- Sem declaração, o componente **não entra na região**: a paleta o mostra bloqueado, e a inserção explica que ele deve ficar fora dela (**[Decisão D5]**; a #647 hoje aceita sem verificar).
  A região atende principalmente estudos fasoriais; o circuito detalhado, com chaves e controle, fica do lado de fora, em EMT.
- **Conversor EMT–fasorial:** o lado de fora se liga à região por um bloco explícito, que permite simular as duas partes juntas (co-simulação). É um item
  novo, do plano da Região SEP, e não deste. Hoje [PLANO-REPRESENTACAO-UNIFILAR-SEP.md](evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md) (D7) o prevê num sentido só, no
  início, e a etapa H de [PROPOSTA-REGIAO-SEP.md](evlm/PROPOSTA-REGIAO-SEP.md) trata dos dois sentidos.
- A mesma regra de `regions.js` serve à paleta e à inserção; este plano só fornece os dados do componente.
- Portas unifilares usam a mesma notação de condutores das PRs #638, #646 e #662: `ABC`, `ABCN`, e em CC `PR`, `PN` e `PMN`. CA e CC nunca se ligam direto.
- ABC, sequência positiva e 012 vêm da região. O componente não escolhe a própria representação.
- **Conversores (botão da #643)** adapta a fronteira de uma região. **Estação conversora** transforma CA em CC. São coisas diferentes e ficam com nomes diferentes.

### 3.7 Catálogo oficial

**Sem prioridade por ora (D8).** Os componentes nativos continuam sempre na paleta, e a pessoa inclui outros por arquivo `.evlib`. O desenho abaixo fica guardado
para quando o autor quiser retomá-lo.

- **Arquivos:** `assets/libraries/<nome>.evlib` e `assets/libraries/index.json`, gerado por script a partir dos cabeçalhos. O `check.mjs` confere índice, resumo e versão.
- **Carga:** o índice é pedido ao abrir a aba Catálogo, e a biblioteca ao instalar. Nada entra na abertura da página.
- **Instalada**, fica no IndexedDB e funciona sem internet, como as outras.
- **Externas:** entradas do índice que apontam para um link fixado num *commit*, com `sha256`. Aceitar uma entrada é revisar uma PR; não há conta nem servidor.
  O arquivo continua no repositório do autor.
- **Atualização:** o gerenciador compara versões ao abrir a janela e só troca com autorização. As cópias já colocadas nos circuitos não mudam sozinhas.
- **Confiança:** «Oficial» quer dizer revisada no repositório do EEVL. «Externa» quer dizer só listada, com autoria e licença visíveis.

![Maquete do catálogo](images/componentes-personalizados/catalogo.svg)

### 3.8 Biblioteca nativa ou instalável

Fica **nativo** o que tem equação própria no motor, precisa de desempenho ou é base de muitos outros: chaves, máquinas, transformadores, PLL (`srf`,
`sogi`, `dsogi`), transformadas, PWM, `pv_generator`, `cpl`. Vira **biblioteca** o que é montagem dessas peças: conversores, controles completos,
estações e casos didáticos. Um componente de biblioteca **usa** a peça nativa e nunca a reescreve.

| Estudo de caso | Peças existentes | Falta |
|---|---|---|
| Buck, Boost, Buck-Boost, ponte H | chaves, diodos, L, C, PWM, fontes controladas | F1, C2 |
| Inversor de 2 níveis, NPC, tipo T | chaves, diodos, PWM, `abc2dq` | F1, C2, C3; PWM multinível como montagem |
| DAB | transformador e chaves; já há o exemplo `dab-battery` | F1 |
| Grid-following e grid-forming | PLL nativa, transformadas, `tf`, `integrator` | controle como peça trocável |
| LCC de 6 e 12 pulsos | tiristores, `transformer3ph`; exemplos `rectifier-12-pulse` e `rectifier-12-pulse-scr` | modelo médio e de regime permanente |
| VSC-HVDC | conversores acima | PRs de SEP para CC (#662 e seguintes) |
| MMC | `for` e chaves | F1; medir o custo por número de submódulos antes de prometer o nível detalhado |

**Quatro níveis num só componente** (permanente, médio, chaveado, detalhado) são viáveis com `variants`. As portas ficam iguais nos quatro, e a
ajuda diz o que cada nível não representa. O exemplo 4.1 já compara dois níveis. O nível **permanente** só vale onde existe análise de regime
para ele; no FastSim atual isso ainda depende das análises da Região SEP.

## 4. Exemplos de sintaxe

### 4.1 Funciona hoje

Trecho executado neste estudo: entrada de 48 V, razão cíclica 0,25, carga de 2 Ω, passo de 0,2 µs.

```
model buck
  title = text(pt_BR='Conversor Buck', en='Buck converter', es='Convertidor Buck')
  ports
    vi = electrical(label='Entrada')
    ref = electrical(label='Retorno')
    vo = electrical(label='Saída')
    d = input(label='Razão cíclica')
  end
  parameters
    level = param('switched', choices=['switched', 'averaged'], label='Nível de modelagem')
    L = param(100e-6, unit='H', min=0, label='Indutância')
    C = param(100e-6, unit='F', min=0, label='Capacitância')
    fsw = param(50e3, unit='Hz', min=1, when=level == 'switched', label='Frequência de chaveamento')
  end
  variants level
    case 'switched'
      netlist
        CAR = carrier(y=c, f=fsw, min=0, max=1)
        PWM = pwm(m=d, c=c, g=g, gn=gl)
        S1 = switch(p=vi, n=sw, g=g)
        S2 = switch(p=sw, n=ref, g=gl)
      end
    case 'averaged'
      netlist
        VI = voltmeter(p=vi, n=ref, v=v_in)
        MV = product(u1=d, u2=v_in, y=v_sw)
        MI = product(u1=d, u2=i_l, y=i_in)
        E1 = vcontrolled(p=sw, n=ref, u=v_sw)
        G1 = icontrolled(p=vi, n=ref, u=i_in)
      end
  end
  netlist
    AL = ammeter(p=sw, n=x, i=i_l)
    L1 = inductor(p=x, n=vo, L=L)
    C1 = capacitor(p=vo, n=ref, C=C)
  end
end
```

| Medida na saída | Chaveado | Médio |
|---|---|---|
| Média final | 11,993 V | 11,999 V |
| Pico da partida | 17,316 V | 17,332 V |

A média móvel de um período das duas curvas difere no máximo 0,027 V. **O nível só foi trocado mudando o valor padrão no texto**: escolhê-lo na instância cai no
defeito da seção 2.2.

### 4.2 Proposta: símbolo próprio

O leitor atual **recusa** as partes novas (erros E101 e E104).

```
external
  symbol = box(width=120, height=80, label='Buck')
  vi = pin(side='left', order=1)
  ref = pin(side='left', order=2)
  vo = pin(side='right', x=120, y=20)                      % novo: posição explícita, na grade
  d = pin(side='bottom', order=1)
  S = glyph('switch', at=[30, 20])                         % novo: símbolo nativo como peça
  L1 = line(points=[10 60; 110 60], color='ink')           % novo: cor por papel
  N1 = note(at=[60, 72], text='$f_s$ = {fsw}', when=level == 'switched')   % novo: condição

  single = box(width=80, height=60, label='CC/CC')         % novo: moldura da representação unifilar
  T1 = line(points=[0 60; 80 0], view='single')            % novo: desenho só dessa representação
end
```

`single` é o nome que a região já usa para o unifilar. Sem ele, o componente usa o símbolo convencional. O ícone da paleta é o próprio
símbolo reduzido; uma moldura `icon`, do mesmo modo, só é precisa quando ele fica ilegível.

**Por que não uma seção nova `external single`:** testado neste estudo, um cabeçalho de seção desconhecido (E113) torna a **biblioteca inteira** ilegível num EEVL
antigo. Com argumentos novos dentro de `external`, a biblioteca abre e só o componente que os usa é recusado.

### 4.3 Proposta: papel do seletor e perfil SEP

```
parameters
  topology = param('two_level', choices=['two_level', 'npc', 't_type'], role='topology',
                   labels={two_level: 'Dois níveis', npc: 'NPC', t_type: 'Tipo T'})
  level = param('switched', choices=['averaged', 'switched'], role='level')
  style = param('leg', choices=['leg', 'block'], role='symbol')
end
ports
  ac = electrical(size=3, conductors='ABC')                % sintaxe das PRs #638 e #646
  dc = electrical(size=2, conductors='PN')                         % identidade CC da PR #662; a sintaxe na EVLM falta definir
  o = electrical(when=topology ~= 'two_level')             % existe; falta sair do símbolo
end
requirements
  r1 = region(analyses=['transient'], representations=['abc', 'single'])   % novo
end
```

`role` só diz ao Inspetor **como mostrar** (miniaturas, barra ou lista) e o que a troca pode afetar. Um `role='symbol'` usado numa netlist é erro.

### 4.4 Proposta: `.evlib`

```
evlib 1
library conversores_cc
  title = text(pt_BR='Conversores CC-CC', en='DC-DC converters', es='Convertidores CC-CC')
  id = 'eevl.conversores-cc'
  version = '1.0.0'
  license = 'MIT'
  extras = {category: 'power-electronics', institutions: ['…'], keywords: ['buck', 'boost']}   % novo
  model buck
    …
  end
end
```

- **Um só campo novo**, `extras`, reúne o que o catálogo precisa. O leitor passa a **ignorar com aviso** chaves desconhecidas dentro dele, e assim campos
  futuros não quebram versões antigas.
- Um componente que usa sintaxe nova fica desabilitado **sozinho**, com o motivo, num EEVL que não a conhece, desde que a novidade não mude a gramática (4.2). As demais entradas continuam.
- `evlib 2` fica reservado para mudança incompatível. Este plano não precisa dela.
- **Spice:** o mesmo `external` ao lado da cerca `spice`. O desenho é comum e o comportamento elétrico continua no `.subckt`.

## 5. Figuras

As maquetes das seções 1, 3 e 8 e os símbolos abaixo são desenhos originais e ilustrativos. Não são capturas de tela.

![Caixa atual, símbolo convencional e símbolo unifilar](images/componentes-personalizados/simbolos.svg)

## 6. Alternativas comparadas

### 6.1 Linguagem do símbolo

| Alternativa | A favor | Contra | Escolha |
|---|---|---|---|
| Ampliar `external` | já está na linguagem; seguro por construção; editável no Canvas | precisa de algumas primitivas | **recomendada** |
| Aceitar SVG filtrado | aproveita desenhos prontos | filtro é superfície de ataque; não segue tema nem parâmetros | não |
| Funções de desenho em JavaScript | flexível | execução arbitrária, proibida | não |
| Imagem raster | já existe | não é vetorial; ruim em artigo | só como complemento |

### 6.2 Escolhas por instância

| Alternativa | A favor | Contra | Escolha |
|---|---|---|---|
| Elaborar por chave, com memória | uma definição; motor intocado; serve também a `for` e modelo trocável | o editor guarda definição e versão elaborada | **recomendada** |
| Levar `variants` ao motor | troca dentro do motor | muda o núcleo numérico e o Spice não aproveita | não |
| Um tipo por opção | simples de ligar ao seletor atual | duplica definições e multiplica combinações | não |

### 6.3 Edição do símbolo

| Alternativa | A favor | Contra | Escolha |
|---|---|---|---|
| Modo Símbolo no Canvas | reutiliza ferramentas, desfazer e exportação | um modo a mais | **recomendada** |
| Editor separado | tela limpa | contraria a Decisão 19 e duplica o editor | não |
| Só texto | nenhum trabalho de interface | difícil para professores | já vem com S1, como primeira entrega |

### 6.4 Catálogo

| Alternativa | A favor | Contra | Escolha |
|---|---|---|---|
| Pasta estática com índice gerado | sem servidor; funciona na PWA; revisão por PR | cresce com o repositório | **recomendada** |
| Repositório separado | não aumenta o principal | outra origem, outra manutenção | reavaliar se crescer |
| Busca no GitHub | descobre sozinho | depende de API e limites; sem revisão | não |

## 7. Matriz de compatibilidade

✓ funciona; ◐ com limite; ✗ não; **P** proposto aqui; **D** depende de PR aberta.

| Recurso | FastSim hoje | Spice hoje | Biblioteca hoje | Depois deste plano |
|---|:-:|:-:|:-:|---|
| Tamanho e desenhos em `external` | ◐ lidos e perdidos | ✗ | ✗ apagados | P nos três |
| Tema claro e escuro no símbolo | ◐ só a caixa | ✓ caixa | ◐ | P por papel de cor |
| Girar e espelhar | ✓ caixa | ✓ caixa | ✓ | P com desenhos |
| Exportação vetorial | ✓ | ✓ | ✓ | igual, com o símbolo novo |
| `variants` pelo valor padrão | ✓ | ✗ | ✗ recusado | P no FastSim e na biblioteca |
| `variants` pela instância | ✗ silencioso | ✗ | ✗ | P no FastSim |
| Parâmetro estrutural pela instância | ✗ silencioso | ✗ | ✗ recusado | P no FastSim |
| Modelo trocável `component(...)` | ◐ | ✗ | ✗ recusado | P, com as peças incluídas na cópia |
| Porta condicional no símbolo | ✗ | ✗ | ✗ | P |
| Portas agrupadas ABC | D | ✗ | ✗ | P depois da #646 |
| Símbolo unifilar próprio | ✗ | não se aplica | ✗ | P |
| Portas e bases CC | D | não se aplica | ✗ | depois da #662 |
| Arquivos `.evlm`, `.evlib` e `.json` atuais | ✓ | ✓ | ✓ | iguais; onde o defeito 2.2 atua, o resultado passa a ser o escrito |

A última linha merece atenção: corrigir o defeito **muda o resultado** de um arquivo que hoje escolhe tipo na instância. Antes da correção, F0 passa a avisar.

## 8. Plano de implementação

Cada PR parte da `main`, traz testes, três idiomas e documentação do que muda, e serve sozinha.

| PR | Conteúdo | Tamanho | Arquivos principais | Situação |
|---|---|---|---|---|
| **F0** | Avisar, em vez de ignorar: tipo, estrutural ou constante de instância que não será usado; `variants` dentro de `case`; desenho de `external` que será perdido | pequeno | `evlm/validate.js` | **feito** (#671) |
| **F1** | Resolvedor por instância: `variants`, estrutural, `component(...)` e `constants`; retira os avisos que deixam de valer | grande | módulo novo; chamada em `expand.js` e `compile-fastsim.js` | **feito** (#671) |
| **S1** | Ler, guardar, desenhar e copiar para a biblioteca o `external` que a linguagem **já aceita** | médio | módulo novo de símbolo; `component-library.js` | **feito** (#681) |
| **S2** | Primitivas novas, cores por papel, `glyph`, ícone, condição e exportação; uso no Spice | médio | módulo de símbolo; `language.js` | **parcial**: cores por papel, `when=`, pino em lugar escrito (S2a, #853), `glyph` e texto com `{parâmetro}` (S2b, #855) e ícone próprio da paleta (S2c, #859) feitos; falta o uso no Spice, **bloqueado por decisão** (25/12/2026): o bloco `spice_subckt` desenha por primitivas (`chipSymbol`), não pelo renderizador do Canvas, e falta decidir que desenhos ele aceita (notas com LaTeX? glyphs do FastSim, que não existem no Spice?) e como o símbolo vai no netlist (`* @block`) |
| **S3** | Modo Símbolo no Canvas | médio | editor compartilhado | **feito** (#731) |
| **C1** | Portas condicionais no símbolo; `labels` e rótulos por idioma | pequeno | `submodel.js` | **feito** (#831) |
| **C2** | `role` no Inspetor com miniaturas; biblioteca aceita `variants`, estrutural e modelo trocável | médio | `param-window.js`, `inspector.js` | **feito** (#830, #852) |
| **C3** | Troca que preserva fios e parâmetros, diagnóstico e um só desfazer | médio | `submodel.js`, `commands.js` | **feito** (#831) |
| **L1** | `extras`, índice gerado, aba Catálogo, busca e atualização | médio | `component-library/`, `ui/component-library-panel.js` | adiada: sem bibliotecas oficiais o catálogo nasceria vazio (decisão de 25/12/2026) |
| **P1** | Perfil SEP declarado e conferido; componente sem perfil fica fora da região, com o motivo | médio | `regions.js`, depois da #647 | **feito** (#694, #715) |
| **P2** | Moldura `single` e portas agrupadas de componente | médio | `port-profile.js`, depois da #646 | falta; **bloqueada por decisão** (25/12/2026): a #646 entrou pela #671 só no texto (uma porta por condutor, `bus.A`), mas no desenho a porta agrupada de um submodelo não aparece (nem componente de porta dentro dele, nem pino de feixe na instância); falta decidir como ela é desenhada, no núcleo do editor |
| **B1** | Biblioteca CC-CC (Buck, Boost, Buck-Boost, ponte H) com dois níveis e testes numéricos | médio | `assets/libraries/` | em espera (D8) |
| **B2+** | Uma PR por família: inversores, DAB, controle com rede, LCC, VSC-HVDC, MMC | médias | `assets/libraries/` | em espera (D8) |

F1 pode ser dividida: primeiro `constants`, depois `variants` e estrutural, por fim `component(...)`.

## 9. Dependências

![Ordem das PRs](images/componentes-personalizados/ordem-das-prs.svg)

- **F0 e F1 têm prioridade.** Nenhuma biblioteca oficial entra no catálogo antes de F1: um seletor que não muda a simulação não pode ser distribuído.
- **Em paralelo:** S1 e o código de L1, com o catálogo ainda vazio. Quase não tocam nos arquivos disputados pela SEP.
- **F1** mexe em `expand.js` e `compile-fastsim.js`: melhor depois da #638 e da #646, ou combinada com quem as conduz.
- **C1 e C3** mexem em `submodel.js`: depois da pilha #635, #641, #651, #654 e #660.
- **P1 e P2** só depois da aprovação da #643 e do merge da #647 e da #646.
- **VSC-HVDC e LCC em região CC** esperam as próximas fatias da #662. A versão EMT de cada conversor não espera.
- **Lecture** não bloqueia nem é bloqueada: a aula incorpora o circuito, que já leva a cópia do componente.

## 10. Critérios de aceitação e testes

| Tema | Critério |
|---|---|
| Equivalência numérica | Componente e circuito montado à mão com as mesmas peças e passo: mesma netlist achatada, salvo os nomes, e diferença até `1e-9` relativo |
| Escolha por instância | Os sete casos da seção 2.2 viram testes. Mais um caso com **duas instâncias** do mesmo modelo no mesmo circuito, uma padrão e outra com `tipo='b'`: corrente, parâmetro estrutural, constante derivada e portas de cada uma. Repetir com a ordem de declaração invertida e depois de salvar e reabrir, para detectar reuso indevido da primeira versão elaborada |
| Símbolo neutro | Trocar símbolo ou representação não muda a netlist compilada |
| Níveis | Cada nível declara a grandeza comparada, a janela e a tolerância. Nenhum número é escrito sem o teste que o produz |
| Ida e volta | `.evlm` → biblioteca → `.evlib` → circuito → `.evlm` preserva símbolo, seletores, portas, textos e referências |
| Topologia | Trocar e desfazer devolve o mesmo documento; fios de portas de mesmo nome não mudam |
| Versões | `.evlib` atual abre igual; arquivo com sintaxe futura desabilita só o componente que a usa |
| Navegador | Desenhar, girar, exportar SVG, trocar tipo, instalar do catálogo, atualizar e reabrir sem rede, em Chrome, com tema claro, escuro e largura de celular |
| Desempenho | [Carga das páginas](validation/carga-das-paginas.md) repetida: a abertura não pede o índice, e a diferença fica dentro da variação medida. Elaboração medida com 1, 10 e 100 instâncias e com MMC de tamanho crescente |
| Segurança | Arquivos hostis: marcação no texto, número não finito, milhares de elementos, recursão, cor inválida, endereço em imagem |
| AI Connection | `evlm.catalog` descreve a sintaxe nova, `evlm.validate` devolve os mesmos avisos e `evlm.simulate` aceita o tipo pela instância. Nenhuma ferramenta nova |
| Lecture | Um circuito com componente personalizado abre na aula sem a biblioteca instalada |

## 11. Riscos técnicos

| Risco | Resposta |
|---|---|
| F1 muda resultados de arquivos existentes | F0 antes, avisando; nota no changelog; testes com os exemplos do repositório |
| Muitas versões elaboradas | chave só com parâmetros estruturais, memória e limite com mensagem |
| Conflito com as PRs de SEP | módulos novos, PRs pequenas, ordem da seção 9 |
| Símbolo bonito com modelo errado | aba de ajuda diz o que cada nível representa; selo «Externa» |
| Autor declara compatibilidade falsa | a declaração é conferida pelas peças do `case` |
| Arquivo hostil | dados com limites, sem marcação, sem rede, sem execução; scripts continuam no Worker atual |
| Catálogo desatualizado ou enorme | índice gerado e conferido em CI; medição de tamanho por PR |
| MMC detalhado lento | medir antes; oferecer só o médio se não servir |
| Linguagem crescer demais | cada item novo precisa de um caso da seção 3.8 que não se resolva sem ele |

## 12. Decisões do autor

Respondidas pelo autor em 22/12/2026, salvo a D9, que segue a recomendação e ainda não foi perguntada.

| | Pergunta | Recomendação | Decisão |
|---|---|---|---|
| **D1** | O pedido atual traz de volta bibliotecas oficiais, retiradas pela Decisão 16. Ela passa a valer só como «não obrigatórias»? | Sim: o catálogo existe, e nada vem instalado | **Sim.** Os componentes de sempre continuam na paleta, e a pessoa pode incluir outros |
| **D2** | O **modo Símbolo no Canvas** respeita a Decisão 19 (sem editor próprio)? | Sim, por ser o mesmo Canvas | **Sim**, no mesmo Canvas |
| **D3** | Corrigir as escolhas por instância antes de qualquer símbolo ou catálogo, sabendo que o resultado de arquivos afetados muda? | Sim, com F0 avisando antes | **Sim.** Feito: F0 e F1 na `main` |
| **D4** | Nomes na linguagem: `single`, `icon` e `view` em `external`; `glyph`, `role`, `labels`, `extras` | Como estão; mudar agora é barato | **Como estão** |
| **D5** | Componente sem declaração numa Região SEP: aceito só em EMT ou aceito sempre com aviso? | Só em EMT, com o mesmo motivo de bloqueio na paleta e na inserção (#643, seção 4.3) | **Nem um nem outro:** não pode ser colocado na região; o aviso diz que é para fora dela. Um conversor liga EMT e fasorial (seção 3.6) |
| **D6** | Bibliotecas externas no catálogo entram por PR no repositório? | Sim, com *commit* e `sha256` fixados | **Sim**, com aprovação do autor |
| **D7** | Licença das bibliotecas oficiais e quem assina a revisão técnica de cada uma | Decisão do autor; sem recomendação | **MIT**, com pedido de citação. Revisão pelo autor ou por colega que ele indicar |
| **D8** | Primeira biblioteca de referência | CC-CC, por não depender da SEP | **Nenhuma no momento:** bibliotecas oficiais não são prioridade |
| **D9** | O nível «permanente» fica fora até existir análise de regime fora da SEP? | Sim | **Sim:** o nível permanente fica fora (25/12/2026) |
| **D10** | Referências científicas de cada componente | Só as que o autor fornecer ou conferir; este plano não cita trabalhos | **Só as que o autor fornecer ou conferir** |

Ordem decidida em 25/12/2026: parte de miniaturas do **C2** (feita, #852), depois **S2** (S2a, S2b e S2c feitas; falta o uso no Spice) e **P2** (moldura unifilar). O uso no Spice e o P2 esperam decisões do autor (tabela da seção 7). L1, B1 e B2+ esperam o autor retomá-las (D8).
