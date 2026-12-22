# Carga das páginas do FastSim e do EEVL Spice

Medição de base pedida pelo plano de bibliotecas ([BIBLIOTECAS-COMPONENTES.md](../BIBLIOTECAS-COMPONENTES.md), seção 10, PR 0). Serve para decidir se vale tirar tipos
nativos do pacote padrão (camada B) e para conferir que as bibliotecas `.evlib` não pesam na abertura.

## Método

```
CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/bench-page-load.mjs --runs=12 [--cpu=4] [--libraries=10] [--json=saida.json]
```

- As páginas não mudam: um observador injetado antes delas marca o primeiro botão da paleta e `data-ready`; `buildPalette` e o registro de tipos vêm do perfil do Chrome (amostras de 0,2 ms), em cargas à parte.
- Cache HTTP vazio, sem service worker, servidor local: **os tempos não incluem rede**. Os bytes com gzip dizem o que a rede levaria.
- `--cpu=4` deixa o processador quatro vezes mais lento, como aproximação de um celular. `--libraries=N` instala N bibliotecas de 20 componentes.
- Ambiente: Chrome 159 sem tela, Node v22.24.0, Intel Xeon 2,30 GHz, 2 núcleos, máquina virtual **compartilhada**. Entre horários a mesma página levou de 0,7 a 1,8 s: só vale comparar linhas da mesma tabela, medidas de forma intercalada.

## O que as páginas levam (commit `f2d7558`)

| Página | Arquivos | Descomprimido | Com gzip | JavaScript descomprimido |
|---|---|---|---|---|
| FastSim | 348 | 5,85 MB | 1,79 MB | 4,86 MB |
| EEVL Spice | 385 | 5,49 MB | 1,72 MB | 5,07 MB |

## Tempo de abertura (commit `f2d7558`, duas séries de 12 cargas, mediana de cada uma)

| Página | Processador | Paleta (ms) | Página pronta (ms) | `buildPalette` (ms) | Registro de tipos (ms) |
|---|---|---|---|---|---|
| FastSim | normal | 577 e 542 | 796 e 720 | 14 e 13 | 2 e 3 |
| FastSim | 4 vezes mais lento | 1151 e 1003 | 1929 e 1702 | 44 e 40 | 10 e 7 |
| EEVL Spice | normal | 509 e 468 | 700 e 631 | 4 e 4 | 3 e 3 |
| EEVL Spice | 4 vezes mais lento | 881 e 841 | 1243 e 1157 | 17 e 14 | 15 e 13 |

## Bibliotecas `.evlib` no FastSim (três séries intercaladas de 8 cargas, mediana das três medianas)

| | Sem bibliotecas: pronta (ms) | 10 bibliotecas (200 componentes): pronta (ms) | `buildPalette` sem bibliotecas (ms) |
|---|---|---|---|
| Antes das bibliotecas (`f2d7558`) | 1497 | – | 39 |
| Primeira versão (`d01bde0`) | 1842 | 2434 | 62 |
| Componentes lidos só quando aparecem (`a229ec6`) | 1619 | 1772 | 33 |

As séries de uma mesma versão variaram até 20%. A diferença entre a primeira e a terceira linha sem bibliotecas (8%) está dentro disso e **não** prova nem descarta um
custo pequeno. Os módulos das bibliotecas somam 26 kB com gzip (1,5% da página).

## Leitura

- Montar a paleta e registrar os tipos custa cerca de 2% do tempo de abertura do FastSim, e cerca de 1% no Spice. Encurtar a paleta padrão quase não muda a abertura.
- O peso está no JavaScript. Dos 1,30 MB com gzip dos módulos pré-carregados do FastSim, o motor e os tipos e símbolos dele somam cerca de 205 kB (16%), e isso é o **teto** da camada B: tirar só um grupo de tipos, como as máquinas, renderia uma fração.
- **Recomendação:** não fazer a camada B (PR 8 do plano). O ganho possível é pequeno diante do risco de regressão numérica ao dividir `blocks.js`, `network.js` e `model.js`. Se a abertura precisar melhorar, os alvos maiores são o editor (255 kB), as bibliotecas externas (244 kB), o leitor do `.evlm` (144 kB) e a interface (140 kB), carregando depois o que a primeira tela não usa. A decisão é do autor.
