"""Gera modelo Modelica usando a sequência de chaveamento gravada pelo FastSim."""
import json
from pathlib import Path

x = json.loads(Path('fastsim-1us.json').read_text())
times, values = x['switchT'], x['switchV']
assert times[0] == 0 and values[0] == 1
assert all(b > a for a, b in zip(times, times[1:]))
assert all(values[i] == 1 - values[i-1] for i in range(1, len(values)))
# O último valor é uma sentinela após o fim da simulação.
edges = times[1:] + [1.0]
source = Path('BuckOpenModelica.mo').read_text()
source = source.replace('model BuckOpenModelica', 'model BuckSharedPWM', 1).replace('end BuckOpenModelica;', 'end BuckSharedPWM;')
source = source.replace('  discrete Real duty(start=0.5, fixed=true);', '')
source = source.replace('protected\n', 'protected\n  parameter Real edges[%d] = {%s};\n  discrete Integer edgeIndex(start=1, fixed=true);\n' % (len(edges), ','.join(format(t, '.17g') for t in edges)), 1)
start_decl = source.index('  discrete Real integral')
end_decl = source.index('  Real loadCurrent', start_decl)
source = source[:start_decl] + source[end_decl:]
start = source.index('  when sample(0, Ts) then')
end = source.index('  // A corrente de roda livre', start)
source = source[:start] + '''  when time >= edges[pre(edgeIndex)] then
    edgeIndex = pre(edgeIndex) + 1;
  end when;
  gate = mod(edgeIndex, 2) == 1;

''' + source[end:]
Path('BuckSharedPWM.mo').write_text(source)
Path('build-shared.mos').write_text('loadFile("BuckSharedPWM.mo");\nbuildModel(BuckSharedPWM, stopTime=0.08, numberOfIntervals=80000, tolerance=1e-10, outputFormat="csv", variableFilter="iL|vo");\ngetErrorString();\n')
print(f'PWM comum: {len(times)-1} bordas do FastSim importadas no OpenModelica')
