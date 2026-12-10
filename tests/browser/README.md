# Verificação em navegador do EEVL Scripts (execução)

Ferramenta de desenvolvimento; **não faz parte de `npm test`**. Depois da camada de execução, o mesmo comando
verifica o **editor CodeMirror da página real** (`experiments/scripts/index.html`; ver "Editor do Script
EEVL Scripts" abaixo). Verifica, num Chrome real e sob a
CSP da seção 3 de [docs/SCRIPT-STUDIO.md](../../docs/SCRIPT-STUDIO.md), a camada de execução
(`assets/js/script/exec/`): Worker de módulo criado por Blob bootstrap, `eval` bloqueado,
capacidades neutralizadas, ordem das mensagens, Pause/Step/Continue, Stop com restauração do
workspace, persistência da sessão e limite de 10 000 linhas do console. Os testes 18 a 25 cobrem o Fast Run (Worker novo por execução, Stop de laço síncrono, isolamento do workspace de depuração, erro com linha e bloqueio de `eval`/capacidades no Worker rápido). Os testes 23 a 25 usam o tradutor real; o código mantém um resultado `SKIP` condicional para ambientes em que `translate(source, {mode: 'fast'})` ainda devolva `unsupportedMode`. O tradutor atual oferece esse modo.

## Como executar

Fundação linear de netlists: `node scripts/check-worker-browser.mjs --linear-spice`.
Verifica parser/MNA/RLCVI, Worker, cancelamento/recuperação, comparação real com
o modelo nodal e importação fria offline em subdiretório, sob CSP. [Escopo](../../docs/LINEAR-SPICE.md).

Álgebra esparsa MIT publicada: `node scripts/check-worker-browser.mjs --sparse`.
Reutiliza o driver de Workers para testar a API compartilhada sob CSP, oito
relatórios de benchmark e uma importação em documento novo com o servidor
desconectado após preparar o inventário offline. [Contrato](../../docs/SPARSE-LINEAR.md).

Para tema e preparo offline na página real, rode
`node scripts/check-script-studio-browser.mjs --only-preferences`.
Esse modo não substitui o tradutor por um adaptador de teste. Confere posição do
botão, Configurações, Claro/Escuro/Automático, idiomas, preparo com recursos reais,
execução e ajuda após reload sem rede, diretório `/`, celular e CSP.

```text
node scripts/check-script-studio-browser.mjs
```

Requisitos: Node 22 (usa `WebSocket` e `fetch` globais) e Chrome/Chromium em `/usr/bin/google-chrome`
(ou `CHROME=/caminho/do/chrome`). O script sobe um servidor estático em `127.0.0.1` (porta livre),
abre `tests/browser/script-exec.html` num Chrome headless com `--remote-debugging-port`, lê os
resultados pelo Chrome DevTools Protocol (`window.__scriptExec`) e imprime `PASS`, `FAIL` ou `SKIP`
por teste. O código de saída é 1 se houver `FAIL`.

Para abrir a página manualmente: `npm start` e `http://localhost:8000/tests/browser/script-exec.html`
(sem o verificador, os módulos de teste `//js:` não são aceitos; ver abaixo).

## Como os testes alimentam o Worker

Os testes de segurança e de controle precisam de código gerado que o tradutor jamais emitiria
(`eval`, `fetch`, laços controlados por tempo). Por isso o servidor do verificador serve, **sem gravar
nada no repositório**, um adaptador no lugar de `assets/js/script/translate/translate.js`: fontes que
começam com `//js:` são devolvidas como o texto do módulo gerado; qualquer outro fonte vai ao
tradutor real (servido como `translate.real.js`). Se `translate.js` ou `support.js` ainda não existem,
o servidor fornece stubs mínimos e os testes com scripts reais (10 a 12) aparecem como `SKIP`.
O restante (Worker, runtime, conductor, host, CSP) é o código real de produção.

## CodeMirror 6 vendorizado

`node scripts/check-codemirror-browser.mjs` abre `tests/browser/codemirror.html` (mesma CSP do EEVL Scripts) num
Chrome headless e verifica o editor vendorizado em `assets/vendor/codemirror/` (destaque Octave, undo/redo,
busca, lint, autocompletar, ausência de eval) e as violações de CSP, em modo ShadowRoot (sem violações) e em
modo document (o `style-mod` injeta `<style>`, bloqueado por `style-src 'self'`; ver o README do vendor).
Também fora de `npm test`.

## Editor do EEVL Scripts (CodeMirror 6 na página real)

`node scripts/check-script-studio-browser.mjs` termina abrindo `experiments/scripts/index.html` (CSP por `<meta>`,
a da página) e dirige o editor com eventos reais do DevTools (`Input.dispatchKeyEvent`, `Input.insertText`,
`Input.dispatchMouseEvent`); o código está em `scripts/lib/studio-editor-checks.mjs`. `--only-editor` pula a página de
execução. Confere: montagem no ShadowRoot sem violações de CSP nem erros de página; rótulo acessível; digitar + Ctrl+Enter e
o botão Run produzem a saída no console; realce de `real`/`varsize`/`π`/grego/palavra-chave/comentário (cores calculadas);
autocompletar (função do registro com a primeira forma, variável do workspace, `\alp` + Tab, `A\b` + Enter intacto);
paleta π; lint na linha certa; linha do erro de execução; F1 e Ctrl+Shift+clique; Tab/Shift+Tab, desfazer/refazer,
indentação ao dar Enter/digitar `end`; Ctrl+F e Ctrl+D; Esc (fecha a paleta, depois sai do editor); troca de tema e de
idioma; e a reserva `<textarea>` quando o import do CodeMirror é bloqueado (`Network.setBlockedURLs`). Não cobre
leitores de tela, Firefox/Safari nem toque real (só eventos de mouse e teclado).

## Painel Figuras do EEVL Scripts (Plotly na página real)

Gráficos 3-D: `--only-3d` (`scripts/lib/studio-3d-checks.mjs`) roda `surf`, `mesh`, `plot3` e `scatter3` por Run e Fast Run e confere o SVG próprio (sem Plotly nem canvas), arrasto, roda, duplo clique, teclado, datatip por hover e clique, exportação SVG (XML válido) e PNG, menu da figura, tema, idioma, figura mista 2-D/3-D, janela, desempenho (50×50 e 200×200, impresso), celular com toque e zero violações de CSP; capturas em `/home/claude/shots/3d/` (ou `STUDIO_3D_SHOTS`).

Depois do editor, o mesmo comando abre de novo `experiments/scripts/index.html` e roda um script com `subplot`, `plot`,
`hold`, `legend`, `grid` e `stem` pelos botões Run e Fast Run (`scripts/lib/studio-figures-checks.mjs`; `--only-figures` roda só
esta parte). Confere: SVG do Plotly no DOM (dois subplots, três linhas, legenda, barra de ferramentas) e nenhum canvas WebGL;
**zero eventos `securitypolicyviolation` e zero erros do console**; hover com o valor; clique que fixa um datatip (anotação),
clique nele que o remove e Esc que remove todos; zoom por caixa arrastada e "Restaurar escala"; exportação PNG (data URL);
botão Grade (SVG nos dois subplots; precedência ao rodar de novo), modo datatip desligado (clique não fixa) e Remover datatips, Ampliar (sobreposição, Tab preso, Esc fecha e devolve o foco), nova janela (alvo capturado pelo DevTools em `/json/list`, recebe a atualização do script, tema, PNG, zero erros/CSP nas duas páginas e aviso de pop-up bloqueado), tema escuro e troca de idioma (rótulos do painel e dicas da barra do Plotly). Detalhes da CSP em
[docs/SCRIPT-EXECUTION.md](../../docs/SCRIPT-EXECUTION.md#figuras-fase-7).

## EEVL Spice (experimental)

`node scripts/check-circuit-editor-browser.mjs [--screenshot=a.png] [--screenshot2=b.png]` (como root: `EEVL_CHROME_NO_SANDBOX=1`).
Abre `experiments/circuit-editor/index.html?test=1` num Chrome headless via CDP e usa entrada real de mouse e teclado:
insere R/V/terra pela paleta, liga portas, gira, desfaz/refaz, move (uma entrada de histórico), seleção por retângulo, menu de
contexto, inspetor (4.7k em uma transação), Shift+F10, zoom/pan, ponto de operação e ausência de erros de console/CSP.
O passo "AC of a behavioral block" roda o AC de um Limiter (Bode) e, com a entrada exatamente no limite, confere a
mensagem traduzida `anAcNondiff` do diagnóstico `AC_BEHAVIORAL_NONDIFFERENTIABLE`.
Não faz parte de `npm test`. O job `canvas-browser` do workflow `Verify portal` executa este verificador e
`node scripts/check-canvas-parity-browser.mjs` no Chromium, em cada PR e push para a main. O segundo verifica
o canvas compartilhado no Spice e no FastSim, incluindo desenho, abas, exportação e controles responsivos.
Para ambos, use `CHROME` para escolher o executável; em ambiente root, defina `EEVL_CHROME_NO_SANDBOX=1`.
Contrato: [docs/API.md](../../docs/API.md).

Os testes ignorados e TODO da suíte geral não são convertidos automaticamente em aprovações. Entre os ignorados
há comparações opcionais com ngspice e seus code models, um deck OPAMPAL externo, um caso MIMO sem `ss2tf` e
uma divergência deliberada de arredondamento. Os TODO incluem referências independentes do Octave ainda não
geradas (veja [o guia de referências](../script-studio/octave/README.md)) e casos conhecidos do validador de
Scripts. Cada um precisa de sua referência, dependência ou correção própria antes de se tornar obrigatório.
