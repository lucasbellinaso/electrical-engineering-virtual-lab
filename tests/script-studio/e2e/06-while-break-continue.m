% While com continue e break
n = 0;
acc = 0;
while true
  n = n + 1;
  if mod(n, 3) == 0
    continue
  end
  acc = acc + n;
  if acc > 40
    break
  end
end
