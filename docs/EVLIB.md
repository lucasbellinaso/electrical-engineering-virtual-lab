# Bibliotecas de componentes: arquivo `.evlib`

Contrato do que está **implementado** no FastSim e no EEVL Spice. O histórico das
decisões e o que ficou para depois estão em [BIBLIOTECAS-COMPONENTES.md](BIBLIOTECAS-COMPONENTES.md).

Uma biblioteca funciona como uma *playlist*: a pessoa cria componentes no canvas (submodelos com portas no FastSim, circuitos ou
subcircuitos no EEVL Spice) e os coloca na biblioteca que quiser. Ela serve
**somente para a paleta**. O circuito recebe uma cópia do componente e não depende mais da biblioteca.

## 1. O arquivo

```
evlib 1
library conversores
  title = text(pt_BR='Conversores prontos', en='Ready-made converters')
  id = 'joana.conversores'
  version = '1.2.0'
  authors = ['Joana Silva']
  license = 'CC-BY-4.0'

  model buck                       % primeiro nível: componente da paleta
    title = text(pt_BR='Buck síncrono')
    ports
      vin = electrical()
      vout = electrical()
      gnd = electrical()
    end
    netlist
      X1 = celula(p=vin, n=vout, m=gnd)
    end
    model celula ... end           % dentro de outro modelo: peça auxiliar, fora da paleta
  end

  model boost ... end
end
```

- Texto UTF-8. A primeira linha é `evlib 1`; a seguinte, `library nome`. Cada `model` tem a sintaxe do `.evlm` ([evlm/README.md](evlm/README.md)) e passa pelo mesmo leitor.
- Fora dos modelos só há `title`, `description` (`text(...)`), `id`, `version`, `license` (textos) e `authors` (lista de textos), uma vez cada.
- **Obrigatórios:** `id` (`autor.nome`, minúsculas, até 64 caracteres) e `version` (`1.2.3`). O aplicativo os preenche nas bibliotecas criadas nele. Ids `eevl.*` são recusados: ficam para as bibliotecas do próprio EEVL.
- **Nome de componente:** letras, dígitos e `_`, começando por letra, até 48, sem `__`. A ordem no arquivo é a da paleta. Dois modelos de mesmo nome no mesmo nível são erro.
- Um componente não usa outro do primeiro nível; a peça comum aos dois se repete dentro de cada um.
- **Limites:** 2 MiB, 200 componentes, títulos de 80 caracteres e descrições de 2 000.
- **Autores:** cada item de `authors` é um nome ou `person('Nome', institution='...', orcid='...')`, como no `.evlm`. Na janela, um por linha: `Nome; instituição; ORCID`.
- Autoria e licença são **declaradas** por quem fez a biblioteca; o EEVL não as confirma, nem revisa ou valida bibliotecas de terceiros, e a janela diz isso.

## 2. No FastSim

- **Aba Modelo › Submodelos › Adicionar à biblioteca…** escolhe uma biblioteca ou cria outra. O nome digitado vira o título na paleta e, sem acentos nem espaços, o nome do modelo. Um nome que já existe só é substituído com a caixa marcada.
- **Componentes › Bibliotecas…** cria, renomeia, dá autoria, licença e descrição, mostra ou esconde, exporta, instala um arquivo e exclui bibliotecas; e reordena, renomeia, copia e remove componentes. Com um modelo aberto que tem portas (ou dentro de um submodelo), oferece adicioná-lo.
- **Trabalho a citar** (opcional, na mesma janela da descrição): só para componentes propostos num trabalho. Uma citação completa por linha, com o DOI se houver, na linha `references = works('...', '...')` do `model`; até 10, de 1 000 caracteres. Vai com a cópia, aparece nas propriedades e no botão **Citar** do FastSim e do EEVL Spice, que lista só os trabalhos dos componentes usados no circuito. O EEVL repete o que o autor do componente escreveu: não confere nem completa a citação.
- **Descrição e citação…** de um componente: para que serve e como usar, um texto por idioma, na linha `description = text(...)` do `model`. Aparece na dica da paleta e nas propriedades do componente colocado, nos dois simuladores. Gravar o modelo outra vez conserva a descrição, se o novo não traz a sua.
- **Como usar**, na mesma janela, abre a página «Bibliotecas de componentes» da ajuda (`assets/js/help/tutorials/fastsim/libraries.*.json`).
- **Paleta:** uma categoria por biblioteca mostrada, antes de «Submodelos». Cada componente só é lido e desenhado quando o botão dele está perto de aparecer.
- **Grupos do EEVL na paleta**, na mesma janela (FastSim e EEVL Spice): cada categoria do próprio EEVL tem uma caixa que a mostra ou esconde. Tudo vem ligado. A escolha fica neste navegador, uma para cada aplicativo, e só muda a paleta: os tipos continuam no simulador, os circuitos que os usam abrem e simulam igual, e a busca ainda encontra o componente, com o botão que traz o grupo de volta.
- **Instalar por link:** só de `raw.githubusercontent.com`, `gist.githubusercontent.com` e `cdn.jsdelivr.net` (o endereço da página do arquivo no GitHub ou de um Gist é convertido), só quando a pessoa pede, sem credenciais, até 2 MiB e 10 s. Com `#sha256=<hash do arquivo>` no fim do link, só serve aquele conteúdo exato. O aplicativo nunca instala nem baixa nada sozinho. Para atualizar, use o mesmo link outra vez.
- **Instalar** sempre mostra antes o resumo do arquivo. Com um `id` já instalado e conteúdo diferente, pergunta: substituir ou manter as duas.
- As bibliotecas ficam neste navegador (IndexedDB `eevl-component-libraries`), uma cópia para todas as abas. Limpar os dados do site as apaga: exporte o `.evlib`. Ao gravar, a página pede ao navegador que não as apague por falta de espaço (`navigator.storage.persist()`); ele pode recusar, e o Firefox pergunta à pessoa. Se o banco não abre (navegação privada restrita), valem até fechar a página, e a janela avisa. Depois de aberto, um erro ao gravar (falta de espaço, por exemplo) é mostrado e nada é dado como guardado.

## 3. A cópia no circuito

- Entram em `submodels` só o componente e as peças dentro dele. Desistir antes de colocar tira a cópia.
- **Mesmo nome e mesmo conteúdo** de um submodelo que já está no circuito: é reaproveitado. **Mesmo nome e outro conteúdo** (outra versão, ou uma cópia modificada): entra ao lado, como `buck_2`, e as duas convivem.
- Mudar, substituir ou excluir a biblioteca nunca altera um circuito.
- **Atualizar a cópia:** quando a biblioteca instalada tem outro conteúdo para o componente (outro `sha256`), as propriedades dele dizem isso e oferecem **Atualizar a cópia**, com confirmação. Mudam todas as cópias de mesmo nome no circuito, e o que foi editado nelas se perde; ficam os fios, o lado dos pinos (Spice) e os valores dos parâmetros que ainda existem. Se uma porta que a cópia tinha mudou ou sumiu, nada muda e o aviso diz qual. No EEVL Spice, desfaz-se com um passo; no FastSim, os submodelos não entram no desfazer. No FastSim, só a partir do modelo principal.
- **Procedência:** o submodelo copiado leva `provenance` (no `.evlm`, `provenance = source(library=..., title=..., version=..., component=..., sha256=..., authors=..., license=...)`), que não tem efeito na simulação e sobrevive a salvar e reabrir. Ao pôr esse submodelo em outra biblioteca, o crédito continua.
- **`sha256`** é do componente sem comentários, linhas em branco, espaços de estilo nem `provenance`: mudar o `boost` não muda o do `buck`.

**Componentes com escolhas** (`variants`, parâmetro estrutural ou parâmetro de modelo, `component(...)`) são copiados pelo texto. O editor desenha só a opção padrão, e um desenho
não guarda as outras; por isso o bloco `model ... end`, com todas as opções e os comentários, entra no `.evlm` do circuito. Cada instância escolhe a sua nas propriedades, e duas
instâncias podem usar opções diferentes. A partir daí o documento é um texto cujas linhas são mantidas, como o de um `.evlm` aberto. O que muda em relação aos outros:

- no caminho para a biblioteca, as peças que qualquer opção usa entram no bloco, mesmo as que o desenho não mostra;
- um componente que usa um arquivo do projeto (`component('cargas/rl.evlm')`) é recusado: a biblioteca é um arquivo só;
- ao atualizar uma cópia, uma versão nova que não serve a uma instância (um tipo ou um valor que ela usa e a versão não aceita) é recusada, com o motivo, e nada muda;
- o texto do circuito precisa poder ser escrito: se as mudanças do diagrama não cabem nele, nada é copiado e o motivo aparece.

O script `post`, os ajustes da simulação, as pontas de prova e os `checks` são do circuito e não vão para a biblioteca.

## 4. No EEVL Spice

O arquivo, as bibliotecas instaladas e as janelas são os mesmos. O modelo Spice de um componente é uma cerca `spice` dentro do `model`:

````
model divisor
  title = text(pt_BR='Divisor')
  ```spice
  * @pins in:l,out:r,gnd:b
  .subckt divisor in out gnd params: k=0.5
  R1 in out {1k*(1-k)}
  R2 out gnd {1k*k}
  .ends divisor
  ```
end
````

- **Um `.subckt` só**, do começo ao `.ends`, com o que ele usa dentro dele: subcircuitos auxiliares, `.model`, `.param`, `.func`, `.ic` e `.nodeset`. Arquivos (`.include`, `.lib`), análises, `.control` e `.end` são recusados, com o motivo. Até 64 KiB e 32 pinos.
- O nome no circuito é o do `model`, qualquer que seja o do `.subckt`. Os parâmetros do cabeçalho viram os da instância.
- `* @pins nome:lado,...` (opcional; `l`, `r` ou `b`, um só embaixo) diz onde fica cada pino. Sem a linha, ou se ela não confere com o cabeçalho, vale a regra do bloco «Subcircuito SPICE».
- **Cada simulador mostra na paleta só os componentes com modelo para ele.** Um componente pode ter os dois (a cerca ao lado de `ports` e `netlist`), sem garantia de que deem o mesmo resultado. Substituir um componente a partir de um simulador conserva o modelo do outro.
- **Colocar** cria um bloco «Subcircuito SPICE» que leva a própria definição. O netlist fica completo: o `.subckt` é escrito uma vez, sem `.include`, e abre em qualquer navegador, sem a biblioteca. Editar esse `.subckt` na aba Netlist muda os blocos que o usam.
- **Mesmo nome e mesma definição:** reaproveitada. **Mesmo nome e outra definição** (de outro bloco, ou de um arquivo da pasta incluído): entra como `divisor_2`.
- **Procedência:** vai em `origin` na linha `* @block`, com os mesmos campos do FastSim, e aparece nas propriedades do bloco.
- **Adicionar à biblioteca:** nas propriedades de um bloco «Subcircuito SPICE» (o de um arquivo da pasta leva junto o que usa); ou, em **Bibliotecas…**, o circuito inteiro. Nesse caso cada rótulo de rede vira um pino, à esquerda ou à direita conforme a posição no desenho, e as análises ficam de fora. O nó `0` continua sendo o terra do circuito.

## 5. Módulos

| Módulo | O que faz |
|---|---|
| `assets/js/component-library/format.js` | ler, conferir, alterar e escrever o `.evlib`; versões; *hash* |
| `assets/js/component-library/store.js` | IndexedDB, com alternativa em memória e aviso entre abas |
| `assets/js/component-library/catalog.js` | as bibliotecas instaladas: criar, editar, instalar, mostrar, excluir |
| `assets/js/component-library/link.js` | o download de um `.evlib` por link, sobre `assets/js/remote-file.js` (links aceitos e limites, comum aos modelos `.evlm`) |
| `assets/js/ui/component-library-panel.js` | as janelas; recebe do aplicativo os textos e quem confere um componente |
| `assets/js/fastsim/component-library.js` | submodelo → bloco da biblioteca, e bloco → submodelos do circuito |
| `assets/js/fastsim/component-text.js` | o mesmo, pelo texto, para os componentes com escolhas |
| `assets/js/circuits/component-library.js` | subcircuito ou circuito Spice → bloco da biblioteca, e bloco → parâmetros do `spice_subckt` |

Os quatro primeiros não conhecem simulador. **Versões automáticas:** componente novo sobe o segundo número; removido ou renomeado, o primeiro; o resto, o terceiro.

**Segurança:** o arquivo é só dado. Nada é executado na leitura; os scripts do componente rodam depois, na simulação, pelo caminho dos scripts do FastSim
([SCRIPT-STUDIO.md](SCRIPT-STUDIO.md)). Os textos entram na página como texto. A única rede é o download por link, limitado às três origens também
no `connect-src` das duas páginas.

**Testes:** `tests/component-library.test.mjs`, `tests/component-library-link.test.mjs`, `tests/spice-component-library.test.mjs` e, no navegador, `scripts/check-fastsim-libraries-browser.mjs` e
`scripts/check-spice-libraries-browser.mjs`.
