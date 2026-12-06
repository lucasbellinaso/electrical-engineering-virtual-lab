% disp e print no escopo do script: variaveis publicadas e expressoes apenas exibidas
x = [1 2 3];
disp(x);
disp('texto');
print(x);
y = x * 2;
disp(y(2));
print('Resultado:', y);
z = x';
disp(z);
disp(y);
