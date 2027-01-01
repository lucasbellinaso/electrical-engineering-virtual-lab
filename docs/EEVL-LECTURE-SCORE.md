# EEVL Lecture — nota da aula (L11j)

**Estado: a aula salva calcula a nota e avisa quem estiver ouvindo.** O professor a leva ao Moodle pela [exportação SCORM](EEVL-LECTURE-SCORM.md). A aula não mostra a nota ao aluno: ele vê só certo, parcialmente certo ou errado.

**A nota é formativa.** Ela é calculada no navegador do aluno, que tem o gabarito no arquivo e pode mudar o que quiser. Não serve para prova.

## Regras

| Situação | O que acontece |
| --- | --- |
| Várias respostas para a mesma questão | Fica a melhor |
| Desconto por erro (`data-penalty`) | Cada erro anterior tira essa porcentagem da questão. Com 25, acertar na terceira resposta vale 50. O padrão é 0, sem desconto |
| Resposta parcialmente certa | Vale a porcentagem dela, já com o desconto, e conta como erro para as seguintes. O que já valeu não diminui |
| Questão certa, ou tentativas esgotadas | A nota da questão se encerra |
| **Recomeçar** antes de gastar as tentativas | A tela dá todas de novo, para treinar. A nota não: com `data-attempts="2"`, só as duas primeiras conferências contam, com ou sem recomeço, novos valores ou reabertura |
| O aluno pediu a solução | A nota se encerra com o que já tinha, ou com zero |
| `data-reveal="check"`, que mostra a solução a cada conferência | Só a primeira conferência conta |
| **Recomeçar** e **Novos valores** | O aluno pode treinar à vontade. Os erros continuam contando, e a nota encerrada não muda mais |
| A mesma resposta conferida de novo | Não é outra tentativa, nem outro erro: vale para o clique repetido e para quem muda a resposta e volta ao que tinha conferido por último. Precisa ser o mesmo texto: `1,5` e `1,50` são duas. Depois de **Recomeçar**, conta |
| `data-weight="0"` | Só para praticar: aparece no resultado, e não entra na nota |
| Dissertativa | Fica como não corrigida, e não entra na nota. Com [critérios](EEVL-LECTURE-QUESTIONS.md#critérios-de-avaliação), o aluno se avalia, e isso também não entra: não é uma nota do professor |

- **Total:** a média das questões com peso, de 0 a 100, com duas casas. Questão sem resposta conta zero, e o resultado diz que ela não foi respondida: `state` é `unanswered`, `grade` é `null` e ela não entra em `answered`. Uma errada tem `grade` 0. **Um `score` 0 com `answered` 0 não é uma avaliação:** quem o envia a outro lugar não deve registrar nota. Sem nenhuma questão com peso, a nota é `null`, e não zero.
- **Terminada** é a aula com todas as questões de peso encerradas.
- **Mudar a questão** zera a nota dela, como já acontece com a resposta guardada. Mudar só o peso ou o desconto mantém as duas: o peso novo vale na hora, e o desconto novo, nas próximas respostas.

A política foi escolhida por Bruno B. Vizzotto em 30/12/2026.

## O resultado

A aula lança o evento `eevl-lecture-result` no `main`, ao abrir e a cada mudança, com o resultado em `detail`. Ele não sobe na página: quem escuta de fora do `main` usa a fase de captura.

```js
document.addEventListener('eevl-lecture-result', event => console.log(event.detail), true);
```

```json
{
  "format": "eevl-lecture-result", "version": 1,
  "score": 50, "complete": false, "answered": 2, "counted": 3,
  "questions": [
    { "id": "questao-1", "type": "choice", "weight": 2, "state": "closed", "grade": 75, "errors": 1 },
    { "id": "questao-2", "type": "numeric", "weight": 1, "state": "open", "grade": 50, "errors": 1 },
    { "id": "questao-3", "type": "short", "weight": 1, "state": "unanswered", "grade": null, "errors": 0 },
    { "id": "questao-4", "type": "essay", "weight": null, "state": "unchecked", "grade": null, "errors": 0 }
  ]
}
```

| Campo | Significado |
| --- | --- |
| `score` | Nota da aula, de 0 a 100, ou `null` sem questão com peso |
| `complete` | Todas as questões com peso estão encerradas |
| `answered`, `counted` | Questões com peso já respondidas, e quantas são |
| `state` | `unanswered`, `open` (ainda pode subir), `closed` ou `unchecked` (sem correção automática) |
| `grade`, `errors` | A melhor resposta, já com o desconto, e quantos erros foram |

O resultado não leva gabarito, respostas, script nem dados do aluno.

## O que fica guardado

Junto da [resposta](EEVL-LECTURE-QUESTIONS.md#respostas-do-aluno), na mesma entrada do `localStorage`, em `grade`: `best`, `errors`, `tried` e `closed`. As duas são escritas de uma vez, e por isso uma nunca aparece sem a outra. **Recomeçar** apaga a resposta e deixa a nota.

Se o navegador recusa a gravação, também em **Recomeçar** e **Novos valores**, cada questão atingida avisa que as respostas não ficam guardadas. O aviso sai quando uma gravação dela dá certo. A nota continua certa enquanto a página está aberta. Ao reabrir, voltam a resposta e a nota da última gravação que deu certo, as duas da mesma hora.

Uma aula respondida antes desta versão começa sem nota. A resposta guardada continua lá.

## O que falta

- As respostas, os valores sorteados e as medições no resultado.
- O arquivo de resultado para o aluno entregar, com o hash (L11j, depois do núcleo).

## Verificação

```bash
node --test tests/lecture-score.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-score-browser.mjs
```

O teste abre uma aula salva como arquivo e confere cada regra da tabela, a reabertura, o armazenamento cheio e os campos do editor.
