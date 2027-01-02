# EEVL Desktop — D5: os outros aplicativos prioritários

**Estado:** etapa D5 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seções 3 e 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [D4](EEVL-DESKTOP-D4.md).

## O que entrega

- **Pacote com os prioritários:** `node desktop/scripts/build-package.mjs fast-sim script-studio siso-design mrac-design lecture` monta a instalação local com FastSim, EEVL Scripts, SisoApp, MRAC Design e EEVL Lecture (1599 arquivos, 24,3 MiB), tudo vindo de `data/offline-manifest.json`, sem lista manual. Uma release (`build-release.mjs`) aceita os mesmos ids e gera um pacote por aplicativo.
- **Perguntar antes de perder alterações:** uma página que pede confirmação antes de sair (`beforeunload`, como o SisoApp com alterações) recebe a pergunta do sistema ("Há alterações que não foram salvas. Sair mesmo assim?"), em pt-BR, en ou es conforme o sistema, como faria um navegador. Sem isso, o Electron mantinha a página em silêncio e a janela não fechava nem navegava. Os checadores respondem sem diálogo por `EEVL_DESKTOP_UNLOAD`, aceita só no modo de checagem; o check-d5 testa as duas respostas (ficar: o FastSim fica; sair: vai para a ajuda).
- **Checador da D5** (`desktop/scripts/check-d5.mjs`), também na CI desktop, com a rede removida.

## O que foi testado (01/01/2027)

Linux x64 na nuvem, Xvfb, rede removida com `unshare -n`, perfil vazio, sandbox ativo:

| Aplicativo | Caso | Resultado |
|---|---|---|
| Launcher | estados do catálogo | FastSim, Scripts, SisoApp e MRAC como Instalados (o Lecture não é um cartão do catálogo) |
| EEVL Scripts | `x = [1 2 3]; y = sum(x.^2)` pelo botão Executar | imprime `y = 14` (tradutor e Worker do pacote) |
| SisoApp | planta 1/(s+1)³ com o PI padrão e K = 1 pela API `window.siso`, L(s) = 1/(s(s+1)²) | margem de ganho 6,02 dB em 1 rad/s (exato: 20·log10(2) em 1 rad/s), Kv = 1, degrau vai a 1 |
| MRAC Design | execução padrão | termina e habilita a exportação (Worker do pacote) |
| EEVL Lecture | aula de exemplo, equação, apresentação | abre, desenha com o KaTeX e as fontes do pacote e apresenta |
| Lecture + FastSim + Scripts | FastSim num quadro de slide (mensagem de início das aulas) e Scripts em outro | o FastSim recebe o exemplo anti-windup e simula no slide (601 pontos); o Scripts fica pronto no slide |
| Todos | arquivos e rede | nenhum arquivo faltando e nenhuma requisição à rede; sem erros de página nem violações da CSP próprias do desktop |

D1 a D4 continuam passando com o pacote dos cinco aplicativos.

**Observação sobre a web:** a apresentação do Lecture gera duas violações da CSP (`style-src-elem`, estilo inline em `experiments/lecture-l2/presentation.js`, linha 19). O mesmo acontece no Chromium pela web (conferido em 01/01/2027), então não é do desktop: o checador a registra à parte e ela deve ser corrigida no Lecture.

## O que falta ou não foi testado

- **EEVL Spice** (`experiments/circuit-editor/`) não está no catálogo nem em `data/offline-manifest.json`, então ainda não pode ser empacotado sem uma lista manual. Proposta: dar a ele uma entrada de inventário (como o Lecture e o AI Connection têm) numa PR própria.
- Casos completos de cada app (a suíte web de cada um continua sendo a referência); aqui o objetivo é provar que cada um abre e funciona do pacote, sem rede.
- Aulas reais do Lecture com apps embutidos feitas pelo editor (o teste usa o mesmo protocolo de mensagens da aula, fora do editor).
- Windows e o laboratório.
- Associação de formatos do Scripts e do Lecture (os formatos precisam ser inequívocos; fica para quando o instalador do sistema existir, na D6).

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Spice no desktop:** recomendo criar a entrada de inventário do Spice e incluí-lo no pacote numa PR separada, sem mudar a publicação dele na web.
2. **Lecture no Launcher:** ele não aparece como cartão porque não está no catálogo do site. Recomendo um atalho do Launcher para o Lecture instalado (e para o AI Connection, se você quiser), em vez de incluí-lo no catálogo público.
