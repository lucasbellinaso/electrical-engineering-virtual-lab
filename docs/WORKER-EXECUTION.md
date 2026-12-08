# Execução em Workers: inventário e piloto

Estado de 03/12/2026, base `968a3ba` (PR #128). Execução continua no navegador,
com módulos locais e hospedagem estática. Esta entrega não cria motor de simulação,
não modifica métodos numéricos e não executa código fornecido pelo usuário.

## Inventário e fronteiras

| Consumidor | Implementação/protocolo atual | Ciclo de vida e limites | Decisão |
|---|---|---|---|
| RC/RL/RLC | `simulators/electrical-circuits/shared/worker.js`: `{id,parameters}` → `{id,result}` ou `{id,error}` | Uma trajetória por Worker; `model.js` limita a 80.000 passos e valida parâmetros. UI substitui execução ao recalcular; não havia prazo máximo | Piloto: `shared/execution.js` adapta o protocolo ao gerenciador comum; modelo e Worker intactos |
| Magnetostática | `simulators/electromagnetics/magnetostatics/{ui,worker}.js`: `{id,parameters,options}` → `{id,result/error}` | UI encerra Worker anterior; mapa 51×51 e linhas configuradas pela UI; validações em `model.js` | Próximo adaptador candidato; grade possui pontos independentes, mas cada linha de campo tem integração sequencial |
| MRAC | `simulators/control-systems/mrac-design/{ui,worker}.js`: parâmetros → `{result}` ou `{error:{code,details}}` | UI bloqueia nova execução enquanto ocupado; transfere buffers de time/r/series; modelo define os limites | Preservar transferências, códigos e foco de erros antes da migração; não há ID no protocolo atual |
| AI Connection / MRAC | `experiments/ai-connection/runner.js`, função privada `workerRun` | Já possui cancelamento por AbortSignal e prazo de 30 s; chama o Worker MRAC existente | Equivalente parcial identificado antes da conclusão do piloto. Não criar outro helper privado; migrar gradualmente ao módulo comum com regressão do envelope de erros. Nenhuma alteração nesta entrega |
| EEVL Scripts | `assets/js/script/exec/{host,runtime-worker,conductor}.js` | Sessão com ready/restore, console/figuras/arquivos/workspace, pausa/passos e Fast Run separado; aviso após 10 s. AI Connection acrescenta prazo de 30 s ao seu uso | Manter contrato específico de sessão. Não substituir por fila de tarefas sem estado; não generalizar o tradutor/Worker por Blob |
| POC do EEVL Scripts | `experiments/script-studio-poc/runtime-worker.js` | Registro histórico da fase de isolamento | Não migrar nem promover a API pública |
| PWA | `service-worker.js`, `assets/js/offline.js` | Cache, atualização e preparo offline por MessageChannel | Ciclo de vida de Service Worker é distinto de cálculo; fora deste gerenciador |

Os modelos puros e as validações numéricas permanecem nos módulos de cada domínio
e em `assets/js/core/`. O gerenciador não importa aplicativos, traduções ou DOM.
Controle de janelas/BroadcastChannel do apresentador também tem outra responsabilidade.

## Contrato implementado

`assets/js/workers/task-manager.js` exporta
`createWorkerTaskManager({createWorker,encode?,decode,maxQueue=2,timeoutMs=30000})`.

- `createWorker()` deve criar um Worker novo, por código do aplicativo, sem URL ou
  código arbitrário vindo do usuário. `encode(payload,id)` gera a mensagem;
  padrão `{id,payload}`. `decode(data,id)` valida o protocolo do consumidor e retorna
  null para mensagem irrelevante, `{type:'result',result}`, `{type:'error',error}`
  ou `{type:'progress',progress}`. Erros de domínio devem ser instâncias de Error.
- `submit(payload,{signal?,transfer=[],onProgress?})` retorna Promise. Existe uma
  única tarefa ativa e FIFO limitada a `maxQueue` tarefas esperando. Excesso rejeita
  com `code='queue-full'`; não descarta silenciosamente uma solicitação. Com fila
  vazia a primeira tarefa inicia imediatamente, inclusive com `maxQueue=0`.
- O chamador deve manter payload e buffers sem alterações até o envio; buffers são
  transferidos no início da tarefa, não ao entrar na fila. A propriedade dos buffers
  é a mesma do postMessage nativo. Limites de bytes/passos continuam no domínio:
  limitar a fila não mede o tamanho dos objetos nem garante limite universal de RAM.
- O prazo conta desde a criação do Worker, incluindo carga de módulos e cálculo;
  não inclui espera na fila. É tempo real, não tempo virtual do modelo. Estouro
  rejeita com `code='timeout'` e termina o Worker; não devolve trajetória parcial.
- AbortSignal ou `cancelAll()` rejeitam com AbortError e terminam a tarefa ativa;
  as tarefas esperando são removidas. Mensagens antigas não podem concluir outra
  tarefa. Resultados, erros, falha de clone, erro de Worker e messageerror liberam
  listeners, prazo e Worker. `dispose()` é idempotente, cancela tudo e impede novas
  tarefas (`code='disposed'`). `snapshot()` retorna running/queued/disposed.
- `onProgress` recebe somente dados realmente emitidos e validados pelo adaptador;
  exceção no callback encerra a tarefa. Não há porcentagem estimada. O Worker dos
  circuitos não emite progresso intermediário e continua mostrando estado ocupado.

`shared/execution.js` preserva IDs e erros parameters/resolution/nonfinite. A UI
dos circuitos aplica a política de **substituir pela solicitação mais recente** por
cancelAll antes de submit; usa também uma revisão da interface para impedir que
o catch de uma solicitação cancelada altere a tela da próxima. Trocar topologia ou
sair da página cancela trabalho pendente. A fila FIFO é uma capacidade comum, não
uma fila obrigatória de cliques antigos na interface.

## Regressão e medições

- `tests/worker-task-manager.test.mjs`: fila, cancelamento ativo/pendente, atrasos,
  cleanup, transferência encaminhada, progresso, timeout, falhas e adaptador.
- `tests/linear-circuits.test.mjs`: comparação analítica, KCL/KVL, energia e ordem
  de convergência existentes; modelo e Worker não foram alterados.
- `node scripts/check-worker-browser.mjs`: Worker real, igualdade de todas as
  amostras, isolamento, cancelamento, erros, buffers transferidos e progresso por
  fixture fixa; UI dos dois laboratórios, substituição de parâmetros, topologias
  e execução sem servidor HTTP após preparo offline em subpasta.
- `node scripts/check-worker-browser.mjs --benchmark`: medições opcionais no mesmo
  navegador; escreve `artifacts/worker-benchmark.json`. Fixtures são código fixo de
  desenvolvimento, sem eval/Function. A aplicação não depende de Node.

Medições e decisão sobre paralelismo: [validation/worker-execution.md](validation/worker-execution.md).

## Ordem de adoção

1. Consolidar este piloto com limites explícitos e regressão de resultados.
2. Adaptar a chamada MRAC de AI Connection e a magnetostática, preservando seus
   contratos e testes; depois avaliar o host visual de MRAC e suas transferências.
3. O paralelismo explícito do `parfor` experimental do EEVL Scripts tem iterações independentes e limites de memória. As medições do piloto RC/RL/RLC
   não medem esse recurso; o novo subconjunto experimental é descrito em [SCRIPT-PARFOR.md](SCRIPT-PARFOR.md).
   Reduções, funções locais e efeitos em arquivos/figuras dentro da região continuam
   pendentes, sem paralelismo automático nos simuladores. A sessão/depuração do EEVL Scripts continua específica.

AI Connection já expõe MRAC e cálculo genérico via EEVL Scripts. Gerenciamento de tarefas
não é uma nova ferramenta científica; não se acrescentou entrada redundante ao
catálogo. A exposição futura dos modelos didáticos de circuitos exige contrato
próprio de parâmetros/unidades/resultados e justificativa de uso especializado.
