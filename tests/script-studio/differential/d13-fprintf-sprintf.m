% Formatacao com fprintf e sprintf: texto, numeros, matrizes e conversoes
nome = 'R1';
valor = 4700.5;
fprintf('%s = %.2f ohm\n', nome, valor);
fprintf('%d %d %d\n', [1 2 3; 4 5 6]);
msg = sprintf('%5.1f|%-6s|%e', 3.14159, 'ab', 12345.678);
fprintf('%g\n', 1e-5);
fprintf('[%x]\n', 255);
t = sprintf('%d,', 1:4);
fprintf('fim\n');
