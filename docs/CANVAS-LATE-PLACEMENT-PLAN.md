# Canvas — próxima etapa: finalização tardia de medidores, widgets e labels

Status: planejamento, sem alteração de código. Prioridade FastSim, preservando o Canvas compartilhado e o Spice.

## Dependências e escopo

Ler AGENTS.md, VISUAL-EDITOR.md e ROADMAP.md. Usar a main atualizada após a integração da #1034 (alinhamento das interfaces). Confirmar o estado e os comentários das PRs #1008, #1021, #1028, #1030, #1031, #1032 e #1034 antes de começar. Se a #1034 estiver pendente, preparar a baseline e não reimplementar ou mesclar aquela PR. Manter o perfil hierárquico experimental, somente no modo de desenvolvimento. Não mudar o layout convencional, a simulação, formatos de modelos, edição manual ou UI pública.

A próxima etapa do posicionamento hierárquico é a colocação especializada dos medidores, widgets e labels. O circuito principal define a geometria, não os mostradores. Reservar espaço para medidores em série antes do roteamento físico, porém finalizar os elementos auxiliares depois da planta e do controle.

Manter a ordem visual acordada, compactando faixas ausentes:
- SEP (região declarada);
- eletrônica de potência | mecânica;
- térmica | mecânica (região mecânica pode abranger as duas faixas);
- controle;
- widgets: comandos à esquerda | resultados à direita.

## 1. Classificação semântica

Usar metadados do registro/adaptador e portas efetivamente ativas, não somente nome, sufixo ou aparência. Inventariar variantes reais antes de implementar. Elementos desconhecidos não são automaticamente móveis.

| Classe | Estratégia |
| --- | --- |
| Instrumento físico em série | Reservar posição axial no caminho principal; finalizar sem mudar ordem, terminais ou domínio. Não retirar, curto-circuitar ou transformar em uma tomada. |
| Medidor em derivação ou sensor de tomada | Ancorar às redes realmente medidas, inclusive entradas diferenciais e referências. Procurar posição externa à planta, próxima às âncoras. |
| Sonda apenas de sinal | Ancorar ao sinal correspondente; favorecer o fluxo da esquerda para a direita. |
| Widget de comando | Faixa inferior esquerda, associar posição às saídas e destinos de controle. |
| Widget de resultado | Faixa inferior direita, associar posição às origens dos sinais, inclusive várias entradas. |
| Label gerado | Preservar nome e rede, rotacionar/transladar para que corpo e texto não cubram fios, pinos ou outros símbolos; reduzir redundância apenas se seguro. |
| Referência/terra gerado | Tratar separadamente de labels; preservar a equivalência de rede e as convenções do domínio. |

Widgets sempre legíveis a 0°, sem espelhamento automático. Medidores podem ter orientação compatível com suas portas; eixos mecânicos nunca devem virar para acomodar um medidor. A semântica dos sensores de torque, velocidade, temperatura, tensão e corrente depende de suas portas reais. Não inferir conexões por proximidade.

## 2. Restrições e decisão

Reutilizar a política vigente, sem duplicar nem suavizar seus pesos:
- mecânica: sem cruzamentos, labels ou curvas de eixo (exceto mudança de eixo por engrenagem; preservar apenas o tratamento excepcional já documentado para cadeias fechadas impossíveis, com aviso);
- potência e térmica não se cruzam: usar labels quando necessário conforme a política, com custo alto em potência e intermediário em térmica;
- sinal: preferir esquerda-direita, admitir labels sobretudo nas interfaces, conforme limites já acordados;
- corpo de labels, medidores e widgets não pode cobrir fios, outros componentes ou pinos (conexão legítima no terminal não é colisão).

Preservar a partição de redes por identidade de terminal, inclusive referências e terminais solitários, e os nomes lógicos, visíveis e principais por pino (netNames, namesLost, namesUnshown); contagem de nomes não comprova equivalência. Exemplos: vin/vo e b1/b2. Não modificar geometria explícita, fios manuais, grupos e desenhos SEP/unifilares excluídos pelo perfil atual. Preservar o comportamento de falha e avisos de layout, sem novas exceções.

Comparar cada tentativa com o candidato anterior; proibir novas violações, perdas de nomes, cruzamentos proibidos, pinos sobre fios, colisões e aumento de labels de potência/térmica. Não piorar curvas, U-turns, cruzamentos permitidos ou sobreposições. Se já existe defeito na base, não autorizar defeito novo em outro ponto. Usar as tolerâncias de labels de sinal/interface já vigentes globalmente, sem criar outras. Comparar também com o perfil convencional pelos guardas existentes, sem mudar tetos de teste.

Aceitar apenas ganho demonstrável: clareza, orientação, colisões, alinhamento, comprimento de fio, retornos ou distância à interface. Evitar espalhar símbolos para simular ganho; medir também área ocupada. Empates por ordem e identificadores estáveis. Preferir preservar o núcleo e minimizar redes afetadas.

## 3. Algoritmo incremental proposto

1. Identificar instrumentos de passagem e reservar espaço mínimo para seus corpos no corredor físico durante a colocação principal, respeitando série/paralelo e eixos. Se o espaço não couber, conservar a estratégia anterior.
2. Posicionar e rotear planta, interfaces e controle pelas heurísticas existentes. Preservar separação das chaves e carga nas pontes.
3. Enumerar auxiliares com pressão real de roteamento ou possibilidade de ganho. Finalizar instrumentos de passagem, tomadas/sondas, widgets e, por último, labels e referências gerados.
4. Gerar posições discretas próximas à âncora semântica, em grade, respeitando região e orientação. Nas medições de múltiplas portas, considerar todas as âncoras. Usar a geometria real do corpo e texto, não apenas o ponto do label. Orientação/espelhamento não pode inverter significado das portas.
5. Tentar a mudança em cópia local, reroteando apenas redes incidentes e ramificações necessárias. Manter obstáculos e demais redes fixos. Se uma junção precisar ser refeita, reconstruir a rede afetada inteira ou desistir, sem pontas desconectadas.
6. Validar conectividade, nomes, política e qualidade; aceitar só melhoria segura, senão rollback completo, inclusive fios e junções.
7. Reavaliar o resultado global em relação ao candidato pré-acabamento e ao convencional. Se nenhum candidato melhorar com segurança, conservar o desenho anterior. Registrar motivo de seleção/recusa.

Pontos de partida a confirmar na main: assets/js/editor/auto-layout.js (lateRepair, refine, orçamento, candidatos), wire-quality.js (isLateRoutingSymbol e métricas), wire-clearance.js (reorientação, stubs e reparo), routing-policy.js, routing-topology.js e adaptadores do Canvas (netlist-diagram.js, widgetRole, nomes e elegibilidade). Reutilizar GridRouter e verificadores compartilhados. Não implementar um roteador paralelo. Particularidades do FastSim devem entrar via adaptador, sem modificar o Spice convencional.

## 4. Orçamento e determinismo

Limites iniciais de planejamento: até duas passagens locais, 16 símbolos/grupos tentados, 12 propostas discretas por grupo e no máximo um candidato global adicional. Ajustar somente com evidências, não para afrouxar qualidade. Consumir o orçamento global de expansões existente; não reiniciar contador por tentativa. Sem busca combinatória, varredura global por símbolo nem relógio determinando a geometria. Respeitar o limite de elegibilidade vigente para modelos grandes; testar mais de 100 componentes. Contabilizar tentativas, expansões, reroteamentos e recusas. Mesma entrada/perfil deve gerar mesma geometria, nomes e métricas.

## 5. Entregas para o Claude

A. Inventário/classificador, reserva de instrumentos em série e finalização segura de medições, labels e referências gerados.
B. Slots e ordem dos widgets por papel e origem/destino dos sinais, orientação obrigatória e ajuste local dos fios.

Uma PR de implementação se coesa e revisável, ou duas menores com dependência explícita. Abrir novas branches da main atualizada, em rascunho enquanto incompletas, publicar evidências e não mesclar automaticamente. Não usar a branch documental para implementação.

## 6. Testes e evidências obrigatórias

Obter baseline da main ANTES de mudar código, com catálogo atual completo e distinção entre convencional, hierárquico elegível, selecionado e recusado. Não editar exemplos nem aumentar tetos para conseguir aceitação.

- Instrumento de série em cada domínio suportado: ordem, partição, portas e orientação axial mantidas.
- Medidor diferencial, tomada com referência, sensor físico e sonda de sinal; mais de uma entrada.
- Label cujo corpo encontra fio; sucesso de rotação/movimento e rollback quando não há espaço; nomes por pino preservados.
- Widgets com várias portas, orientação 0°, comandos à esquerda, resultados à direita, abaixo do controle.
- Regressões com ponte, retificador e DAB, multidomínio, eixo fechado com aviso, SEP/unifilar, posições explícitas, modelo manual e fios fornecidos.
- Sem nova perda/ocultação indevida de nomes, incluindo vin/vo e b1/b2 onde presentes; comparação independente da partição completa e netlist.
- Orçamento esgotado, tentativa sem ganho, caso grande, determinismo e permutação de entrada onde o contrato a garante.
- FastSim e Spice convencionais inalterados; testes de adaptadores e rollback.

Executar tests/fastsim-autolayout.test.mjs, tests/editor-wire-quality.test.mjs, tests/evlm-fastsim-view.test.mjs, novos testes e testes dos adaptadores/Spice, check.mjs, verificação do manifesto offline quando aplicável e CI. Seguir AGENTS.md, UTF-8, módulos compartilhados e traduções pt-BR/en/es para qualquer UI nova que se mostrar imprescindível. Não editar manualmente VERSION do service worker; gerar manifesto pelo fluxo oficial se necessário.

Validação visual em navegador, usando scripts/check-fastsim-acceptance-browser.mjs ou equivalente local: buck-live, widgets-xy, inversor/motor com controle e medição (inclusive live se disponível), uma ponte e um exemplo térmico/mecânico. Confirmar nomes no catálogo. Comparar convencional, hierárquico antes e depois, mesma escala/viewport. Inspecionar corpo dos labels, fio, texto, pinos, junções, orientação, regiões e fluxo. Anexar capturas/artefatos do CI.

Publicar tabela por exemplo: elegibilidade/seleção/motivo, cruzamentos por domínio e proibidos, curvas, U-turns, pinos sobre fios, corpos atravessados/sobrepostos, labels por classe, nomes perdidos/ocultos por terminal, comprimento de fio, área ocupada, orientação dos auxiliares, tentativas, expansões e tempo. Medir tempo por fase e total (mediana/p95/pior caso, mesma máquina e aquecimento); expansões ajudam a distinguir custo algorítmico de ruído de hardware. Indicar limitações de validação, sem afirmar que teste não executado passou.

### Aceitação

1. Nenhuma regressão de domínio, conectividade, nomes ou edição; nenhum teto vigente afrouxado.
2. Ganho visual mensurável em ao menos um exemplo real elegível, não somente fixture sintética; demais resultados protegidos por guardas.
3. Busca limitada e determinismo demonstrados, custo adicional justificado.
4. Testes específicos de rollback, nomes, desenho explícito e orientação.
5. Evidências visuais e testes publicados para revisão.

Sem ganho seguro, manter a seleção anterior e relatar o resultado; não forçar seleção ou ativar o perfil por padrão. A ativação em produção é decisão posterior.

## 7. Etapa posterior

Após estabilizar esta etapa, avançar para barramentos, referências e retornos comuns, série/paralelo recursivo e filtros LC/LCL, refinamento de inversores/retificadores/trifásicos e fluxo de sinais/realimentações. SEP/unifilar merece entrega própria. Não misturar essas etapas com a finalização tardia.
