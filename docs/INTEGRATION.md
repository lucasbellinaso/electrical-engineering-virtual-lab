# Integração dos arquivos fornecidos / Supplied-file integration

## Português

Durante a implementação foram recebidos seis arquivos em três pastas do usuário.
Todos foram preservados; veja hashes SHA-256 em `provenance.json`.

| Original | Cópia de execução | Alterações |
|---|---|---|
| Control Systems/SisoApp - projeto de controladores.html | simulators/control-systems/siso/ | Até 18/12/2026: Plotly local 2.35.2 e proteção em `renderRows()`. Desde 19/12/2026 o integrado evolui (núcleo compartilhado, arquivo, API); o original é a referência de regressão. Ver [SISO.md](SISO.md) |
| Power Electronics/simulador_buck.html | simulators/power-electronics/buck/app.html | Nenhuma; cópia idêntica |
| Power Electronics/dab_dinamico.html | simulators/power-electronics/dab/app.html | Nenhuma; cópia idêntica |
| Fundamental Eletronics and Electrical Circuits/laboratorio_ampop.html | simulators/analog-electronics/opamp/app.html | Nenhuma; cópia idêntica |
| Control Systems/Buck com PID.html | simulators/control-systems/buck-pid/app.html | Remoção dos dois links Google Fonts; auxiliar local para escala Y acumulada, observando amostras já armazenadas e reinicializações, sem mudar funções numéricas |

| Power Electronics/buck_degrau.html | simulators/power-electronics/buck-step/app.html | Nenhuma; cópia idêntica |

**Os originais e seus hashes permanecem intactos.** O teste de preservação compara
os arquivos integrados com transformações exatas e explícitas sobre essas fontes.
O [MRAC Design](MRAC-DESIGN.md), de Rodrigo Varella Tambara, tem interface e
modelo integrados ao EEVL. O autor autorizou disponibilizar o original no
repositório e a adaptação no site, ambos sob a [licença MIT](../LICENSE).
O HTML recebido fica em `.github/sources/mrac-design/`, diretório excluído
do pacote do GitHub Pages pelo fluxo de publicação atual. Seu SHA-256 consta
no registro de adaptações em `provenance.json` e é verificado nos testes.
No Buck PID, o script integrado inclui observação para apresentação acumulada dos
limites Y; corpos de PID, integração, `period`, `push`, `resetSim` e `resetBuf`
permanecem idênticos ao original. Os wrappers carregam
`assets/js/legacy-i18n.js`, uma prévia EN/ES por correspondência exata de
textos e padrões ancorados no iframe de mesma origem. A seleção PT-BR restaura
os textos originais mapeados. Fórmulas, cálculos numéricos, valores de entrada e autoria são
preservados. A camada inclui textos SVG/Plotly, rótulos canvas e mensagens de
diálogos; o código exportado continua original. O aviso identifica a prévia e os
seis registros continuam declarando PT-BR no catálogo até a revisão. O mecanismo
e seus limites estão em [I18N.md](I18N.md). A aparência herdada não acompanha o tema.
Cada `index.html` fornece apresentação no portal, retorno,
metadados, aviso de validação e iframe; abrir página inteira mantém as funções de
URL e exportação que cada original já oferece. Não foram adicionadas funções de
exportação ausentes aos modelos legados. O template exemplifica essas funções.


## Laboratório de FETs (contribuição, 04/12/2026)

O simulador de transistores de efeito de campo (JFET, MOSFET tipo depleção e MOSFET
tipo intensificação, canal n) foi contribuído por Renan Rodrigo Duarte (UFSM) e disponibilizado sob a [licença MIT](../LICENSE).
Na revisão, o autor removeu do próprio arquivo o rodapé e o cabeçalho de créditos
(a autoria aparece nos metadados do portal); o arquivo arquivado já é
essa versão revisada. O conteúdo
se baseia em BOYLESTAD, R. L.; NASHELSKY, L. *Dispositivos Eletrônicos e Teoria de
Circuitos*, 11ª ed., Pearson, 2013. O código das animações foi gerado por IA; conteúdo
e modelo são do autor. O HTML recebido fica em `.github/sources/fet-lab/laboratorio_fets.html`; a cópia de
execução `simulators/analog-electronics/fet-lab/app.html` difere dele apenas pela remoção dos dois
`<link>` externos do Google Fonts, como no Buck PID (hashes e mudança em
`provenance.json`). O wrapper `index.html` fornece apresentação no portal, metadados,
aviso de validação e iframe. Como nos aplicativos legados, a apresentação EN/ES é
feita por `assets/js/legacy-i18n.js` com o dicionário `assets/js/legacy-locales/fet-lab.js`
(textos exatos e padrões ancorados, inclusive rótulos desenhados no canvas); o
arquivo do autor não é modificado. O aplicativo não depende de rede: sem os
links do Google Fonts, usa as fontes de reserva declaradas no CSS. Modelo e interface não foram alterados; equações, hipóteses e
limitações estão no próprio aplicativo. Validação: **experimental**, sem evidência
independente fornecida.

Biblioteca compartilhada: `assets/js/core/` e `assets/js/circuits/` não têm modelo de JFET ou
MOSFET (o único dispositivo não linear é o diodo, em `diode-model.js`; JFET e MOSFET existem
apenas como símbolos visuais em `assets/js/editor/domains/analog.js`). O modelo de lei
quadrática (Shockley) permanece no HTML preservado, que não pode ser alterado para chamar um
módulo externo. Os únicos utilitários numéricos do app são formatação decimal e eixos de gráfico,
específicos da interface. Um módulo compartilhado de FET só se justifica quando houver um segundo
consumidor (por exemplo, o suporte a MOSFET/JFET previsto em `ANALOG-SPICE-PLAN.md`).
AI Connection: não foi exposta nova ferramenta; o modelo é uma expressão algébrica de poucas linhas,
coberta por EEVL Scripts, e o aplicativo não possui módulo reutilizável.
Testes: `tests/fet-lab.test.mjs` verifica o modelo extraído do próprio `app.html`
(casos analíticos, continuidade entre triodo e saturação, monotonicidade, consistência com os
parâmetros publicados), o dicionário de tradução, a ausência de URLs externas e o preparo offline.

> **EN:** FET lab (n-channel JFET, depletion and enhancement MOSFETs) contributed by
> Renan Rodrigo Duarte under the MIT license. Copy of the supplied file without the two
> external Google Fonts links; EN/ES presentation through the legacy translation layer; experimental validation.
> Based on Boylestad & Nashelsky (11th ed., 2013). The animation code was generated with AI.

**Atualização de 05/12/2026 (canal p e novo visual).** O autor enviou nova versão do mesmo
arquivo, que passa a ser também a cópia usada nas aulas: seletor **Canal n / Canal p** (endereços
`#jfet-p`, `#depl-p`, `#enh-p`), barra de abas com botão “Tema”, fontes do sistema (sem Google
Fonts), legenda com cores fixas por material e rodapé com nota do modelo, referências (Boylestad,
Razavi, Sedra, Malvino), autoria e nota sobre o uso de IA, como nos demais apps do autor. No canal p
o estado interno continua no equivalente de canal n e só a apresentação muda, com as convenções
do Boylestad: V<sub>P</sub> &gt; 0 e V<sub>T</sub> &lt; 0, eixos de V<sub>GS</sub> e V<sub>DS</sub> negativos e I<sub>D</sub> positivo com sentido
definido entrando pela fonte. As funções do modelo (`DEV`, `ID`, `region`, `vovOf`, `Kof`, `profile`,
`pinchLen`) e os parâmetros não mudaram; os testes existentes continuam valendo sem alteração.
A única transformação do HTML recebido passa a ser a remoção do script SCORM 1.2 (marca o recurso
como concluído quando o arquivo roda dentro de um ambiente virtual de aprendizagem; fora dele não
encontra a API e não faz nada), descrita em `provenance.json` e verificada por
`tests/helpers/fet-lab-reference.mjs`. O arquivo recebido em `.github/sources/fet-lab/` é o do autor,
sem alterações. O dicionário `fet-lab.js` ganhou os textos do canal p (lacunas como portadores,
barras de módulo nas legendas numéricas) e da nota do modelo; o app foi percorrido em navegador
headless (três dispositivos, canais n e p, grade de V<sub>GS</sub> × V<sub>DS</sub> cobrindo corte, região ôhmica e
saturação) e nenhum texto em português ficou sem tradução, exceto nomes próprios, títulos das
referências e símbolos.

> **EN (2026-12-05 update):** new version of the supplied file with an n/p channel selector,
> theme button, system fonts and an author footer (model note, references, AI note). The p channel
> keeps the n-equivalent internal state and only changes the presentation (Boylestad conventions).
> Model functions and parameters are unchanged. The only transform is now the removal of the SCORM 1.2
> completion script, which does nothing outside a learning management system.

## Amplificador emissor-comum com TBJ (contribuição, 05/12/2026)

O simulador de amplificadores emissor-comum com TBJ (`bjt-amp`: polarização fixa, estável
do emissor, por divisor de tensão e por realimentação do coletor, NPN e PNP) foi contribuído
por Renan Duarte (registrado como Renan Rodrigo Duarte no catálogo de contribuidores) e disponibilizado sob a [licença MIT](../LICENSE). O conteúdo se baseia em
BOYLESTAD, R. L.; NASHELSKY, L. *Dispositivos Eletrônicos e Teoria de Circuitos*, 11ª ed.,
Pearson, 2013, com apoio de Razavi, Sedra e Malvino (referências no catálogo e no rodapé do
próprio app). O código, os gráficos e as animações foram gerados com auxílio de IA; conteúdo,
modelo e convenções são do autor. O HTML recebido fica em
`.github/sources/bjt-amp/amplificador_tbj.html`; a cópia de execução
`simulators/analog-electronics/bjt-amp/app.html` é idêntica (mesmo SHA-256 em
`provenance.json`, sem transformações). O arquivo já não faz requisições externas: usa a pilha
de fontes do sistema, e as únicas URLs absolutas são o namespace SVG e o link
“Abrir no Falstad”, acionado pelo usuário. O botão “Baixar para LTspice (.asc)” gera o arquivo
localmente. O wrapper `index.html` segue o do Laboratório de FETs: apresentação no portal,
metadados, aviso de validação, limitações (`bjtAmpLimitations`) e iframe. Quando roda num iframe de mesma
origem, o próprio app esconde seu botão “Tema” e segue o atributo `data-theme` da página
(o seletor de tema do EEVL); aberto sozinho, mantém o botão.

Idiomas: a interface original é em português. A apresentação EN/ES é feita por
`assets/js/legacy-i18n.js` com o dicionário `assets/js/legacy-locales/bjt-amp.js`. Como o app
gera muitas legendas com valores calculados, o dicionário usa, além de textos exatos, modelos
numéricos (`templates`, ver [I18N.md](I18N.md)): os números ficam como `#` na chave e são
devolvidos sem alteração. A MathML não é traduzida, e os números mantêm a vírgula decimal.
O dicionário foi levantado percorrendo o app em navegador headless (quatro topologias,
NPN/PNP, com e sem C<sub>E</sub>, carga e R<sub>s</sub>, três modos de r<sub>o</sub>, os sete exemplos, os dois
modos de resolução, todas as vistas e casos de corte, saturação e ceifamento): nenhum texto
em português ficou sem tradução, exceto nomes próprios, títulos das referências e símbolos.
O código exportado para Falstad/LTspice permanece em português.

Biblioteca compartilhada: `assets/js/circuits/bjt-model.js` implementa Ebers-Moll para o
motor de circuitos, mas o HTML preservado é autônomo (também funciona fora do EEVL) e não
pode importá-lo. O motor do app fica entre os marcadores `ENGINE-BEGIN`/`ENGINE-END` e é
puro: polarização CC, modelo r<sub>e</sub> de pequenos sinais (solução nodal e formas fechadas),
solução não linear de Ebers-Moll para as formas de onda e excursão máxima. AI Connection: não
foi exposta nova ferramenta; as análises de polarização e de pequenos sinais são expressões
algébricas cobertas pelo EEVL Scripts e pelo EEVL Spice.
Testes: `tests/bjt-amp.test.mjs` avalia o motor extraído do próprio `app.html` e o compara com
referências independentes em `tests/helpers/bjt-amp-reference.mjs` (exemplos de polarização do
capítulo 4 do Boylestad, formas fechadas de Z<sub>i</sub>, Z<sub>o</sub> e A<sub>v</sub> para as quatro topologias, coerência
das formas fechadas com r<sub>o</sub> finito, concordância da forma de onda não linear com o ganho
linear para sinal pequeno, regiões de corte e saturação), além do dicionário de tradução, da
ausência de dependências externas e do preparo offline. Validação: **experimental**, sem
evidência independente além desses testes.

> **EN:** Common-emitter BJT amplifier (fixed, emitter-stabilized, voltage-divider and
> collector-feedback bias; NPN and PNP) contributed by Renan Duarte under the MIT license.
> Byte-identical copy of the supplied file (no transforms, no external requests); EN/ES presentation
> through the legacy translation layer with numeric templates; experimental validation.
> Based on Boylestad & Nashelsky (11th ed., 2013), with Razavi, Sedra and Malvino.

## Amplificador fonte-comum com FET (contribuição, 05/12/2026)

O simulador de amplificadores fonte-comum com FET (`fet-amp`: polarização fixa,
autopolarização e por divisor de tensão; JFET, MOSFET tipo depleção e tipo intensificação;
canal n e p) foi contribuído por Renan Duarte (registrado como Renan Rodrigo Duarte no catálogo
de contribuidores) e disponibilizado sob a [licença MIT](../LICENSE). É um app diferente do
Laboratório de FETs (`fet-lab`): este trata do amplificador completo (polarização, análise CA,
retas de carga e formas de onda), não das curvas do dispositivo. O conteúdo se baseia em
BOYLESTAD, R. L.; NASHELSKY, L. *Dispositivos Eletrônicos e Teoria de Circuitos*, 11ª ed.,
Pearson, 2013, com apoio de Razavi, Sedra e Malvino (referências no catálogo e no rodapé do
próprio app). O código, os gráficos e as animações foram gerados com auxílio de IA; conteúdo,
modelo e convenções são do autor. O HTML recebido fica em
`.github/sources/fet-amp/amplificador_fet.html`; a cópia de execução
`simulators/analog-electronics/fet-amp/app.html` é idêntica (mesmo SHA-256 em
`provenance.json`, sem transformações). Como no `bjt-amp`, não há requisições externas (as
únicas URLs absolutas são o namespace SVG e o link “Abrir no Falstad”), o arquivo LTspice é
gerado localmente, o wrapper segue o do Laboratório de FETs (limitações em `fetAmpLimitations`)
e, num iframe de mesma origem, o app esconde seu botão “Tema” e segue o `data-theme` da página.

Idiomas: dicionário `assets/js/legacy-locales/fet-amp.js` (textos exatos e modelos numéricos,
como no `bjt-amp`). Os textos já cobertos pelo dicionário do `bjt-amp` não são repetidos. O
levantamento foi feito em navegador headless (três topologias, três dispositivos, canal n e p,
com e sem C<sub>S</sub>, carga e R<sub>s</sub>, os quatro modos de r<sub>d</sub>, todos os exemplos, os dois modos de
resolução e casos de corte, região ôhmica e ceifamento): só ficaram sem tradução nomes
próprios, títulos das referências e símbolos.

O motor fica entre os marcadores `ENGINE-BEGIN`/`ENGINE-END` e é puro: polarização CC
(equação de Shockley ou lei quadrática do MOSFET tipo intensificação, com a raiz física da
equação de 2º grau), modelo de pequenos sinais com g<sub>m</sub> e r<sub>d</sub> (formas fechadas e conferência
nodal), solução não linear pela lei quadrática para as formas de onda e excursão máxima. AI
Connection: nenhuma ferramenta nova.
Testes: `tests/fet-amp.test.mjs` avalia o motor extraído do próprio `app.html` e o compara com
referências independentes em `tests/helpers/fet-amp-reference.mjs` (exemplos de polarização
de FET do Boylestad para JFET, MOSFET tipo depleção e tipo intensificação; raiz
física da autopolarização; formas fechadas de g<sub>m</sub>, Z<sub>i</sub>, Z<sub>o</sub> e A<sub>v</sub>, com e sem C<sub>S</sub> e com r<sub>d</sub>
finito; concordância da forma de onda não linear com o ganho linear para sinal pequeno;
regiões de corte e ôhmica), além do dicionário de tradução, da ausência de dependências
externas e do preparo offline. Validação: **experimental**, sem evidência independente além
desses testes.

> **EN:** Common-source FET amplifier (fixed, self- and voltage-divider bias; JFET, depletion- and
> enhancement-type MOSFET; n- and p-channel) contributed by Renan Duarte under the MIT license.
> Distinct from the FET lab (`fet-lab`). Byte-identical copy of the supplied file (no transforms,
> no external requests); EN/ES presentation through the legacy translation layer with numeric
> templates; experimental validation. Based on Boylestad & Nashelsky (11th ed., 2013), with
> Razavi, Sedra and Malvino.
> The code, graphics and animations were generated with AI assistance.

## Laboratório de TBJs (contribuição, 05/12/2026)

O laboratório do transistor bipolar de junção (`bjt-lab`: NPN e PNP, portadores de carga,
injeção, difusão, recombinação, corrente de fuga, regiões de operação e curvas características
em emissor comum) foi contribuído por Renan Duarte e disponibilizado sob a
[licença MIT](../LICENSE). É o companheiro do Laboratório de FETs e precede o amplificador
`bjt-amp`. O conteúdo se baseia em BOYLESTAD, R. L.; NASHELSKY, L. *Dispositivos Eletrônicos e
Teoria de Circuitos*, 11ª ed., Pearson, 2013, com apoio de Razavi, Sedra e Malvino (referências no
catálogo e no rodapé do app). O código, os gráficos e as animações foram gerados com auxílio de IA;
conteúdo, modelo e convenções são do autor. O HTML recebido fica em
`.github/sources/bjt-lab/TBJs.html`; a cópia de execução `simulators/analog-electronics/bjt-lab/app.html`
é idêntica (mesmo SHA-256 em `provenance.json`, sem transformações) e não faz requisições externas
(fontes do sistema; a única URL absoluta é o namespace SVG). O wrapper `index.html` segue o do
Laboratório de FETs, com as limitações em `bjtLabLimitations`. Num iframe de mesma origem o app
esconde seu botão “Tema” e segue o `data-theme` da página.

Modelo: Ebers-Moll na forma de transporte com I<sub>S</sub> = 5 fA a 25 °C, β<sub>R</sub> = 1, β nominal ajustável,
efeito Early (V<sub>A</sub> = 80 V) e corrente de fuga I<sub>CBO</sub> = 5 nA a 25 °C, que dobra a cada 10 °C; V<sub>T</sub> e
I<sub>S</sub> variam com a temperatura. Com uma fonte desligada (coletor ou emissor aberto), o app resolve
a tensão da junção flutuante por bisseção. A seção transversal é qualitativa: a fração de
recombinação na base é exagerada de propósito para ficar visível, e o app diz isso na própria
página.

Idiomas: a interface original é em português. A apresentação EN/ES é feita por
`assets/js/legacy-i18n.js` com o dicionário `assets/js/legacy-locales/bjt-lab.js`, com textos exatos e
modelos numéricos (`templates`, ver [I18N.md](I18N.md)); as correntes usam unidade automática, e o
dicionário gera um modelo por unidade. A MathML não é traduzida e os números mantêm a vírgula
decimal. O dicionário foi levantado percorrendo o app em navegador headless (NPN e PNP, as sete
situações, os três modos de fonte, grade de V<sub>BE</sub> × V<sub>CE</sub>, temperaturas de −20 a 125 °C, β de 40 a 300,
larguras de 1280 e 390 px): nenhum texto em português ficou sem tradução, exceto nomes próprios,
títulos das referências e símbolos.

Biblioteca compartilhada: `assets/js/circuits/bjt-model.js` implementa Ebers-Moll para o motor de
circuitos, mas o HTML preservado é autônomo (também é usado fora do EEVL) e não pode importá-lo.
AI Connection: não foi exposta nova ferramenta. Testes: `tests/bjt-lab.test.mjs` avalia o modelo
extraído do próprio `app.html` e o compara com a forma de transporte escrita de forma independente em
`tests/helpers/bjt-lab-reference.mjs` (correntes na região ativa, α e β com o fator de Early, razão de
Early entre dois V<sub>CE</sub>, coeficiente de temperatura de V<sub>BE</sub> perto de −2 mV/°C, corte, saturação,
terminais abertos, I<sub>CBO</sub> com a temperatura e KCL em toda a faixa dos controles), além do dicionário,
da ausência de dependências externas e do preparo offline. Validação: **experimental**, sem
evidência independente além desses testes.

> **EN:** BJT device laboratory (NPN and PNP carriers, injection, diffusion, recombination,
> leakage, operating regions and common-emitter curves) contributed by Renan Duarte under the
> MIT license. Byte-identical copy of the supplied file (no transforms, no external requests);
> EN/ES presentation through the legacy translation layer with numeric templates; experimental
> validation. Based on Boylestad & Nashelsky (11th ed., 2013), with Razavi, Sedra and Malvino.
> The code, graphics and animations were generated with AI assistance.

## Modelos: descrição por inspeção, sem certificação

- **SISO**: consulte `SISO.md`. Espaço de estados, Bode, lugar das raízes e
  respostas. Atribuição no próprio arquivo preservada.
- **Buck**: modelo chaveado ideal, CCM/DCM, RK4 e localização de cruzamento por
  zero; regime permanente e partida. Não contém a resposta a degrau de razão cíclica,
  que está no arquivo seguinte.
- **Buck · degrau de razão cíclica** (`buck-step`, `Power Electronics/buck_degrau.html`):
  chaveado ideal (CCM/DCM, RK4 com bloqueio aproximado de corrente negativa; condição
  inicial em regime permanente por iteração de ciclos) e modelo médio linear CCM
  (L di/dt = d·Vin − v; C dv/dt = i − v/R; G_vd(s) = Vin/(LC s² + Ls/R + 1)). Malha
  aberta, carga resistiva, componentes ideais. O degrau reinicia a fase do PWM e a
  decimação de pontos pode ocultar ondulação nos gráficos. Arquivo integrado sem
  alterações (hashes em `provenance.json`); o hash registrado é o do arquivo recebido
  como texto na conversa.
- **DAB**: pontes chaveadas, resistência ôhmica e capacitor com bateria; integração
  RK4 por intervalos de comutação e determinação de condição inicial periódica.
- **Amp-ops**: modelos ideais, topologias selecionáveis, resposta temporal e
  frequência de pequenos sinais; saturação aplicada à saída, sem modelo de
  recuperação interna. Consulte as limitações expressas no original.
- **Buck PID**: chaveamento, diodo, condução descontínua e controlador digital;
  o fonte declara RK2, 100 passos por período e anti-windup. Consulte o original
  para sua convenção de amostragem e atraso; ela não foi reinterpretada aqui.

Todos estão classificados como **experimentais**, sem evidência independente
fornecida. A integração não é uma revisão científica dos algoritmos. Modelos
pesados herdados podem bloquear a interface durante seus cálculos; por preservação,
não foram migrados silenciosamente a Workers. A exportação e o compartilhamento
dependem das funções do original; SISO mantém sua URL por fragmento.

Não foi atribuída autoria aos arquivos sem atribuição explícita. A licença MIT
do repositório cobre o código original do portal; esclarecer a procedência de
eventuais contribuições externas antes de redistribuí-las sob outra licença.

## English

## Escala acumulada do Buck PID (26/11/2026)

O auxiliar local [buck-pid-scale.js](../assets/js/buck-pid-scale.js) registra extremos
dos sinais armazenados após cada período de chaveamento, incluindo a referência
no painel de tensão. A faixa nunca contrai porque pontos antigos saíram do buffer.
Reiniciar ou a reinicialização automática por estado inválido limpa os acumuladores;
pausa, idioma, tamanho de tela e mudanças da janela/frequência mantêm as faixas.
A margem de 12% e a faixa fixa da razão cíclica são as do desenho original.

As alterações de apresentação estão limitadas por uma transformação exata e
revisável do original em [buck-pid-reference.mjs](../tests/helpers/buck-pid-reference.mjs),
além dos hashes de fonte e cópia integrada. O arquivo fonte, o PID, o RK2 e os corpos
das funções de integração/armazenamento não mudaram. A mudança do hash integrado
registra a edição; o hash original continua identificando o arquivo recebido.

Cinco testes específicos em [buck-pid-scale.test.mjs](../tests/buck-pid-scale.test.mjs)
cobrem expansão, retenção de extremos, sinais negativos/constantes, valores não
finitos, reinicialização e pontos de integração. A suíte completa em Node.js
v26.13.1 passou com 797 testes aprovados, nenhuma falha e um teste preexistente pulado.
No Edge 158.0.4370.45 headless, foram exercitados quadros que avançam mais tempo
que a janela móvel, pausa/continuação, mudança de janela/frequência, perturbação de
referência, idiomas, redimensionamento, reinicialização e recarga offline em `/EEVL/`.
Os avanços de quadro foram controlados pelo teste, mantendo o callback original da
simulação. Não se declara nova validação científica ou ensaio em dispositivo físico.

Após relato de contração na prévia local, uma sessão nova do Edge manteve os limites
durante execução normal e após uma perturbação de referência seguida do retorno ao
valor original. A contração relatada não foi reproduzida nessa sessão. Para tornar a
versão ativa identificável e reduzir o risco de código antigo em abas/cache, o wrapper
usa `app.html?scale=accumulated-2`, há um aviso traduzido junto ao gráfico e os recursos
de laboratórios revalidam o cache HTTP online. A suíte de regressão foi ampliada para
essa revalidação e o uso offline de URLs versionadas: 798 aprovados, nenhuma falha,
um teste preexistente pulado. Essa prevenção de cache não é evidência de que cache
tenha sido a causa do relato do usuário.
Na conferência posterior, o usuário confirmou que o aviso aparece e a escala
permanece após o transiente na prévia atualizada.

## English

Six supplied HTML files were integrated. Four execution copies are byte-identical.
SISO used the same-version local Plotly and an initialization guard until 2026-12-18; since
2026-12-19 it evolves on the shared core, with the original as regression reference (SISO.md). Buck PID removes
two Google Fonts links and adds cumulative voltage/current Y limits through a local
presentation helper. Its numerical function bodies and immutable original source
remain unchanged. Exact source-to-integrated transformations and original/integrated
hashes are checked by the preservation test; integrated hashes record the edits.

The independent wrappers preview EN/ES controls, help, dynamic messages and
SVG/canvas plots inside the same-origin iframe. Exported code remains original.
Direct `app.html` access uses Portuguese, with the documented integration edits.
The catalog lists EN/PT-BR/ES for the reviewed partial translation wrappers. Original appearance,
model assumptions and numerical methods are preserved.
Scientific validation is experimental for all six; no independent evidence was
provided. The duty-cycle step laboratory (`buck-step`) was supplied later and is
integrated unchanged (Portuguese only). Exports and shared URLs depend on original
capabilities.
The RC contributor template demonstrates the complete standard without altering
legacy numerical models. Large inherited calculations may still block their own UI.

## Español

Los seis archivos originales y sus copias protegidas conservan los hashes registrados.
Los marcos cargan una vista previa EN/ES, reversible a PT-BR, sin editar algoritmos.
Incluye controles, ayuda, mensajes y gráficos SVG/canvas. El código exportado se
conserva; abrir `app.html` directamente usa portugués con los cambios de integración
documentados. El catálogo declara EN/PT-BR/ES para las traducciones parciales revisadas.
En Buck PID, los límites acumulados de tensión y corriente se expanden con nuevos
extremos sin contraerse al salir los datos de la ventana. Reiniciar borra la escala;
los cuerpos de las funciones numéricas y el archivo fuente original se conservan.
La clasificación experimental y las limitaciones científicas no cambian.
