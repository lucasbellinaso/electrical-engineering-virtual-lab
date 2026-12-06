# Referências do Octave para o runtime do Script Studio

Seção 10 de [SCRIPT-STUDIO.md](../../../docs/SCRIPT-STUDIO.md): os resultados do runtime são comparados com
valores calculados offline pelo GNU Octave, para pegar erros que os dois modos de execução compartilhariam.

| Arquivo | Conteúdo |
| --- | --- |
| `cases.mjs` | Casos: `{id, setup?, octave, run, tol?}`. `setup` são instruções executadas antes; `octave` é a expressão avaliada no Octave; `run(rt)` calcula o mesmo valor com o runtime |
| `runtime.expected.json` | Valores do Octave, gerados pelo script abaixo e versionados |
| `../../script-runtime-octave.test.mjs` | Compara `run(rt)` com o JSON (tolerância relativa padrão 10⁻¹², relativa à escala da matriz) |
| `../../../scripts/build-octave-refs.mjs` | Gera o JSON chamando `octave-cli` (ferramenta de desenvolvimento; o site não depende do Octave) |

Para regenerar depois de mudar `cases.mjs`: `node scripts/build-octave-refs.mjs` (exige `octave-cli` no PATH).
O JSON registra a versão do Octave usada: o campo `octave` do arquivo vale para os resultados sem o campo próprio, e cada
resultado gerado agora grava o seu (`"octave": "10.2.0"`). O teste mostra a versão de cada caso no nome (`Octave 10.2.0: p2-...`).

## Versões do Octave: P1 em 8.4.0, P2 em 10.2.0

- **P1** (casos sem prefixo `p2-`): gerados com o GNU Octave **8.4.0** (campo `octave` do arquivo, sem campo por resultado).
- **P2** (`p2-*`, fase 6): gerados pelo autor no Windows com o GNU Octave **10.2.0** (campo `octave` em cada resultado).
- **Por que os P1 não foram regenerados na 10.2.0:** quatro casos P1 mudam de uma versão para a outra e as mudanças não são
  erros do runtime. `fn-log-near-one` (`log(1+1e-9i)`): o 8.4.0 dá parte real 5e-19 (o valor correto, 0.5·log1p(1e-18)) e o 10.2.0
  dá 0 (perde o termo); `mldivide-square`, `mldivide-lstsq` e `fn-exp-complex` diferem só na última casa (ULP). Regenerar
  trocaria uma referência correta por uma pior, então os P1 ficam como estão. Ao regenerar tudo (sem `--only-missing`) com outra versão,
  confira o `git diff` desses casos antes de aceitar.
- Para criar só as referências que faltam, sem mexer nas existentes (cada entrada mantém a sua versão): `node scripts/build-octave-refs.mjs --only-missing`.

## Referências das funções P2 (fase 6)

Os casos `p2-*` (fminbnd, unique, xcorr, freqz, nyquist, nichols, pzmap, rlocus e as P2 que já existiam: ode45/ode23, fzero,
fminsearch, meshgrid, kron, fftshift, fft(x, N), janelas, conv 'same', norm 2/'fro', null, orth, sqrtm, lu, qr, chol) estão em
`cases.mjs` com `tier: 'P2'`. Dos 68, **67 têm referência** do Octave 10.2.0; falta `p2-rlocus-roots-k5`: a forma original
`rlocus(sys, [0 1 5])` não foi gerada (o log não diz o motivo; no pacote control a forma documentada é
`rlocus(sys, increment, min_k, max_k)`), então o caso foi reescrito para `rlocus(sys, 1, 0, 5)` com um `assert(kk(end) == 5)`, e
continua `todo` até alguém rodar `--only-missing`. Sem referência o teste de um caso é `todo` (aparece como `# TODO` no `npm test`,
não falha e não conta como aprovado); referências não podem ser inventadas. Para criar as que faltam, no
Windows (PowerShell ou Prompt de Comando, na raiz do repositório, com Node 22+ e o GNU Octave instalados):

```
node scripts/build-octave-refs.mjs --only-missing --octave "C:\Program Files\GNU Octave\Octave-10.2.0\mingw64\bin\octave-cli.exe"
npm.cmd test
```

(ajuste o caminho à sua instalação; se `octave-cli` já está no PATH, `node scripts/build-octave-refs.mjs --only-missing` basta).
Sem `--only-missing` o script reescreve `runtime.expected.json` inteiro; confira o `git diff` e faça o commit do JSON. Observações:

- `xcorr` e `hann` pertencem ao pacote `signal` e `nyquist`, `nichols`, `pzmap` e `rlocus` ao pacote `control` do Octave Forge
  (campo `pkg` do caso; instale com `pkg install -forge signal control`). Sem o pacote o caso é ignorado com um aviso, fica
  `todo` e não impede as outras referências; nos demais casos, erro no Octave interrompe a geração.
- Referências de `ode45`, `ode23`, `fzero`, `fminsearch` e `fminbnd` comparam só o ponto final ou o mínimo, com tolerâncias da
  ordem da tolerância pedida (1e-4 a 1e-10, ver `tol` em cada caso): os algoritmos diferem (o Octave usa outro `fminsearch`, e o
  padrão de `TolX` do `fminbnd` não é o do MATLAB), então os passos e as últimas casas não coincidem.
- `null` e `orth` são comparados pelo projetor N·N' (a base não é única) e `qr` por |Q| e |R| (o sinal das colunas é livre).
- Em `unique`, o caso `p2-unique-ia-default` (sem 'first' nem 'last') e a orientação de `ia`/`ic` mostram o padrão do Octave
  10.2; o Script Studio segue o MATLAB (primeira ocorrência, colunas). Se a referência divergir, é uma divergência a documentar
  (ou a decidir), não um valor a ajustar. O mesmo vale para a orientação (linha ou coluna) de `xcorr` e o formato de `rlocus`.
- `p2-pzmap-poles` e `p2-pzmap-zeros` comparam `sort(real(.))`: o Octave devolve p e z reais (quando todos são reais) e o Script Studio
  complexos (como `pole`/`zero`: o tipo não pode depender dos valores), e ordenar complexos é por módulo (trocaria -1 e -3).
- `p2-freqz-vector`: com `w` vetor linha, `h` sai em linha (1×N) como no Octave; com `n`, em coluna.
- Quando um caso passar a ter referência, o teste correspondente passa de `todo` a obrigatório automaticamente.

Divergências deliberadas do Octave não entram aqui como referência (por exemplo, `sqrt(-4)` é erro no Script Studio,
seção 6.1). Um resultado complexo cuja parte imaginária é zero continua complexo no Script Studio (questão 4) e é
aceito quando o Octave o devolve como real.

Outras divergências conhecidas do Octave, em que o Script Studio segue o MATLAB:

- `<`, `<=`, `>`, `>=` com complexos comparam só a parte real (MATLAB); o Octave compara o módulo e depois o ângulo.
- `A\b` retangular ou de posto deficiente: solução básica (MATLAB); o Octave dá a de norma mínima.
- `sum([], 1)`, `prod([], 1)`, `mean([], 1)`: 1×0 (MATLAB); o Octave dá 1×1.
- Remoção linear numa matriz (`A([1 2]) = []`): vetor linha (MATLAB); o Octave dá coluna.

## Referências da estatística (tier `STAT`)

Os casos `stat-*` (quantile, prctile, iqr, range, bounds, skewness, kurtosis, mad, zscore, cummax, cummin, movmean, cov, corrcoef,
hist, erf*, normpdf/normcdf/norminv, gamma*, beta*, factorial, nchoosek, randperm) estão em `cases.mjs` com `tier: 'STAT'`. Dos 56,
**52 têm referência do GNU Octave 10.2.0** (com os pacotes statistics e control), geradas pelo autor com `--only-missing`. Ficam `todo`, com motivo:

- `stat-histcounts-nbins`, `stat-histcounts-edges`, `stat-histcounts-edges-out`: `histcounts` não existe no Octave 10.2 (nem no statistics). A conferência é por `numpy.histogram` (`tests/fixtures/script-stats-python.json`) e testes analíticos.
- `stat-norminv-broadcast`: o `norminv` do Octave exige p, mu e sigma de mesmo tamanho ou escalares ("must be of common size or scalars"); o Script Studio faz broadcasting (extensão, não conferida contra o MATLAB). Uma forma de tamanhos iguais precisa de referência nova.

(Os 4 acima mais `p2-rlocus-roots-k5` são os únicos `todo` de funções; os demais `todo` do `npm test` são lacunas do validador.) Divergências encontradas na comparação e decididas:

- `quantile`/`prctile` com x coluna e p linha: o Octave 10.2 devolve 1×N; o MATLAB e o Script Studio devolvem N×1 (numel(p) no lugar da dimensão operada). Os valores coincidem (método 5); o caso `stat-quantile-even-n` transpõe o resultado só para comparar valores, e a forma N×1 fica nos testes do runtime.
- `erfinv` e `erfcinv`: o Octave é menos preciso (relativo ~6e-13 em `erfinv(0.999999)` e ~6e-10 em `erfcinv(1e-10)`); o Script Studio coincide com SciPy a 1 ulp. Por isso `tol` é 1e-11 e 1e-9 nesses dois casos.
- Os demais casos passaram com as tolerâncias originais (inclusive `iqr`, `range`, polos de `gamma` e `normpdf`/`normcdf`/`norminv` com pkg statistics).
- `randperm`: os casos checam propriedades, não valores; a sequência difere da do MATLAB/Octave.

## Leitura e escrita de dados delimitados (tier `IO`)

Os sete casos `io-*` (csvread completo e com deslocamento, campo vazio, dlmread com delimitador e deslocamento, csvwrite e dlmwrite com precisão) estão em `cases.mjs` e todos possuem referências do GNU Octave 10.2.0 em `runtime.expected.json`. O teste compara as matrizes lidas ou o texto gravado com essas referências. No Octave, o `setup` cria arquivos temporários; no runtime, `withFiles` usa arquivos em memória.

Para regenerar referências ausentes: `node scripts/build-octave-refs.mjs --only-missing`. Confirme a versão registrada por caso e revise as alterações em `runtime.expected.json` antes de aceitá-las. A geração requer `octave-cli` e não é requisito do site.
