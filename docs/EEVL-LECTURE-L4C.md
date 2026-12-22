# EEVL Lecture — recorte de imagens (L4c)

O recorte escolhe a parte visível de uma imagem, em foto, SVG ou figura com legenda. A imagem continua inteira no arquivo, e o recorte pode ser reajustado ou retirado depois.

## Atributos do `img`

```html
<img id="bancada" alt="Osciloscópio na bancada" src="data:image/jpeg;base64,…" data-crop="25 10 50 60">
<img id="placa" alt="Placa" src="placa.png" data-crop="20 10 40 50" data-crop-shape="polygon" data-crop-points="0 0, 100 20, 50 100">
```

| Atributo | Valor |
| --- | --- |
| `data-crop` | `x y largura altura`, em porcentagem da imagem |
| `data-crop-shape` | `box` (padrão), `ellipse` ou `polygon` |
| `data-crop-points` | De 3 a 60 pontos `x y` do polígono, em porcentagem da área recortada, separados por vírgula |

## Edição

O botão Recortar imagem, no inspetor, abre a imagem inteira com alças para a área ou para os pontos do polígono. As alças aceitam ponteiro e teclado: setas movem, Shift aumenta o passo e Delete remove um ponto. Retângulo e elipse também aceitam valores numéricos.

Uma imagem posicionada mantém a escala e o lugar da parte visível quando o recorte muda.

## Descartar a área cortada

O recorte enquadra a imagem, mas não esconde informação: quem recebe o arquivo pode recuperar o original. Descartar área cortada grava uma nova imagem apenas com a parte visível, sem os metadados da foto. O desfazer recupera o original até o editor ser fechado.

- O retângulo de um JPEG continua JPEG, com nova compressão. Os demais viram PNG, com transparência fora da elipse ou do polígono.
- Um SVG vira imagem de pontos, com até 1920 px no lado maior, ou 8 vezes o tamanho original. Uma animação fica com um só quadro.
- Outras cópias da mesma imagem na aula não são alteradas, nem os arquivos salvos antes do descarte.

## Aplicação

O [módulo de recorte](../assets/js/lecture/crop.js) usa `clip-path` e um quadro com a proporção da área. O mesmo código atua no palco, nas miniaturas e na apresentação, inclusive na impressão e em tela estreita. As miniaturas passaram a mostrar as imagens incorporadas.

## Reprodução

```sh
node --test tests/lecture-crop.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-l4c-browser.mjs
```

O roteiro usa uma imagem com quatro cores e confere pixels da tela no editor, na miniatura, na apresentação, com mídia de impressão e em largura de celular.

## Limites

- Uma imagem vinculada por caminho mostra o recorte na apresentação, mas só pode ser ajustada no editor depois de incorporada.
- Sem JavaScript, a imagem aparece inteira.
- Rotação, ajuste de cores e recorte de formas ou de quadros de simuladores não fazem parte desta etapa.
- Verificado em Chrome. Firefox e Safari ainda requerem teste.
