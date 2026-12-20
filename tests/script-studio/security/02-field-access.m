% expect: error:fieldOnNonStruct
% atribuição a campo só vale numa estrutura (ou variável nova): num número é erro de execução, sem caminho para __proto__
x = 1;
x.__proto__.polluted = 1;
