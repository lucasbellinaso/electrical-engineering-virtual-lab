# Compatibilidade de modelos comerciais adicionados à pasta

Verificação de leitura e execução local dos três arquivos ZIP novos em
`Modelos Spice`. Isto é um teste de compatibilidade do parser e dos fluxos DC e
transitório, não uma validação de precisão do modelo contra fabricante, medição
ou simulador de referência.

## Originais e escopo

| Arquivo do usuário | Conteúdo relevante | SHA-256 do ZIP |
|---|---|---|
| `bat54s.zip` | Biblioteca SPICE BAT54S e símbolo `.asy` | `E9FDDC2D775332D947DA1E6979B430B69943D531A67250683288EFBFF3C87FC6` |
| `bav70w-spice.zip` | Modelo de chip BAV70 em `D127_v2.txt` e rede de pacote RF `BLK` | `C15C9671FC907E3AB85A334F95906541C0CB69FDF1226F2CFD771BE5A34E85F7` |
| `infineon-spice-irfr6215-simulationmodels-en.zip` | Macromodelo SPICE `.spi` e template Saber `.sin` | `480CCCA0BB299994BD8FB659C709BD39BDA45DDDBB02129BCACA8D8FD9DD62A2` |

Os modelos pertencem aos fabricantes/autores identificados nos arquivos. Não
foi confirmada licença permissiva para redistribuição; originais e decks
extraídos permaneceram na pasta do usuário e foram removidos do diretório
temporário ao fim dos ensaios. Os símbolos `.asy`, template Saber `.sin` e
descrição de pacote `BLK` não são netlists SPICE aceitos pelo EEVL.

## Resultados do teste local

Ambiente: Windows, Node.js 26.13.1, EEVL em `99f45cf` mais alterações locais.
Os arquivos foram fornecidos ao fluxo `runCircuitAnalysis` como bibliotecas
externas, sem edição. Decks de fumaça usaram fontes, cargas e análises simples,
sem substituir parâmetros dos macromodelos.

| Modelo | Ponto de operação | Transiente | Resultado e limite |
|---|---:|---:|---|
| BAT54S | Convergiu; KCL máx. 88,7 pA | Erro explícito por `VP=0.5` | Leitura do subcircuito e DC funcionam. `VP` descreve recuperação reversa suave, ainda ausente em AC/transiente. |
| BAV70W (`D127_v2`) | Convergiu; KCL máx. 89,3 aA | Convergiu; 520 passos aceitos, 0 rejeitados | O modelo de chip funciona. O arquivo de pacote RF `SOT323_2.txt` usa linguagem `BLK` e não foi importado. |
| IRFR6215 (`irf6215.spi`) | Convergiu; KCL máx. 3,78 µA | Convergiu; 314 passos aceitos, 29 rejeitados | `.SUBCKT`, PMOS nível 1, diodos e fontes dependentes funcionaram. `CGSO/CGDO` foram convertidos em capacitância de porta pela largura W. |

O resíduo maior do IRFR6215 foi medido no ponto padrão de tolerância relativa
`1e-3`; essa execução confirma o caminho do parser e solver, não a precisão do
modelo. Não havia executável Xyce disponível nesta verificação para comparação
independente. O arquivo Saber `.sin` não foi interpretado.

## Extensões e cobertura

- `.model D` agora retém parâmetros informativos LTspice `VPK`, `IPK`, `IAVE`,
  `IRMS`, `DISS`, `MFG` e `TYPE`, e aceita `VP` para análises que não dependem
  de recuperação reversa suave.
- Análises AC e transiente rejeitam explicitamente diodos com `VP>0`; assim o
  simulador não omite silenciosamente uma dinâmica que muda a resposta.
- `.model NMOS|PMOS` aceita `CGSO/CGDO` (F/m) e multiplica cada um por W da
  instância para obter as capacitâncias `CGS/CGD` usadas em AC e transiente.
- Casos sintéticos cobrem os parâmetros e conversões sem copiar bibliotecas de
  fabricante para fixtures: `tests/nonlinear-dc.test.mjs`,
  `tests/nonlinear-transient.test.mjs` e `tests/mosfet-level1.test.mjs`.
