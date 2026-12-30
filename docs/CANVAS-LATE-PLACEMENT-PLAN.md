# Canvas — regeneração de desenvolvimento, topologias CC-CC e finalização tardia

Status: planejamento, sem alteração de código. Prioridade FastSim, preservando o Canvas compartilhado e o Spice.

## Dependências e escopo

Ler AGENTS.md, VISUAL-EDITOR.md e ROADMAP.md. Usar a main atualizada após a integração da #1034 (alinhamento das interfaces). Confirmar o estado e os comentários das PRs #1008, #1021, #1028, #1030, #1031, #1032 e #1034 antes de começar. Se a #1034 estiver pendente, preparar a baseline e não reimplementar ou mesclar aquela PR. Manter o perfil hierárquico experimental, somente no modo de desenvolvimento. Não mudar o layout convencional, a simulação, formatos de modelos, edição manual ou UI pública.

A próxima etapa deve resolver primeiro a geração efetiva de novos layouts e o reconhecimento da topologia de potência, antes da colocação especializada dos medidores, widgets e labels. O circuito principal define a geometria, não os mostradores. Reservar espaço para medidores em série antes do roteamento físico, porém finalizar os elementos auxiliares depois da planta e do controle.

## 0. Pré-requisitos prioritários: regeneração para desenvolvimento e topologias CC-CC

### 0.1. Evidência e ferramenta de desenvolvimento

Teste visual de 30/12/2026 com o exemplo buck-live (URL: https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/experiments/fast-sim/?devLayout=1&example=buck-live): os desenhos dos perfis convencional e hierárquico permaneceram visualmente iguais mesmo após selecionar o perfil hierárquico, fechar e reabrir o exemplo. O arquivo publicado experiments/fast-sim/examples/buck-live.evlm contém layout explícito, 30 fios e 18 labels; respeitar a geometria gravada é correto no uso normal, mas abrir esse exemplo não constitui teste do algoritmo de geração. A fonte e a captura visual devem ser revalidadas na main da implementação.

Criar uma ação explícita de desenvolvimento "Regenerar layout / comparar perfis", disponível somente sob o mecanismo devLayout existente, sem alterar o uso normal. A ação deve:
- Criar uma cópia de diagnóstico temporária, sem modificar o documento original, seus parâmetros, proteções, cenários, scripts, histórico ou estado salvo. Nunca aplicar automaticamente ao abrir um desenho.
- Extrair a conectividade canônica ANTES de descartar geometria. Retirar posições/rotações de apresentação, trajetos e junções gráficas somente quando sua semântica já tiver sido reconstruída na cópia; preservar referências, nomes originais por terminal, agrupamentos/SEP, portas, labels que tenham significado elétrico, instâncias, parâmetros, sondas e ligações de controle. Se os fios forem a fonte da conectividade, derivar a partição primeiro; não simplesmente apagar a seção wires. Se não for possível reconstruir integralmente, recusar com diagnóstico, sem alterar o original.
- Gerar convencional e hierárquico a partir da MESMA entrada sem geometria. Comparar também o desenho publicado (referência visual, não confundir com baseline do algoritmo). Exibir/registrar perfil solicitado, perfil/candidato efetivamente selecionado, motivos de inelegibilidade/recusa, fallback e métricas; não rotular um fallback convencional como sucesso hierárquico.
- Usar a API compartilhada de geração existente, não criar outro roteador. Manter a seleção e a regeneração estritamente de desenvolvimento, FastSim primeiro, com interface compartilhável pelo Spice. Se houver novos textos de UI, traduzir pt-BR/en/es.
- Testar original intacto, equivalência da partição/netlist/nomes por terminal (inclusive quando a fonte são os fios), falha e rollback, ausência da ação em uso normal, determinismo e comparação efetiva dos candidatos.

### 0.2. Reconhecer estrutura funcional de conversores CC-CC

Depois de habilitar a comparação real, priorizar candidatos topológicos na colocação da planta antes de finalizar instrumentos, widgets e labels. A redução de cruzamentos, curvas e comprimento não basta: o fluxo de potência e a função dos ramos devem estar visualmente legíveis. Reutilizar routing-topology.js, a incidência de terminais e o reconhecimento de série/paralelo; evitar roteador paralelo, detecção por nomes de componentes ou pelo nome do exemplo e coordenadas específicas de arquivos.

Começar por buck assíncrono e síncrono, depois boost e buck-boost (inversor e variantes não inversoras quando a topologia for identificável), incluindo filtros LC de entrada/saída e cargas adicionais. Seguir por etapas, sem declarar suporte a uma variante não testada.

Reconhecer entrada, referência/retorno, ramo de comutação, nó comutado, indutor(es), capacitor(es), saída e carga pelo grafo de porta/domínio, polaridade e tipo funcional. Medidores de passagem podem ser transparentes APENAS no grafo auxiliar de reconhecimento, com mapeamento inequívoco dos seus terminais e reinserção no mesmo ramo/ordem. Não unir redes nem modificar a netlist. Separar portas de gate e sinais de controle do grafo de potência; considerar múltiplos estágios, redes nomeadas, células paralelas e ambiguidade. Não forçar reconhecimento se as evidências forem insuficientes.

Convenções geométricas (orientação dos símbolos respeita polaridade e significado das portas):
- Fonte/entrada à esquerda, carga/saída à direita e fluxo de potência horizontal. Barramento/retorno comum abaixo dos ramos quando a conectividade real permitir; retornos compartilhados explícitos, sem conectar referências distintas.
- Buck: chave principal, medidor em série quando existente e indutor na linha superior da entrada à saída; diodo de roda livre ou chave síncrona em ramo vertical do nó comutado ao retorno; capacitor e carga em ramos verticais paralelos à direita do indutor. Entrada e saída não devem virar ilhas conectadas exclusivamente por labels se o encaminhamento direto couber.
- Boost: indutor em série na entrada, chave no ramo do nó comutado ao retorno, diodo/chave síncrona no caminho até a saída; filtro e carga à direita. Buck-boost: geometria adequada à variante e polaridade real, sem tratar a carga invertida como saída positiva.
- Em buck-live, incluir AM1 no ramo Q1–L1 preservando as duas redes n1/n4; D1 entre n1 e gnd; C1 e R1 entre vo e gnd, R2–S1 em um ramo adicional entre vo e gnd; VM1 e sondas conforme portas efetivas. PWM fica na região de controle abaixo da potência, widgets na faixa inferior (comandos à esquerda, resultados à direita). Manter vin, vo, il, vout e extra e demais nomes existentes por terminal. Não trocar diodo, inverter porta, curto-circuitar medidor ou omitir a carga extra.
- Posicionar e rotear o núcleo topológico com as regras de domínio e espaços mínimos adequados; acomodar ramos LC paralelos e instrumentos de passagem antes do acabamento. Manter chaves e carga separadas, sem colocar a carga entre dispositivos de comutação. Usar labels sobretudo nas interfaces de sinal; alto custo para fragmentação evitável do circuito elétrico.

Seleção: incluir um candidato topológico limitado no orçamento global já existente e pontuar explicitamente as relações funcionais (ordem entrada–comutação–filtro/saída conforme topologia, alinhamento do caminho em série, ramos paralelos coerentes, retorno, carga fora da comutação e região de controle). Aplicar essa pontuação SOMENTE depois dos guardas de conectividade, nomes e restrições de domínio; não relaxar tetos de qualidade ou invalidar desenhos manuais. Preferir candidatos que materializem o padrão reconhecido e preservem qualidade; se recusado, informar qual guarda impediu a seleção. Usar candidatos convencionais para circuitos ambíguos ou fora do escopo.

Testes: fixtures de buck/boost/buck-boost e variantes síncronas, ordem de declaração permutada, diodo/polaridade corretos, nomes arbitrários, medidor em série, carga extra e filtros, contraexemplos de topologias parecidas não reconhecidas, modelo com múltiplas células, ausência/presença de layout manual. Validar o buck-live REAL regenerado com todos os componentes, sem alterar seu arquivo, demonstrando desenho convencional de buck e não apenas redução numérica de cruzamentos ou seleção de um perfil. Registrar coordenadas/ordens e orientação por função, testes de conectividade independentes e capturas antes/depois. Se o padrão não for elegível ou não for selecionado, relatar o motivo e tratar o bloqueio; não declarar a etapa concluída apenas porque um candidato foi gerado.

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
2. Posicionar e rotear planta, interfaces e controle, incluindo os candidatos topológicos CC-CC da seção 0.2 quando aplicáveis. Preservar separação das chaves e carga nas pontes.
3. Enumerar auxiliares com pressão real de roteamento ou possibilidade de ganho. Finalizar instrumentos de passagem, tomadas/sondas, widgets e, por último, labels e referências gerados.
4. Gerar posições discretas próximas à âncora semântica, em grade, respeitando região e orientação. Nas medições de múltiplas portas, considerar todas as âncoras. Usar a geometria real do corpo e texto, não apenas o ponto do label. Orientação/espelhamento não pode inverter significado das portas.
5. Tentar a mudança em cópia local, reroteando apenas redes incidentes e ramificações necessárias. Manter obstáculos e demais redes fixos. Se uma junção precisar ser refeita, reconstruir a rede afetada inteira ou desistir, sem pontas desconectadas.
6. Validar conectividade, nomes, política e qualidade; aceitar só melhoria segura, senão rollback completo, inclusive fios e junções.
7. Reavaliar o resultado global em relação ao candidato pré-acabamento e ao convencional. Se nenhum candidato melhorar com segurança, conservar o desenho anterior. Registrar motivo de seleção/recusa.

Pontos de partida a confirmar na main: assets/js/editor/auto-layout.js (lateRepair, refine, orçamento, candidatos), wire-quality.js (isLateRoutingSymbol e métricas), wire-clearance.js (reorientação, stubs e reparo), routing-policy.js, routing-topology.js e adaptadores do Canvas (netlist-diagram.js, widgetRole, nomes e elegibilidade). Reutilizar GridRouter e verificadores compartilhados. Não implementar um roteador paralelo. Particularidades do FastSim devem entrar via adaptador, sem modificar o Spice convencional.

## 4. Orçamento e determinismo

Limites iniciais de planejamento: até duas passagens locais, 16 símbolos/grupos tentados, 12 propostas discretas por grupo e no máximo um candidato global adicional. Ajustar somente com evidências, não para afrouxar qualidade. Consumir o orçamento global de expansões existente; não reiniciar contador por tentativa. Sem busca combinatória, varredura global por símbolo nem relógio determinando a geometria. Respeitar o limite de elegibilidade vigente para modelos grandes; testar mais de 100 componentes. Contabilizar tentativas, expansões, reroteamentos e recusas. Mesma entrada/perfil deve gerar mesma geometria, nomes e métricas.

## 5. Entregas para o Claude

A. Regeneração e comparação efetiva dos perfis no modo de desenvolvimento (seção 0.1).
B. Reconhecimento e candidatos topológicos CC-CC, começando pelo buck-live regenerado (seção 0.2).
C. Inventário/classificador, reserva de instrumentos em série e finalização segura de medições, labels e referências gerados.
D. Slots e ordem dos widgets por papel e origem/destino dos sinais, orientação obrigatória e ajuste local dos fios.

Preferir PRs pequenas com dependência explícita, nesta ordem. Validar A e B antes de tentar otimizar o acabamento C/D. Se necessário dividir B em buck e demais topologias, com cobertura e resultados reais em cada entrega. Abrir novas branches da main atualizada, em rascunho enquanto incompletas, publicar evidências e não mesclar automaticamente. Não usar a branch documental para implementação.

## 6. Testes e evidências obrigatórias

Obter baseline da main ANTES de mudar código, com catálogo atual completo e distinção entre convencional, hierárquico elegível, selecionado e recusado. Separar exemplos que preservaram geometria gravada daqueles efetivamente gerados; usar cópia canônica sem geometria para o benchmark dos perfis, registrando proteção do original separadamente. Não editar exemplos nem aumentar tetos para conseguir aceitação.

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
6. Regeneração dev reproduzível e segura; buck-live inteiro com topologia reconhecida e desenho funcional de buck efetivamente selecionado, demonstrado visualmente e por relações geométricas automatizadas, mantendo a netlist e os nomes. As demais topologias anunciadas como suportadas devem passar testes equivalentes.

Sem ganho seguro, manter a seleção anterior e relatar o resultado; não forçar seleção ou ativar o perfil por padrão. A ativação em produção é decisão posterior.

## 7. Etapa posterior

Após estabilizar esta etapa, avançar para barramentos, referências e retornos comuns, série/paralelo recursivo e filtros LC/LCL, refinamento de inversores/retificadores/trifásicos e fluxo de sinais/realimentações. SEP/unifilar merece entrega própria. Não misturar essas etapas com a regeneração, o reconhecimento CC-CC ou a finalização tardia.
