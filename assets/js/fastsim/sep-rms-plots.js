/**
 * Agrupamento dos sinais da dinâmica RMS (sep-rms.js) em figuras por grandeza, para o gráfico do FastSim: ângulo, frequência, potência e tensão.
 * @module fastsim/sep-rms-plots
 */
/** Grupos na ordem das figuras: `suffix` é o fim do nome do sinal (`<máquina>.delta`); o rótulo é a chave de tradução do grupo. */
export const RMS_PLOT_GROUPS = Object.freeze([
  { key: 'delta', suffixes: ['.delta'] },
  { key: 'frequency', suffixes: ['.f'] },
  { key: 'power', suffixes: ['.Pe', '.Pm'] },
  { key: 'voltage', suffixes: ['.Vt', '.V'] },
]);
/** `{key, names}` de cada grupo que tem sinal; um sinal pertence a um só grupo (o sufixo mais longo vence: `.Vt` antes de `.V`). */
export function rmsPlotGroups(signals) {
  const names = Object.keys(signals ?? {}).filter((k) => typeof signals[k]?.[0] === 'number');
  return RMS_PLOT_GROUPS.map((g) => ({ key: g.key, names: names.filter((n) => g.suffixes.some((s) => n.endsWith(s) && (s !== '.V' || !n.endsWith('.Vt')))) })).filter((g) => g.names.length);
}
/**
 * Plano das figuras de todas as regiões de uma execução: cada região ganha as suas figuras (ids consecutivos a partir de `firstId`),
 * com a própria base de tempo e os próprios sinais. Só entram resultados `ok`.
 * @returns {{id:number, region:string, key:string, names:string[], time:number[], signals:object}[]}
 */
export function planRmsFigures(results, firstId = 1) {
  const plan = []; let id = firstId;
  for (const r of results ?? []) {
    if (!r?.ok) continue;
    for (const g of rmsPlotGroups(r.signals)) plan.push({ id: id++, region: r.region, key: g.key, names: g.names, time: r.time, signals: r.signals });
  }
  return plan;
}
