% Textos: sprintf, comprimento, maiusculas, substituicao e comparacao
nome = 'resistor';
msg = sprintf('%s: %.3f ohm', nome, 4700.123);
n = length(msg);
u = upper(nome);
t = strrep(msg, 'ohm', 'kohm');
eq = strcmp(nome, 'resistor');
