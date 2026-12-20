# Proposta de `table` nativo para varreduras e análise de resultados

**Estado:** proposta para revisão. Os exemplos mostram a API desejada. Esta PR é documental e não habilita funções novas. A referência do estado atual é a [main em 84de982](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/tree/84de9821129a1714873c229d3c7cfbdba14dc81f).

## 1. Objetivo e dependências

Cada linha identifica um ensaio ou uma configuração de simulação. As colunas guardam parâmetros, escolhas de componentes, condições experimentais e métricas com nomes e tipos próprios. O usuário deve conseguir selecionar as melhores configurações, rastrear a origem de cada resultado e exportar uma tabela para outra ferramenta. O tipo será nativo do EEVL Scripts, sem pacote adicional, backend ou requisito de conexão.

O [runtime](SCRIPT-RUNTIME.md) já oferece matrizes, estruturas 1×N, `readmatrix`, `writematrix`, `validate` e `simulate`. O [parfor](SCRIPT-PARFOR.md) ainda recusa simulações. Os [modelos substituíveis](evlm/PROPOSTA-MODELOS-SUBSTITUIVEIS.md) definem o descritor que esta proposta pretende consumir. A primeira entrega de tabelas deve funcionar sem o suporte a descritores no Scripts e sem simulação paralela.

## 2. Dois tipos de varredura

**Casos definidos pelo usuário.** `table` alinha linhas existentes. O exemplo abaixo especifica três pares de parâmetros. As unidades são H e F.

```matlab
L = [1; 2; 3] * 1e-3;
C = [100; 220; 470] * 1e-6;
Casos = table(L, C);
```

**Produto cartesiano.** `combinations` gera todas as configurações. Cada argumento deve ser um vetor ou uma lista de descritores. O último fator varia mais rápido. Repetições são preservadas. Um fator vazio produz zero linhas com o esquema definido.

```matlab
L = (1:10) * 1e-3;
C = (1:5) * 100e-6;
fsw = (10:10:100) * 1e3;
Casos = combinations(L, C, fsw);  % 500 linhas
```

| Linha | L (mH) | C (µF) | fsw (kHz) |
| ---: | ---: | ---: | ---: |
| 1 | 1 | 100 | 10 |
| 2 | 1 | 100 | 20 |
| 11 | 1 | 200 | 10 |
| 500 | 10 | 500 | 100 |

Calcular a cardinalidade e o custo de todas as colunas antes de alocar. Rejeitar produtos acima dos limites de memória do runtime ou da faixa de inteiros seguros com diagnóstico de fatores, linhas previstas e limite. Uma API em lotes para grades maiores fica para avaliação posterior.

## 3. Contrato de dados e indexação

- Uma tabela tem altura explícita, nomes ordenados e únicos e uma sequência de colunas. Cada variável tem N linhas e pode ter largura própria. `width(T)` conta variáveis. `height(T)`, `size(T)`, `istable(T)` e `T.Properties.VariableNames` expõem o esquema. Reservar `Properties` no espaço de nomes das variáveis da tabela.
- Inferir nomes de argumentos identificadores simples nos dois modos de execução. Para expressões usar `Var1`, `Var2` etc. na posição correspondente. Aceitar `'VariableNames'` explícito. Rejeitar nomes repetidos, incompatíveis com o acesso por ponto ou em quantidade incorreta. Preservar cabeçalhos originais ao importar com normalização solicitada.
- `table` exige alturas iguais, sem replicação automática. Um vetor numérico 1×N representa uma linha de uma variável multicoluna. Para N casos numéricos, usar N×1. Em `combinations`, ambas as orientações representam N níveis de um fator.
- Incluir reais, complexos e lógicos na base. Acrescentar arrays de strings, células e estruturas por etapas. Matrizes de tamanho variável por ensaio ficam em células. Para uma coluna de estruturas, adaptar internamente o vetor 1×N do Scripts para N registros. A seleção de uma linha recupera uma estrutura escalar. Preservar a orientação pública do vetor de estruturas.
- Uma coluna de componentes reutiliza o envelope `model/1` com `source`, `ref`, `params` e `pins`. Componentes distintos podem ter parâmetros internos diferentes. A compatibilidade de portas e `choices` cabe ao resolvedor EVLM. Nunca compartilhar estado de simulação entre linhas.

| Expressão proposta | Resultado |
| --- | --- |
| `T.L` | Valor da variável L |
| `T(k,:)` e `T(mascara,:)` | Tabela com as linhas selecionadas, inclusive zero ou uma |
| `T(:,{'L','C'})` | Tabela na ordem de variáveis solicitada |
| `T{:,{'L','C'}}` | Matriz quando os tipos e dimensões permitem concatenação sem perda |
| `T.Pdc = T.Vdc .* T.Idc` | Criação ou substituição de coluna com altura conferida |
| `[A B]` e `[A; B]` | Junção horizontal por posição com nomes distintos ou empilhamento com esquema compatível |
| `table2struct(T)` | Um registro por linha, em array 1×N do Scripts |
| `struct2table(S)` | Uma linha por registro, preservando os nomes dos campos |

Documentar as diferenças em relação ao MATLAB, sobretudo a orientação dos arrays de estruturas. Não confundir posição de linha com identidade de ensaio. Em filtros, ordenações e junções, manter uma coluna de identificação explícita.

## 4. Exemplo de seleção de componentes

Contrato do exemplo futuro: `buck.evlm` aceita `SwitchModel` e `fsw`, oferece os dois candidatos no contrato da chave e grava `Ploss` em W e `Tj` em °C. Os valores de perda abaixo representam a média temporal no intervalo gravado. Usar uma janela de regime explicitamente definida quando se pretende excluir a partida.

```matlab
SwitchModel(1) = component('mosfet', 'Ron', 0.05);
SwitchModel(2) = component('igbt', 'Vce0', 1.2);
fsw = [20 40 80] * 1e3;
Entradas = combinations(SwitchModel, fsw);
N = height(Entradas);
Caso = (1:N)';
Perda_W = zeros(N,1);
Tmax_C = zeros(N,1);

for k = 1:N
    p = table2struct(Entradas(k,:));
    r = simulate('buck.evlm', p);
    t = r.t;
    if isfield(r.time, 'Ploss')
        t = r.time.Ploss;
    end
    Perda_W(k) = trapz(t, r.signals.Ploss) / (t(end) - t(1));
    Tmax_C(k) = max(r.signals.Tj);
end

Resultados = [table(Caso) Entradas table(Perda_W,Tmax_C)];
Aptos = Resultados(Resultados.Tmax_C < 100,:);
Ranking = sortrows(Aptos, 'Perda_W');
head(Ranking, 3)
```

A tabela `Entradas` contém exclusivamente parâmetros da raiz EVLM. Identificadores, comentários e métricas ficam fora de `p`. Os seis casos devem corresponder às seis chamadas explícitas. Exigir pelo menos dois tempos distintos, dados finitos e base crescente para calcular a média. Uma execução sem `checks` apresenta `r.passed = []`, diferente de aprovação. O limite de 100 °C é um filtro ilustrativo do exemplo.

**Execução paralela futura.** Primeiro validar o caminho serial. Depois permitir a leitura de uma linha por iteração e a escrita em fatias numéricas pré-alocadas, mantendo o índice original, independentemente da ordem de conclusão. A montagem final da tabela ocorre fora do laço. A versão paralela deve encapsular a avaliação em função local e respeitar as regras de análise de independência. Até haver suporte no tradutor e no Worker, manter o diagnóstico atual para operações incompatíveis.

Por padrão, falhas interrompem a execução com número do caso e diagnóstico original. Não publicar uma linha incompleta com métricas zero. Interromper os Workers ao usar Stop e descartar respostas atrasadas. Uma política opcional de continuar após erro exigirá contrato próprio para estado e dados ausentes.

## 5. Arquivos, Workspace e análise experimental

- Importar CSV pela infraestrutura de arquivos do projeto. Definir delimitador, decimal, codificação, cabeçalho, aspas escapadas e política de ausentes. Diferenciar texto vazio, zero, falso e dado ausente. Testar o formato brasileiro com ponto e vírgula e vírgula decimal.
- Em `writetable`, rejeitar uma coluna sem representação CSV inequívoca com diagnóstico que indique seu nome. Para compartilhar o ranking, projetar colunas escalares e incluir o identificador do componente. Preservar à parte a configuração completa, modelo e revisão para repetir o ensaio. Não reduzir um descritor a texto silenciosamente.
- No Workspace, exibir dimensões, nomes, unidades quando disponíveis e tipos. Renderizar apenas a janela visível. Ordenar a visualização sem modificar a tabela original. Reutilizar os limites de resumo e snapshot da [execução](SCRIPT-EXECUTION.md).
- Implementar filtros, ordenação estável, resumos por grupo e junções por chave. Especificar tratamento de ausentes, empates e chaves repetidas. Comparar resultados experimentais e simulados por tempo com `timetable`, `retime` e `synchronize`. Exigir política declarada para tempos repetidos, extrapolação e interpolação. Usar retenção de ordem zero para comandos discretos quando solicitada. Não interpolar através de descontinuidades por padrão.

## 6. Implementação e critérios de aceite

Armazenar por coluna e reutilizar os buffers numéricos do runtime. Evitar um objeto JavaScript por linha numérica. Preservar semântica de valor ao selecionar e modificar colunas. Não destacar buffers ainda usados pelo script ao transferir dados entre Workers. Aplicar limites de tamanho também a colunas aninhadas. Cada etapa deve incluir testes em depuração e Fast Run, ajuda e mensagens nos três idiomas, conforme o escopo.

| PR | Entrega | Evidência de aceite |
| --- | --- | --- |
| A | Tipo, nomes, dimensões, acesso por ponto, índices numéricos e lógicos, concatenação | Alturas incompatíveis e nomes duplicados rejeitados. Cópias independentes e filtro vazio preservam esquema. |
| B | Strings, células, estruturas e indexação por nomes e chaves | Comparar variáveis multicoluna com células contendo matrizes. Exercitar estruturas 1×N e campos aninhados. |
| C | `readtable`, `writetable`, `table2struct`, `struct2table` | Ida e volta de CSV suportado e de registros com tipos preservados. Rejeição explícita de colunas incompatíveis. |
| D | `combinations`, `sortrows`, `head`, `tail`, `summary` | Conferir as 500 linhas contra laços aninhados, fatores vazios e produto grande demais antes da alocação. |
| E | Visualizador e integração com Workspace | Medir custo de abertura, rolagem, memória e restauração por Stop com dados grandes. |
| F | Descritores, `simulate`, `parfor` e AI Connection | Requer o suporte de cada subsistema. Comparar seis casos em série e paralelo, verificar associação por caso, cancelamento e isolamento A → B → A. |
| G | `groupsummary`, `join`, `rmmissing`, `fillmissing` | Exercitar chaves repetidas, grupos vazios, ordem e políticas de ausentes. |
| H | `timetable`, `retime`, `synchronize` | Alinhar duas bases conhecidas e verificar erro analítico, inclusive perto de degraus. |

Antes de liberar cada etapa, executar a suíte do projeto e comparar os casos aplicáveis com referências independentes. Registrar tempo e memória para 500, 10 mil e 1 milhão de linhas numéricas, quando couberem no limite configurado. Separar o tempo de construção, seleção, transferência e renderização do tempo do solver. As medições devem orientar os limites do navegador.
