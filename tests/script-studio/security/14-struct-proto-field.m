% expect: error:badFieldName
% estruturas guardam os campos num Map e só aceitam nomes que começam por letra: __proto__ não é campo
s.x = 1;
s.__proto__.polluted = 1;
