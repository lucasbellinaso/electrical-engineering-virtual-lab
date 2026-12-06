% for com continue e break; intervalo vazio; iteracao sobre colunas
acc = [];
for k = 1:8
  if mod(k, 3) == 0
    continue;
  end
  acc(end+1) = k;
end
for j = 5:1
  disp('nunca');
end
cnt = 0;
for col = [1 2; 3 4]
  cnt = cnt + sum(col);
end
for i = 1:10
  if i == 4
    break;
  end
end
