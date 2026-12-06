% expect: ok
% tentativa de poluir protótipos com nomes especiais como variáveis comuns
__proto__ = 1;
constructor = 2;
prototype = 3;
hasOwnProperty = 4;
toString = 5;
valueOf = 6;
y = __proto__ + constructor + prototype + hasOwnProperty + toString + valueOf;
