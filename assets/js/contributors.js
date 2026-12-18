// Tabela de contribuidores do site: quantos aplicativos disponíveis cada pessoa assina e a ordem de exibição.
// Sem DOM; a contagem compara o nome exatamente como está em data/simulators.json (authors e contributors).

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
