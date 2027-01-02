// Inventário de evidências de validação (etapa V0 do plano de validação numérica, PR #1101).
// Lê docs/validation/inventario/*.json, confere o esquema e gera docs/validation/INVENTARIO.md.
// Usado por scripts/build-validation-inventory.mjs e tests/validation-inventory.test.mjs.
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, posix } from 'node:path';

export const INVENTORY_DIR = 'docs/validation/inventario';
export const OUTPUT = 'docs/validation/INVENTARIO.md';

export const ESTADOS = Object.freeze([
  'validado no escopo', 'regressão passou', 'divergente', 'não executado', 'inconclusivo', 'aguarda implementação', 'fora do escopo',
]);
export const NIVEIS = Object.freeze(['analitico', 'referencia-independente', 'regressao', 'desempenho', 'diagnostico']);
export const ACOES = Object.freeze(['reusar', 'reexecutar', 'ampliar', 'novo', 'adiar']);
export const PRIORIDADES = Object.freeze(['P0', 'P1', 'P2', 'P3']);
export const TIPOS_REFERENCIA = Object.freeze(['externa', 'analitica', 'interna-independente']);

const ENTRY_KEYS = Object.freeze([
  'id', 'frente', 'titulo', 'requisito', 'implementacao', 'relatorios', 'scripts', 'fixtures', 'testes', 'referencia',
  'metodo', 'tolerancia', 'escopo', 'resultado', 'resultado_negativo', 'nivel', 'estado', 'referencia_reexecutada_no_ci',
  'lacunas', 'prioridade', 'acao', 'justificativa', 'fontes',
]);
const PATH_LISTS = Object.freeze(['implementacao', 'relatorios', 'scripts', 'fixtures', 'testes']);
const TEXT_KEYS = Object.freeze(['titulo', 'requisito', 'metodo', 'tolerancia', 'escopo', 'resultado', 'justificativa']);
const FRONT_KEYS = Object.freeze(['ordem', 'frente', 'titulo', 'base', 'data', 'cobertura', 'entradas', 'nao_catalogados', 'observacoes']);

const exists = async (root, p) => stat(join(root, p)).then(() => true, () => false);
const isDir = async (root, p) => stat(join(root, p)).then((s) => s.isDirectory(), () => false);

/** Lê os arquivos de frente do inventário, na ordem do campo `ordem`. */
export async function loadInventory(root) {
  const dir = join(root, INVENTORY_DIR);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  const fronts = [];
  for (const file of files) fronts.push({ file: posix.join(INVENTORY_DIR, file), ...JSON.parse(await readFile(join(dir, file), 'utf8')) });
  return fronts.sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.file.localeCompare(b.file));
}

/** Lista os caminhos que a cobertura de uma frente exige: cada item é {pasta, prefixo, sufixo}. */
export async function requiredPaths(root, cobertura) {
  const out = [];
  for (const rule of cobertura) {
    const names = await readdir(join(root, rule.pasta)).catch(() => []);
    for (const name of names.sort()) {
      if (rule.prefixo && !name.startsWith(rule.prefixo)) continue;
      if (rule.sufixo && !name.endsWith(rule.sufixo)) continue;
      out.push(posix.join(rule.pasta, name));
    }
  }
  return out;
}

const norm = (p) => p.replace(/\/+$/, '');
/** Um caminho está coberto quando é citado por uma entrada (ele, uma pasta que o contém ou um arquivo dentro dele). */
export function coveredBy(path, cited) {
  const p = norm(path);
  return cited.some((q) => { const c = norm(q); return c === p || p.startsWith(c + '/') || c.startsWith(p + '/'); });
}

export function citedPaths(front) {
  const out = [];
  for (const e of front.entradas) out.push(...e.relatorios, ...e.scripts, ...e.fixtures);
  for (const n of front.nao_catalogados) out.push(n.caminho);
  return out;
}

/**
 * Confere esquema, valores, unicidade, existência dos caminhos, citações caminho:linha e cobertura. Devolve a lista de erros.
 * Opções: `lines` (padrão true) confere se a linha citada existe, lendo o arquivo; `coverage(rule)` escolhe as regras de
 * cobertura conferidas (padrão: todas). O teste da suíte desliga a leitura das linhas, porque os arquivos citados mudam em
 * outras PRs; o gerador (scripts/build-validation-inventory.mjs) confere tudo.
 */
export async function validateInventory(root, fronts, { lines: checkLines = true, coverage = () => true } = {}) {
  const errors = [];
  const err = (m) => errors.push(m);
  const ids = new Set();
  const lineCount = new Map();
  const lines = async (p) => {
    if (!lineCount.has(p)) lineCount.set(p, (await readFile(join(root, p), 'utf8')).split('\n').length);
    return lineCount.get(p);
  };
  for (const front of fronts) {
    const where = front.file;
    for (const k of FRONT_KEYS) if (!(k in front)) err(`${where}: falta a chave ${k}`);
    for (const k of Object.keys(front)) if (k !== 'file' && !FRONT_KEYS.includes(k)) err(`${where}: chave desconhecida ${k}`);
    if (!Number.isInteger(front.ordem)) err(`${where}: ordem deve ser inteiro`);
    if (!/^[0-9a-f]{40}$/.test(front.base || '')) err(`${where}: base deve ser um SHA completo`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(front.data || '')) err(`${where}: data deve ser AAAA-MM-DD`);
    if (!Array.isArray(front.entradas) || !front.entradas.length) { err(`${where}: sem entradas`); continue; }
    for (const e of front.entradas) {
      const at = `${where} ${e.id || '(sem id)'}`;
      for (const k of ENTRY_KEYS) if (!(k in e)) err(`${at}: falta a chave ${k}`);
      for (const k of Object.keys(e)) if (!ENTRY_KEYS.includes(k)) err(`${at}: chave desconhecida ${k}`);
      if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(e.id || '')) err(`${at}: id fora do padrão`);
      if (ids.has(e.id)) err(`${at}: id repetido`);
      ids.add(e.id);
      if (e.frente !== front.frente) err(`${at}: frente ${e.frente} difere da do arquivo (${front.frente})`);
      for (const k of TEXT_KEYS) if (typeof e[k] !== 'string' || !e[k].trim()) err(`${at}: ${k} vazio`);
      if (typeof e.resultado_negativo !== 'string') err(`${at}: resultado_negativo deve ser texto`);
      if (!ESTADOS.includes(e.estado)) err(`${at}: estado inválido ${e.estado}`);
      if (!NIVEIS.includes(e.nivel)) err(`${at}: nível inválido ${e.nivel}`);
      if (!ACOES.includes(e.acao)) err(`${at}: ação inválida ${e.acao}`);
      if (!PRIORIDADES.includes(e.prioridade)) err(`${at}: prioridade inválida ${e.prioridade}`);
      if (typeof e.referencia_reexecutada_no_ci !== 'boolean') err(`${at}: referencia_reexecutada_no_ci deve ser booleano`);
      if (!Array.isArray(e.referencia) || !e.referencia.length) err(`${at}: sem referência`);
      for (const r of e.referencia || []) {
        if (!r.ferramenta || !r.versao) err(`${at}: referência sem ferramenta ou versão`);
        if (!TIPOS_REFERENCIA.includes(r.tipo)) err(`${at}: tipo de referência inválido ${r.tipo}`);
      }
      if (!Array.isArray(e.lacunas)) err(`${at}: lacunas deve ser lista`);
      if (!e.relatorios?.length && !e.scripts?.length && !e.testes?.length) err(`${at}: nenhuma evidência citada`);
      for (const k of PATH_LISTS) {
        if (!Array.isArray(e[k])) { err(`${at}: ${k} deve ser lista`); continue; }
        for (const p of e[k]) if (!(await exists(root, p))) err(`${at}: ${k} cita caminho inexistente ${p}`);
      }
      for (const t of e.testes || []) if (!/^tests\/[^/]+\.test\.mjs$/.test(t)) err(`${at}: teste fora de tests/*.test.mjs: ${t}`);
      if (!Array.isArray(e.fontes) || !e.fontes.length) err(`${at}: sem fontes`);
      for (const f of e.fontes || []) {
        const m = /^(.+?):(\d+)(?:-(\d+))?$/.exec(f);
        if (!m) { err(`${at}: fonte fora do formato caminho:linha ${f}`); continue; }
        if (!(await exists(root, m[1])) || (await isDir(root, m[1]))) { err(`${at}: fonte cita arquivo inexistente ${f}`); continue; }
        if (!checkLines) continue;
        const last = Number(m[3] || m[2]);
        if (Number(m[2]) < 1 || last < Number(m[2]) || last > (await lines(m[1]))) err(`${at}: linha fora do arquivo em ${f}`);
      }
    }
    for (const n of front.nao_catalogados || []) {
      if (!n.caminho || !n.motivo) err(`${where}: item não catalogado sem caminho ou motivo`);
      else if (!(await exists(root, n.caminho))) err(`${where}: não catalogado cita caminho inexistente ${n.caminho}`);
    }
    const cited = citedPaths(front);
    for (const p of await requiredPaths(root, (front.cobertura || []).filter(coverage))) {
      if (!coveredBy(p, cited)) err(`${where}: ${p} não está em nenhuma entrada nem em nao_catalogados`);
    }
  }
  return errors;
}

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const rel = (p) => `../../${p}`;
// check.mjs não aceita link para pasta: uma pasta aponta para o README dela, ou fica como código.
const dirLinks = new Map();
const link = (p) => {
  const d = dirLinks.get(norm(p));
  if (d === undefined) return `[${p}](${rel(p)})`;
  return d ? `[${p}](${rel(d)})` : `\`${p}\``;
};
async function prepareLinks(root, paths) {
  for (const p of paths) {
    const n = norm(p);
    if (dirLinks.has(n) || !(await isDir(root, n))) continue;
    const readme = posix.join(n, 'README.md');
    dirLinks.set(n, (await exists(root, readme)) ? readme : '');
  }
}
const refText = (r) => r.map((x) => (x.versao && x.versao !== 'não registrado' ? `${x.ferramenta} (${x.versao})` : `${x.ferramenta} (versão não registrada)`)).join('; ');
// Âncora no estilo do GitHub: minúsculas, sem pontuação, espaços viram hífens.
const anchor = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');

/** Caminhos de scripts/validation e docs/validation que nenhuma frente cataloga ainda (ficam para as próximas partes da V0). */
export async function uncatalogued(root, fronts) {
  const cited = fronts.flatMap(citedPaths);
  const pool = [
    ...(await requiredPaths(root, [{ pasta: 'scripts/validation' }])),
    ...(await requiredPaths(root, [{ pasta: 'docs/validation', sufixo: '.md' }])),
  ];
  // Saídas e ferramentas deste próprio inventário não são evidência de validação.
  const own = new Set([OUTPUT, 'docs/validation/COBERTURA-COMPONENTES.md', 'docs/validation/COBERTURA-MODOS.md', 'scripts/validation/mode-trace']);
  return pool.filter((p) => !own.has(p) && !coveredBy(p, cited));
}

/** Gera o Markdown do inventário. */
export async function renderInventory(root, fronts) {
  const all = fronts.flatMap((f) => f.entradas);
  const rest = await uncatalogued(root, fronts);
  await prepareLinks(root, [...fronts.flatMap(citedPaths), ...all.flatMap((e) => e.testes), ...rest]);
  const out = [];
  out.push('# Inventário de evidências de validação (V0)', '');
  out.push('<!-- Gerado por scripts/build-validation-inventory.mjs a partir de docs/validation/inventario/*.json. Não edite à mão. -->', '');
  out.push('Etapa V0 do plano de validação numérica (PR #1101): catalogar a evidência que já existe antes de escrever ensaios novos. '
    + 'Este inventário **não reexecuta** referências externas, não altera tolerâncias nem a classificação do catálogo e não é, por si, evidência nova. '
    + 'Cada afirmação numérica cita o arquivo e a linha de onde veio (campo `fontes` no JSON). Os critérios gerais ficam em [VALIDATION.md](../VALIDATION.md).', '');
  out.push('Legenda. **Nível**: `analitico` (solução fechada), `referencia-independente` (ferramenta externa ou formulação separada do motor; o tipo diz qual), '
    + '`regressao` (guarda de não mudança, sem referência independente), `desempenho`, `diagnostico` (estudo para explicar uma diferença). '
    + '**Tipo da referência**: `externa` (outra ferramenta), `analitica`, `interna-independente` (formulação separada escrita no repositório; pode compartilhar dados e parte do código, então não conta como ferramenta externa). '
    + '**Ação proposta**: `reusar` (não repetir), `reexecutar`, `ampliar` (há lacuna registrada), `novo`, `adiar`. Prioridade e ação são propostas para revisão.', '');
  out.push('## Resumo', '');
  out.push('| Frente | Casos | Validado no escopo | Regressão passou | Divergente | Inconclusivo | Outros | Com teste no `npm test` | Referência externa reexecutada no CI | Ação `ampliar`/`novo` |');
  out.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const f of fronts) {
    const c = (pred) => f.entradas.filter(pred).length;
    const known = ['validado no escopo', 'regressão passou', 'divergente', 'inconclusivo'];
    out.push(`| [${cell(f.titulo)}](#${anchor(`frente ${f.frente}`)}) | ${f.entradas.length} | ${c((e) => e.estado === 'validado no escopo')} | ${c((e) => e.estado === 'regressão passou')} | ${c((e) => e.estado === 'divergente')} | ${c((e) => e.estado === 'inconclusivo')} | ${c((e) => !known.includes(e.estado))} | ${c((e) => e.testes.length > 0)} | ${c((e) => e.referencia_reexecutada_no_ci)} | ${c((e) => e.acao === 'ampliar' || e.acao === 'novo')} |`);
  }
  out.push('');
  out.push('## Lacunas prioritárias', '');
  out.push('Casos com ação `ampliar` ou `novo` e prioridade P0 ou P1, com a primeira lacuna registrada. Ponto de partida das etapas V1 (controle e eventos), V3 (conversores) e V4 (SEP).', '');
  const prio = all.filter((e) => (e.acao === 'ampliar' || e.acao === 'novo') && (e.prioridade === 'P0' || e.prioridade === 'P1'));
  for (const e of prio) out.push(`- **[${e.id}](#${anchor(e.id)})** (${e.prioridade}): ${cell(e.lacunas[0] || e.justificativa)}`);
  if (!prio.length) out.push('- Nenhuma.');
  out.push('');
  for (const f of fronts) {
    out.push(`## Frente: ${f.frente}`, '');
    out.push(`${cell(f.titulo)}. Fonte: [${f.file}](${rel(f.file)}). Base consultada: \`${f.base.slice(0, 12)}\` (${f.data}).`, '');
    if (f.observacoes?.length) {
      out.push('Observações gerais:', '');
      for (const o of f.observacoes) out.push(`- ${cell(o)}`);
      out.push('');
    }
    out.push('| Caso | Referência | Nível | Estado | Teste no `npm test` | Ação |', '|---|---|---|---|---|---|');
    for (const e of f.entradas) {
      out.push(`| [${e.id}](#${anchor(e.id)}) ${cell(e.titulo)} | ${cell(refText(e.referencia))} | ${e.nivel} | ${e.estado} | ${e.testes.length ? 'sim' : 'não'} | ${e.acao} (${e.prioridade}) |`);
    }
    out.push('');
    for (const e of f.entradas) {
      out.push(`### ${e.id}`, '');
      out.push(`**${cell(e.titulo)}.** ${cell(e.requisito)}`, '');
      out.push(`- **Referência:** ${cell(refText(e.referencia))}. Tipo: ${[...new Set(e.referencia.map((r) => r.tipo))].join(', ')}. Reexecutada no CI: ${e.referencia_reexecutada_no_ci ? 'sim' : 'não'}.`);
      out.push(`- **Método:** ${cell(e.metodo)}`);
      out.push(`- **Tolerância:** ${cell(e.tolerancia)}`);
      out.push(`- **Escopo:** ${cell(e.escopo)}`);
      out.push(`- **Resultado registrado:** ${cell(e.resultado)}`);
      if (e.resultado_negativo) out.push(`- **Divergências registradas:** ${cell(e.resultado_negativo)}`);
      out.push(`- **Nível e estado:** ${e.nivel}; ${e.estado}.`);
      if (e.lacunas.length) {
        out.push('- **Lacunas:**');
        for (const l of e.lacunas) out.push(`  - ${cell(l)}`);
      }
      out.push(`- **Ação proposta:** ${e.acao} (${e.prioridade}). ${cell(e.justificativa)}`);
      const ev = [...e.relatorios, ...e.scripts, ...e.fixtures, ...e.testes];
      if (ev.length) out.push(`- **Evidência:** ${ev.map(link).join(', ')}`);
      if (e.implementacao.length) out.push(`- **Implementação exercitada:** ${e.implementacao.map((p) => `\`${p}\``).join(', ')}`);
      out.push(`- **Fontes:** ${e.fontes.map((s) => `\`${s}\``).join(', ')}`);
      out.push('');
    }
    if (f.nao_catalogados?.length) {
      out.push(`#### Arquivos da frente deixados fora do inventário`, '');
      for (const n of f.nao_catalogados) out.push(`- ${link(n.caminho)}: ${cell(n.motivo)}`);
      out.push('');
    }
  }
  out.push('## Ainda não catalogado', '');
  out.push('Arquivos de `scripts/validation/` e `docs/validation/` que nenhuma frente deste inventário cobre ainda. Ficam para as próximas partes da V0 (Spice, SISO, Scripts, biblioteca numérica, `.evlib` e demais).', '');
  for (const p of rest) out.push(`- ${link(p)}`);
  if (!rest.length) out.push('- Nenhum.');
  out.push('');
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Cobertura por componente do FastSim: cada tipo do catálogo (docs/evlm/catalog.json) com a evidência mais forte de que o
// comportamento numérico dele é conferido. Gera docs/validation/COBERTURA-COMPONENTES.md.
export const COVERAGE_FILE = 'docs/validation/cobertura-componentes.json';
export const COVERAGE_OUTPUT = 'docs/validation/COBERTURA-COMPONENTES.md';
export const CLASSES = Object.freeze(['independente', 'independente-fora-da-suite', 'regressao', 'nenhuma', 'nao-numerico']);
const COVERAGE_KEYS = Object.freeze(['tipo', 'classe', 'evidencia', 'inventario', 'exemplos', 'proposta', 'prioridade', 'nota']);
const CLASS_TEXT = Object.freeze({
  'independente': 'independente (no npm test)', 'independente-fora-da-suite': 'independente, fora do npm test',
  'regressao': 'só regressão', 'nenhuma': 'nenhuma', 'nao-numerico': 'não numérico',
});

export async function loadCoverage(root) {
  const coverage = JSON.parse(await readFile(join(root, COVERAGE_FILE), 'utf8'));
  const catalog = JSON.parse(await readFile(join(root, coverage.catalogo), 'utf8')).components;
  return { coverage, catalog };
}

/** Confere a matriz: um item por tipo do catálogo, na ordem dele; classes, evidências e ids do inventário válidos. */
export async function validateCoverage(root, { coverage, catalog }, fronts, { lines: checkLines = true } = {}) {
  const errors = [], err = (m) => errors.push(m), types = Object.keys(catalog), ids = new Set(fronts.flatMap((f) => f.entradas.map((e) => e.id)));
  const got = coverage.componentes.map((c) => c.tipo);
  if (got.join() !== types.join()) {
    for (const t of types) if (!got.includes(t)) err(`${COVERAGE_FILE}: falta o tipo ${t} do catálogo`);
    for (const t of got) if (!types.includes(t)) err(`${COVERAGE_FILE}: tipo ${t} não está no catálogo`);
    if (!errors.length) err(`${COVERAGE_FILE}: os tipos devem seguir a ordem do catálogo`);
  }
  const cache = new Map();
  for (const c of coverage.componentes) {
    const at = `${COVERAGE_FILE} ${c.tipo}`;
    for (const k of COVERAGE_KEYS) if (!(k in c)) err(`${at}: falta a chave ${k}`);
    for (const k of Object.keys(c)) if (!COVERAGE_KEYS.includes(k)) err(`${at}: chave desconhecida ${k}`);
    if (!CLASSES.includes(c.classe)) err(`${at}: classe inválida ${c.classe}`);
    if (!Number.isInteger(c.exemplos) || c.exemplos < 0) err(`${at}: exemplos deve ser inteiro`);
    const strong = c.classe === 'independente' || c.classe === 'independente-fora-da-suite';
    if (strong && !c.evidencia.length) err(`${at}: classe ${c.classe} sem evidência citada`);
    if (c.classe === 'independente' && !c.evidencia.some((e) => /^tests\/[^/]+\.test\.mjs$/.test(e.arquivo))) err(`${at}: independente exige um teste do npm test`);
    const gap = c.classe === 'regressao' || c.classe === 'nenhuma';
    if (gap && (!c.proposta || !PRIORIDADES.includes(c.prioridade))) err(`${at}: lacuna sem proposta ou prioridade`);
    if (!gap && (c.proposta || c.prioridade)) err(`${at}: proposta e prioridade só para lacunas`);
    if (c.classe === 'nao-numerico' && !c.nota) err(`${at}: não numérico sem motivo na nota`);
    for (const id of c.inventario) if (!ids.has(id)) err(`${at}: id de inventário inexistente ${id}`);
    for (const e of c.evidencia) {
      if (!e.arquivo || !Number.isInteger(e.linha) || !e.oraculo) { err(`${at}: evidência incompleta`); continue; }
      if (!(await exists(root, e.arquivo)) || (await isDir(root, e.arquivo))) { err(`${at}: evidência cita arquivo inexistente ${e.arquivo}`); continue; }
      if (!checkLines) continue;
      if (!cache.has(e.arquivo)) cache.set(e.arquivo, (await readFile(join(root, e.arquivo), 'utf8')).split('\n').length);
      if (e.linha < 1 || e.linha > cache.get(e.arquivo)) err(`${at}: linha ${e.linha} fora de ${e.arquivo}`);
    }
  }
  return errors;
}

export function coverageSummary({ coverage }) {
  const count = (k) => coverage.componentes.filter((c) => c.classe === k).length;
  const numeric = coverage.componentes.length - count('nao-numerico');
  return { total: coverage.componentes.length, numeric, independent: count('independente'), outside: count('independente-fora-da-suite'), regression: count('regressao'), none: count('nenhuma'), nonNumeric: count('nao-numerico') };
}

export function renderCoverage({ coverage, catalog }) {
  const s = coverageSummary({ coverage }), out = [];
  const name = (t) => catalog[t]?.name?.['pt-BR'] ?? t;
  out.push('# Cobertura de validação por componente do FastSim', '');
  out.push('<!-- Gerado por scripts/build-validation-inventory.mjs a partir de docs/validation/cobertura-componentes.json. Não edite à mão. -->', '');
  out.push(`Cada tipo do [catálogo de componentes](../evlm/catalog.json) com a evidência mais forte de que o comportamento numérico dele é conferido contra um oráculo que não vem do motor (solução fechada, sequência calculada à mão, integração independente escrita no teste ou saída congelada de ferramenta externa). Base consultada: \`${coverage.base.slice(0, 12)}\` (${coverage.data}). O inventário por caso fica em [INVENTARIO.md](INVENTARIO.md).`, '');
  out.push(`**${s.independent} de ${s.numeric} componentes numéricos** têm verificação independente no \`npm test\`; ${s.outside} só fora da suíte, ${s.regression} só regressão e ${s.none} sem teste numérico. Outros ${s.nonNumeric} não têm comportamento numérico (widgets de exibição, terras, roteamento que só move valores, gravação).`, '');
  out.push('Classes: **independente** (teste do `npm test` com oráculo independente e tolerância), **independente, fora do npm test** (só em script ou relatório), **só regressão** (autoconsistência, faixas, comparação com o próprio motor), **nenhuma**, **não numérico**. "Independente" diz que há ao menos um caso com oráculo; a nota diz quando a cobertura é parcial (um nível do modelo, um modo, um ponto de operação). Prioridade e proposta são sugestões para revisão.', '');
  out.push('## Lacunas', '');
  out.push('| Componente | Tipo | Classe | Exemplos que usam | Prioridade | Caso proposto |', '|---|---|---|---|---|---|');
  const rank = { P0: 0, P1: 1, P2: 2, P3: 3 };
  const gaps = coverage.componentes.filter((c) => c.classe !== 'independente' && c.classe !== 'nao-numerico').sort((a, b) => rank[a.prioridade] - rank[b.prioridade] || b.exemplos - a.exemplos || a.tipo.localeCompare(b.tipo));
  for (const c of gaps) out.push(`| ${cell(name(c.tipo))} | \`${c.tipo}\` | ${CLASS_TEXT[c.classe]} | ${c.exemplos} | ${c.prioridade} | ${cell(c.proposta)} |`);
  if (!gaps.length) out.push('| — | — | — | — | — | — |');
  out.push('');
  out.push('## Todos os componentes', '');
  out.push('| Componente | Tipo | Categoria | Classe | Evidência | Inventário | Nota |', '|---|---|---|---|---|---|---|');
  for (const c of coverage.componentes) {
    const ev = c.evidencia.map((e) => `[${e.arquivo.split('/').pop()}:${e.linha}](${rel(e.arquivo)}) (${cell(e.oraculo)})`).join('; ');
    out.push(`| ${cell(name(c.tipo))} | \`${c.tipo}\` | ${catalog[c.tipo]?.category ?? '—'} | ${CLASS_TEXT[c.classe]} | ${ev || '—'} | ${c.inventario.map((id) => `[${id}](INVENTARIO.md#${anchor(id)})`).join(', ') || '—'} | ${cell(c.nota) || '—'} |`);
  }
  out.push('');
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------------
// Cobertura por modo: cada valor de cada parâmetro de escolha (choice ou bool) que muda o comportamento numérico de um
// componente. docs/validation/modos-exercitados.json é gerado por scripts/validation/mode-trace/run.mjs, que roda a suíte
// com um gancho em normComp (assets/js/fastsim/model.js) e anota quais testes montaram um modelo com cada modo.

export const MODES_FILE = 'docs/validation/modos-exercitados.json';
export const MODES_OUTPUT = 'docs/validation/COBERTURA-MODOS.md';
// Parâmetros que só mudam desenho, quais saídas aparecem, pinos de medição ou as análises por período: não são modos.
const NOT_MODE = new Set(['view', 'symbolStyle', 'connIcon', 'measure', 'measureP', 'measureTj', 'analysisSwitch', 'portKind']);
// Tipos que não chegam ao modelo achatado, onde o gancho olha: os núcleos internos são montados pelo motor a partir de
// cpl_ac1/cpl_ac3 (os modos contam no componente da paleta) e `port` some no achatamento do submodelo.
export const NOT_TRACED = Object.freeze({ cpl_ac1_core: 'cpl_ac1', cpl_ac3_core: 'cpl_ac3', port: null });
export const isModeParam = (name, spec) => (spec?.kind === 'choice' || spec?.kind === 'bool') && !NOT_MODE.has(name) && !name.startsWith('show_');
const modeValues = (spec) => (spec.kind === 'bool' ? ['true', 'false'] : spec.choices.map(String));
/** Normaliza o texto de um valor lido num modelo para o valor do catálogo (bools aceitam 1/0, yes/no). */
export function modeValue(spec, v) {
  const s = String(v);
  if (spec.kind === 'bool') return /^(true|1|yes)$/i.test(s) ? 'true' : /^(false|0|no)$/i.test(s) ? 'false' : null;
  return spec.choices.map(String).includes(s) ? s : null;
}

/** Lista [tipo, parâmetro, valor] de todos os modos dos componentes numéricos, na ordem do catálogo. */
export function modeUniverse({ coverage, catalog }) {
  const numeric = new Set(coverage.componentes.filter((c) => c.classe !== 'nao-numerico').map((c) => c.tipo)), out = [];
  for (const [t, def] of Object.entries(catalog)) {
    if (!numeric.has(t) || t in NOT_TRACED) continue;
    for (const [p, spec] of Object.entries(def.params ?? {})) if (isModeParam(p, spec)) for (const v of modeValues(spec)) out.push([t, p, v]);
  }
  return out;
}

export async function loadModes(root) {
  return JSON.parse(await readFile(join(root, MODES_FILE), 'utf8'));
}

/** Confere modos-exercitados.json: só modos do universo, testes que existem. */
export async function validateModes(root, modes, cov) {
  const errors = [], err = (m) => errors.push(m), universe = new Set(modeUniverse(cov).map((m) => m.join('\u0000')));
  for (const k of ['base', 'data', 'geradoPor', 'arquivos', 'modos']) if (!(k in modes)) err(`${MODES_FILE}: falta a chave ${k}`);
  const files = new Set();
  for (const [t, byParam] of Object.entries(modes.modos ?? {})) {
    for (const [p, byValue] of Object.entries(byParam)) {
      for (const [v, tests] of Object.entries(byValue)) {
        if (!universe.has([t, p, v].join('\u0000'))) err(`${MODES_FILE}: ${t}.${p}=${v} não é modo de componente numérico do catálogo`);
        if (!Array.isArray(tests) || !tests.length) err(`${MODES_FILE}: ${t}.${p}=${v} sem teste`);
        for (const f of tests ?? []) files.add(f);
      }
    }
  }
  for (const f of files) if (!/^tests\/[^/]+\.test\.mjs$/.test(f) || !(await exists(root, f))) err(`${MODES_FILE}: teste inexistente ${f}`);
  return errors;
}

/** Cada modo com os testes que o rodam e se algum deles é evidência independente citada na matriz por componente. */
export function modeCoverage(cov, modes) {
  const strong = new Map(cov.coverage.componentes.map((c) => [c.tipo, c.classe === 'independente' ? new Set(c.evidencia.map((e) => e.arquivo)) : new Set()]));
  return modeUniverse(cov).map(([t, p, v]) => {
    const tests = modes.modos?.[t]?.[p]?.[v] ?? [];
    return { tipo: t, param: p, valor: v, testes: tests, independente: tests.some((f) => strong.get(t).has(f)) };
  });
}

export function modeSummary(rows) {
  return { total: rows.length, run: rows.filter((r) => r.testes.length).length, independent: rows.filter((r) => r.independente).length };
}

export function renderModes(cov, modes) {
  const rows = modeCoverage(cov, modes), s = modeSummary(rows), out = [], { catalog } = cov;
  const name = (t) => catalog[t]?.name?.['pt-BR'] ?? t;
  const label = (t, p) => catalog[t]?.params?.[p]?.label?.['pt-BR'] ?? p;
  const byType = new Map();
  for (const r of rows) { if (!byType.has(r.tipo)) byType.set(r.tipo, []); byType.get(r.tipo).push(r); }
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)} %` : '—');
  out.push('# Cobertura de validação por modo de componente do FastSim', '');
  out.push(`<!-- Gerado por scripts/build-validation-inventory.mjs a partir de ${MODES_FILE}. Não edite à mão. -->`, '');
  out.push(`Um **modo** é um valor de um parâmetro de escolha (lista ou sim/não) de um componente numérico do [catálogo](../evlm/catalog.json): \`level=ideal\`, \`domain=discrete\`, \`method=dsogi\`. Parâmetros que só mudam o desenho, quais saídas aparecem, os pinos de medição ou as análises por período não contam (\`view\`, \`symbolStyle\`, \`connIcon\`, \`show_*\`, \`measure*\`, \`analysisSwitch\`, \`portKind\`). Um parâmetro que um modelo não escreve conta com o valor padrão do catálogo. Ficam de fora \`cpl_ac1_core\` e \`cpl_ac3_core\` (o motor os monta a partir de \`cpl_ac1\` e \`cpl_ac3\`, onde os modos contam) e \`port\` (some quando o submodelo é achatado; o enable e o trigger de submodelo têm testes próprios).`, '');
  out.push(`A contagem vem de uma execução instrumentada de \`npm test\` (\`node scripts/validation/mode-trace/run.mjs\`, base \`${modes.base.slice(0, 12)}\`, ${modes.data}; ${modes.arquivos} arquivos de teste montam modelos): um gancho em \`assets/js/fastsim/model.js\` (em \`normComp\`, para a netlist, e na leitura do diagrama do editor) anota cada modo de cada componente de um modelo que um teste montou, como o editor e o catálogo o escrevem (antes dos apelidos e da normalização do motor, que trocam, por exemplo, \`domain = discrete\` de um medidor pela simples presença de \`Ts\`), e o que um script de validação roda conta para o teste que o chamou. **Rodado** diz só que algum teste simulou o modo; **no teste independente** diz que o modo aparece num modelo de um arquivo citado como evidência independente do componente em [COBERTURA-COMPONENTES.md](COBERTURA-COMPONENTES.md), o que aponta onde há oráculo, mas não prova que aquele modo específico tem asserção. Testes que chamam funções internas sem montar modelo não entram.`, '');
  out.push(`**${s.run} de ${s.total} modos (${pct(s.run, s.total)})** são rodados por algum teste; **${s.independent} (${pct(s.independent, s.total)})** aparecem num teste independente do componente. Dos ${cov.coverage.componentes.filter((c) => c.classe !== 'nao-numerico').length} componentes numéricos, ${byType.size} têm parâmetro de modo, e ${[...byType.values()].filter((r) => r.every((x) => x.testes.length)).length} desses têm todos os modos rodados.`, '');
  out.push('## Modos nunca rodados', '');
  out.push('| Componente | Tipo | Modos rodados | Parâmetro | Valores sem teste |', '|---|---|---|---|---|');
  let any = false;
  for (const [t, rs] of byType) {
    const miss = new Map();
    for (const r of rs) if (!r.testes.length) { if (!miss.has(r.param)) miss.set(r.param, []); miss.get(r.param).push(r.valor); }
    const run = rs.filter((r) => r.testes.length).length;
    for (const [p, vs] of miss) { any = true; out.push(`| ${cell(name(t))} | \`${t}\` | ${run} de ${rs.length} | ${cell(label(t, p))} (\`${p}\`) | ${vs.map((v) => `\`${v}\``).join(', ')} |`); }
  }
  if (!any) out.push('| — | — | — | — | — |');
  out.push('');
  out.push('## Todos os componentes', '');
  out.push('| Componente | Tipo | Modos | Rodados | No teste independente |', '|---|---|---|---|---|');
  for (const [t, rs] of byType) {
    const run = rs.filter((r) => r.testes.length).length, ind = rs.filter((r) => r.independente).length;
    out.push(`| ${cell(name(t))} | \`${t}\` | ${rs.length} | ${run} | ${ind} |`);
  }
  out.push('');
  return out.join('\n');
}
