// Tabela de contribuidores do site: quantos aplicativos disponíveis cada pessoa assina e a ordem de exibição.
// Sem DOM; a contagem compara o nome exatamente como está em data/simulators.json (authors e contributors).
// Pessoas, títulos e instituições vêm de data/people.json: {schemaVersion: 1, people: [{name, title, institution}]}; title é
// uma chave de tradução (titleProfDr → "Prof. Dr." em pt-BR e es, "Prof." em en), para seguir o uso de cada idioma.
// O título fica separado do nome para que a contagem continue pelo nome exato do catálogo.

/** Número de aplicativos disponíveis em que `name` consta como autor ou contribuidor. */
export function countContributions(name, catalog) {
  return catalog.filter((app) => app.status === 'available' && [...(app.authors ?? []), ...(app.contributors ?? [])].includes(name)).length;
}

/** [{name, count}] por quantidade de contribuições (maior primeiro) e, em empate, por ordem alfabética do idioma `locale`. */
export function rankContributors(people, catalog, locale = 'pt-BR') {
  const collator = new Intl.Collator(locale, {sensitivity: 'base', numeric: true});
  return people.map((name) => ({name, count: countContributions(name, catalog)}))
    .sort((a, b) => b.count - a.count || collator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Lista de pessoas validada a partir do JSON de data/people.json. Lança TypeError com dados inválidos. */
export function parsePeople(data) {
  if (!data || data.schemaVersion !== 1 || !Array.isArray(data.people)) throw new TypeError('data/people.json inválido');
  const seen = new Set();
  return data.people.map((p) => {
    if (!p || typeof p.name !== 'string' || !p.name.trim()) throw new TypeError('pessoa sem nome em data/people.json');
    if (seen.has(p.name)) throw new TypeError(`pessoa repetida em data/people.json: ${p.name}`);
    seen.add(p.name);
    return { name: p.name, title: typeof p.title === 'string' ? p.title.trim() : '', institution: typeof p.institution === 'string' ? p.institution : '' };
  });
}

/** Nome com o título traduzido por `translate(chave)` ("Prof. Dr. Nome"); nome sem cadastro ou sem título sai como está. */
export function displayName(name, people = [], translate = (key) => key) {
  const p = people.find((x) => x.name === name);
  const title = p && p.title ? translate(p.title) : '';
  return title && title !== p.title ? `${title} ${p.name}` : name;
}
