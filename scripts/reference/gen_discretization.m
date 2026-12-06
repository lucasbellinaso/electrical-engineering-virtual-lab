% Referências independentes: GNU Octave + pacote control. Não é dependência do site.
% Executar da raiz: octave-cli --quiet scripts/reference/gen_discretization.m
pkg load control;
cases = {};
systems = {tf(10, [1 30]), tf([2 3], [1 5 6]), tf(1, [1 6 11 6])};
methods = {'zoh', 'tustin', 'prewarp', 'matched'};
for i = 1:numel(systems)
  G = systems{i};
  [nc, dc] = tfdata(G, 'v');
  for j = 1:numel(methods)
    method = methods{j};
    source = ss(G);
    if strcmp(method, 'matched')
      source = G;
    endif
    T = 0.05; T2 = 0.08; Wc = 10;
    if i == 1
      T = 0.01; T2 = 0.02;
    endif
    if strcmp(method, 'prewarp')
      Gd = c2d(source, T, method, Wc);
      Gd2 = c2d(source, T2, method, Wc);
    else
      Gd = c2d(source, T, method);
      Gd2 = c2d(source, T2, method);
    endif
    [nd, dd] = tfdata(Gd, 'v');
    [nr, dr] = tfdata(Gd2, 'v');
    cases{end+1} = struct('num', nc, 'den', dc, 'T', T, 'T2', T2, 'method', method, 'Wc', Wc, ...
      'numd', nd, 'dend', dd, 'numr', nr, 'denr', dr);
  endfor
endfor
data = struct('generator', 'scripts/reference/gen_discretization.m', 'octave', version(), ...
  'control', pkg('list', 'control'){1}.version, 'cases', {cases});
fid = fopen('tests/fixtures/discretization-octave.json', 'w');
fputs(fid, jsonencode(data));
fputs(fid, sprintf('\n'));
fclose(fid);
