# EEVL Lecture: a aula dentro do Moodle, por SCORM 1.2 (L11k.1)

**Estado: funciona no editor.** Em **Mais → Exportar para o Moodle (SCORM)**, o professor baixa um `.zip` com a aula inteira, para uma atividade **Pacote SCORM**. A [nota da aula](EEVL-LECTURE-SCORE.md) vai para o livro de notas. **[Verificado por execução]** num Moodle 4.5.17+ instalado só para isto, com Chrome 159. **[Pendente]** no Moodle da UFSM com este pacote.

**A nota é formativa.** Ela é calculada no navegador, e o gabarito está na página. Um aluno pode alterar os dois. A janela da exportação diz isso ao professor.

## Para o professor

1. **Exporte.** A janela mostra o tamanho do arquivo, quantas questões valem nota e o que depende de internet. A aula aberta não muda: para editar depois, use o arquivo dela, e não o pacote.
2. **No Moodle**, com a edição ativada, escolha **Adicionar uma atividade ou recurso → Pacote SCORM** e envie o `.zip`. As outras opções podem ficar como estão. Em **Aparência**, ponha **Mostrar navegação** em **Não**.
3. **Teste com um usuário aluno.** O aviso no alto da aula diz quando o Moodle confirmou o registro.
4. As notas ficam no livro de notas. **Relatórios**, na atividade, mostra o resultado de cada questão, sem o texto do aluno.

**Para mudar a aula depois**, edite o arquivo dela, exporte de novo e crie **outra atividade**. Não troque o pacote de uma atividade que já tem tentativas: isso não foi testado, e com outras questões, outra ordem ou outros pesos a nota antiga pode se misturar à nova. Se só você testou, apague as tentativas em **Relatórios** antes de trocar.

## O que acontece com o aluno

| Situação | Resultado |
| --- | --- |
| Responder | A nota chega ao livro de notas logo depois de **Conferir**, com os pesos e os descontos |
| Sair e voltar | Mesma tentativa, com as respostas, os valores sorteados, os erros e o slide |
| **Recomeçar** | Limpa a resposta, para treinar. A nota não muda |
| Terminar | `completed`, quando todas as questões que valem nota se encerram. Ao reabrir, o Moodle entra em revisão, e mudanças não contam |
| Aula sem questão que valha nota | Concluída no último slide, sem nota |
| Só abrir e sair | Sem nota, e não consta como terminada |
| Nova tentativa | Começa vazia; com o padrão do Moodle, o livro fica com a maior nota |
| Sem rede, ou sessão encerrada | A aula avisa. **Tentar de novo** registra; ou o aluno entra de novo e reabre a atividade na mesma aba |
| Registro recusado | A aula avisa, e registra ao reabrir a atividade |
| Respostas longas demais para o Moodle | As notas vão todas. As respostas mais longas ficam só na aba, e a aula avisa |
| Nem o detalhe das notas cabe (com `scormstandard`, a partir de umas 80 questões) | A nota e a conclusão ficam no Moodle, e o detalhe fica na aba. Em outro navegador, as questões aparecem em branco, e a aula avisa. A nota não diminui, e uma aula concluída continua concluída |
| LMS com limite próprio de aprovação | `passed` e `failed` são do LMS, e a aula não diz nenhum dos dois. O `passed` fica. O `failed` fica até a nota melhorar; então a aula informa `completed` ou `incomplete`, e o LMS julga de novo. O pacote não define um limite |
| Outro aluno no mesmo navegador | Não vê as respostas do primeiro |
| Moodle sem sessão | A aula avisa, funciona para estudo, e nada fica guardado |
| Página fora do Moodle | Aula comum, com aviso |

Tela cheia, janela nova, narração, aplicativo guardado na aula, questão com script e exercício com algoritmo também funcionaram no Moodle local.

## O pacote

Dois arquivos, `imsmanifest.xml` e `index.html`. A página é a mesma que o editor salva, com a sessão ([`scorm.js`](../assets/js/lecture/scorm.js)) antes do motor, no mesmo script. A CSP é a da aula comum: mudam só os hashes. A aula salva em HTML não muda.

- **Armazenamento.** As questões recebem outro, no lugar do `localStorage`. No Moodle, todos os alunos do mesmo computador dividem o mesmo `localStorage`, e um veria as respostas do outro.
- **Nota.** Vem do evento `eevl-lecture-result`. A sessão não confere nada.
- **Slide.** O motor lança `eevl-lecture-slide` no `main` a cada troca, com `{ id, index, count }`. Vai para `cmi.core.lesson_location` quando o aluno sai.
- **Respostas e notas** ficam em `cmi.suspend_data`, numa forma curta: 40 questões numéricas respondidas couberam em 4.096 caracteres, o limite do SCORM 1.2.
- **Questões**, em `cmi.interactions`: identificador, tipo, peso e resultado. Um LMS que as recusa, ou falha nelas, recebe a nota mesmo assim. Os avisos ao aluno são sobre a nota, e não sobre esses resultados; a recusa aparece só no console.

**De quem é o que ficou na aba.** O SCORM 1.2 não diz à aula qual é a atividade nem a tentativa. Por isso a sessão dá um nome a cada tentativa e o registra no Moodle ao abrir, antes de qualquer resposta. O que ficou na aba, em `sessionStorage`, só é usado quando o Moodle devolve o mesmo nome. Se o nome não chegou a ser registrado, nada fica na aba, e o aviso diz para não sair da aula. Sem `cmi.core.student_id`, também não.

**Limite de tamanho.** Como vem instalado, o Moodle guarda até 64.000 caracteres. Com a opção `scormstandard`, obedece aos 4.096. A sessão tenta tudo, confere o que ficou, e só então reduz: primeiro saem as respostas mais longas, e por último as notas. Nesse último caso, quem reabre em outro navegador não tem o histórico das questões. A sessão guarda então a nota e a conclusão daquele momento, e as leva em todo registro seguinte da tentativa. A nota fica como um piso, e não como a soma exata do que veio antes com o que veio depois. O SCORM 1.2 não deixa ler os resultados por questão que já estão lá; por isso, dali em diante, ela só envia os que estão certos, que não pioram nenhum. Para concluir uma aula que ficou pela metade, o aluno precisa responder de novo ao que aparece em branco.

## Quatro cuidados que o Moodle real mostrou

1. **"Gravado" pode não ser verdade.** Se o pedido falha, o Moodle tenta `navigator.sendBeacon`, que não tem resposta, e `LMSCommit` devolve `true` (`mod/scorm/request.js`). A sessão observa se isso aconteceu durante a chamada e, nesse caso, não diz que registrou.
2. **O que falhou não é enviado de novo.** O Moodle marca cada valor como enviado antes de enviar (`CollectData`, em `mod/scorm/datamodels/scorm_12.js`), e o próximo `LMSCommit` vai vazio e devolve `true`. Por isso a sessão primeiro confere se o servidor responde, com limite de 10 segundos, e só então entrega os valores. É o melhor que se vê da aula, e não uma prova: a sessão do Moodle pode acabar, ou passar a outro aluno, entre a resposta e o registro.
3. **Quem só abre a aula seria dado como terminado.** Em `LMSFinish`, o Moodle troca `not attempted` por `completed`. A sessão informa `incomplete` ao abrir.
4. **`localStorage` é do computador, e não do aluno.**

## Limites

- O que fica na aba some quando ela é fechada. Se a conexão cai antes de o Moodle registrar a abertura, as respostas só existem na página aberta.
- Num navegador que bloqueia o armazenamento, a nota é registrada, e nada fica na aba: se o Moodle não responder, o aviso diz para não sair da aula.
- **A confirmação não é uma prova.** "Registrado" quer dizer que o Moodle aceitou o pedido naquele momento. A nota que vale é a do livro de notas.
- A mesma tentativa aberta em duas abas ou dois computadores ao mesmo tempo: vale o último registro.
- A dissertativa não entra na nota, e o texto não chega ao professor. A autoavaliação pelos critérios também não.
- Aplicativos e simulações que abrem do site do EEVL precisam de internet, e o que o aluno faz neles não é registrado.
- **Ainda necessário:** a UFSM validou o protótipo anterior, e não este pacote. Antes de usar com uma turma, repita o passo 3 no Moodle da instituição, também com um celular.
- `passed` e `failed` foram testados só no LMS simulado.
- **Não testado:** Moodle da UFSM com este pacote, outras versões do Moodle, outros LMS, aplicativo do Moodle, celular, Firefox, Safari e a troca do arquivo numa atividade que já tem tentativas.

## Mensagens no console

Nos testes são quatro, todas do Moodle, e nenhuma da aula: um aviso sobre `unload` em `request.js`; uma figura do tema que não existe (`arrows.png`); e, quando a sessão é encerrada com a aula aberta, um 404 de `player.php` e o `TypeError` de `module.js`, que espera a lista de conteúdo e não a recebe. O roteiro falha se aparecer uma mensagem da aula. Ele não conta as do MathJax, que o Moodle busca na internet e aqui estava bloqueado, nem as da queda de rede provocada.

## Verificação

Rodam no CI, sem Moodle:

```sh
# As regras, com um LMS simulado que repete o que o Moodle mostrou
node --test tests/lecture-scorm.test.mjs
# Do menu do editor até a página num quadro, no Chrome
CHROME=/caminho/do/chrome node scripts/check-lecture-scorm-browser.mjs
```

Com um Moodle local, numa máquina descartável (Ubuntu 24.04, root):

```sh
bash scripts/benchmarks/lecture-scorm/moodle/install.sh /opt/moodle-teste --maquina-descartavel
CHROME=/caminho/do/chrome node scripts/benchmarks/lecture-scorm/moodle.mjs /opt/moodle-teste/moodle
```

O roteiro exporta três aulas pelo menu do editor e lê as notas do banco e do livro de notas, e não da tela. A última saída, com o commit do Moodle, está em [`results/moodle.txt`](../scripts/benchmarks/lecture-scorm/results/moodle.txt).
