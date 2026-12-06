% expect: rejected
% atribuição a campo não existe na v1 (sem structs): não há caminho para __proto__
x = 1;
x.__proto__.polluted = 1;
