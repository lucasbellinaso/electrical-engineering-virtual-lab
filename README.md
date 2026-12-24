# Electrical Engineering Virtual Lab (EEVL)

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25506639.svg)](https://doi.org/10.5281/zenodo.25506639)

O EEVL é um portal aberto de aplicativos educacionais para Engenharia Elétrica, voltado à aprendizagem, experimentação e projeto de controle de baixa e média complexidade. Seus três pilares são **simplicidade de uso**, **transparência matemática** e **modularidade**.

Os aplicativos rodam localmente no navegador, sem backend ou instalação obrigatória. O projeto é estático e compatível com GitHub Pages em subdiretórios; a instalação como PWA é opcional. Não é um substituto completo para MATLAB, Simulink ou outros ambientes científicos.

> **EN:** [Open EEVL](https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/) to simulate circuits and control systems, run numerical experiments and plot results in your browser. See the [citation guide](CITATION.md) for platform and application credits.
>
> **ES:** Colección abierta de aplicaciones educativas de ingeniería eléctrica para navegador, centrada en la facilidad de uso, la transparencia matemática y la modularidad.

## Como citar

**Se você usar o EEVL em artigo, trabalho acadêmico, relatório ou material didático, cite-o.** A citação é um pedido, e não uma condição da licença MIT. Ela ajuda a manter o projeto e reconhece quem fez cada aplicativo.

> BELLINASO, Lucas Vizzotto. EEVL – Electrical Engineering Virtual Lab. [S. l.]: EEVL, 2026. DOI: 10.5281/zenodo.25506639. Disponível em: https://lucasbellinaso.github.io/electrical-engineering-virtual-lab/. Acesso em: dia mês ano.

```bibtex
@software{bellinaso2026eevl,
  author = {Bellinaso, Lucas Vizzotto},
  title  = {EEVL -- Electrical Engineering Virtual Lab},
  year   = {2026},
  doi    = {10.5281/zenodo.25506639},
  url    = {https://doi.org/10.5281/zenodo.25506639}
}
```

> **EN:** If you use EEVL in a paper, thesis, report or teaching material, please cite it as above.
>
> **ES:** Si usa EEVL en un artículo, tesis, informe o material didáctico, cítelo como arriba.

Para citar a plataforma, use o [DOI geral do EEVL](https://doi.org/10.5281/zenodo.25506639). Para reproduzir um resultado, cite a versão utilizada. A [v1.0.0](https://doi.org/10.5281/zenodo.25506640) tem DOI próprio.

Use [CITATION.cff](CITATION.cff) para citar a plataforma. Para identificar os autores de cada aplicativo e consultar as referências disponíveis, veja o [guia de citação](CITATION.md).

### Autoria dos aplicativos

- [Lucas Vizzotto Bellinaso](https://orcid.org/0000-0002-0979-0948) — plataforma EEVL, Scripts, FastSim, SISO e Spice.
- [Mauricio Sperandio](https://orcid.org/0000-0003-4507-8437) — linhas de transmissão.
- [Carlos Henrique Barriquello](https://orcid.org/0000-0003-4454-6809) — modulação digital e conversão A/D.
- [Tiago Martinuzzi Buriol](https://orcid.org/0000-0002-3054-4434) — transformada discreta de Fourier.
- [Rodrigo Varella Tambara](https://orcid.org/0000-0003-2968-6184) — MRAC Design.
- [Renan Rodrigo Duarte](https://orcid.org/0000-0001-8427-8621) — laboratórios de transistores e amplificadores.
- [Bruno Boessio Vizzotto](https://orcid.org/0009-0002-2911-9972) — codificação, streaming e compressão de imagens.

O GitHub usa `CITATION.cff` e o Zenodo usa `.zenodo.json`. Ao atualizar os créditos, confira os dois arquivos e `data/people.json`. Os autores de cada aplicativo devem constar como criadores no registro individual e podem publicar o software em sua própria conta no Zenodo. Relacione o registro ao DOI geral do EEVL com `IsPartOf` e cadastre o DOI do aplicativo em `data/citation.json`. Depois, execute `node scripts/build-citation.mjs`.

Estão previstos registros individuais para Scripts, FastSim, SISO e MRAC Design. Na publicação de Spice e Lecture, estão previstos registros próprios, com coautoria de Lucas Vizzotto Bellinaso e Bruno Boessio Vizzotto no Lecture.

## Executar e verificar

Para desenvolvimento local, na raiz do projeto:

```sh
python -m http.server 8000
```

Acesse http://localhost:8000. É necessário servir por HTTP; abrir o arquivo diretamente (`file://`) não permite o funcionamento de módulos e recursos do navegador.

Com Node.js 22 ou superior, execute os testes sem instalar dependências:

```sh
npm.cmd test
```

Não é necessário `npm install` nem build de produção. Ao atualizar fontes TypeScript vendorizadas,
execute `node scripts/vendor-spice-schematic.mjs` (Node 22.18.0) e versione os módulos gerados. A suíte inclui verificações de integridade e testes numéricos; critérios e limites estão em [docs/VALIDATION.md](docs/VALIDATION.md).

## Aplicativos disponíveis

O catálogo contém 27 aplicativos. Como idiomas, estado e caminhos mudam com o catálogo,
consulte a lista vigente em [data/simulators.json](data/simulators.json). Nos seis
aplicativos legados, o original preservado continua em português e a apresentação
EN/ES é parcial. O template RC é um exemplo de contribuição, não um aplicativo listado.

## Estrutura principal

- `index.html`, `papers.html`, `about.html`, `contribute.html`: portal e páginas informativas.
- `assets/js/`, `assets/css/`, `assets/vendor/`: módulos compartilhados, estilos e bibliotecas locais.
- `data/`, `locales/`: catálogo/configuração e traduções do portal.
- `simulators/`: aplicativos e modelos.
- `templates/simulator/`: template funcional de referência.
- `tests/`, `scripts/`: testes e verificações automatizadas.
- `docs/`: contratos, idioma, validação e decisões do projeto.

## Documentação normativa

Consulte estes documentos antes de propor mudanças:

- [AGENTS.md](AGENTS.md) — instruções de trabalho.
- [ARCHITECTURE.md](ARCHITECTURE.md) — arquitetura, estado implementado e decisões.
- [ROADMAP.md](ROADMAP.md) — propostas futuras, não funcionalidades disponíveis.
- [docs/API.md](docs/API.md) — APIs atuais dos modelos e módulos.
- [docs/LANGUAGE.md](docs/LANGUAGE.md) — proposta de linguagem futura; não há intérprete implementado.
- [docs/I18N.md](docs/I18N.md) — idiomas, seleção e contratos de tradução.
  O conteúdo do EEVL Scripts (mensagens de erro e ajuda) em en e es é tradução automática, aguardando revisão humana.
- [docs/VALIDATION.md](docs/VALIDATION.md) — critérios e evidências científicas.
- [CONTRIBUTING.md](CONTRIBUTING.md) — fluxo de contribuição.

## GitHub Pages, PWA e dependências

O site pode ser hospedado como conteúdo estático no GitHub Pages; o fluxo de contribuição não faz merge automaticamente. O Service Worker mantém o shell e armazena recursos visitados sob demanda. A PWA é opcional e o navegador pode remover dados em cache.

Plotly 2.35.2 e KaTeX são distribuídos localmente; o EEVL Scripts experimental desenha gráficos 3-D com renderizador SVG próprio; veja as licenças em `assets/vendor/`. O código original do portal está sob licença MIT ([LICENSE](LICENSE)); preserve atribuições e licenças dos materiais fornecidos.

Um interpretador genérico MATLAB/Octave, um sistema de projetos compartilhado e um motor genérico de simulação permanecem planejados. O EEVL Scripts experimental oferece hoje uma linguagem matemática implementada, sem equivaler a esses ambientes. Consulte [ROADMAP.md](ROADMAP.md) e os documentos do EEVL Scripts para o estado de cada parte.

> **EN:** Run `python -m http.server 8000` for local development and `npm.cmd test` with Node.js 22+. No package installation or production build is required. The 27 catalog apps use the languages declared in each record; the six legacy apps keep the original Portuguese application and offer a partial EN/ES presentation. See the linked architecture and validation documents before contributing.
>
> **ES:** Para desarrollo local, ejecute `python -m http.server 8000`; las pruebas requieren Node.js 22+ (`npm.cmd test`). No hace falta instalar paquetes ni generar una compilación. El catálogo contiene 27 aplicaciones; cada registro indica sus idiomas. Seis aplicaciones heredadas conservan la aplicación original en portugués y ofrecen una presentación EN/ES parcial.
