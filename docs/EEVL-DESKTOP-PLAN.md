# EEVL Desktop — plano do Launcher e integração com IA

**Estado:** proposta de planejamento (31/12/2026); nenhuma implementação desktop é entregue nesta PR.
**Direção aprovada pelo autor:** Electron, catálogo híbrido local/online, prioridade aos aplicativos principais realmente instalados no computador, operação offline independente do cache do navegador, multiplataforma e acesso por agentes de IA.

## 1. Objetivo e casos de uso

O EEVL Desktop é uma distribuição complementar da mesma plataforma disponível no GitHub Pages e como PWA. Em especial, deve facilitar o uso nos laboratórios de informática da universidade: instalação previsível em várias máquinas, execução sem internet durante aulas, dados de cada aluno separados e uma versão comum para reproduzir exercícios e experimentos.

Não é uma reescrita do EEVL nem uma migração obrigatória para desktop. A aplicação web continua estática, sem backend, Node instalado pelo aluno, cadastro obrigatório ou compilação em tempo de execução. Os mesmos modelos, algoritmos, UI, idiomas, formatos, testes, exemplos e contratos de incorporação devem ser usados nos três modos. A computação científica não depende da IA.

## 2. Escolha tecnológica e licença

Adotar Electron (MIT), com Chromium e Node incorporados à distribuição: um runtime compartilhado pelo Launcher e pelas janelas dos aplicativos, não um Electron por simulador. O custo de disco e memória é aceito em troca de um alvo Chromium previsível nas plataformas. Tauri e PWA continuam alternativas válidas para outros cenários, mas não são o alvo desktop desta frente.

- [Electron](https://www.electronjs.org/docs/latest/) e [licença MIT oficial](https://github.com/electron/electron/blob/main/LICENSE).
- Preservar avisos de copyright, LICENSE e o inventário de licenças do Chromium e das dependências transitivas. Auditar ferramentas de empacotamento e atualização (licença, procedência, manutenção, tamanho); a licença MIT do Electron não dispensa essa auditoria.
- Fixar versões e lockfile do empacotador/runtime; atualizar regularmente o Electron por segurança. Não fixar uma versão obsoleta apenas para conservar compatibilidade com uma máquina antiga.
- Medir tamanho do instalador e pacotes, inicialização fria, memória com uma e várias janelas, e desempenho dos mesmos casos no Chromium web e desktop. Não assumir ganho de simulação por usar Electron.

## 3. Catálogo híbrido e experiência de uso

O Launcher tem a identidade visual do EEVL e os idiomas pt-BR/en/es. Reaproveita o catálogo, categorias, metadados, miniaturas, busca e favoritos/recentes quando disponíveis. Uma entrada por aplicativo, sem duplicação por modalidade. Apresenta versão, tamanho, estado de instalação, atualização, disponibilidade offline e maturidade científica (independente de estar instalado).

- **Local:** executa a partir de arquivos instalados e verificados no disco, inclusive na primeira abertura sem rede e com perfil Chromium vazio. O botão principal abre a versão local sem consulta ao servidor.
- **Online:** abre o aplicativo web em janela isolada sem privilégios desktop ou no navegador externo; informar necessidade de conexão. Não confundir uma página visitada/cacheada com um aplicativo instalado.
- **Instalável:** quando houver pacote desktop aprovado, oferecer instalar/desinstalar/atualizar; se houver ambas as modalidades, preferir abrir a local e permitir a online explicitamente. Não exigir internet para navegar pelo catálogo embarcado. Se a atualização estiver indisponível, manter o pacote local funcional.
- Janelas independentes e reutilização do runtime; preservar atalhos, Canvas, arrastar e soltar, idiomas, acessibilidade, Modo Apresentador, projeção e múltiplos monitores. Suportar abrir um aplicativo diretamente por atalho e, depois, por associação a seus formatos já estabelecidos.
- Não promover um aplicativo experimental ao catálogo público só por existir pacote de testes. O Launcher respeita estado e maturidade do catálogo; entradas experimentais podem ser oferecidas opt-in com indicação clara.

### Aplicativos locais prioritários

| Aplicativo | Entrada existente | Critério mínimo de prontidão offline |
|---|---|---|
| FastSim (piloto/prioridade principal) | `experiments/fast-sim/index.html` | Abrir modelos e bibliotecas locais, Canvas, simulação, gráficos, cenários/widgets, Help, compilador C/WASM e exemplos representativos de eletrônica de potência e SEP. |
| EEVL Scripts | `experiments/scripts/index.html` | Editor, tradução validada, Workers, figuras, dados locais, ajuda, funções e integração FastSim. |
| EEVL Spice | `experiments/circuit-editor/` | Editor e análises já suportadas, netlist, arquivos, gráficos e ajuda; não alegar funções ainda não implementadas. |
| EEVL Lecture | `experiments/lecture-l2/index.html` | Edição/apresentação, abertura de aulas, dependências declaradas dos aplicativos embutidos, exportações suportadas e avisos sobre aulas que exigem rede. |
| SisoApp | `simulators/control-systems/siso/index.html` | Projeto de controle, análises/gráficos e fluxos existentes de apresentação. |
| MRAC Design | `simulators/control-systems/mrac-design/index.html` | Configuração, execução e visualização de resultados. |

Demais aplicativos podem ser exibidos online e passar a instaláveis gradualmente quando sua matriz de testes e dependências estiver completa. A lista não altera a publicação atual do FastSim, Scripts, Spice ou Lecture.

## 4. Distribuição local — sem cache como requisito

A fonte para os pacotes será um commit imutável do repositório. Reusar `data/simulators.json`, `data/offline-manifest.json`, `scripts/build-offline-manifest.mjs` e a declaração `offlineDependencies`; este inventário já inclui entradas experimentais, como Lecture e AI Connection, além do catálogo normal. O manifesto PWA não é prova suficiente: auditar fetches/composição dinâmicos, Workers e Blob URLs, WASM (inclusive compilador C), kernels, traduções, fontes, ajuda, exemplos, biblioteca de componentes, imagens, CSS, arquivos JSON e recursos incorporados em aulas. Nada essencial pode depender de CDN, GitHub Pages, autenticação, service worker ou de dados previamente baixados pelo navegador.

Proposta de empacotamento:
- Gerar manifestos desktop derivados do catálogo/inventário, com identificação do aplicativo, commit, versão, entrada, dependências, tamanhos, hashes, versão mínima do Launcher e compatibilidade de formatos. Não manter uma segunda lista manual de recursos por aplicativo.
- Separar runtime/Launcher, recursos comuns e pacotes por aplicativo; deduplicar dependências idênticas por hash e preservar caminhos relativos. Usar versões imutáveis compatíveis; nunca misturar arquivos de commits diferentes inadvertidamente. Na primeira entrega, aceitar um snapshot comum coerente em vez de otimização complexa de deltas. Tratar dependências entre FastSim, Scripts e Lecture explicitamente; recusar desinstalação que quebre dependentes ou oferecer desligamento explícito.
- Prover uma origem local estável com resolução restrita aos arquivos do pacote, preferencialmente protocolo próprio seguro e padrão do Electron; validar experimentalmente módulos ES, fetch, armazenamento, workers, CSP, C/WASM, iframes, incorporação e funcionalidades web. Alternativa se houver incompatibilidade: servidor estático gerenciado pelo Launcher, somente loopback, sem API privilegiada exposta e com proteção de origem. Não abrir via `file://` como solução universal nem depender de servidor externo. Origem/namespace estáveis entre versões para preservar dados; separar conteúdo online, arquivos importados não confiáveis e contexto privilegiado.
- A PWA permanece intacta. No host desktop, as operações de disponibilidade/atualização usam o estado de instalação validado pelo Launcher, e não o Cache Storage. Evitar que um service worker antigo sombreie os arquivos instalados; coordenar registro e escopo apenas no adaptador desktop, sem alterar contratos da web.
- Internet só para instalação/atualização online, aplicativos online, links externos, serviços de IA remotos ou funções explicitamente dependentes de rede. Bibliotecas e documentos com dependências remotas devem avisar e permitir materializá-las localmente quando suportado; não alegar que conteúdo arbitrário de terceiros funciona offline.

### Instalação para a universidade

Dois produtos de distribuição: instalador leve (Launcher + runtime e catálogo, seleção de pacotes) e instalador completo offline (todos os pacotes principais aprovados e dependências). Versão portátil opcional, inclusive para execução de um diretório local sem instalação administrativa. O instalador completo deve abrir a primeira simulação sem qualquer contato anterior com a internet.

Prever instalação por máquina e por usuário, modo silencioso documentado para a equipe de TI quando suportado, distribuição do pacote completo por mídia ou repositório interno, suporte a proxy para atualizações online, e execução diária por usuário sem privilégio administrativo. Recursos instalados podem ficar somente leitura em laboratórios gerenciados; projetos, preferências, logs e recuperação ficam no perfil individual. Permitir pasta de dados escolhida, inclusive em ambiente com perfis temporários/compartilhados; não guardar trabalho de alunos apenas no perfil temporário. Propor política administrativa para fixar uma versão por semestre, desativar atualização durante aulas, atualizar em janela de manutenção e importar pacotes offline autenticados. Não forçar login, internet ou telemetria para abrir uma aula.

## 5. Gestão de arquivos, projetos e atualização

Usar contratos existentes de projetos, biblioteca (.evlm/.evlib, formatos de Scripts, HTML Lecture e exportações), [FILE-PROTOCOL](FILE-PROTOCOL.md) e adaptadores de arquivos. Não criar extensões concorrentes. Um adaptador de host oferece diálogo abrir/salvar, escolha de diretório, arquivos recentes, drag and drop, exportação e associações para formatos inequívocos. No navegador, manter File System Access API/fallback; nenhum renderizador ganha acesso arbitrário ao disco. Avisar sobre alterações não salvas, validar formatos e fazer gravação atômica quando disponível. Separar instalação, dados por usuário, projetos e caches descartáveis. Atualização ou desinstalação nunca apaga projetos; remoção de dados exige decisão separada. Importação/migração dos dados da PWA deve ser explícita via formatos suportados, sem copiar silenciosamente perfis de navegador.

Atualização do Launcher/Electron separada da atualização dos pacotes. Releases oficiais via GitHub Releases, não baixar scripts executáveis diretamente da main nem depender de artefatos temporários da CI. Verificar canal, versão, assinatura/metadados autenticados, hash e tamanho de cada arquivo/arquivo compactado, rejeitar versões incompatíveis, caminhos maliciosos e limites excedidos. Fixar a confiança em chave pública/distribuição confiável; SHA-256 sem autenticação não comprova autoria. Baixar para staging, validar fechamento do grafo, ativar atomicamente apenas quando o aplicativo puder fechar ou reiniciar sem perda de dados; rollback de instalação coerente, inclusive após falha de download ou falta de espaço. Não reverter dados do usuário automaticamente; respeitar migrações. Bloquear downgrade inseguro e manter rollback apenas para versões permitidas. Deltas e atualização por arquivo são otimizações posteriores à atualização integral verificada dos pacotes.

## 6. Fronteira desktop e segurança

Manter a lógica de simulação no código existente; Electron main gerencia janela, pacotes, permissões, arquivos e IPC. Preload expõe uma API mínima, tipada e versionada, sem passagem genérica de comandos ou objetos Electron/Node. Renderizadores permanecem com `nodeIntegration: false`, `contextIsolation: true`, sandbox e CSP; preservar as regras do projeto para execução de C/Scripts (AST validada, Workers isolados, sem eval/Function e sem unsafe-eval). Definir explicitamente origem, framing, MIME, permissões, navegação, novas janelas e remetente de IPC; validar schemas, autorizações, caminhos canônicos, symlinks e limites em main. Não expor IPC privilegiado a URLs remotas, iframes não confiáveis ou aulas importadas. Contas, cookies e sessões online separados dos locais; links externos abrem somente com esquemas permitidos. Sem desativar isolamento/CORS/CSP para fazer uma demonstração funcionar. Ver [Electron Security](https://www.electronjs.org/docs/latest/tutorial/security).

Integrações nativas futuras (porta serial, USB, compiladores) são extensões opcionais com permissões específicas, não parte do MVP; verificar se ajudam uma necessidade real antes de aumentar privilégios.

## 7. IA e MCP — segunda frente estruturante

O [AI Connection](AI-CONNECTION.md) atual já possui catálogo em `experiments/ai-connection/tools.json`, contratos JSON e runner estático, ferramentas especializadas, Workers, transporte de arquivos e artefatos computacionais. Não contém servidor MCP nem integração obrigatória com um provedor. Reutilizar esses contratos, algoritmos e testes: MCP será um adaptador de transporte/controle desktop, não uma nova biblioteca matemática. Preservar a interface web atual e a Skill existente.

Três formas complementares, todas opcionais:
1. IA integrada via API de provedor (por exemplo OpenAI, Anthropic, Gemini), somente se o usuário configurar conscientemente; chave no armazenamento seguro do SO via host, nunca em renderer, logs, repo ou arquivos de projeto.
2. Agentes externos compatíveis (Codex, Claude Code e outros): servidor MCP local com descoberta de ferramentas, leitura e operações em projetos autorizados. Começar com stdio e um bridge para a sessão desktop; se um transporte HTTP local for necessário, limitar a loopback, exigir autenticação, validar Origin e Host e evitar exposição na LAN. Clientes remotos não ganham acesso automático ao desktop; exigirão um mecanismo de conexão expressamente consentido e validado.
3. Modelos locais (por exemplo endpoint Ollama fornecido pelo usuário, sujeito a licença e teste): sem internet após instalação dos modelos quando toda a cadeia for local; sem uso obrigatório de GPU/modelo ou download automático. IA local pode ser um cliente MCP ou via integração de API conforme capacidades testadas.

### Operações e transparência

- Descoberta de aplicativos, componentes, ajuda e contratos; leitura de estado, projetos e resultados.
- Usar Scripts para cálculo genérico; adaptar ferramentas existentes de AI Connection primeiro. Simulações FastSim/Spice, SISO/MRAC, ferramentas de montagem e edição do Canvas e Lecture só expostas conforme APIs e funções realmente existam. Não duplicar algoritmos nem prometer suporte a análises não implementadas.
- Criar/alterar modelos, parâmetros, interligações, cenários, scripts, slides e exportações via operações semânticas validadas, não injeção de JavaScript, automação arbitrária do DOM ou comando de shell. Aplicar transações usando as mesmas ações de edição, histórico/undo e validação da UI; mostrar ao usuário mudanças, modelo e resultados no aplicativo aberto. Registrar versão de motor, modelo, configuração, critérios, seed quando pertinente e parâmetros do estudo. Exportar arquivos reproduzíveis para não depender da conversa.
- Ações de leitura/edição/execução têm permissões independentes por aplicativo e projeto/sessão. Consentimento explícito para abrir pastas, enviar dados a provedor, sobrescrever arquivos, destruir ou publicar; permitir revogar, parar execução e limitar tempo, tamanho, concorrência e custo. Não enviar trabalho de aluno, credenciais, arquivos, resultados ou telemetria automaticamente. Tratar saída de IA e documentos como dados não confiáveis; validar argumentos e impedir escalonamento pelo conteúdo. Registrar operações com dados sensíveis minimizados. Nenhum serviço MCP ativo por padrão sem habilitação.
- Resultados científicos continuam sujeitos a [VALIDATION](VALIDATION.md); execução via MCP não é validação de modelo.

## 8. Plataformas e distribuição CI

Windows e Linux são prioridades iniciais propostas (laboratórios); validar Windows x64 e Linux x64 primeiro, depois ampliar arquiteturas ARM64 quando houver máquinas de teste e artefatos oficiais compatíveis. macOS Intel e Apple Silicon previstos após avaliação de assinatura/notarização. Não confundir suporte do Electron ao sistema com suporte já testado do EEVL. Android/iOS permanecem web/PWA.

Usar GitHub Actions para builds reproduzíveis por plataforma, em runners apropriados, versões fixas e release explícita; testes de PR produzem artefatos de teste, não atualizações de produção. Publicar instaladores e manifestos assinados/verificáveis em GitHub Releases, com notas e hash, tamanho, arquitetura e versão. Avaliar instalador Windows (exe/msi, implantação silenciosa), Linux (AppImage/deb/rpm conforme demanda) e macOS (app/dmg). Assinatura de código e reputação de instalador, notarização e permissões de TI devem ser avaliadas antes de distribuição pública; guardar credenciais fora da árvore e não exigir segredos de release em PRs. O CI web existente continua prioritário e não deve instalar Electron nem compilar todos os pacotes em toda PR; jobs desktop específicos por mudanças e validação completa para releases.

## 9. Etapas incrementais (cada etapa em PR separada)

| Etapa | Entrega | Critério de aceite |
|---|---|---|
| D0 | Este planejamento e inventário/decisões | Escopo aprovado; sem alteração funcional. |
| D1 | Prova de conceito Electron e FastSim local | Origem local, janelas, runtime isolado, primeira execução sem rede e sem perfil/cache prévio; validar Workers, WASM/C, Canvas, traduções, gráficos e regressões de simulação. Registrar tamanho, memória, tempo de partida e limitações antes de expandir. |
| D2 | Launcher e catálogo híbrido | Catálogo real reutilizado, i18n, estados local/online/instalável, janelas independentes, links e isolamento; nenhuma cópia manual concorrente. |
| D3 | Empacotador modular e instalador offline | Pacote FastSim e recursos comuns reproduzíveis; instalação/desinstalação e dependências verificadas; testes de arquivo ausente, corrompido ou malicioso; instalador/atualização totalmente offline pela mídia local. |
| D4 | Adaptador de projetos/arquivos e Modo Apresentador | Abrir/salvar/arrastar, recentes, atalhos, recuperação, dados por usuário, duas janelas e múltiplos monitores; web/PWA sem regressão. |
| D5 | Ampliar aplicativos prioritários | Scripts, Spice, Lecture, SISO e MRAC conforme critérios da seção 3; teste conjunto Lecture/FastSim/Scripts e inventário de dependências com CI. |
| D6 | Atualização, rollback e distribuição institucional | Releases verificáveis, tratamento de falhas e interrupções, fixação de versão, instalador completo, documentação para TI e teste piloto em laboratório universitário. |
| D7 | MCP local e AI Connection | Cliente real compatível, descoberta, leitura de estado e primeira ferramenta existente; permissões negativas, cancelamento, ausência de rede não impede o funcionamento local. |
| D8 | Automação visual por IA e provedores opcionais | Edição semântica/undo, simulação e exportação reproduzíveis; configurar IA via API e/ou local sem dependência obrigatória; avançar operações por aplicativo só quando testadas. |
| D9 | Mais plataformas e maturidade | Validar Linux/Windows conforme piloto, macOS e ARM64 por demanda e recursos; resultados publicados e instaladores somente para alvos efetivamente verificados. |

D7 pode começar em paralelo a D3–D6 depois que D1/D2 estabelecerem a fronteira e a API local seguras. Não bloquear o MVP offline por IA, assinatura pública, pacotes diferenciais ou integração de todos os aplicativos. Ajustar ordem e granularidade das PRs conforme resultados; não marcar etapas como entregues antes dos respectivos testes.

## 10. Matriz mínima de verificação

- Instalação limpa em máquina/VM sem internet e sem Chrome/Edge/Firefox instalado ou perfil anterior; iniciar o Launcher e cada app local, executar caso conhecido, salvar, reiniciar/reabrir e repetir após remover apenas caches de navegador. Testar bloqueio real de rede, sem simular apenas status offline. Nenhum acesso externo deve ser necessário ao caminho local; registrar requisições inesperadas.
- Regressão numérica por comparação com casos existentes, mesmos parâmetros, versão e tolerâncias; teste visual de Canvas, gráficos, idiomas, atalhos, apresentação e acessibilidade. Inclui FastSim C/WASM, Scripts Workers/figuras, Spice análises suportadas, Lecture com apps embutidos e alerta de dependência online.
- Verificar pacote faltante/incompatível, atualização parcial, falha de energia simulada, disco cheio, desinstalação, rollback, dados e projetos intactos; nenhum pacote parcialmente instalado deve ser anunciado como disponível.
- Teste de laboratório: duas contas não administrativas na mesma máquina, perfis descartáveis, rede desligada, instalação gerenciada e portátil, versões fixadas, projetos independentes; avaliar replicação em conjunto de computadores.
- Testar fronteiras de origem/IPC, navegação, permissões, conteúdo importado/online hostil, traversal/links e arquivos/pacotes inválidos. Testar MCP sem consentimento, com permissão limitada e revogação, resultados limitados, projetos não autorizados, cancelamento, histórico e reprodução; nenhum upload implícito.
- Executar testes web existentes (`npm test`, checadores de navegador afetados, inventário offline) e novos testes desktop por mudança. Documentar sistema, arquitetura, versões, casos, tempos, resultados e lacunas; não inferir sucesso em plataforma não ensaiada.

## 11. Decisões ainda abertas

A escolha Electron, arquitetura híbrida, prioridades de aplicativos, funcionamento realmente offline e acesso de IA estão estabelecidos. São propostas técnicas a validar: protocolo local versus loopback, ferramenta de build/instalador e atualizador, deduplicação, formato detalhado do pacote, mecanismos de assinatura e implantação institucional, orçamento de tamanho/memória, política de releases, clientes MCP e provedores/modelos opcionais. Definir versões/alvos efetivamente suportados e estratégia de distribuição após D1. Não modificar a arquitetura web normativa para exigir runtime de desktop.

Referências internas: [ARCHITECTURE](../ARCHITECTURE.md), [CONTRIBUTING](../CONTRIBUTING.md), [ROADMAP](../ROADMAP.md), [AI Connection](AI-CONNECTION.md), [Lecture](EEVL-LECTURE-PLAN.md), [FastSim](FAST-SIM.md), [Scripts](SCRIPT-STUDIO-STATUS.md), [Spice](ANALOG-SPICE-PLAN.md), [Modo Apresentador](PRESENTER-MODE.md), [I18N](I18N.md).
