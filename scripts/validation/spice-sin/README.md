# Auditoria da fase SIN

Quatro netlists usam fontes de tensão ideais com carga resistiva, `SIN(1 2 10 td 0 fase)`, fases 0°, 90° e −90°, `td=0` ou `0,1 s`, e `.tran` com ou sem UIC. Execute a partir da raiz:

```sh
node --test tests/spice-sin-phase.test.mjs
python3 scripts/validation/spice-sin/libngspice.py
```

O segundo comando requer Python 3 e uma biblioteca compartilhada `libngspice` instalada e encontrável pelo carregador. Ele executa cada netlist e mostra as amostras **reais mais próximas**, não interpoladas. Também é possível abrir os `.cir` no ngspice ou LTspice e examinar `V(n0)`, `V(n90)`, `V(nm90)`; registre versão e tempos efetivos. O executável LTspice não estava disponível para esta auditoria.

## Resultado observado

Em 2026-12-13, biblioteca ngspice 44.2, `td=0,1 s`, sem UIC: em `t=0`, valores `1, 3, -1 V`; a amostra antes de `td`, em `0,099928 s`, também foi `1, 3, -1 V`. Com UIC, a primeira amostra foi em `0,000001 s`, com os mesmos valores; antes de `td`, em `0,099896 s`, novamente `1, 3, -1 V`. Para `td=0`, sem UIC, em `t=0` foram `1, 3, -1 V`; com UIC, a primeira amostra foi em `0,000001 s` e foi aproximadamente `1,00012566, 3, -1 V`. Após `td`, os valores seguem a senoide de fase especificada. Estes ensaios não produziram uma amostra exatamente em `td`; UIC não forneceu amostra exatamente em zero. Portanto, os resultados não provam o valor do ngspice nesses instantes ausentes.

No EEVL, `evalWaveform` e o solver dão `1, 3, -1 V` em `t=0`, `td−`, exatamente em `td` e no limite à direita para essas fases. O teste verifica também fontes de corrente e as condições iniciais de um RC e de um circuito com diodo, com e sem UIC. A convenção anterior do EEVL dava 1 V até e incluindo `td` para todas as fases; ela foi corrigida para coincidir com as amostras observadas do ngspice antes do atraso. Não há comparação dinâmica de RC entre simuladores nem evidência de LTspice.
