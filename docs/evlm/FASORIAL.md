# Domínio fasorial no `.evlm`

Reservado na linguagem 1.0. O leitor, o validador e a representação intermediária ([IR.md](IR.md)) já conhecem as portas fasoriais e a
configuração do sistema; os componentes fasoriais e o solucionador (fluxo de carga e, depois, estabilidade eletromecânica no estilo dos
programas de estabilidade transitória) vêm em etapas seguintes. Escrever os modelos agora com estas convenções evita mudar arquivos depois.

O [núcleo linear experimental de sequência positiva](../SEP-PHASOR.md) já resolve redes por injeção de corrente em pu, mas ainda não está ligado ao FastSim ou à EVLM e não resolve fluxo de potência PQ/PV.

Para o estado do núcleo SEP, ver [SEP-STATUS.md](../SEP-STATUS.md) e a [proposta de região](PROPOSTA-REGIAO-SEP.md).

Exemplo: [geracao_distribuida.evlm](examples/geracao_distribuida.evlm), um alimentador de 13,8 kV com rede equivalente de 69 kV,
transformador, gerador síncrono, inversor fotovoltaico e cargas.

## 1. Convenções

| Grandeza | Convenção |
|---|---|
| Módulo | Valor eficaz (RMS) |
| Ângulo | Radianos |
| Tempo | Fasor X representa x(t) = Re{√2 · X · e^{jωt}} (convenção e^{jωt}) |
| Corrente | Positiva entrando no componente, pelo terminal |
| Potência complexa | Por fase: S = V · I* (P + jQ, com Q > 0 indutivo, absorvido pelo componente) |
| Representação padrão | Sequência positiva, para estudos equilibrados |

## 2. Frequências

Três frequências diferentes aparecem nos modelos e não se confundem:

- **Nominal do sistema** (`f_nom`): o número da placa, 50 ou 60 Hz. Fixa a base de frequência e as reatâncias X = ωL na frequência nominal.
- **Do referencial girante** (`f_ref`): a frequência com que giram os eixos em que os fasores são escritos. Todos os fasores do modelo giram
  no mesmo referencial.
- **Elétrica local** (`f_local`): a frequência que um PLL ou um relé de frequência mede numa barra. Com θ o ângulo do fasor de tensão da
  barra no referencial:

  f_local = f_ref + (1/2π) · dθ/dt

Na 1.0 há um só referencial: `frame=synchronous`, que gira na frequência nominal (f_ref = f_nom). Outros referenciais (por exemplo, o
centro de inércia) entram depois como novas opções de `frame`, sem mudar os modelos escritos. Por isso os blocos de geração distribuída
leem a frequência local, e não `f_nom`, para estatismo, proteção de sub e sobrefrequência e sincronismo.

## 3. Configuração do sistema

Uma linha no modelo principal (E102 num submodelo):
```
system = power_system(f_nom=60, S_base=10e6, frame=synchronous, angle_ref=sub)
```

| Argumento | Significado |
|---|---|
| `f_nom` | Frequência nominal, em Hz (> 0) |
| `S_base` | Potência-base trifásica do sistema, em VA (> 0), a mesma em todas as barras |
| `frame` | Referencial girante; na 1.0 só `synchronous` |
| `angle_ref` | Barra (rede) ou componente cujo ângulo é zero: a referência angular do sistema |

## 4. Bases em pu

- A **potência-base** é global (`S_base`).
- A **tensão-base** é de cada nível de tensão, nunca uma só para o modelo: os transformadores ligam níveis diferentes. Ela fica na porta,
  `phasor(V_base=13.8e3)`, e vale para a barra em que a porta liga. Portas na mesma barra com `V_base` diferente dão o aviso W207: a
  mudança de nível fica dentro de um transformador, com `hv = phasor(V_base=69e3)` e `lv = phasor(V_base=13.8e3)`.
- Como de costume, `S_base` é a potência trifásica e `V_base` a tensão de linha (fase-fase). Impedância-base e corrente-base saem das duas:
  Z_base = V_base² / S_base e I_base = S_base / (√3 · V_base). Em pu, a potência por fase (S = V · I*, com a tensão de fase) dá o mesmo
  número que a trifásica na base trifásica.
- Um parâmetro em pu na base do próprio equipamento (a reatância de um transformador) diz isso no `label`; a conversão para a base do
  sistema é do componente.

## 5. Portas: dimensão e representação

```
ports
  abc = electrical(size=3)
  grid = phasor()
  buses = phasor(size=4)
  grid_abc = phasor(size=3, representation='abc')
  grid_seq = phasor(size=3, representation='012')
end
```

- `size=N` são N terminais do mesmo domínio, também nas portas elétricas instantâneas (`electrical(size=3)`, a linha trifásica). A
  dimensão não diz o que os terminais são: `phasor(size=3)` são três terminais de sequência positiva, e não um sistema trifásico.
- `representation` diz o que cada terminal carrega: `positive` (padrão), `negative` ou `zero` (um fasor de sequência por terminal), `abc`
  (as três fases) ou `012` (as sequências zero, positiva e negativa). `abc` e `012` pedem `size=3` (E118).
- `electrical(size=N, conductors='ABC')` dá **nome** aos condutores da porta agrupada (A, B, C, N e G, sem repetir; **G** é o condutor de terra, reservado: é só um nome, nunca implica aterramento nem ligação à referência; a ordem escrita não importa, o IR guarda a forma canônica). Sem `conductors`, `size=3` é `ABC` e `size=4` é `ABCN`; outros tamanhos ficam anônimos. Conjunto inválido ou repetido é E117; tamanho diferente de `size`, ou conjuntos diferentes na mesma rede, é E118 (`ABC` ≠ `ABCN`). Ver `PLANO-REPRESENTACAO-UNIFILAR-SEP.md`, seção 5.
- **Componente de grupo** (Etapa U5): um componente com `view='uni'` tem portas de grupo (`S=bus`: a fonte, a máquina ou o banco trifásico em uma porta só). A rede `bus` passa a ser uma rede de grupo com o conjunto de condutores da porta (ABC), e `bus.A`, `bus.B`, `bus.C` são as redes de cada condutor, que um pino comum pode usar (`R1 = resistor(p=bus.A, n=gnd)`). O pino de grupo e um terminal comum na mesma rede é E118 (tamanho); `bus.X` com condutor que o grupo não tem é E118 e `x.A` em rede que não é de grupo é E106. Na compilação, `S=bus` vira `a=bus.A, b=bus.B, c=bus.C` (o netlist convencional que o motor roda) e `view` sai dos parâmetros. Uma porta de modelo agrupada (`bus = electrical(size=3, conductors='ABC')`) é uma porta por condutor, `bus.A`, `bus.B`, `bus.C`, e a instância `LD = load3(bus=g)` liga `bus.A=g.A, bus.B=g.B, bus.C=g.C`; dentro do modelo, `bus.A` é a rede do condutor A. Com `size>1` e sem nomes de condutor (tamanho fora de 3 e 4) a simulação segue bloqueada. Ao reabrir o desenho, o texto volta com os pinos convencionais; manter a apresentação unifilar no texto (porta de grupo no `print`) ainda não foi feito.
- Ligações: portas físicas na mesma rede precisam do mesmo `size` e portas fasoriais da mesma `representation` (E118). Porta fasorial não
  liga em porta elétrica instantânea (E108): a interface entre os dois domínios (fonte controlada por fasor, medidor de fasor) será um
  bloco próprio.

## 6. Na representação intermediária

Portas com `kind: 'ph'`, `size`, `representation` e `V_base`; pinos de submodelo com `size` e `representation`; cada rede com `domain`
(`e`, `m`, `th`, `ph` ou `signal`); e o campo `system` do modelo principal. Detalhes em [IR.md](IR.md).
