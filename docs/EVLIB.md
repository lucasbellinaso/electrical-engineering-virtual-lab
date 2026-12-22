# Bibliotecas de componentes: arquivo `.evlib`

Contrato do que está **implementado** no FastSim. O que ainda é plano (Spice, instalação por link, bibliotecas do EEVL, editor de componente, ajuda no
arquivo) está em [BIBLIOTECAS-COMPONENTES.md](BIBLIOTECAS-COMPONENTES.md).

Uma biblioteca funciona como uma *playlist*: a pessoa cria componentes no FastSim (submodelos com portas) e os coloca na biblioteca que quiser. Ela serve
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
- Autoria e licença são **declaradas** por quem fez a biblioteca; o EEVL não as confirma, nem revisa ou valida bibliotecas de terceiros, e a janela diz isso.

## 2. No FastSim

- **Aba Modelo › Submodelos › Adicionar à biblioteca…** escolhe uma biblioteca ou cria outra. O nome digitado vira o título na paleta e, sem acentos nem espaços, o nome do modelo. Um nome que já existe só é substituído com a caixa marcada.
- **Componentes › Bibliotecas…** cria, renomeia, dá autoria, licença e descrição, mostra ou esconde, exporta, instala um arquivo e exclui bibliotecas; e reordena, renomeia, copia e remove componentes. Com um modelo aberto que tem portas (ou dentro de um submodelo), oferece adicioná-lo.
- **Paleta:** uma categoria por biblioteca mostrada, antes de «Submodelos». Cada componente só é lido e desenhado quando o botão dele está perto de aparecer.
- **Instalar** sempre mostra antes o resumo do arquivo. Com um `id` já instalado e conteúdo diferente, pergunta: substituir ou manter as duas.
- As bibliotecas ficam neste navegador (IndexedDB `eevl-component-libraries`), uma cópia para todas as abas. Limpar os dados do site as apaga: exporte o `.evlib`. Se o banco não abre (navegação privada restrita), valem até fechar a página, e a janela avisa. Depois de aberto, um erro ao gravar (falta de espaço, por exemplo) é mostrado e nada é dado como guardado.

## 3. A cópia no circuito

- Entram em `submodels` só o componente e as peças dentro dele. Desistir antes de colocar tira a cópia.
- **Mesmo nome e mesmo conteúdo** de um submodelo que já está no circuito: é reaproveitado. **Mesmo nome e outro conteúdo** (outra versão, ou uma cópia modificada): entra ao lado, como `buck_2`, e as duas convivem.
- Mudar, substituir ou excluir a biblioteca nunca altera um circuito.
- **Procedência:** o submodelo copiado leva `provenance` (no `.evlm`, `provenance = source(library=..., title=..., version=..., component=..., sha256=..., authors=..., license=...)`), que não tem efeito na simulação e sobrevive a salvar e reabrir. Ao pôr esse submodelo em outra biblioteca, o crédito continua.
- **`sha256`** é do componente sem comentários, linhas em branco, espaços de estilo nem `provenance`: mudar o `boost` não muda o do `buck`.

**Ainda não copiados**, com aviso: componentes com `variants`, com parâmetro estrutural (`structural=true`) ou com parâmetro de modelo (`component(...)`). O editor já os
desenrola ao abrir, e a cópia perderia o sentido do parâmetro. O script `post`, os ajustes da simulação, as pontas de prova e os `checks` são do circuito e não vão para a biblioteca.

## 4. Módulos

| Módulo | O que faz |
|---|---|
| `assets/js/component-library/format.js` | ler, conferir, alterar e escrever o `.evlib`; versões; *hash* |
| `assets/js/component-library/store.js` | IndexedDB, com alternativa em memória e aviso entre abas |
| `assets/js/component-library/catalog.js` | as bibliotecas instaladas: criar, editar, instalar, mostrar, excluir |
| `assets/js/ui/component-library-panel.js` | as janelas; recebe do aplicativo os textos e quem confere um componente |
| `assets/js/fastsim/component-library.js` | submodelo → bloco da biblioteca, e bloco → submodelos do circuito |

Os três primeiros não conhecem simulador. **Versões automáticas:** componente novo sobe o segundo número; removido ou renomeado, o primeiro; o resto, o terceiro.

**Segurança:** o arquivo é só dado. Nada é executado na leitura; os scripts do componente rodam depois, na simulação, pelo caminho dos scripts do FastSim
([SCRIPT-STUDIO.md](SCRIPT-STUDIO.md)). Os textos entram na página como texto. Não há acesso à rede.

**Testes:** `tests/component-library.test.mjs` e, no navegador, `scripts/check-fastsim-libraries-browser.mjs`.
