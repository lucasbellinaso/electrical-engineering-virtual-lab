# parfor experimental no EEVL Scripts

Implementação inicial de paralelismo explícito, disponível em Run e Fast Run no
navegador. Base de desenvolvimento: `1eb6954` (PR #129). Não há conversão automática
de `for` ou de simulações sequenciais para execução paralela.

```matlab
n = 32;
a = linspace(0, pi, n);
y = zeros(1, n);
parfor i = 1:n
    t = sin(a(i));
    y(i) = t*t;
end
disp(y)
```

## Subconjunto aceito

- Região no nível principal do script, com intervalo `inicio:fim` ou
  `inicio:1:fim`. Limites inteiros, início positivo, fim não negativo e passo 1.
  `1:0` não executa iterações. Não aceita lista arbitrária de índices.
- Corpo com atribuições a temporários ou fatias `y(i)`, `Y(:,i)` e `Y(i,:)`, inclusive atribuições múltiplas. Uma atribuição por saída e iteração. Saídas reais double prealocadas, até 16.
- Entradas escalares reais/lógicas e matrizes reais, capturadas antes da região
  e somente para leitura. Funções, objetos/sistemas, structs e texto não são
  transportados. Cada iteração recebe temporários novos. Índice e temporários
  da região não são publicados no workspace externo; valores anteriores desses
  nomes permanecem intactos. Use as saídas para obter os resultados.
- Expressões numéricas e funções da lista explícita `PARFOR_PURE` em
  `translate/parfor.js`, incluindo trigonometria, FFT, operações matriciais e
  álgebra linear. Intermediários podem ser complexos, mas cada fatia deve receber um escalar real double ou, para linha/coluna, um vetor real de tamanho correspondente. Resultados NaN/Inf continuam possíveis conforme a
  operação; isso não equivale a uma solução física válida.

São rejeitados na tradução: dependências como `y(i)=y(i-1)+1`, leitura da própria
saída, reduções/acumuladores, alteração do índice, escrita em broadcast, índices
de saída calculados, laços/regiões aninhados, condicionais, break/continue/return,
declarações dentro da região, funções anônimas/handles, aleatoriedade,
gráficos, console, arquivos e funções fora da lista permitida. Um aviso numérico
emitido durante a iteração encerra a região com erro; não é descartado. Use `for`
para inspecionar esse caso. Não se adaptaram exemplos do autor para contornar
essas restrições.

Este é um subconjunto deliberado, não compatibilidade integral com MATLAB ou
GNU Octave. As referências de projeto são a documentação MathWorks sobre
[independência](https://www.mathworks.com/help/parallel-computing/ensure-that-parfor-loop-iterations-are-independent.html),
[variável do laço](https://www.mathworks.com/help/parallel-computing/loop-variable.html)
e [variáveis fatiadas](https://www.mathworks.com/help/parallel-computing/sliced-variable.html).
As restrições locais acima são mais estreitas e constituem o contrato disponível.

## Simulações em funções locais

O corpo de atribuições pode chamar funções locais numéricas, incluindo outras funções locais. O tradutor valida transitivamente as dependências e o auxiliar recompila somente as funções necessárias uma vez por bloco. Dentro das funções são permitidos laços sequenciais, condicionais, matrizes e múltiplos resultados locais. As atribuições devem terminar com ponto e vírgula; não há console, arquivos, gráficos, aleatoriedade, declarações, handles, recursão ou parfor aninhado. As saídas podem ser escalares e vetores reais em matrizes prealocadas. Funções locais não recebem o workspace do script.

`simulate` e `validate` (modelos .evlm) ainda não rodam numa iteração: a chamada, direta ou numa função local, é recusada na tradução com `parforWaits`. Rode as simulações com `for` (ou antes do `parfor`) e deixe no `parfor` só a parte numérica.

```matlab
K = linspace(0.1,10,100);
J = zeros(1,numel(K));
parfor (i=1:numel(K), workers=4)
    J(i)=simular(K(i));
end
[Jmin,idx]=min(J);
function j=simular(k)
    x=0;
    for t=1:1000
        x=x+0.001*(k-x);
    end
    j=(x-1)^2;
end
```

## Trajetórias e matrizes de simulação

```matlab
Y=zeros(3,100);
M=zeros(4,100);
J=zeros(1,100);
parfor i=1:100
    [Y(:,i),A,J(i)]=simular(i);
    M(:,i)=A(:);
end
A1=reshape(M(:,1),2,2);
function [y,a,j]=simular(k)
    y=[k;k+1;k+2];
    a=[k,2*k;3*k,4*k];
    j=k^2;
end
```

A linguagem ainda é 2D: matrizes por iteração são linearizadas por coluna e recuperadas com reshape. Não há Y(:,:,i). A transferência usa buffers contíguos com largura validada para cada fatia, preserva valores fora do intervalo e confirma todas as saídas atomicamente. O limite de 16 MiB continua contando entradas, saídas e resultados; não representa limite total de RAM.

## Simulação em lote com múltiplas entradas

Cada coluna de R, D, P e X0 contém uma referência, perturbação, vetor de parâmetros e estado inicial próprios. dt é comum a todas as simulações. Y e U armazenam trajetórias e X guarda a matriz de estados linearizada por coluna; J é opcional para análise de desempenho. Não é necessário executar uma otimização para usar parfor.

```matlab
N=8; T=20; dt=0.05;
R=ones(T,N); D=zeros(T,N); P=zeros(2,N); X0=zeros(2,N);
for k=1:N
    R(:,k)=k*ones(T,1);
    R(11:T,k)=2*k;
    D(6:T,k)=0.1*k;
    P(:,k)=[1+0.1*k;0.5+0.05*k];
    X0(:,k)=[0.1*k;-0.05*k];
end
Y=zeros(T,N); U=zeros(T,N); X=zeros(2*T,N); J=zeros(1,N);
parfor (i=1:N, workers=4)
    [Y(:,i),U(:,i),states,J(i)]=simulate(R(:,i),D(:,i),P(:,i),X0(:,i),dt);
    X(:,i)=states(:);
end
disp(Y); disp(U); disp(X); disp(J);
function [y,u,xhist,j]=simulate(r,d,p,x,dt)
    n=length(r);
    y=zeros(n,1); u=zeros(n,1); xhist=zeros(2,n); j=0;
    for t=1:n
        u(t)=p(1)*(r(t)-x(1))-p(2)*x(2);
        x=x+dt*[x(2);u(t)+d(t)-x(1)];
        y(t)=x(1);
        xhist(:,t)=x;
        j=j+dt*(r(t)-y(t))^2;
    end
end
```

As matrizes de entrada são capturadas por valor e replicadas por bloco; cada iteração lê sua coluna. A divisão de capturas por fatia é uma otimização futura, não parte deste contrato. Os testes comparam todas as trajetórias e entradas com for e conferem analiticamente o primeiro passo de cada simulação. A documentação não implica validação científica geral.

## Quantidade de Workers

Sem opção, `parfor i=1:n` ou `parfor (i=1:n)` pede dois Workers auxiliares.
Para escolher por região, são aceitas estas formas:

```matlab
y = zeros(1, 100);
parfor (i = 1:100, workers = 4)
    y(i) = i^2;
end

parfor (i = 1:100, 4)
    y(i) = i^2;
end
```

A segunda forma segue a sintaxe MATLAB; `workers = 4` é uma extensão explícita do
EEVL. O rótulo não atribui uma variável no workspace. O argumento pode ser uma
expressão escalar numérica (por exemplo `k+1`), avaliada uma vez antes da região,
e deve resultar em inteiro de 1 a 32. Valores inválidos dão erro, inclusive em
intervalos vazios, antes de criar auxiliares. Zero não é aceito: diferentemente
do MATLAB, não existe modo sequencial de `parfor`; para isso, use `for`.

O valor vale só para aquele laço; o próximo sem opção volta a dois. A quantidade
real é o mínimo entre o pedido e o número de iterações; intervalos vazios não
criam Workers. O host distribui blocos contíguos com tamanhos que diferem em no
máximo uma iteração. Não há ajuste por `hardwareConcurrency`, pool persistente
nem garantia de que o sistema execute todos fisicamente ao mesmo tempo. Mais
Workers podem aumentar tempo e memória, mesmo em uma máquina com muitos núcleos.

## Execução, segurança e limites

O runtime suspende a região e pede trabalho ao host. Por padrão dois Workers auxiliares
executam blocos contíguos de iterações independentes, com opção de 1 a 32 por laço.
Há um Worker novo por bloco. O host reutiliza o gerenciador compartilhado
de tarefas, guarda todas as referências e termina os auxiliares em Stop/dispose.
Falha em um bloco cancela os demais. O Worker da sessão continua responsável por
todo código sequencial, workspace, figuras e depuração.

O índice determina a posição do resultado, independentemente da ordem de término.
As saídas são reunidas e as declarações verificadas antes de qualquer atualização:
erro ou cancelamento não confirma parcelas de uma região. A restauração do
workspace após Stop mantém o contrato existente de snapshots do EEVL Scripts.

Limites de `exec/parfor-data.js`:

| Recurso | Limite inicial |
|---|---:|
| Iterações por região | 100.000 |
| Dados numéricos capturados + saídas existentes + resultado estimado | 16 MiB |
| Workers auxiliares por região | padrão 2; opção de 1 a 32, limitada às iterações |
| Prazo real por bloco, incluindo carga/tradução | 30 s |
| Elementos por nova matriz dentro de uma iteração | 262.144 |
| Texto do plano validado | 65.536 unidades UTF-16 |

Os limites de transporte contam buffers, não o heap total. Capturas são clonadas
por bloco; buffers de resultado são transferidos. Runtime, temporários, estruturas
internas de algoritmos e múltiplas abas também consomem memória: não há garantia
de limite absoluto de RAM. O prazo desta região experimental não altera a política
de execução sem prazo máximo dos scripts sequenciais.

Cada auxiliar usa o mesmo bootstrap por Blob e a CSP herdada do EEVL Scripts, sem
unsafe-eval. Recebe somente dados e fonte da linguagem: reanalisa a AST e as
dependências, emite e valida JavaScript pelo tradutor e carrega esse módulo por
Blob URL. Worker/postMessage/rede continuam neutralizados para código gerado.
Não há eval/Function, envio a servidor ou exigência de Node para uso normal.

Depuração trata a região como operação atômica: é possível parar antes/depois,
mas não entrar em uma iteração auxiliar. Erros informam a iteração e linha de
origem. Fast Run torna main assíncrono somente quando existe parfor; scripts
anteriores mantêm o caminho síncrono e as regras de publicação/console.

## Verificação e ferramentas

`tests/script-parfor.test.mjs` cobre equivalência com for, capturas/temporários,
saídas múltiplas, intervalo vazio, erro e confirmação atômica, prealocação, limites,
dependências, código forjado, opções nomeadas/posicionais, contagem e partição de
Workers, diagnósticos e validação do JavaScript emitido. O condutor pode
receber um executor injetado nesses testes Node; isso não representa paralelismo
real no Node.

`node scripts/check-worker-browser.mjs --parfor` verifica Workers reais em Run e
Fast Run, comparação dos resultados, Stop e recuperação, rejeição antes de criar
auxiliares e CSP. O navegador usa perfil temporário e hospedagem em subpasta.
Os ensaios manuais anteriores do apresentador não validam este recurso novo.

AI Connection no navegador herda parfor por usar a sessão do EEVL Scripts. O adaptador
numérico local Node não possui executor paralelo e devolve erro explícito e
traduzido; não ignora a região nem a executa sequencialmente em silêncio. Não foi
criada ferramenta redundante no catálogo. Gráficos e arquivos continuam possíveis
fora da região, com os resultados já reunidos. Não há garantia de aceleração:
para corpos pequenos, carga e transporte podem custar mais que o cálculo.
