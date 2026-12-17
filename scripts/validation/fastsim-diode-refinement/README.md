# Refinamento experimental dos eventos de diodo

**Protótipo de pesquisa, não correção integrada.** Branch baseada na main
`da2ccd44399d4a088bce43e050c15bfb40e7aa2d`, em 17/12/2026.
A PR [#316](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/316)
estava aberta, draft, head `efa1677f34db34655c6e0a68801a08cd0777c333`.
O motor dessa branch documental é anterior ao da main: **não foi copiado**.
Os arquivos históricos não foram alterados. Confira especialmente o
[roteiro histórico nessa revisão](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/efa1677f34db34655c6e0a68801a08cd0777c333/docs/validation/fastsim-foc.md),
o [README de precisão](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/efa1677f34db34655c6e0a68801a08cd0777c333/scripts/validation/fastsim-foc-precision/README.md)
e seus [dados de diodo](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/efa1677f34db34655c6e0a68801a08cd0777c333/scripts/validation/fastsim-foc-precision/diode-study-results.json).

## Algoritmo avaliado antes de integração

1. **Intervalo.** Mantém a topologia do trecho e o estado inicial `xs` fixos.
   Define guarda orientada positiva no lado que exige mudança: `ih-sign*i`
   para desligar, `sign*v-vf` para ligar. Um início não positivo e um fim
   positivo acima da tolerância delimitam um cruzamento contínuo. A secante
   fornece o primeiro palpite; candidatos fora dos 80% centrais do intervalo
   são substituídos pelo ponto médio. Cada avaliação substitui somente o
   extremo com o mesmo sinal. Isso garante contração geométrica, não garante
   detectar cruzamentos ocultos ou que a guarda seja monótona.
2. **Reavaliação.** Para cada candidato calcula `c2d(A,B,h)` da topologia
   congelada, avança de `xs` e calcula as linhas de saída relevantes. Com fonte
   amostrada usa o mesmo ZOH de ponto médio e o limite esquerdo no fim. Não
   integra repetidamente a partir do último candidato. Seleciona o extremo
   direito do intervalo convergido, recalcula o trecho aceito e só então aplica
   os novos estados. Resolve a consistência algébrica com estado contínuo fixo,
   reutilizando `settleBoundary` e seus limites de iteração da main.
3. **Tolerâncias.** Exige **ambas**: largura temporal ≤ `refineTimeTol` e
   resíduo da guarda no extremo direito ≤ `diodeTolI` ou `diodeTolV`.
   O padrão experimental de tempo é 1e-13 s; magnitudes herdadas são 1e-12 A
   e 1e-9 V. O alvo é `ih`/`vf`, sem deslocar a raiz pelo valor da tolerância.
   Não divide pela corrente perto de zero. Um início já no lado positivo,
   ainda dentro da tolerância, e fim violado produz mudança no início, sem
   avanço de duração zero. Largura temporal pequena sozinha não implica
   precisão da tensão: com 1 GΩ, picoampères podem ser relevantes.
4. **Vários diodos e fronteiras.** Refina todos os candidatos antes de escolher
   o primeiro extremo direito. Agrupa apenas intervalos de incerteza que
   contêm esse instante; raízes distintas permanecem separadas. Após o lote,
   a resolução algébrica pode mudar outros diodos. As fronteiras de comando
   continuam divididas pelo mecanismo existente. Uma raiz no fim pode ser
   aplicada nesse fim; resíduos tolerados que ultrapassam a raiz são tratados
   no início seguinte. Testes cobrem liga/desliga, três diodos simultâneos,
   distintos, transições opostas, comandos e limites de passo. Isso não prova
   todas as combinações acopladas.
5. **Falha e transações.** Buffers de tentativa separados, topologia congelada,
   sem escrita em `x`, estados de diodos, perdas ou observadores dentro da
   busca. Restaura `u` em `finally`. Requer que `sample` seja uma avaliação
   determinística sem efeitos externos. Limite de 80 iterações, valores finitos
   e verificação de progresso representável; falhas geram
   `DIODE_REFINEMENT_FAILED`, sem aceitar a estimativa. Lotes em tempo zero e
   consistência algébrica têm limite de iterações. O teste de falha confere
   estado, entradas e ausência de hooks. Isso não adiciona rollback geral
   para toda operação do motor, nem resolve todas as interações com NL/NC/NR.
6. **Custo.** Passos sem evento mantêm o caminho anterior, com igualdade bit a
   bit verificada em RC linear e com diodo bloqueado. Em eventos, o custo é
   aproximadamente `candidatos × iterações × c2d`, além da recomputação final.
   As tentativas não entram no LRU de durações aceitas. Esta primeira versão
   não é eficiente em muitas comutações; resultados abaixo.

`variant.mjs` transforma uma cópia descartável do módulo, com âncoras
verificadas, importada e removida em `finally`. **Nenhum arquivo de produção,
padrão de fuga, opção de UI ou tolerância de regressão foi alterado.**
O algoritmo específico da rede ficou no protótipo. `core/solvers.js:fzero` foi
considerado: seu contrato não devolve o intervalo final orientado nem exige o
resíduo em conjunto com a largura. Uma eventual extração reutilizável precisa
de contrato e validação próprios antes de ampliar a API compartilhada.
Não há nova ferramenta AI Connection: esta rotina é interna e experimental.

## Referências, condições e resultados

`study.mjs`: 298 execuções, zero exceções. Inclui 288 configurações de
convergência: dois sentidos, dois algoritmos, passos 4/2/1/0,5 µs, divisões
64/256/4096, tolerâncias temporais 1e-10/1e-12/1e-14 s e escalas de tolerância
de grandeza 1/100. A escala 100 é **sensibilidade deliberada da experiência**;
não muda tolerâncias de produção ou critérios dos testes.

`reference.py` monta as equações independentemente, sem matrizes do FastSim:

- Extinção: fonte −10 V, R=2 Ω, L=1 mH, i(0)=20 mA; diodo Ron=0,01 Ω,
  Vf=1 V e Roff=1 GΩ. Antes do evento `di/dt=(-11-2,01*i)/0,001`.
- Ligação: fonte 10 V, R=10 Ω, C=1 µF inicialmente descarregado, com o mesmo
  diodo em paralelo ao capacitor. Antes: `dv/dt=((10-v)/10-v/1e9)/1e-6`.

SciPy DOP853 localiza sua própria condição terminal e é conferido também
contra raízes analíticas. Tolerâncias relativas 1e-8/1e-10/1e-12, absolutas
0,01 vezes as relativas, passos máximos 1/0,25/0,0625 µs. Maior diferença
referência–analítico: 3,79e-17 s. Instantes analíticos: extinção
1,814867576376118 µs, ligação 1,053605157153323 µs.

Máximos sobre toda a varredura, incluindo escala de tolerância 100:

| Grandeza | Atual | Protótipo |
|---|---:|---:|
| Erro do instante de extinção | 60,132 ns | 9,82e-8 ns |
| Erro do instante de ligação | 133,895 ns | 8,36e-5 ns |
| Erro de corrente antes da extinção | 661,417 µA | 1,080 pA |
| Erro de tensão depois da extinção | 661.416,688 V | 1,080 mV |
| Erro de tensão antes da ligação | 119,702 mV | 75,191 nV |
| Erro de corrente depois da ligação | 11,970 A | 7,520 µA |

O circuito RL é propositalmente severo: após abrir o diodo sua corrente tem
somente 1 GΩ para circular. A tensão muito alta do algoritmo atual representa
a solução desse circuito regularizado atrasada; não é previsão de tensão
física de um dispositivo. Os valores comparam lados equivalentes de cada
evento com a solução analítica, não instantes comuns de duas trajetórias.
Resultados por configuração, inclusive os dois lados, ficam nos JSONs.

## FOC em observação, com o mesmo estado inicial local

`foc-shadow.mjs` executa a main com fuga de 1 GΩ nas seis chaves. Observa até
quatro chamadas do localizador após 0,600 s, até 0,602 s. Dentro de cada
chamada avalia a candidata **sobre os mesmos `xs`, entradas e comandos**,
restaura as marcações e deixa somente a implementação atual controlar a
trajetória. Exporta estado, matrizes, guardas, estimativas e valores laterais
calculados pela candidata. Mantém acoplamento preditivo, passo mecânico
10 µs e térmico 1 ms. A soma do relógio do observador é aproximada; erros
de tempo são calculados nos offsets locais, sem subtrair tempos absolutos.

`foc-reference.py` usa Radau com Jacobiana, seis pares de tolerância/passo
máximo, e localiza corrente/tensão por evento próprio. **As matrizes foram
montadas pelo FastSim**: referência independente da integração e localização,
mas não da montagem do circuito nem do acoplamento da máquina. Não se afirma
reprodução independente do modelo completo. Não houve OpenModelica ou
Scilab disponível neste ambiente.

Na execução de 1 µs, dt/256, o primeiro palpite atual em Q1 ficou 2,836 ns
antes da raiz local. O motor voltou a procurar em um trecho posterior e
então avançou os 15,625 ns mínimos: nesse último trecho, o atraso contra
Radau foi 12,789322299 ns; a candidata encontrou a raiz a 2,835677701 ns do
início. Isso é uma observação adicional da main atual, **não substitui**
os 12,786 ns do estudo histórico com OpenModelica.

Também foram executados 0,5 e 0,25 µs em dt/256 e 1 µs em dt/4096.
Cada configuração tem sua própria trajetória anterior: compare somente
candidata e referência do mesmo registro. Os JSONs guardam os resultados de
Q1/Q2, variação da referência e erros em todas as saídas dos dois lados.
Não é uma execução FOC que aceita a candidata; essa execução continua pendente.

Nos nove registros locais, o maior desvio temporal candidata–Radau foi
2,25e-16 s ao variar a referência. Maiores diferenças de saídas depois do
evento, separadas por unidade:

| Passo / resolução | Corrente | Tensão |
|---|---:|---:|
| 1 µs / dt/256 | 10,59 pA | 2,789 µV |
| 0,5 µs / dt/256 | 1,216 pA | 1,945 µV |
| 0,25 µs / dt/256 | 0,903 pA | 2,635 µV |
| 1 µs / dt/4096 | 5,445 pA | 8,695 µV |

Essas são diferenças entre dois cálculos das mesmas equações locais, não
limites certificados de erro físico ou precisão do modelo da máquina.

## Desempenho e decisão

`benchmark.mjs`: mesmo modelo, parâmetros, número de passos e política de
fontes para ambos os algoritmos. Stepper e caches persistentes, 30.000 passos
de aquecimento, 11 amostras de 10.000 passos, ordem alternada em cada par.
Inclui RC sem diodo, RC com diodo sem eventos, e RC com fonte alternada ±10 V
a cada dez passos, provocando muitas mudanças. Registra mediana, p95 e
contadores; Node v24.24.0, Linux x64. Resultados de tempo são exploratórios,
dependem da carga do ambiente e não são asserções da CI.

A primeira medição deu cerca de **187 vezes** o tempo atual no caso com
comutações. O custo de recomputar exponenciais torna essa implementação
inadequada como substituta geral. Os dados finais estão em `performance.json`.
Tempo semelhante e igualdade bit a bit nos casos sem eventos não compensam
o custo nos modelos chaveados.

Medição final após o encerramento da suíte completa, em ms/10.000 passos:

| Modelo | Atual mediana / p95 | Protótipo mediana / p95 |
|---|---:|---:|
| RC linear, sem diodo | 0,502 / 0,597 | 0,509 / 0,615 |
| RC com diodo sem eventos | 1,748 / 1,984 | 1,900 / 2,273 |
| RC com muitas comutações | 2,713 / 5,847 | 483,712 / 517,122 |

O último caso foi **178,27 vezes** mais lento pela mediana. Nos 140.000
passos acumulados após aquecimento e medições, a candidata registrou 13.999
raízes e 447.962 avaliações, aproximadamente 32 avaliações de rede por raiz.
As matrizes são pequenas; não extrapolar a razão a redes maiores.

**Decisão: entregar branch de estudo e relatório, sem integrar o algoritmo e
sem abrir PR de correção.** Há evidência favorável para refinar o cruzamento,
mas faltam desempenho aceitável e cobertura suficiente para produção.

## Falhas preservadas e próximos ensaios

- `tests/fastsim-diode-refinement-study.test.mjs` preserva a falha inicialmente
  encontrada quando a raiz coincide com o fim do passo. Antes do tratamento
  em tempo zero, uma raiz em 1,814867576 µs era aceita em 3,629735153 µs.
  O teste mantém o limite de erro de 1e-13 s, sem afrouxá-lo.
- Preserva também uma **limitação ainda aberta**: fonte senoidal que excede
  Vf e retorna ao mesmo sinal nos extremos de um único trecho. O protótipo
  não a detecta. O teste registra essa ausência, não uma aprovação numérica
  da resposta. A busca só melhora eventos que chegam ao detector de extremos.
- Medir chamadas de `c2d` por evento, avaliar Brent com contrato orientado,
  avaliação densa da trajetória e reutilização de fatorações. Preservar
  largura e resíduo certificados, sem substituir isso por simples remoção
  de dt/64 ou aceitação silenciosa ao esgotar iterações.
- Repetir o replay OpenModelica local de #316 com estados completos da mesma
  captura, inclusive dinâmica da máquina, gates e parâmetros térmicos.
  Variar passo e tolerância na referência independente do circuito completo.
- Executar FOC aceitando a candidata, com snapshots comuns de reinício;
  conferir perdas, balanço energético, comandos e estabilidade em malha
  fechada. O modo de observação não demonstra essa estabilidade.
- Ampliar diodos acoplados, raízes tangenciais/ocultas, tiristores com `ih`,
  gates e raízes coincidentes, fontes com cortes e segmentos NL/NC/NR
  simultâneos. Demonstrar restauração para callbacks e falhas após mudanças
  no início do trecho; não presumir rollback geral por haver buffers locais.
- Medir no navegador além de Node e repetir o benchmark em máquina ociosa.

## Reprodução

Na raiz do repositório, Node ≥22 e Python com NumPy/SciPy:

```sh
node --test tests/fastsim-diode-refinement-study.test.mjs
node scripts/validation/fastsim-diode-refinement/study.mjs /tmp/diode-refinement.json
python3 scripts/validation/fastsim-diode-refinement/reference.py /tmp/diode-refinement.json /tmp/diode-reference.json
node scripts/validation/fastsim-diode-refinement/benchmark.mjs /tmp/diode-performance.json
node scripts/validation/fastsim-diode-refinement/foc-shadow.mjs /tmp/foc-shadow.json 1 256
python3 scripts/validation/fastsim-diode-refinement/foc-reference.py /tmp/foc-shadow.json /tmp/foc-reference.json
# Repetir as duas últimas chamadas com arquivos distintos e opções:
# .5 256 ; .25 256 ; 1 4096
npm test
```

Fontes e matrizes têm proveniência em `manifest.json`. Os JSONs são evidências
da execução, não resultados esperados que devam ser regenerados para esconder
divergências. A suíte completa e os testes dirigidos são registrados no relatório
de validação; ferramentas externas ausentes e ensaios pendentes são explícitos.

Validação executada: `npm test`, 7.393 testes, 7.361 aprovados, zero falhas,
32 ignorados, 178,57 s. Essa execução incluiu seis testes do estudo. Após
acrescentar a verificação de igualdade bit a bit sem eventos e contadores de
pesquisa, os **sete** testes dirigidos foram executados novamente e aprovados.
O caso de cruzamento oculto passa como reprodução de uma limitação conhecida;
isso não o transforma em caso numericamente resolvido. As ferramentas opcionais
externas ausentes continuam ignoradas, sem alterar as tolerâncias existentes.
