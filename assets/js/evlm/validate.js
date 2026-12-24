/**
 * Semantic validator of .evlm (docs/evlm/README.md, section 4; codes in docs/evlm/PROPOSTA-PADRONIZACAO.md): reads a model without
 * simulating and reports each problem with code, line, column and, where it can, the closest name. Syntax errors come from the reader
 * (E113, E105, E114); this module adds E101 to E112, E115 (requirement not met) and the warnings W201 to W204, and evaluates the
 * `requirements` with the default parameter values.
 *
 * `validateEvlm(text, {lang, engine})` -> {ok, issues, requirements, tree}. `engine.portSpecs(type, params)` gives the exact pins of the
 * components whose pins depend on parameters (the FastSim passes assets/js/fastsim/model.js); without it those pins are not checked.
 * @module evlm/validate
 */
import { parseSignalText } from './csv-table.js';
import { parseEvlm } from './parser.js';
import { elaborateModels, findCycles, isDescriptorCall, duplicateModels, uniqueModelNames } from './resolve-models.js';
import { formatExpr } from './format.js';
import { canonicalSet, defaultConductors } from './conductors.js';
import { component, portsOf, componentTypes, closest } from './catalog.js';
import { WORK_LINES, workIssues } from './work.js';
import { SECTION_CALLS, MODEL_LINES, LIBRARY_CALL, UNIVERSAL_ARGS, SUBMODEL_INSTANCE_ARGS, NETLIST_EXTENSIONS, NETLIST_LANGUAGE_COMPONENTS, VALUE_WORDS, MATH_FUNCTIONS,
  REFERENCE_NETS, PHASOR_REPRESENTATIONS, PHASOR_FRAMES } from './language.js';

/* ----------------------------- messages ----------------------------- */
/** Blocks that run code of their own: in the values they hand it (args, parameters), `Ts` alone is their effective period. */
const PROGRAMMABLE = new Set(['script', 'simple_c', 'c_function', 'blackbox']);
const EFFECTIVE_TS = new Set(['Ts']);
const MESSAGES = {
  'pt-BR': {
    kinds: { number: 'um número', bool: 'true ou false', text: 'um texto', period: 'um período (número, inherit ou continuous)', model: 'um modelo (component(...))' },
    modelRef: 'O modelo de {name} vem no primeiro argumento de component(...): um tipo do catálogo entre aspas, \'#submodelo\', \'arquivo.evlm\' ou o nome de um submodelo.',
    modelPositional: 'component(...) recebe um só argumento sem nome (o modelo); os parâmetros vão com nome, como R=10.',
    modelPins: 'pins= de component(...) é um mapa porta da interface: porta do modelo, como pins={p: d, n: s}. Um parâmetro interno chamado pins recebe valor na instância (X1 = Load(..., pins=4)) ou no campo params do valor dado de fora.',
    modelValue: 'O valor dado para {name} não é um descritor de modelo válido (em {detail}): params aceita número finito, true/false, texto, vetor ou matriz retangular de números finitos e {expr: \'texto\'}; pins, nomes de portas.',
    unknownModel: 'O modelo {value} de {name} não existe.', modelSourceLater: 'O modelo {value} de {name} vem de um arquivo ou biblioteca, que aqui não são lidos (arquivos .evlm da pasta, só pelo EEVL Scripts e pela linha de comando): use um tipo do catálogo ou um submodelo local.',
    modelFileMissing: 'O arquivo {value} (modelo de {name}) não está na pasta aberta.', modelFileOutside: 'O arquivo {value} de {name} fica fora da pasta aberta: use um caminho relativo dentro dela.',
    modelFileLimit: 'O arquivo {value} de {name} não foi lido: o modelo passa do limite de {max} arquivos .evlm.', modelFileDepth: 'O arquivo {value} de {name} não foi lido: a cadeia de arquivos passa de {max} níveis.', modelFileSize: 'O arquivo {value} de {name} não foi lido: passa de {max} caracteres.', modelFileSyntax: 'O arquivo {value} de {name} tem um erro de sintaxe na linha {line}: {detail}',
    modelParamShadows: 'O parâmetro de modelo {name} tem o nome de um componente ou submodelo: escolha outro nome.',
    modelInterface: 'interface= de {name} deve ser um submodelo local: {value} não existe.', modelInterfaceBody: 'O submodelo {value}, interface de {name}, só deve declarar portas (e parâmetros), sem netlist.',
    modelChoiceTwice: 'choices de {name} tem dois candidatos da implementação {value}: deixe um só, para o mapeamento de portas não ficar ambíguo.',
    modelPinsConflict: 'O pins= dado para {value} ({given}) é diferente do pins= do candidato em choices de {name} ({other}): use o mesmo mapeamento ou tire o pins= do valor.',
    modelPinsTarget: '{value} não tem a porta {port} (pins= de {name}). Portas: {ports}.', modelPinsTwice: 'Com o pins= de {name}, as portas {from} da interface chegam à mesma porta {port} de {value} (as que pins= não cita vão pelo mesmo nome): o mapeamento é um para um.',
    modelPinsKey: '{port} não é porta da interface {iface} de {name}. Portas da interface: {ports}.',
    modelPortMissing: '{value} não tem as portas que a interface {iface} de {name} pede: {ports}. Use pins= para ligar a uma porta de outro nome.',
    modelPortMismatch: 'As portas de {value} não cumprem a interface {iface} de {name} (interface / modelo): {ports}.',
    modelPortExtra: '{value} tem portas obrigatórias que a interface {iface} de {name} não liga: {ports}.',
    modelInterfaceNeeded: 'As portas de {value}, o padrão de {name}, dependem de parâmetros: declare interface= para dizer as portas de todo modelo escolhido.',
    modelInterfaceUsed: '{value} é a interface de um parâmetro de modelo (só portas, sem netlist): não serve como modelo de {name}; escolha uma implementação.', interfaceInstance: '{value} é uma interface (só portas, sem netlist) e não pode ser instanciado direto: use um parâmetro de modelo com interface={value}.',
    submodelCycle: 'Submodelos em ciclo: {chain}. Um modelo não pode conter a si mesmo, nem por um parâmetro de modelo.',
    unknownValue: '{name} não é parâmetro do modelo: não dá para trocar o valor.', outOfRange: '{name} = {value} está fora dos limites ({limit}).',
    wrongType: '{name} espera {expected}, mas recebeu {value}.', mixedRates: '{name} herda o período de entradas com períodos diferentes ({periods}): fica com o menor.',
    mixedRatesNotMultiple: '{name} herda o período de entradas cujos períodos não são múltiplos inteiros ({periods}): fica com o menor, e as amostras não coincidem.',
    unknownComponent: 'Componente desconhecido: {type}.', unknownFunction: '{name} não é uma linha de {section}.',
    wrongSection: '{name} não pode ficar em {section}: mova para {target}.', outsideSection: 'A linha {name} precisa estar numa seção (como parameters ou netlist).',
    workValue: '{name} espera um valor como {expected}.', wrongModelLine: '{name} = {callee}(...) não é aceito: use {expected}.', analysisTop: 'analysis só fica no modelo principal.',
    forNotStructural: 'O for usa {name}, que não é parâmetro estrutural: declare {name} = param(..., structural=true).',
    forNotInteger: 'O for conta instâncias: {name} vale {value}; use um número inteiro.',
    missingPin: 'Falta ligar o pino {pin} de {name} ({type}).', pinNotNet: 'O pino {pin} de {name} recebe o nome de uma rede, não um valor; para um valor fixo, use constant.',
    missingValue: '{callee} precisa do valor como primeiro argumento.', unknownArg: 'Propriedade desconhecida {arg} em {type}.',
    positionalPin: 'Os argumentos de {type} são nomeados: escreva pino=rede e parâmetro=valor.', tooManyPositional: '{callee} aceita {max} argumento(s) sem nome; nomeie os demais.',
    duplicateName: 'O nome {name} já foi usado na linha {line}.', undefinedName: 'Nome não definido: {name}.', undefinedFunction: 'Função não definida: {name}.',
    noSource: 'A rede de sinal {net} não tem origem: nenhum bloco escreve nela.', badChoice: '{value} não é opção de {arg}: use {choices}.',
    unknownFile: 'Arquivo não encontrado: {file}. Declare em files ou numa cerca com file={file}.', unknownSignal: 'Sinal não encontrado: {name}.',
    badTable: '{file}: {message}.', fileParamName: 'O nome de arquivo \'{name}\' é também o de um parâmetro e seria lido como o parâmetro. Use o parâmetro sem aspas ou dê outro nome ao arquivo.', groupText: 'group precisa ser um texto, como group=\'MRAC\'.', groupName: 'O grupo {name} tem o nome de um componente; o nome de um grupo não pode ser o de um componente.', scenarioOff: '{name}: {param} não é componente nem grupo de componentes; o cenário ignora esse nome.', scenarioOffList: '{name}: disabled precisa ser uma lista de nomes, como [\'MRAC\', \'R3\'].',
    scenarioShows: '{name}: shows precisa ser uma lista de textos, como [\'Fig. 6\'].', checkScenario: 'scenario precisa ser o nome de um cenário, ou uma lista de nomes.', unknownScenario: 'Cenário não encontrado: {value}.', matchReference: '{name}: match precisa de reference, com o nome de um arquivo do modelo (```csv file=nome).', scenarioTop: 'scenarios só vale no modelo principal.', scenarioValues: '{name}: values precisa ser um mapa, como {G: 50, ctrl: \'pi\'}.', scenarioValue: '{name}: o valor de {param} precisa ser um número, um texto, true, false ou uma matriz.', scenarioParam: '{name}: {param} não é parâmetro deste modelo; o cenário ignora esse valor.', scenarioTime: '{name}: {param} precisa ser um número maior que zero.',
    unknownPort: '{name} não é porta deste modelo.', unknownComponentRef: '{name} não é componente da netlist.', unknownPinRef: '{comp} não tem o pino {pin}.',
    twoSources: 'A rede de sinal {net} tem duas saídas: {first} e {second}.', mixedDomains: 'A rede {net} mistura {a} ({first}) e {b} ({second}).',
    vectorScalar: 'A rede {net} leva um vetor ({from}) a um pino escalar ({to}).', noReference: 'A rede elétrica {net} não chega ao gnd: ligue o circuito à referência.',
    inheritNoSource: '{name} herda o período, mas nenhuma origem discreta alimenta suas entradas: dê um Ts numérico.',
    portOff: '{name} não tem a porta {pin} com os valores que recebe (when={when}): a ligação fica fora.', variantsParam: 'variants {param} precisa de um parâmetro com choices.', variantMissing: 'Falta case {value} em variants {param}.',
    variantUnknown: '{value} não é opção de {param}: as opções são {choices}.', requirementFailed: 'Requisito não atendido: {message}',
    instanceChoiceIgnored: 'O valor de {name} muda a montagem de {type} e precisa ser conhecido antes de simular; aqui ele depende do script init, e a instância usa o valor padrão ({value}).',
    tooManyVersions: 'As instâncias de {type} pedem mais de {max} montagens diferentes. Reduza as combinações dos parâmetros que mudam o circuito.',
    nestedVariants: 'variants dentro de um case ainda não é lido: o que está nele fica fora da simulação. Use dois blocos variants lado a lado.',
    symbolIgnored: 'Isto não pode ser desenhado no símbolo do bloco: {names}. Confira os pontos, as cores, os tamanhos (20 a 1000) e o limite de 200 desenhos.',
    unused: '{name} é declarado e nunca usado.', singleTerminal: 'A rede {net} liga um só terminal ({pin}).',
    similarNames: '{a} e {b} são quase iguais: confira se é o mesmo nome.',
    literalInCode: 'O número {value} no código é o valor de {param}: passe {param} como parâmetro do bloco.',
    did: 'Você quis dizer {did}?', available: 'Disponíveis: {available}.',
    phasorInstant: 'A rede {net} liga uma porta fasorial ({first}) a uma porta elétrica instantânea ({second}): os dois domínios não se ligam direto; a interface entre eles será um bloco próprio.',
    sizeMismatch: 'A rede {net} liga {first} (size={a}) a {second} (size={b}): portas físicas ligadas precisam do mesmo size.',
    representationMismatch: 'A rede {net} liga {first} ({a}) a {second} ({b}): portas fasoriais ligadas precisam da mesma representação.',
    representationSize: 'A representação {representation} de {name} tem um fasor por fase ou sequência: use size=3.',
    badSize: 'size de {name} precisa ser um número inteiro ≥ 1, mas vale {value}.',
    badConductors: 'conductors de {name} precisa ser um texto com condutores A, B, C, N ou G (terra, reservado) sem repetir (por exemplo \'ABC\'), mas vale {value}.',
    conductorsSize: 'conductors=\'{conductors}\' de {name} tem {n} condutores, mas size={size}: ajuste um dos dois.',
    badConductorRef: 'A rede {net} tem os condutores {conductors}: {net}.{conductor} não existe.',
    conductorsMismatch: 'A rede {net} liga {first} (condutores {a}) a {second} (condutores {b}): portas agrupadas ligadas precisam do mesmo conjunto de condutores.',
    baseMismatch: 'A rede {net} liga {first} (V_base={a}) a {second} (V_base={b}): uma barra tem uma só tensão-base; a mudança de nível fica num transformador.',
    systemTop: 'system só fica no modelo principal: a frequência e as bases valem para o sistema todo.',
    notPositive: '{name} precisa ser maior que zero, mas vale {value}.',
    regionIssue: '{text}',
    baseIssue: '{text}',
    baseNote: '{text}',
    domain: { e: 'elétrica', m: 'mecânica', th: 'térmica', ph: 'fasorial', s: 'sinal' },
  },
  en: {
    kinds: { number: 'a number', bool: 'true or false', text: 'a text', period: 'a period (number, inherit or continuous)', model: 'a model (component(...))' },
    modelRef: 'The model of {name} comes in the first argument of component(...): a catalog type in quotes, \'#submodel\', \'file.evlm\' or the name of a submodel.',
    modelPositional: 'component(...) takes one argument without a name (the model); parameters go with names, such as R=10.',
    modelPins: 'pins= of component(...) is a map interface port: model port, such as pins={p: d, n: s}. An internal parameter named pins gets its value on the instance (X1 = Load(..., pins=4)) or in the params field of a value given from outside.',
    modelValue: 'The value given for {name} is not a valid model descriptor (at {detail}): params takes a finite number, true/false, a text, a vector or rectangular matrix of finite numbers and {expr: \'text\'}; pins, port names.',
    unknownModel: 'The model {value} of {name} does not exist.', modelSourceLater: 'The model {value} of {name} comes from a file or a library, which are not read here (.evlm files of the folder only through EEVL Scripts and the command line): use a catalog type or a local submodel.',
    modelFileMissing: 'The file {value} (the model of {name}) is not in the open folder.', modelFileOutside: 'The file {value} of {name} is outside the open folder: use a relative path inside it.',
    modelFileLimit: 'The file {value} of {name} was not read: the model goes past the limit of {max} .evlm files.', modelFileDepth: 'The file {value} of {name} was not read: the chain of files goes past {max} levels.', modelFileSize: 'The file {value} of {name} was not read: it is longer than {max} characters.', modelFileSyntax: 'The file {value} of {name} has a syntax error at line {line}: {detail}',
    modelParamShadows: 'The model parameter {name} has the name of a component or submodel: choose another name.',
    modelInterface: 'interface= of {name} must be a local submodel: {value} does not exist.', modelInterfaceBody: 'The submodel {value}, the interface of {name}, should only declare ports (and parameters), with no netlist.',
    modelChoiceTwice: 'choices of {name} has two candidates of the implementation {value}: keep only one, so the port mapping is not ambiguous.',
    modelPinsConflict: 'The pins= given for {value} ({given}) differs from the pins= of the candidate in choices of {name} ({other}): use the same mapping or drop pins= from the value.',
    modelPinsTarget: '{value} has no port {port} (pins= of {name}). Ports: {ports}.', modelPinsTwice: 'With the pins= of {name}, the interface ports {from} reach the same port {port} of {value} (those pins= does not name go by the same name): the mapping is one to one.',
    modelPinsKey: '{port} is not a port of the interface {iface} of {name}. Interface ports: {ports}.',
    modelPortMissing: '{value} lacks the ports that the interface {iface} of {name} asks for: {ports}. Use pins= to connect to a port with another name.',
    modelPortMismatch: 'The ports of {value} do not meet the interface {iface} of {name} (interface / model): {ports}.',
    modelPortExtra: '{value} has required ports that the interface {iface} of {name} does not connect: {ports}.',
    modelInterfaceNeeded: 'The ports of {value}, the default of {name}, depend on parameters: declare interface= to say the ports of every chosen model.',
    modelInterfaceUsed: '{value} is the interface of a model parameter (ports only, no netlist): it cannot be the model of {name}; choose an implementation.', interfaceInstance: '{value} is an interface (ports only, no netlist) and cannot be instantiated directly: use a model parameter with interface={value}.',
    submodelCycle: 'Submodels in a cycle: {chain}. A model cannot contain itself, not even through a model parameter.',
    unknownValue: '{name} is not a parameter of the model: its value cannot be changed.', outOfRange: '{name} = {value} is outside its limits ({limit}).',
    wrongType: '{name} expects {expected}, but got {value}.', mixedRates: '{name} inherits its period from inputs with different periods ({periods}): it takes the smallest.',
    mixedRatesNotMultiple: '{name} inherits its period from inputs whose periods are not whole multiples ({periods}): it takes the smallest, and the samples do not coincide.',
    unknownComponent: 'Unknown component: {type}.', unknownFunction: '{name} is not a line of {section}.',
    wrongSection: '{name} cannot be in {section}: move it to {target}.', outsideSection: 'The line {name} must be inside a section (such as parameters or netlist).',
    workValue: '{name} expects a value like {expected}.', wrongModelLine: '{name} = {callee}(...) is not accepted: use {expected}.', analysisTop: 'analysis only goes in the main model.',
    forNotStructural: 'The for uses {name}, which is not a structural parameter: declare {name} = param(..., structural=true).',
    forNotInteger: 'The for counts instances: {name} is {value}; use a whole number.',
    missingPin: 'Pin {pin} of {name} ({type}) is not connected.', pinNotNet: 'Pin {pin} of {name} takes a net name, not a value; for a fixed value, use constant.',
    missingValue: '{callee} needs the value as its first argument.', unknownArg: 'Unknown property {arg} in {type}.',
    positionalPin: 'The arguments of {type} are named: write pin=net and parameter=value.', tooManyPositional: '{callee} takes {max} unnamed argument(s); name the others.',
    duplicateName: 'The name {name} is already used on line {line}.', undefinedName: 'Undefined name: {name}.', undefinedFunction: 'Undefined function: {name}.',
    noSource: 'The signal net {net} has no source: no block writes it.', badChoice: '{value} is not an option of {arg}: use {choices}.',
    unknownFile: 'File not found: {file}. Declare it in files or in a fence with file={file}.', unknownSignal: 'Signal not found: {name}.',
    badTable: '{file}: {message}.', fileParamName: 'The file name \'{name}\' is also the name of a parameter and would be read as the parameter. Use the parameter without quotes or give the file another name.', groupText: 'group must be a text, such as group=\'MRAC\'.', groupName: 'The group {name} has the name of a component; a group cannot be named as a component.', scenarioOff: '{name}: {param} is neither a component nor a group of components; the scenario ignores that name.', scenarioOffList: '{name}: disabled must be a list of names, such as [\'MRAC\', \'R3\'].',
    scenarioShows: '{name}: shows must be a list of texts, such as [\'Fig. 6\'].', checkScenario: 'scenario must be the name of a scenario, or a list of names.', unknownScenario: 'Scenario not found: {value}.', matchReference: '{name}: match needs reference, the name of a file of the model (```csv file=name).', scenarioTop: 'scenarios belongs in the main model only.', scenarioValues: '{name}: values must be a map, such as {G: 50, ctrl: \'pi\'}.', scenarioValue: '{name}: the value of {param} must be a number, a text, true, false or a matrix.', scenarioParam: '{name}: {param} is not a parameter of this model; the scenario ignores that value.', scenarioTime: '{name}: {param} must be a number greater than zero.',
    unknownPort: '{name} is not a port of this model.', unknownComponentRef: '{name} is not a netlist component.', unknownPinRef: '{comp} has no pin {pin}.',
    twoSources: 'The signal net {net} has two outputs: {first} and {second}.', mixedDomains: 'The net {net} mixes {a} ({first}) and {b} ({second}).',
    vectorScalar: 'The net {net} takes a vector ({from}) to a scalar pin ({to}).', noReference: 'The electrical net {net} does not reach gnd: connect the circuit to the reference.',
    inheritNoSource: '{name} inherits its period, but no discrete source feeds its inputs: give it a numeric Ts.',
    portOff: '{name} does not have the port {pin} with the values it is given (when={when}): the connection is left out.', variantsParam: 'variants {param} needs a parameter with choices.', variantMissing: 'case {value} is missing in variants {param}.',
    variantUnknown: '{value} is not an option of {param}: the options are {choices}.', requirementFailed: 'Requirement not met: {message}',
    instanceChoiceIgnored: 'The value of {name} changes how {type} is built and must be known before simulating; here it depends on the init script, so the instance uses the default value ({value}).',
    tooManyVersions: 'The instances of {type} need more than {max} different versions. Reduce the combinations of the parameters that change the circuit.',
    nestedVariants: 'variants inside a case is not read yet: what is in it is left out of the simulation. Use two variants blocks side by side.',
    symbolIgnored: 'This cannot be drawn in the block symbol: {names}. Check the points, the colors, the sizes (20 to 1000) and the limit of 200 drawings.',
    unused: '{name} is declared and never used.', singleTerminal: 'The net {net} connects a single terminal ({pin}).',
    similarNames: '{a} and {b} are almost the same: check whether they are the same name.',
    literalInCode: 'The number {value} in the code is the value of {param}: pass {param} as a block parameter.',
    did: 'Did you mean {did}?', available: 'Available: {available}.',
    phasorInstant: 'The net {net} joins a phasor port ({first}) to an instantaneous electrical port ({second}): the two domains do not connect directly; the interface between them will be a block of its own.',
    sizeMismatch: 'The net {net} joins {first} (size={a}) to {second} (size={b}): connected physical ports need the same size.',
    representationMismatch: 'The net {net} joins {first} ({a}) to {second} ({b}): connected phasor ports need the same representation.',
    representationSize: 'The representation {representation} of {name} has one phasor per phase or sequence: use size=3.',
    badSize: 'size of {name} must be a whole number ≥ 1, but it is {value}.',
    badConductors: 'conductors of {name} must be a text of conductors A, B, C, N or G (ground, reserved) without repeats (for example \'ABC\'), but it is {value}.',
    conductorsSize: 'conductors=\'{conductors}\' of {name} has {n} conductors, but size={size}: change one of them.',
    badConductorRef: 'The net {net} has conductors {conductors}: {net}.{conductor} does not exist.',
    conductorsMismatch: 'The net {net} joins {first} (conductors {a}) to {second} (conductors {b}): connected grouped ports need the same set of conductors.',
    baseMismatch: 'The net {net} joins {first} (V_base={a}) to {second} (V_base={b}): a bus has one base voltage; the change of level goes in a transformer.',
    systemTop: 'system only goes in the main model: the frequency and the bases hold for the whole system.',
    notPositive: '{name} must be greater than zero, but it is {value}.',
    regionIssue: '{text}',
    baseIssue: '{text}',
    baseNote: '{text}',
    domain: { e: 'electrical', m: 'mechanical', th: 'thermal', ph: 'phasor', s: 'signal' },
  },
  es: {
    kinds: { number: 'un número', bool: 'true o false', text: 'un texto', period: 'un período (número, inherit o continuous)', model: 'un modelo (component(...))' },
    modelRef: 'El modelo de {name} va en el primer argumento de component(...): un tipo del catálogo entre comillas, \'#submodelo\', \'archivo.evlm\' o el nombre de un submodelo.',
    modelPositional: 'component(...) recibe un solo argumento sin nombre (el modelo); los parámetros van con nombre, como R=10.',
    modelPins: 'pins= de component(...) es un mapa puerto de la interfaz: puerto del modelo, como pins={p: d, n: s}. Un parámetro interno llamado pins recibe su valor en la instancia (X1 = Load(..., pins=4)) o en el campo params del valor dado desde fuera.',
    modelValue: 'El valor dado para {name} no es un descriptor de modelo válido (en {detail}): params acepta número finito, true/false, texto, vector o matriz rectangular de números finitos y {expr: \'texto\'}; pins, nombres de puertos.',
    unknownModel: 'El modelo {value} de {name} no existe.', modelSourceLater: 'El modelo {value} de {name} viene de un archivo o una biblioteca, que aquí no se leen (archivos .evlm de la carpeta, solo por EEVL Scripts y la línea de comandos): use un tipo del catálogo o un submodelo local.',
    modelFileMissing: 'El archivo {value} (modelo de {name}) no está en la carpeta abierta.', modelFileOutside: 'El archivo {value} de {name} está fuera de la carpeta abierta: use una ruta relativa dentro de ella.',
    modelFileLimit: 'El archivo {value} de {name} no se leyó: el modelo pasa el límite de {max} archivos .evlm.', modelFileDepth: 'El archivo {value} de {name} no se leyó: la cadena de archivos pasa de {max} niveles.', modelFileSize: 'El archivo {value} de {name} no se leyó: pasa de {max} caracteres.', modelFileSyntax: 'El archivo {value} de {name} tiene un error de sintaxis en la línea {line}: {detail}',
    modelParamShadows: 'El parámetro de modelo {name} tiene el nombre de un componente o submodelo: elija otro nombre.',
    modelInterface: 'interface= de {name} debe ser un submodelo local: {value} no existe.', modelInterfaceBody: 'El submodelo {value}, interfaz de {name}, solo debe declarar puertos (y parámetros), sin netlist.',
    modelChoiceTwice: 'choices de {name} tiene dos candidatos de la implementación {value}: deje uno solo, para que el mapeo de puertos no sea ambiguo.',
    modelPinsConflict: 'El pins= dado para {value} ({given}) es distinto del pins= del candidato en choices de {name} ({other}): use el mismo mapeo o quite el pins= del valor.',
    modelPinsTarget: '{value} no tiene el puerto {port} (pins= de {name}). Puertos: {ports}.', modelPinsTwice: 'Con el pins= de {name}, los puertos {from} de la interfaz llegan al mismo puerto {port} de {value} (los que pins= no cita van por el mismo nombre): el mapeo es uno a uno.',
    modelPinsKey: '{port} no es un puerto de la interfaz {iface} de {name}. Puertos de la interfaz: {ports}.',
    modelPortMissing: '{value} no tiene los puertos que pide la interfaz {iface} de {name}: {ports}. Use pins= para conectar a un puerto de otro nombre.',
    modelPortMismatch: 'Los puertos de {value} no cumplen la interfaz {iface} de {name} (interfaz / modelo): {ports}.',
    modelPortExtra: '{value} tiene puertos obligatorios que la interfaz {iface} de {name} no conecta: {ports}.',
    modelInterfaceNeeded: 'Los puertos de {value}, el predeterminado de {name}, dependen de parámetros: declare interface= para indicar los puertos de todo modelo elegido.',
    modelInterfaceUsed: '{value} es la interfaz de un parámetro de modelo (solo puertos, sin netlist): no sirve como modelo de {name}; elija una implementación.', interfaceInstance: '{value} es una interfaz (solo puertos, sin netlist) y no puede instanciarse directamente: use un parámetro de modelo con interface={value}.',
    submodelCycle: 'Submodelos en ciclo: {chain}. Un modelo no puede contenerse a sí mismo, ni por un parámetro de modelo.',
    unknownValue: '{name} no es un parámetro del modelo: no se puede cambiar su valor.', outOfRange: '{name} = {value} está fuera de sus límites ({limit}).',
    wrongType: '{name} espera {expected}, pero recibió {value}.', mixedRates: '{name} hereda el período de entradas con períodos distintos ({periods}): toma el menor.',
    mixedRatesNotMultiple: '{name} hereda el período de entradas cuyos períodos no son múltiplos enteros ({periods}): toma el menor, y las muestras no coinciden.',
    unknownComponent: 'Componente desconocido: {type}.', unknownFunction: '{name} no es una línea de {section}.',
    wrongSection: '{name} no puede estar en {section}: muévalo a {target}.', outsideSection: 'La línea {name} debe estar dentro de una sección (como parameters o netlist).',
    workValue: '{name} espera un valor como {expected}.', wrongModelLine: '{name} = {callee}(...) no se acepta: use {expected}.', analysisTop: 'analysis solo va en el modelo principal.',
    forNotStructural: 'El for usa {name}, que no es un parámetro estructural: declare {name} = param(..., structural=true).',
    forNotInteger: 'El for cuenta instancias: {name} vale {value}; use un número entero.',
    missingPin: 'Falta conectar el pin {pin} de {name} ({type}).', pinNotNet: 'El pin {pin} de {name} recibe el nombre de una red, no un valor; para un valor fijo, use constant.',
    missingValue: '{callee} necesita el valor como primer argumento.', unknownArg: 'Propiedad desconocida {arg} en {type}.',
    positionalPin: 'Los argumentos de {type} tienen nombre: escriba pin=red y parámetro=valor.', tooManyPositional: '{callee} acepta {max} argumento(s) sin nombre; nombre los demás.',
    duplicateName: 'El nombre {name} ya se usó en la línea {line}.', undefinedName: 'Nombre no definido: {name}.', undefinedFunction: 'Función no definida: {name}.',
    noSource: 'La red de señal {net} no tiene origen: ningún bloque escribe en ella.', badChoice: '{value} no es una opción de {arg}: use {choices}.',
    unknownFile: 'Archivo no encontrado: {file}. Declárelo en files o en un bloque de código con file={file}.', unknownSignal: 'Señal no encontrada: {name}.',
    badTable: '{file}: {message}.', fileParamName: 'El nombre de archivo \'{name}\' es también el de un parámetro y se leería como el parámetro. Use el parámetro sin comillas o dé otro nombre al archivo.', groupText: 'group debe ser un texto, como group=\'MRAC\'.', groupName: 'El grupo {name} tiene el nombre de un componente; un grupo no puede llamarse como un componente.', scenarioOff: '{name}: {param} no es un componente ni un grupo de componentes; el escenario ignora ese nombre.', scenarioOffList: '{name}: disabled debe ser una lista de nombres, como [\'MRAC\', \'R3\'].',
    scenarioShows: '{name}: shows debe ser una lista de textos, como [\'Fig. 6\'].', checkScenario: 'scenario debe ser el nombre de un escenario, o una lista de nombres.', unknownScenario: 'Escenario no encontrado: {value}.', matchReference: '{name}: match necesita reference, el nombre de un archivo del modelo (```csv file=nombre).', scenarioTop: 'scenarios solo va en el modelo principal.', scenarioValues: '{name}: values debe ser un mapa, como {G: 50, ctrl: \'pi\'}.', scenarioValue: '{name}: el valor de {param} debe ser un número, un texto, true, false o una matriz.', scenarioParam: '{name}: {param} no es un parámetro de este modelo; el escenario ignora ese valor.', scenarioTime: '{name}: {param} debe ser un número mayor que cero.',
    unknownPort: '{name} no es un puerto de este modelo.', unknownComponentRef: '{name} no es un componente de la netlist.', unknownPinRef: '{comp} no tiene el pin {pin}.',
    twoSources: 'La red de señal {net} tiene dos salidas: {first} y {second}.', mixedDomains: 'La red {net} mezcla {a} ({first}) y {b} ({second}).',
    vectorScalar: 'La red {net} lleva un vector ({from}) a un pin escalar ({to}).', noReference: 'La red eléctrica {net} no llega a gnd: conecte el circuito a la referencia.',
    inheritNoSource: '{name} hereda el período, pero ningún origen discreto alimenta sus entradas: dele un Ts numérico.',
    portOff: '{name} no tiene el puerto {pin} con los valores que recibe (when={when}): la conexión queda fuera.', variantsParam: 'variants {param} necesita un parámetro con choices.', variantMissing: 'Falta case {value} en variants {param}.',
    variantUnknown: '{value} no es una opción de {param}: las opciones son {choices}.', requirementFailed: 'Requisito no cumplido: {message}',
    instanceChoiceIgnored: 'El valor de {name} cambia el montaje de {type} y debe conocerse antes de simular; aquí depende del script init, y la instancia usa el valor predeterminado ({value}).',
    tooManyVersions: 'Las instancias de {type} piden más de {max} montajes diferentes. Reduzca las combinaciones de los parámetros que cambian el circuito.',
    nestedVariants: 'variants dentro de un case todavía no se lee: lo que contiene queda fuera de la simulación. Use dos bloques variants uno al lado del otro.',
    symbolIgnored: 'Esto no se puede dibujar en el símbolo del bloque: {names}. Revise los puntos, los colores, los tamaños (20 a 1000) y el límite de 200 dibujos.',
    unused: '{name} se declara y nunca se usa.', singleTerminal: 'La red {net} conecta un solo terminal ({pin}).',
    similarNames: '{a} y {b} son casi iguales: verifique si es el mismo nombre.',
    literalInCode: 'El número {value} en el código es el valor de {param}: pase {param} como parámetro del bloque.',
    did: '¿Quiso decir {did}?', available: 'Disponibles: {available}.',
    phasorInstant: 'La red {net} une un puerto fasorial ({first}) a un puerto eléctrico instantáneo ({second}): los dos dominios no se unen directamente; la interfaz entre ellos será un bloque propio.',
    sizeMismatch: 'La red {net} une {first} (size={a}) a {second} (size={b}): los puertos físicos unidos necesitan el mismo size.',
    representationMismatch: 'La red {net} une {first} ({a}) a {second} ({b}): los puertos fasoriales unidos necesitan la misma representación.',
    representationSize: 'La representación {representation} de {name} tiene un fasor por fase o secuencia: use size=3.',
    badSize: 'size de {name} debe ser un número entero ≥ 1, pero vale {value}.',
    badConductors: 'conductors de {name} debe ser un texto con conductores A, B, C, N o G (tierra, reservado) sin repetir (por ejemplo \'ABC\'), pero vale {value}.',
    conductorsSize: 'conductors=\'{conductors}\' de {name} tiene {n} conductores, pero size={size}: ajuste uno de los dos.',
    badConductorRef: 'La red {net} tiene los conductores {conductors}: {net}.{conductor} no existe.',
    conductorsMismatch: 'La red {net} une {first} (conductores {a}) a {second} (conductores {b}): los puertos agrupados unidos necesitan el mismo conjunto de conductores.',
    baseMismatch: 'La red {net} une {first} (V_base={a}) a {second} (V_base={b}): una barra tiene una sola tensión base; el cambio de nivel va en un transformador.',
    systemTop: 'system solo va en el modelo principal: la frecuencia y las bases valen para todo el sistema.',
    notPositive: '{name} debe ser mayor que cero, pero vale {value}.',
    regionIssue: '{text}',
    baseIssue: '{text}',
    baseNote: '{text}',
    domain: { e: 'eléctrica', m: 'mecánica', th: 'térmica', ph: 'fasorial', s: 'señal' },
  },
};
const CODE = {
  unknownComponent: 'E101', unknownFunction: 'E101', wrongSection: 'E102', outsideSection: 'E102', wrongModelLine: 'E102', workValue: 'E102', analysisTop: 'E102',
  forNotStructural: 'E102', forNotInteger: 'E102', missingPin: 'E103', pinNotNet: 'E103', missingValue: 'E103', unknownArg: 'E104', positionalPin: 'E105',
  tooManyPositional: 'E105', duplicateName: 'E105', undefinedName: 'E106', undefinedFunction: 'E106', noSource: 'E106', badChoice: 'E106',
  unknownFile: 'E106', unknownSignal: 'E106', unknownPort: 'E106', unknownComponentRef: 'E106', unknownPinRef: 'E106', twoSources: 'E107',
  mixedDomains: 'E108', phasorInstant: 'E108', sizeMismatch: 'E118', representationMismatch: 'E118', representationSize: 'E118', badSize: 'E117', badConductors: 'E117', conductorsSize: 'E118', conductorsMismatch: 'E118', badConductorRef: 'E118',
  scenarioTop: 'E102', scenarioValues: 'E123', scenarioValue: 'E123', scenarioTime: 'E123', scenarioParam: 'W212', groupText: 'E123', groupName: 'E123', fileParamName: 'E123', badTable: 'E123', scenarioOffList: 'E123', scenarioShows: 'E123', checkScenario: 'E123', unknownScenario: 'E106', matchReference: 'E103', scenarioOff: 'W212',
  systemTop: 'E102', notPositive: 'E117', regionIssue: 'E121', baseIssue: 'E122', baseNote: 'W208', baseMismatch: 'W207', vectorScalar: 'E109', noReference: 'E110', inheritNoSource: 'E111', variantsParam: 'E112', variantMissing: 'E112',
  portOff: 'W213', variantUnknown: 'E112', requirementFailed: 'E115', modelRef: 'E119', modelPositional: 'E119', modelPins: 'E119', modelValue: 'E119', unknownModel: 'E119',
  modelSourceLater: 'E119', modelFileMissing: 'E119', modelFileOutside: 'E119', modelFileLimit: 'E119', modelFileDepth: 'E119', modelFileSize: 'E119', modelFileSyntax: 'E119', modelParamShadows: 'E119', modelInterface: 'E119', modelInterfaceBody: 'E119', modelChoiceTwice: 'E119', modelPinsConflict: 'E119', modelPinsTarget: 'E119', modelPinsTwice: 'E119', modelPinsKey: 'E119', modelPortMissing: 'E119', modelPortMismatch: 'E119', modelPortExtra: 'E119', modelInterfaceNeeded: 'E119', modelInterfaceUsed: 'E119', interfaceInstance: 'E119', submodelCycle: 'E120', unknownValue: 'E106', outOfRange: 'E117', wrongType: 'E117', mixedRates: 'W205', mixedRatesNotMultiple: 'W206', unused: 'W201', singleTerminal: 'W202', similarNames: 'W203', literalInCode: 'W204', instanceChoiceIgnored: 'W209', tooManyVersions: 'E117', nestedVariants: 'W210', symbolIgnored: 'W211',
};
/** Code (E101, W201, ...) of a kind of diagnostic. */
export const codeOf = (kind) => CODE[kind];
/** Message of a validator diagnostic (kind as in CODE) in a language; `did` and `available` add the suggestion. */
export function validateMessage(kind, params = {}, lang = 'pt-BR') {
  const M = MESSAGES[lang] ?? MESSAGES.en;
  const fill = (s) => s.replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined ? String(params[k]) : m));
  let text = fill(M[kind] ?? kind);
  if (params.did) text += ' ' + fill(M.did);
  if (params.available) text += ' ' + fill(M.available);
  return text;
}

/* ----------------------------- helpers ----------------------------- */
const PHYSICAL = new Set(['e', 'm', 'th', 'ph']);
/** What the value of a `when=` says: any known value counts as true or false (0 is false), and one that is not known yet does not hide. The same rule in the window, in the symbol and in the run. */
export const conditionHolds = (value) => value === undefined || !!value;
/** The defaults of a submodel by name: `params` and `constants`, each name with its expression. Read once per submodel. */
const defaultsBySub = new WeakMap();
function defaultsOf(sub) {
  if (!defaultsBySub.has(sub)) {
    const of = (name) => new Map(sub.items.filter((i) => i.type === 'section' && i.name === name).flatMap((i) => i.statements).filter((s) => s.value?.type === 'call' && s.value.args[0]).map((s) => [s.name, s.value.args[0]]));
    defaultsBySub.set(sub, { params: of('parameters'), constants: of('constants') });
  }
  return defaultsBySub.get(sub);
}
/**
 * The parameters and constants of the submodel `sub` as the instance `call` has them: the value it gives, or the default, worked out with the values of
 * the other ones (`on = param(a)` follows an `a` the instance gives). `lookup`: the names of the model the instance is in.
 */
export function instanceEnv(sub, call, lookup) {
  const { params, constants } = defaultsOf(sub), done = new Map(), busy = new Set();
  const env = (n) => {
    if (done.has(n)) return done.get(n);
    if (busy.has(n)) return undefined;   // a cycle is an error said elsewhere
    const given = params.has(n) ? call.kwargs.find((x) => x.name === n) : null, d = params.get(n) ?? constants.get(n);
    if (!given && !d) return undefined;
    busy.add(n);
    const value = given ? tryEval(given.value, lookup) : tryEval(d, env);
    busy.delete(n); done.set(n, value);
    return value;
  };
  return env;
}
/** Whether the instance `call` of the submodel `sub` has the port `port` (a statement of its `ports`), with the values it gives. */
export function instanceHasPort(port, call, sub, lookup) {
  const when = port.value.kwargs.find((x) => x.name === 'when')?.value;
  return !when || conditionHolds(tryEval(when, instanceEnv(sub, call, lookup)));
}
/** Every name an expression reads (functions included: they never collide with a parameter that is read). */
export function namesOf(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => namesOf(n, out)); return out; }
  if (node.type === 'name') out.add(node.name);
  for (const k of ['args', 'kwargs', 'left', 'right', 'value', 'rows', 'start', 'step', 'stop', 'object', 'entries']) if (node[k] && typeof node[k] === 'object') namesOf(node[k], out);
  return out;
}
const domainOf = (kind) => (PHYSICAL.has(kind) ? kind : 's');
/** Word of an option written bare (`frame=synchronous`) or in quotes (`representation='012'`). */
/** Where an endpoint is, for messages: the port name, or component.pin. */
const at = (e) => (e.port ? e.comp : `${e.comp}.${e.pin}`);
const wordOf = (n) => (n?.type === 'string' ? n.value : n?.type === 'name' ? n.name : null);
/**
 * Size and representation of a physical port (`electrical(size=3)`, `phasor(size=3, representation='abc')`), for the checks of the nets:
 * size 1 when omitted and null when it cannot be computed here; representation only for phasor ports, positive when omitted.
 */
function physicalAttrs(call, env) {
  const node = call.kwargs.find((k) => k.name === 'size')?.value;
  const v = node ? tryEval(node, env) : 1;
  const out = { size: typeof v === 'number' ? v : null };
  const cw = call.kwargs.find((k) => k.name === 'conductors')?.value, cs = cw?.type === 'string' ? canonicalSet(cw.value) : null;
  const set = cs?.ok ? cs.set : cw ? undefined : typeof v === 'number' ? defaultConductors(v) ?? undefined : undefined;   // an invalid set is reported once, on the port
  if (set && SECTION_CALLS.ports[call.callee]?.role === 'e') out.conductors = set;
  if (SECTION_CALLS.ports[call.callee]?.role === 'ph') {
    const r = wordOf(call.kwargs.find((k) => k.name === 'representation')?.value) ?? 'positive';
    if (PHASOR_REPRESENTATIONS.includes(r)) out.representation = r;   // a wrong word is reported once, on the port
    const vb = call.kwargs.find((k) => k.name === 'V_base')?.value, b = vb ? tryEval(vb, env) : undefined;
    if (typeof b === 'number') out.V_base = b;
  }
  return out;
}
const plain = (n) => (n?.type === 'name' ? n.name : null);
const callsOf = (statements) => statements.filter((s) => s.type === 'statement' && s.value?.type === 'call');

/** Walk every expression node under `node`, calling `fn(n)`. */
export function walk(node, fn) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach((x) => walk(x, fn)); return; }
  fn(node);
  switch (node.type) {
    case 'call': walk(node.args, fn); node.kwargs.forEach((k) => walk(k.value, fn)); break;
    case 'list': node.rows.forEach((r) => walk(r, fn)); break;
    case 'map': node.entries.forEach((e) => walk(e.value, fn)); break;
    case 'binary': walk(node.left, fn); walk(node.right, fn); break;
    case 'unary': case 'group': walk(node.value, fn); break;
    case 'member': walk(node.object, fn); break;
    case 'range': walk(node.start, fn); walk(node.step, fn); walk(node.stop, fn); break;
    default: break;
  }
}
/** Names a C or EEVL Scripts fence defines: functions and, for `evls init`, the variables it assigns. */
function fenceNames(f) {
  const out = { functions: [], variables: [] };
  if (f.lang === 'evls') {
    for (const m of f.text.matchAll(/\bfunction\s+(?:(?:\[[^\]]*\]|[A-Za-z_]\w*)\s*=\s*)?([A-Za-z_]\w*)\s*\(/g)) out.functions.push(m[1]);
    if (f.target === 'init' || !f.target) {
      for (const m of f.text.matchAll(/^\s*([A-Za-z_]\w*)\s*(?:\([^)]*\))?\s*=(?!=)/gm)) out.variables.push(m[1]);
      for (const m of f.text.matchAll(/^\s*\[([^\]]*)\]\s*=(?!=)/gm)) out.variables.push(...m[1].split(/[\s,]+/).filter(Boolean));
    }
  } else if (f.lang === 'c') {
    for (const m of f.text.matchAll(/\b(?:float|double|int|void|bool|char|long|short|unsigned|u?int\d+_t)\s+\**([A-Za-z_]\w*)\s*\(/g)) out.functions.push(m[1]);
  }
  return out;
}

/* --------------------------- evaluation ---------------------------- */
const FN = { sqrt: Math.sqrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, log: Math.log, log10: Math.log10,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, min: Math.min, max: Math.max, atan2: Math.atan2, mod: (a, b) => a - Math.floor(a / b) * b };
class NotEvaluable extends Error {}
/** Value of an expression with `env(name)` for names; throws NotEvaluable when it uses something only the simulation knows. */
function evaluate(n, env) {
  const ev = (x) => evaluate(x, env);
  switch (n?.type) {
    case 'number': return n.value;
    case 'string': return n.value;
    case 'group': return ev(n.value);
    case 'name': {
      if (n.name === 'true') return true;
      if (n.name === 'false') return false;
      if (n.name === 'pi') return Math.PI;
      if (n.name === 'inf' || n.name === 'Inf') return Infinity;
      const v = env(n.name);
      if (v === undefined) throw new NotEvaluable(n.name);
      return v;
    }
    case 'unary': { const v = ev(n.value); return n.op === '-' ? -v : n.op === '~' ? !v : +v; }
    case 'binary': {
      if (n.op === '&&') return ev(n.left) && ev(n.right);
      if (n.op === '||') return ev(n.left) || ev(n.right);
      const a = ev(n.left), b = ev(n.right);
      if (typeof a === 'object' || typeof b === 'object') throw new NotEvaluable('matrix');
      switch (n.op) {
        case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return a / b; case '^': return a ** b;
        case '==': return a === b; case '~=': return a !== b; case '<': return a < b; case '<=': return a <= b; case '>': return a > b; case '>=': return a >= b;
        default: throw new NotEvaluable(n.op);
      }
    }
    case 'call': {
      if (FN[n.callee] && !n.kwargs.length) return FN[n.callee](...n.args.map(ev));
      // Ron(k), M(i, j): an element of a vector or matrix parameter, counted from 1 (one value per instance of an array)
      const arr = typeof n.callee === 'string' && !n.kwargs.length && (n.args.length === 1 || n.args.length === 2) ? env(n.callee) : undefined;
      if (Array.isArray(arr)) {
        const idx = n.args.map(ev), rows = Array.isArray(arr[0]) ? arr : [arr];
        const flat = rows.length === 1 ? rows[0] : rows.every((r) => r.length === 1) ? rows.map((r) => r[0]) : null;
        const v = idx.every(Number.isInteger) ? (idx.length === 1 ? flat?.[idx[0] - 1] : rows[idx[0] - 1]?.[idx[1] - 1]) : undefined;
        if (typeof v === 'number') return v;
      }
      throw new NotEvaluable(n.callee);
    }
    case 'list': if (n.rows.length === 1 && n.rows[0].length === 1) return ev(n.rows[0][0]); throw new NotEvaluable('list');
    default: throw new NotEvaluable(n?.type ?? 'empty');
  }
}
/** Value of an expression with `env(name)`, or undefined when it needs something only the simulation knows (init variables, signals). */
/** `'a'` or `['a', 'b']`. */
const textList = (n) => n.type === 'string' || (n.type === 'list' && n.rows.flat().length > 0 && n.rows.flat().every((x) => x.type === 'string'));
/** A value of a scenario as the parameters table keeps it (a number, true/false, a matrix as rows, a text in quotes), or undefined when it is not written as one. */
export function scenarioLiteral(node) {
  if (node?.type === 'string') return `'${node.value.replace(/'/g, "''")}'`;
  if (node?.type === 'name') return node.name === 'true' ? true : node.name === 'false' ? false : undefined;
  if (namesOf(node).size) return undefined;
  const v = tryEval(node, () => undefined);
  if (typeof v === 'number') return Number.isNaN(v) ? undefined : v;
  return Array.isArray(v) && v.length ? (Array.isArray(v[0]) ? v : [v]) : undefined;
}
export const tryEval = (n, env) => { try { return evaluate(n, env); } catch (e) { if (e instanceof NotEvaluable) return undefined; throw e; } };

/* ----------------------------- validator ----------------------------- */
/**
 * Validate an .evlm text. Returns `{ok, issues, requirements, tree}`: `issues` sorted by line, each
 * `{code, kind, severity:'error'|'warning', line, col, params, message}`; `requirements` with `{name, line, ok: true|false|null, message}`
 * (null when the condition needs a value only the simulation knows).
 */
export function validateEvlm(text, { lang = 'pt-BR', engine = null, values = {}, files = null, path = '' } = {}) {
  const tree = parseEvlm(text, { lang });
  const issues = tree.errors.map((e) => ({ ...e, severity: 'error' }));
  const requirements = [];
  const seen = new Set(issues.map((i) => `${i.code}:${i.line}:${i.col}`));
  const written = new Map();   // nome próprio -> nome no texto (uniqueModelNames)
  const add = (kind, at, given = {}) => {
    const params = written.size ? Object.fromEntries(Object.entries(given).map(([k, v]) => [k, written.get(v) ?? v])) : given;
    const code = CODE[kind], key = `${code}:${at?.line}:${at?.col}:${kind}${at?.evlmFile ? `:${at.evlmFile}:${at.evlmLine}` : ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    // um problema dentro de um arquivo .evlm lido (component('x.evlm')): na linha do component(...), com o arquivo e a linha dele
    const inFile = at?.evlmFile ? { file: at.evlmFile, fileLine: at.evlmLine } : {};
    const message = validateMessage(kind, params, lang);
    issues.push({ code, kind, severity: code[0] === 'W' ? 'warning' : 'error', line: at?.line ?? 1, col: at?.col ?? 1, params, ...inFile, message: at?.evlmFile ? `${at.evlmFile}:${at.evlmLine}: ${message}` : message });
  };
  if (tree.model && !tree.errors.some((e) => e.code === 'E113')) {
    // peças de mesmo nome em modelos diferentes: um nome próprio para cada uma, e as mensagens com o nome escrito no texto
    for (const d of duplicateModels(tree.model)) add('duplicateName', d.node, { name: d.name, line: d.line });
    uniqueModelNames(tree.model);
    (function names(m) { if (m.sourceName) written.set(m.name, m.sourceName); m.items.filter((i) => i.type === 'model').forEach(names); })(tree.model);
    // modelos substituíveis: as instâncias de um parâmetro de modelo passam a chamar o modelo escolhido (resolve-models.js)
    elaborateModels(tree, { values, add, engine, files, path, evaluate: (n, env) => { try { return tryEval(n, env); } catch { return undefined; } } });
    findCycles(tree, add);
    new ModelCheck(tree.model, { add, engine, requirements, parents: [], top: true, lang, values }).run();
  }
  issues.sort((a, b) => a.line - b.line || a.col - b.col);
  return { ok: !issues.some((i) => i.severity === 'error'), issues, requirements, tree };
}

class ModelCheck {
  constructor(model, { add, engine, requirements, parents, top, lang, values = {} }) {
    Object.assign(this, { model, add, engine, requirements, parents, top, lang, values: top ? values : {} });
    this.signalRefs = [];
    this.sections = [];          // [{node, name, variant}] including the sections inside variant cases
    this.fences = [];
    this.lines = [];             // model-level statements
    this.children = model.items.filter((i) => i.type === 'model');
    this.variants = model.items.filter((i) => i.type === 'variants');
    for (const it of model.items) {
      if (it.type === 'section') this.sections.push({ node: it, name: it.name, variant: null });
      else if (it.type === 'fence') this.fences.push(it);
      else if (it.type === 'statement') this.lines.push(it);
    }
    this.variants.forEach((v, vi) => v.cases.forEach((c, ci) => c.items.forEach((it) => {
      if (it.type === 'section') this.sections.push({ node: it, name: it.name, variant: [vi, ci] });
      else if (it.type === 'fence') this.fences.push(it);
    })));
    this.refs = new Set();       // every name read anywhere (W201)
  }
  section(name) { return this.sections.filter((s) => s.name === name); }
  statementsOf(name, { flatFor = true } = {}) {
    const out = [];
    const take = (list) => list.forEach((s) => { if (s.type === 'for' && flatFor) take(s.statements); else out.push(s); });
    this.section(name).forEach((s) => take(s.node.statements));
    return out;
  }

  run() {
    this.collectDefinitions();
    this.checkValues();
    this.checkModelLines();
    this.checkSections();
    // uma interface (submodelo de interface=, só portas): as declarações são conferidas, mas não há implementação para conferir
    // (uma saída declarada não tem quem a escreva, e isso é certo num contrato); os submodelos concretos continuam com tudo
    if (!this.model.isInterface) {
      this.checkNetlist();
      this.checkReferences();
      this.checkVariants();
    }
    this.checkRequirements();
    if (!this.model.isInterface) this.checkWarnings();
    for (const child of this.children) {
      new ModelCheck(child, { add: this.add, engine: this.engine, requirements: this.requirements, parents: [...this.parents, this.model], top: false, lang: this.lang }).run();
    }
  }

  /* ---------- names ---------- */
  collectDefinitions() {
    const defs = new Map();
    const define = (name, node) => {
      const prev = defs.get(name);
      if (prev && prev !== node) this.add('duplicateName', node, { name, line: prev.line });
      else defs.set(name, node);
    };
    this.params = new Map(); this.constants = new Map(); this.ports = new Map();
    for (const s of callsOf(this.statementsOf('parameters'))) { this.params.set(s.name, s); define(s.name, s); }
    for (const s of callsOf(this.statementsOf('constants'))) { this.constants.set(s.name, s); define(s.name, s); }
    for (const s of callsOf(this.statementsOf('ports'))) { this.ports.set(s.name, s); define(s.name, s); }
    this.functions = new Set(); this.initVars = new Set();
    for (const f of this.fences) { const n = fenceNames(f); n.functions.forEach((x) => this.functions.add(x)); n.variables.forEach((x) => this.initVars.add(x)); }
    for (const m of this.parents) for (const f of m.items) if (f.type === 'fence' && (f.lang === 'c' || f.target === 'functions')) fenceNames(f).functions.forEach((x) => this.functions.add(x));
    // a reserved section (statemachine, equations, ...) is read as text: the names in it count as used, and the outputs it may write as written
    this.reservedWords = new Set(this.model.items.filter((i) => i.type === 'reserved').flatMap((i) => `${i.head ?? ''}\n${i.text ?? ''}`.match(/[A-Za-z_]\w*/g) ?? []));
    this.scenarioNames = new Set();
    this.files = new Set();
    for (const f of this.fences) if (f.attrs?.file) this.files.add(String(f.attrs.file));
    for (const f of this.fences) if (f.lang === 'csv' && f.attrs?.file) { try { parseSignalText(f.text); } catch (e) { this.add('badTable', f, { file: String(f.attrs.file), message: e.message }); } }
    const scope = [this.model, ...this.parents];
    for (const m of scope) {
      for (const it of m.items) {
        if (it.type === 'fence' && it.attrs?.file) this.files.add(String(it.attrs.file));
        if (it.type === 'section' && it.name === 'files') {
          for (const s of callsOf(it.statements)) { this.files.add(s.name); const nm = s.value.kwargs.find((k) => k.name === 'name'); if (nm?.value.type === 'string') this.files.add(nm.value.value); }
        }
      }
    }
    this.libraries = new Set(this.lines.filter((s) => s.value?.type === 'call' && s.value.callee === 'library').map((s) => s.name));
    this.states = new Set(callsOf(this.statementsOf('states')).map((s) => s.name));
    this.probeNames = new Set(callsOf(this.statementsOf('probes')).map((s) => s.name));
    this.submodels = new Map();
    for (const m of scope) for (const it of m.items) if (it.type === 'model' && !this.submodels.has(it.name)) this.submodels.set(it.name, it);
    // components of every netlist (base and cases)
    this.components = new Map();
    for (const s of callsOf(this.statementsOf('netlist'))) if (!this.components.has(s.name)) this.components.set(s.name, s);
    this.buses = new Set([...this.components.values()].filter((s) => s.value.callee === 'bus').map((s) => s.name));
    for (const [n, p] of this.ports) if (p.value.kwargs.some((k) => k.name === 'type' && plain(k.value) === 'bus')) this.buses.add(n);
    this.triggered = [...this.ports.values()].some((p) => p.value.callee === 'trigger');
  }
  /** Is `name` defined for an expression (parameter, constant, init variable, function, port, component, ...)? */
  known(name, extra) {
    return VALUE_WORDS.includes(name) || this.params.has(name) || this.constants.has(name) || this.initVars.has(name) || this.functions.has(name)
      || this.states.has(name) || this.probeNames.has(name) || this.libraries.has(name) || this.components.has(name) || this.ports.has(name)
      || this.files.has(name) || Boolean(extra?.has?.(name)) || Boolean(this.loopEnv && Object.hasOwn(this.loopEnv, name));
  }
  expressionNames() {
    return [...this.params.keys(), ...this.constants.keys(), ...this.initVars, ...this.functions, ...this.ports.keys(), ...this.components.keys()];
  }
  /** E106 for names an expression uses that nothing defines. */
  checkExpr(node, extra) {
    walk(node, (n) => {
      if (n.type === 'name') {
        const head = n.name.split('.')[0];
        this.refs.add(head);
        if (!this.known(head, extra)) this.add('undefinedName', n, { name: head, did: closest(head, this.expressionNames()) ?? undefined });
      } else if (n.type === 'call') {
        this.refs.add(n.callee);
        if (!MATH_FUNCTIONS.includes(n.callee) && !this.known(n.callee, extra)) this.add('undefinedFunction', n, { name: n.callee, did: closest(n.callee, [...MATH_FUNCTIONS, ...this.functions]) ?? undefined });
      }
    });
  }
  /** Value of a parameter or constant by its default (`env` for evaluate). */
  env(extra = {}) {
    const cache = new Map(), busy = new Set();
    const lookup = (name) => {
      if (Object.hasOwn(extra, name)) return extra[name];
      if (this.validValues?.has(name)) return this.values[name];   // the value given for this run (expandEvlm values), when it has the right kind
      if (cache.has(name)) return cache.get(name);
      const s = this.params.get(name) ?? this.constants.get(name);
      if (!s || busy.has(name) || !s.value.args[0]) return undefined;
      busy.add(name);
      const v = tryEval(s.value.args[0], lookup);
      busy.delete(name);
      cache.set(name, v);
      return v;
    };
    return lookup;
  }

  /** Values given for the run (expandEvlm `values`): each must name a parameter and have the kind of its default. */
  checkValues() {
    this.validValues = new Set();
    const at = { line: this.model.line, col: this.model.col };
    const kinds = (MESSAGES[this.lang] ?? MESSAGES['pt-BR']).kinds;
    for (const [name, v] of Object.entries(this.values)) {
      const s = this.params.get(name);
      if (!s) { this.add('unknownValue', at, { name, did: closest(name, [...this.params.keys()]) ?? undefined }); continue; }
      const d = s.value.args[0];
      const expected = !d ? null : isDescriptorCall(d) ? 'model' : d.type === 'string' ? 'text' : d.type === 'name' && (d.name === 'true' || d.name === 'false') ? 'bool'
        : d.type === 'name' && (d.name === 'inherit' || d.name === 'continuous') ? 'period' : 'number';
      const ok = expected === null || (expected === 'text' && typeof v === 'string') || (expected === 'bool' && typeof v === 'boolean')
        || (expected === 'number' && (typeof v === 'number' || Array.isArray(v))) || (expected === 'period' && (typeof v === 'number' || v === 'inherit' || v === 'continuous'))
        || (expected === 'model' && v !== null && typeof v === 'object' && !Array.isArray(v));
      if (!ok) this.add('wrongType', d ?? s, { name, expected: kinds[expected], value: JSON.stringify(v) });
      else this.validValues.add(name);
    }
  }

  /* ---------- argument shapes ---------- */
  /** Positional counts and named arguments of a language call (E103, E105, E104). */
  checkCallShape(call, spec, label) {
    const [min, max] = spec.pos;
    if (call.args.length < min) this.add('missingValue', call, { callee: call.callee });
    if (call.args.length > max) this.add('tooManyPositional', call.args[max], { callee: call.callee, max });
    if (spec.kw) {
      for (const k of call.kwargs) {
        if (!spec.kw.includes(k.name)) this.add('unknownArg', k, { arg: k.name, type: label ?? call.callee, did: closest(k.name, spec.kw) ?? undefined, available: spec.kw.join(', ') || '-' });
      }
    }
  }
  /** Section a language callee belongs to, if any (for E102). */
  static sectionOf(callee) {
    for (const [sec, calls] of Object.entries(SECTION_CALLS)) if (Object.hasOwn(calls, callee)) return sec;
    return null;
  }

  checkModelLines() {
    for (const s of this.lines) {
      const call = s.value;
      if (Object.hasOwn(WORK_LINES, s.name)) {   // who made it, version, license, paper: information, never an expression
        for (const { node, kind, params } of workIssues(s.name, call)) this.add(kind, node ?? s, kind === 'unknownArg' ? { ...params, did: closest(params.arg, params.available.split(', ')) ?? undefined } : params);
        continue;
      }
      if (call?.type !== 'call') { this.add('outsideSection', s, { name: s.name }); continue; }
      if (call.callee === 'library') { this.checkCallShape(call, LIBRARY_CALL.library); continue; }
      const allowed = MODEL_LINES[s.name];
      if (allowed) {
        if (s.name === 'analysis' && !this.top) this.add('analysisTop', s);
        const spec = allowed[call.callee];
        if (!spec) { this.add('wrongModelLine', call, { name: s.name, callee: call.callee, expected: Object.keys(allowed).map((k) => `${k}(...)`).join(', ') }); continue; }
        if (s.name === 'system') { this.checkSystem(s, call); continue; }
        this.checkCallShape(call, spec);
        if (s.name === 'analysis') this.checkAnalysis(call);
        else call.kwargs.forEach((k) => { if (s.name !== 'title' && s.name !== 'description' && s.name !== 'provenance' && s.name !== 'tested' && k.value.type !== 'name') this.checkExpr(k.value); });   // a bare word is an option (integration=tustin)
        continue;
      }
      const sec = ModelCheck.sectionOf(call.callee);
      if (sec) this.add('wrongSection', s, { name: call.callee, section: 'model', target: sec });
      else if (component(call.callee) || this.submodels.has(call.callee)) this.add('wrongSection', s, { name: call.callee, section: 'model', target: 'netlist' });
      else this.add('outsideSection', s, { name: s.name });
    }
  }
  /** `system = power_system(f_nom=60, S_base=100e6, frame=synchronous, angle_ref=G1)`: the settings of the phasor domain (docs/evlm/FASORIAL.md). */
  checkSystem(s, call) {
    if (!this.top) this.add('systemTop', s);
    this.checkCallShape(call, MODEL_LINES.system[call.callee]);
    for (const k of call.kwargs) {
      if (k.name === 'frame') {
        const word = wordOf(k.value);
        if (!PHASOR_FRAMES.includes(word)) this.add('badChoice', k.value, { value: word ?? formatExpr(k.value), arg: 'frame', choices: PHASOR_FRAMES.join(', '), did: word ? closest(word, PHASOR_FRAMES) ?? undefined : undefined });
      } else if (k.name === 'angle_ref') this.signalRefs.push({ node: k.value, kind: 'angle_ref' });
      else {
        this.checkExpr(k.value);
        const v = tryEval(k.value, this.env());
        if (typeof v === 'number' && !(v > 0)) this.add('notPositive', k.value, { name: k.name, value: v });
      }
    }
  }
  checkAnalysis(call) {
    for (const k of call.kwargs) {
      if (k.name === 'input' || k.name === 'out') this.signalRefs.push({ node: k.value, kind: k.name });
      else this.checkExpr(k.value);
    }
  }

  checkSections() {
    this.signalRefs = this.signalRefs ?? [];
    for (const { node, name } of this.sections) {
      if (name === 'netlist') continue;
      const calls = SECTION_CALLS[name];
      if (!calls) continue;
      const take = (list) => list.forEach((s) => {
        if (s.type === 'for') {
          if (s.statements) take(s.statements);
          return;
        }
        if (s.value?.type !== 'call') { this.add('unknownFunction', s, { name: s.name, section: name }); return; }
        const call = s.value, spec = calls[call.callee];
        if (!spec) {
          const sec = ModelCheck.sectionOf(call.callee);
          if (sec) this.add('wrongSection', call, { name: call.callee, section: name, target: sec });
          else if (component(call.callee) || this.submodels.has(call.callee)) this.add('wrongSection', call, { name: call.callee, section: name, target: 'netlist' });
          else this.add('unknownFunction', call, { name: call.callee, section: name, did: closest(call.callee, Object.keys(calls)) ?? undefined });
          return;
        }
        this.checkCallShape(call, spec);
        this.checkSectionLine(name, s, call, spec);
      });
      take(node.statements);
    }
  }
  checkSectionLine(section, s, call, spec) {
    const kw = (n) => call.kwargs.find((k) => k.name === n)?.value;
    switch (section) {
      case 'parameters': {
        // parâmetro de modelo: o descritor é conferido pela elaboração (resolve-models.js); aqui, as expressões dos seus parâmetros
        if (isDescriptorCall(call.args[0])) {
          for (const k of call.args[0].kwargs) if (k.name !== 'pins') this.checkExpr(k.value);
          break;
        }
        call.args.forEach((a) => this.checkExpr(a));
        if (plain(kw('structural')) === 'true' && call.args[0]) {
          const v = this.env()(s.name);
          if (typeof v === 'number' && !Number.isInteger(v)) this.add('forNotInteger', call.args[0], { name: s.name, value: v });
        }
        for (const k of call.kwargs) if (k.name === 'when' || k.name === 'min' || k.name === 'max') this.checkExpr(k.value);
        const choices = kw('choices'), dflt = call.args[0];
        if (choices?.type === 'list' && dflt) {
          const opts = choices.rows.flat().map((x) => (x.type === 'string' ? x.value : plain(x)));
          const given = this.validValues.has(s.name);
          const v = given ? String(this.values[s.name]) : dflt.type === 'string' ? dflt.value : plain(dflt);
          if (v !== null && !opts.includes(v)) this.add('badChoice', dflt, { value: v, arg: s.name, choices: opts.join(', '), did: closest(v, opts) ?? undefined });
        }
        // the names of the options: only of options there are
        const names = kw('labels'), known = choices?.type === 'list' ? choices.rows.flat().map((x) => (x.type === 'string' ? x.value : plain(x))) : [];
        for (const e of names?.type === 'map' ? names.entries : []) if (!known.includes(e.key)) this.add('badChoice', e.value, { value: e.key, arg: `${s.name}.labels`, choices: known.join(', ') || '-', did: closest(e.key, known) ?? undefined });
        // min and max hold for the default and for a value given for the run
        const value = this.env()(s.name);
        for (const [k, bad] of [['min', (v, l) => v < l], ['max', (v, l) => v > l]]) {
          const lim = kw(k) ? tryEval(kw(k), this.env()) : undefined;
          if (typeof value === 'number' && typeof lim === 'number' && bad(value, lim)) this.add('outOfRange', dflt ?? s, { name: s.name, value, limit: `${k} = ${lim}` });
        }
        break;
      }
      case 'constants': case 'states': call.args.forEach((a) => this.checkExpr(a)); break;
      case 'requirements': call.args.forEach((a) => this.checkExpr(a)); break;
      case 'scenarios': {
        if (!this.top) { this.add('scenarioTop', s); break; }
        const values = kw('values');
        if (values && values.type !== 'map') this.add('scenarioValues', values, { name: s.name });
        else for (const e of values?.entries ?? []) {
          if (scenarioLiteral(e.value) === undefined) this.add('scenarioValue', e.value, { name: s.name, param: e.key });
          else if (!this.params.has(e.key)) this.add('scenarioParam', e.value, { name: s.name, param: e.key });
        }
        this.scenarioNames.add(s.name);
        const shows = kw('shows'); if (shows && !textList(shows)) this.add('scenarioShows', shows, { name: s.name });
        const off = kw('disabled'), names = off?.type === 'list' ? off.rows.flat() : [];
        if (off && (off.type !== 'list' || names.some((x) => x.type !== 'string' && x.type !== 'name'))) this.add('scenarioOffList', off, { name: s.name });
        else for (const x of names) (this.scenarioOffRefs ??= []).push({ node: x, name: s.name, param: x.type === 'string' ? x.value : x.name });
        for (const k of ['tStop', 'dt', 'decimation']) { const v = kw(k) && scenarioLiteral(kw(k)); if (kw(k) && !(typeof v === 'number' && v > 0 && (k !== 'decimation' || Number.isInteger(v)))) this.add('scenarioTime', kw(k), { name: s.name, param: k }); }
        break;
      }
      case 'ports': {
        for (const k of call.kwargs) if (k.name === 'when' || k.name === 'size' || k.name === 'initial' || k.name === 'V_base') this.checkExpr(k.value);
        const size = kw('size') ? tryEval(kw('size'), this.env()) : 1;
        if (typeof size === 'number' && !(Number.isInteger(size) && size >= 1)) this.add('badSize', kw('size'), { name: s.name, value: size });
        const cw = kw('conductors');
        if (cw) {
          const cs = cw.type === 'string' ? canonicalSet(cw.value) : { ok: false };
          if (!cs.ok) this.add('badConductors', cw, { name: s.name, value: cw.type === 'string' ? `'${cw.value}'` : formatExpr(cw) });
          else if (typeof size === 'number' && cs.list.length !== size) this.add('conductorsSize', cw, { name: s.name, conductors: cs.set, n: cs.list.length, size });
        }
        const vb = kw('V_base') ? tryEval(kw('V_base'), this.env()) : undefined;
        if (typeof vb === 'number' && !(vb > 0)) this.add('notPositive', kw('V_base'), { name: `${s.name}.V_base`, value: vb });
        const rep = kw('representation');
        if (rep) {
          const word = wordOf(rep);
          if (word === null || !PHASOR_REPRESENTATIONS.includes(word)) this.add('badChoice', rep, { value: word ?? formatExpr(rep), arg: 'representation', choices: PHASOR_REPRESENTATIONS.join(', '), did: word ? closest(word, PHASOR_REPRESENTATIONS) ?? undefined : undefined });
          else if ((word === 'abc' || word === '012') && typeof size === 'number' && size !== 3) this.add('representationSize', rep, { name: s.name, representation: word });
        }
        break;
      }
      case 'probes': { const n = kw('net'); if (n) this.signalRefs.push({ node: n, kind: 'probe' }); break; }
      case 'checks':
        if (spec.expression) { /* expect(...): an EEVL Scripts expression over the simulated signals */ }
        else if (call.args[0]) this.signalRefs.push({ node: call.args[0], kind: 'check' });
        for (const k of call.kwargs) if (!['label', 'reference', 'scenario'].includes(k.name)) this.checkExpr(k.value);
        if (kw('scenario')) (this.checkScenarios ??= []).push(kw('scenario'));
        if (call.callee === 'match') {
          const ref = kw('reference');
          if (ref?.type !== 'string') this.add('matchReference', ref ?? s, { name: s.name });
          else if (!this.files.has(ref.value)) this.add('unknownFile', ref, { file: ref.value, did: closest(ref.value, [...this.files]) ?? undefined });
        }
        break;
      case 'layout': this.layoutRefs.push(s); break;
      case 'drawings': if (call.callee === 'sep_region') (this._regions ?? (this._regions = [])).push(s); break;
      case 'wires': if (call.callee === 'wire') call.args.forEach((a) => this.wireRefs.push(a)); break;
      case 'external': if (call.callee === 'pin' && !this.ports.has(s.name)) this.add('unknownPort', s, { name: s.name, did: closest(s.name, [...this.ports.keys()]) ?? undefined }); break;
      default: break;
    }
  }
  /**
   * Regiões SEP (`sep_region` em drawings). Aqui só se leem os argumentos e se confere que cada membro é componente da netlist; a
   * configuração, a dupla associação e o aninhamento são julgados pelo motor (`engine.checkRegions`), para o compilador não depender do editor.
   * Só gráfico: não muda o modelo elétrico.
   */
  checkRegions() {
    const env = this.env(), raws = [], nodes = new Map();
    for (const s of this._regions ?? []) {
      const kw = (n) => s.value.kwargs.find((k) => k.name === n)?.value;
      const word = (n) => { const v = kw(n); return v ? wordOf(v) ?? undefined : undefined; };
      const val = (n) => { const v = kw(n); return v ? tryEval(v, env) : undefined; };
      const members = kw('members');
      const list = members?.type === 'list' ? members.rows.flat().map((m) => wordOf(m)).filter((m) => m !== null) : [];
      const drawn = new Set(callsOf(this.statementsOf('wires')).filter((w) => ['mux', 'demux', 'busbar', 'phase_order', 'phase_select'].includes(w.value.callee)).map((w) => w.name));   // a busbar inside the region
      for (const m of list) if (!this.components.has(m) && !drawn.has(m) && !this.ports.has(m) && !this.expandedName(m)) this.add('unknownComponentRef', members, { name: m, did: closest(m, [...this.components.keys()]) ?? undefined });
      raws.push({ id: s.name, name: val('label') ?? '', rect: { x: val('x') ?? 0, y: val('y') ?? 0, w: val('width') ?? 480, h: val('height') ?? 320 },
        mode: word('mode'), representation: word('representation'), analysis: word('analysis'), fNom: val('f_nom'), Sbase: val('S_base'), Vbase: val('V_base') || null,
        units: { power: word('unit_power'), voltage: word('unit_voltage'), impedance: word('unit_impedance') }, init: word('init'), members: list,
        base: this.regionBaseRaw(s, kw, word, env), conversions: this.regionStrings(kw, 'conversions') });
      nodes.set(s.name, s);
    }
    for (const d of this.engine?.checkRegions?.(raws, this.lang) ?? []) this.add('regionIssue', nodes.get(d.region) ?? nodes.values().next().value, { text: d.text, code: d.code });
    // bases e zonas (Etapa B2): sobre a rede da primeira combinação de variantes; só regiões com anchor ou bases declarados
    // e valores em pu escritos no campo (R='0.05pu', B5): precisam de região com base, mesmo sem região declarada
    if (this.engine?.checkBases) {
      const live = (this._netData?.comps ?? []).filter((c) => !c.disabled);
      const comps = live.map((c) => ({
        id: c.name, type: c.type, pins: Object.fromEntries(c.endpoints.filter((e) => e.kind === 'e' && !e.port).map((e) => [e.pin, e.net])), params: this.regionParams(c),
      }));
      const puField = comps.some((c) => Object.values(c.params).some((v) => typeof v === 'string' && /(pu|%)\s*$/i.test(v)));
      if (puField || raws.some((r) => r.base || r.conversions.length)) {
        const stmt = new Map(live.map((c) => [c.name, c.s]));
        for (const d of this.engine.checkBases(raws, comps, [...REFERENCE_NETS], this.lang)) this.add(d.severity === 'error' ? 'baseIssue' : 'baseNote', (d.component && stmt.get(d.component)) || nodes.get(d.region) || nodes.values().next().value, { text: d.text, code: d.code });
      }
    }
  }
  /** Lista de textos de um argumento de região (`conversions=['R1.R=0.05pu@100e6/13800']`). */
  regionStrings(kw, name) { const v = kw(name); return v?.type === 'list' ? v.rows.flat().map((m) => wordOf(m)).filter((m) => m !== null) : []; }
  /** Argumentos de base de uma região em texto (`phases`, `anchor`, `bases`, `base_decisions`); undefined se a região não os declara. */
  regionBaseRaw(s, kw, word, env) {
    const strings = (n) => { const v = kw(n); return v?.type === 'list' ? v.rows.flat().map((m) => wordOf(m)).filter((m) => m !== null) : []; };
    const anchor = kw('anchor') ? wordOf(kw('anchor')) ?? '' : '', points = strings('bases'), decisions = strings('base_decisions'), phases = word('phases');
    if (!anchor && !points.length && !decisions.length && phases === undefined) return undefined;
    return { phases, anchor, points, decisions };
  }
  /** Parâmetros numéricos e palavras de um componente da netlist para as bases (espiras e ligação do transformador). */
  regionParams(c) {
    const out = {};
    for (const k of c.s?.value?.kwargs ?? []) {
      const named = /^(n[123]|conn[123]|windings|R|L|C|role|connection|input)$/.test(k.name);
      const v = named || k.value?.type === 'string' ? this.literal(k.value, c.env ?? {}) : undefined;
      if (v !== undefined && (named || (typeof v === 'string' && /(pu|%)\s*$/i.test(v)))) out[k.name] = v;   // um texto em pu ou % em qualquer parâmetro: o motor o recusa onde não vale (B5)
    }
    return out;
  }
  get layoutRefs() { return this._layout ?? (this._layout = []); }
  get wireRefs() { return this._wires ?? (this._wires = []); }

  /* ---------- netlist ---------- */
  /** Netlist statements of one variant combination, with the `for` expanded: [{s, env, name}] (`env` holds the loop variable). */
  expand(combo) {
    const out = [];
    const lookup = this.env();
    const take = (list, env) => list.forEach((s) => {
      if (s.type !== 'for') { out.push({ s, env, name: s.index ? `${s.name}(${s.index.map((i) => tryEval(i, (n) => env[n] ?? lookup(n)) ?? '?').join(',')})` : s.name }); return; }
      for (const n of new Set([s.range.start, s.range.step, s.range.stop].flatMap((x) => { const names = []; walk(x, (y) => { if (y.type === 'name') names.push(y); }); return names; }))) {
        this.refs.add(n.name);
        const p = this.params.get(n.name);
        if (p && !p.value.kwargs.some((k) => k.name === 'structural' && plain(k.value) === 'true')) this.add('forNotStructural', n, { name: n.name });
        else if (!p && !this.constants.has(n.name)) this.add('undefinedName', n, { name: n.name });
      }
      const at = (x) => (x ? tryEval(x, (n) => env[n] ?? lookup(n)) : undefined);
      const a = at(s.range.start), st = s.range.step ? at(s.range.step) : 1, b = at(s.range.stop);
      for (const [node, v] of [[s.range.start, a], [s.range.step, st], [s.range.stop, b]]) {
        if (node && typeof v === 'number' && !Number.isInteger(v)) this.add('forNotInteger', node, { name: formatExpr(node), value: v });
      }
      const values = [a, st, b].every((v) => typeof v === 'number' && Number.isFinite(v)) && st !== 0
        ? Array.from({ length: Math.max(0, Math.min(64, Math.floor((b - a) / st) + 1)) }, (_, i) => a + i * st) : [1];
      for (const v of values) take(s.statements, { ...env, [s.variable]: v });
    });
    this.sections.forEach((sec) => {
      if (sec.name !== 'netlist') return;
      if (sec.variant && combo[sec.variant[0]] !== sec.variant[1]) return;
      take(sec.node.statements, {});
    });
    return out;
  }
  combos() {
    let list = [[]];
    for (const v of this.variants) list = list.flatMap((c) => v.cases.map((_, i) => [...c, i])).slice(0, 32);
    return list.length ? list : [[]];
  }
  /** Net name of a pin argument, or null when it is not a net. */
  netName(node, env) {
    const lookup = this.env(env);
    if (node.type === 'name') return { net: node.name, dotted: node.name.includes('.') };
    if (node.type === 'call' && !node.kwargs.length && node.args.length) {
      return { net: `${node.callee}(${node.args.map((a) => tryEval(a, (n) => env[n] ?? lookup(n)) ?? '?').join(',')})`, dotted: false };
    }
    return null;
  }
  /** Literal value of an argument for the pin rules (portSpecs). */
  literal(node, env) {
    if (node.type === 'name' && !this.params.has(node.name) && !this.constants.has(node.name) && !VALUE_WORDS.includes(node.name)) return node.name;   // a choice word
    const v = tryEval(node, (n) => env[n] ?? this.env()(n));
    return v === undefined ? undefined : typeof v === 'number' ? v : v;
  }

  checkNetlist() {
    this.checked = new Set();
    this.allNets = new Set();
    this.netKinds = new Map();
    this.conductorRefs = [];
    for (const combo of this.combos()) {
      const items = this.expand(combo), nets = new Map(), comps = [];
      const names = new Map();
      for (const { s, env, name } of items) {
        if (s.value?.type !== 'call') { if (!this.checked.has(s)) { this.checked.add(s); this.add('unknownComponent', s, { type: '?' }); } continue; }
        const prev = names.get(name);
        if (prev && prev !== s) this.add('duplicateName', s, { name, line: prev.line });
        names.set(name, s);
        const c = this.componentInstance(s, env, name);
        if (c) { c.env = env; comps.push(c); }
      }
      for (const c of comps) for (const e of c.endpoints) {
        if (!nets.has(e.net)) nets.set(e.net, []);
        nets.get(e.net).push(e);
      }
      this.addPorts(nets);
      for (const { head, member, node, once } of this.conductorRefs.splice(0)) {   // `bus.A`: needs `bus` to be a grouped net with the conductor A
        const set = (nets.get(head) ?? []).find((e) => e.conductors)?.conductors;
        if (!set) once(() => this.add('undefinedName', node, { name: head }));
        else if ([...set].includes(member)) (this.groupMentions ??= new Set()).add(head);   // whole conductor name: `AB` is not a substring match
        else once(() => this.add('badConductorRef', node, { net: head, conductor: member, conductors: set }));
      }
      if (!this._netData) this._netData = { comps };   // a primeira combinação de variantes: as bases das regiões se conferem sobre ela
      for (const [net, eps] of nets) { this.allNets.add(net); const k = this.netKinds.get(net) ?? new Set(); eps.forEach((e) => k.add(e.kind)); this.netKinds.set(net, k); }
      this.netRules(nets, comps);
    }
    this.loopEnv = null;
  }
  addPorts(nets) {
    for (const [name, p] of this.ports) {
      const role = SECTION_CALLS.ports[p.value.callee]?.role;
      if (!role) continue;
      const netArg = p.value.kwargs.find((k) => k.name === 'net'), net = netArg ? plain(netArg.value) ?? name : name;
      const size = tryEval(p.value.kwargs.find((k) => k.name === 'size')?.value ?? { type: 'number', value: 1 }, this.env());
      const isBus = p.value.kwargs.some((k) => k.name === 'type' && plain(k.value) === 'bus');
      const kind = isBus ? '?' : role === 'in' || role === 'enable' || role === 'trigger' ? 'out' : role === 'out' ? 'in' : role;
      if (!nets.has(net)) nets.set(net, []);
      const attrs = PHYSICAL.has(role) ? physicalAttrs(p.value, this.env()) : {};
      nets.get(net).push({ net, kind, comp: name, pin: name, port: true, node: p, vector: typeof size === 'number' && size > 1 ? true : undefined, ...attrs });
      if (role === 'out' && this.reservedWords.has(name)) nets.get(net).push({ net, kind: '?', comp: name, pin: name, node: p });
    }
  }

  /** Arguments, pins and endpoints of one netlist line. */
  componentInstance(s, env, name) {
    const call = s.value, first = !this.checked.has(s);
    this.loopEnv = env;
    this.checked.add(s);
    if (call.via) this.refs.add(call.via);   // instância de um parâmetro de modelo (resolve-models.js)
    if (call.unresolved) return null;        // o modelo escolhido não existe: o erro já saiu na elaboração
    const once = (fn) => { if (first) fn(); };
    const kwv = (n) => call.kwargs.find((k) => k.name === n)?.value;
    const disabled = plain(kwv('disabled')) === 'true';
    const endpoints = [];
    const pin = (k, kind, extra = {}) => {
      const r = this.netName(k.value, env);
      if (!r) { once(() => this.add('pinNotNet', k.value, { pin: k.name, name })); return; }
      if (r.dotted) {
        const dot = r.net.indexOf('.'), head = r.net.slice(0, dot), member = r.net.slice(dot + 1);   // `member` is all that follows the first dot: bus.A.B is not conductor A
        this.refs.add(head);
        if (!this.buses.has(head) && !this.components.has(head)) {
          // `bus.A`: one conductor of a grouped net (a net on a group pin, U5); whether `bus` is one is known when the whole netlist is read (conductorRefs)
          this.conductorRefs?.push({ head, member, node: k.value, once });
          this.refs.add(r.net);
        } else this.checkBusMember(head, member, k.value, once);
      }
      if (!disabled) endpoints.push({ net: r.net, kind: r.dotted ? '?' : kind, comp: name, pin: k.name, node: k.value, ...extra });
    };
    for (const k of call.kwargs) walk(k.value, (n) => { if (n.type === 'name') this.refs.add(n.name.split('.')[0]); });
    const misplaced = !component(call.callee) && !this.submodels.has(call.callee) && ModelCheck.sectionOf(call.callee);
    if (misplaced) { once(() => this.add('wrongSection', call, { name: call.callee, section: 'netlist', target: misplaced })); return null; }
    if (call.args.length) once(() => this.add('positionalPin', call.args[0], { type: call.callee }));
    const ownGroup = !!this.submodels.get(call.callee)?.items.some((i) => i.type === 'section' && i.name === 'parameters' && callsOf(i.statements).some((p) => p.name === 'group'));   // a submodel's parameter of that name comes first
    { const g = kwv('group'); if (!ownGroup && g?.type === 'string' && g.value.trim()) { (this.groups ??= new Set()).add(g.value.trim()); (this.groupNodes ??= new Map()).has(g.value.trim()) || this.groupNodes.set(g.value.trim(), g); } }
    const universal = (k) => { if (k.name === 'group') { if (ownGroup) return false; once(() => { if (k.value.type !== 'string') this.add('groupText', k.value); }); return true; } if (Object.hasOwn(UNIVERSAL_ARGS, k.name)) { once(() => this.checkExpr(k.value)); return true; } return false; };
    const lang = NETLIST_LANGUAGE_COMPONENTS[call.callee];
    const cat = component(call.callee), sub = this.submodels.get(call.callee);
    const lib = call.callee.includes('.') && this.libraries.has(call.callee.split('.')[0]);
    if (lib) {
      this.refs.add(call.callee.split('.')[0]);
      for (const k of call.kwargs) {
        if (universal(k)) continue;
        const v = k.value;
        if (v.type === 'name' && !this.known(v.name.split('.')[0])) pin(k, '?');
        else if (v.type === 'name' && (this.params.has(v.name) || this.constants.has(v.name))) once(() => this.checkExpr(v));
        else if (v.type === 'name') pin(k, '?');
        else once(() => this.checkExpr(v));
      }
      return { name, s, type: call.callee, endpoints, disabled, unknownPins: true };
    }
    if (lang?.reserved) {
      for (const k of call.kwargs) { const r = this.netName(k.value, env); if (r) endpoints.push({ net: r.net, kind: '?', comp: name, pin: k.name, node: k.value }); else once(() => this.checkExpr(k.value)); }
      return { name, s, type: call.callee, endpoints, disabled };
    }
    if (sub) return this.submodelInstance(s, env, name, sub, endpoints, pin, once, universal, disabled);
    if (!cat && !lang) {
      once(() => this.add('unknownComponent', call, { type: call.callee, did: closest(call.callee, [...componentTypes(), ...this.submodels.keys(), ...Object.keys(NETLIST_LANGUAGE_COMPONENTS)]) ?? undefined }));
      for (const k of call.kwargs) {
        if (k.value.type === 'name' && !this.known(k.value.name)) pin(k, '?');
        else walk(k.value, (n) => { if (n.type === 'name') this.refs.add(n.name.split('.')[0]); });
      }
      return { name, s, type: call.callee, endpoints, disabled, unknownPins: true };
    }
    const ext = cat ? NETLIST_EXTENSIONS[call.callee] ?? {} : lang;
    const literals = {};
    if (cat) for (const k of call.kwargs) if (Object.hasOwn(cat.params, k.name)) { const v = this.literal(k.value, env); if (v !== undefined) literals[k.name] = v; }
    const ports = cat ? portsOf(call.callee, literals, this.engine) : [];
    const replaced = ext.replacesPins && call.kwargs.some((k) => k.name === 'inputs' || k.name === 'outputs');
    const pinById = new Map((ports ?? []).map((p) => [p.id, p]));
    const vectorComp = (cat?.ports ?? []).some((p) => p.vector);
    const used = new Set();
    for (const k of call.kwargs) {
      used.add(k.name);
      if (universal(k)) continue;
      if (pinById.has(k.name)) {
        const p = pinById.get(k.name), g = cat ? this.engine?.groupsOf?.(call.callee, literals)?.find((x) => x.group === k.name) : null;   // a group port (S=bus): size and conductors of the set
        pin(k, p.kind, { vector: p.vector ? true : vectorComp ? false : undefined, ...(g ? { size: g.set.length, conductors: g.set } : {}) });
        continue;
      }
      if (ext.pins?.[k.name]) { pin(k, ext.pins[k.name]); continue; }
      if (ext.nets?.[k.name]) {
        const kind = ext.nets[k.name], items = k.value.type === 'list' ? k.value.rows.flat() : k.value.type === 'map' ? k.value.entries.map((e) => e.value) : [k.value];
        for (const it of items) pin({ name: k.name, value: it }, kind);
        continue;
      }
      // in the values a programmable block hands its code (args, parameters), `Ts` alone is the block's effective period
      const own = PROGRAMMABLE.has(call.callee) && (k.name === 'args' || k.name === 'parameters') ? EFFECTIVE_TS : undefined;
      if (ext.params?.includes(k.name)) { once(() => this.checkExpr(k.value, own)); continue; }
      if (ext.fn && k.name === 'fn') { once(() => { this.refs.add(plain(k.value)); if (!this.functions.has(plain(k.value))) this.add('undefinedFunction', k.value, { name: plain(k.value) ?? formatExpr(k.value), did: closest(plain(k.value) ?? '', [...this.functions]) ?? undefined }); }); continue; }
      if (call.callee === 'from_file' && k.name === 'file' && !(kwv('fileData') && kwv('fileData').value !== '')) { once(() => this.checkTable(k.value)); continue; }
      if (ext.file && k.name === 'file') { once(() => this.checkFile(k.value)); continue; }
      if (cat && Object.hasOwn(cat.params, k.name)) { once(() => this.checkParamValue(call.callee, cat.params[k.name], k, own)); continue; }
      if (ext.aliases?.[k.name] && cat?.params[ext.aliases[k.name]]) { once(() => this.checkParamValue(call.callee, cat.params[ext.aliases[k.name]], k)); continue; }
      if (ports === null && cat?.portsFrom.length) { pin(k, '?'); continue; }   // pins depend on parameters and no engine: accept the name
      once(() => {
        const names = [...(ports ?? []).map((p) => p.id), ...Object.keys(ext.pins ?? {}), ...Object.keys(ext.nets ?? {}), ...(ext.params ?? []), ...(ext.fn ? ['fn'] : []), ...(ext.file ? ['file'] : []),
          ...Object.entries(cat?.params ?? {}).filter(([, p]) => !p.hidden).map(([n]) => n)];
        this.add('unknownArg', k, { arg: k.name, type: call.callee, did: closest(k.name, names) ?? undefined, available: names.slice(0, 16).join(', ') + (names.length > 16 ? ', ...' : '') });
      });
    }
    if (ports && !disabled && !replaced && !call.args.length) {
      const defaults = Object.fromEntries(Object.entries(cat?.params ?? {}).map(([k, p]) => [k, p.default]));
      let optional = null;
      try { optional = cat ? this.engine?.optionalPorts?.(call.callee, { ...defaults, ...literals }) : null; } catch { optional = null; }
      optional ??= new Set((cat?.ports ?? []).filter((p) => p.optional).map((p) => p.id));
      const hasE = ports.some((p) => p.kind === 'e');
      const bySignal = cat && Object.hasOwn(cat.params, 'signal') && used.has('signal');
      for (const p of ports) {
        if (used.has(p.id) || optional.has(p.id) || p.kind === 'out' || (p.kind === 'th' && hasE) || (p.kind === 'in' && bySignal)) continue;
        once(() => this.add('missingPin', call, { pin: p.id, name, type: call.callee }));
      }
    }
    const ts = this.periodOf(call, cat, env);
    return { name, s, type: call.callee, endpoints, disabled, ts };
  }
  submodelInstance(s, env, name, sub, endpoints, pin, once, universal, disabled) {
    const call = s.value;
    const ports = new Map(), params = new Set(), specs = new Map();
    for (const it of sub.items) {
      if (it.type !== 'section') continue;
      if (it.name === 'ports') for (const p of callsOf(it.statements)) ports.set(p.name, p);
      if (it.name === 'parameters') for (const p of callsOf(it.statements)) { params.add(p.name); specs.set(p.name, p.value); }
    }
    const used = new Set();
    for (const k of call.kwargs) {
      used.add(k.name);
      if (universal(k)) continue;
      const p = ports.get(k.name);
      if (p && this.portOff(k, p, call, sub, env, name, once)) continue;   // out of the nets: it connects nothing
      if (p) {
        const role = SECTION_CALLS.ports[p.value.callee]?.role;
        const isBus = p.value.kwargs.some((x) => x.name === 'type' && plain(x.value) === 'bus');
        pin(k, isBus ? '?' : role === 'out' ? 'out' : PHYSICAL.has(role) ? role : 'in', PHYSICAL.has(role) && !isBus ? physicalAttrs(p.value, () => undefined) : {});
        continue;
      }
      if (params.has(k.name) || SUBMODEL_INSTANCE_ARGS.includes(k.name)) { once(() => this.checkExpr(k.value)); if (specs.has(k.name)) { this.checkInstanceValue(k, specs, env, name); once(() => this.checkInstanceUse(k, sub, specs, env, name)); } continue; }
      once(() => { const names = [...ports.keys(), ...params]; this.add('unknownArg', k, { arg: k.name, type: call.callee, did: closest(k.name, names) ?? undefined, available: names.join(', ') || '-' }); });
    }
    if (!disabled) {
      for (const [id, p] of ports) {
        const role = SECTION_CALLS.ports[p.value.callee]?.role;
        if (used.has(id) || role === 'out' || role === 'enable' || p.value.kwargs.some((k) => k.name === 'when')) continue;
        once(() => this.add('missingPin', call, { pin: id, name, type: call.callee }));
      }
    }
    return { name, s, type: call.callee, endpoints, disabled };
  }
  /**
   * The value an instance gives a parameter of its submodel, evaluated where it is written (the parent's parameters with the values of
   * this run, and the index of a `for`), against that parameter's `min`, `max` and `choices`: `Kp=Kbase*10` with Kbase = 200 and max=1000
   * is outside, as `Kp=2000` is. The text stays as written; an expression that cannot be evaluated here is left to the run. Each instance is
   * reported once (an array reports the instance that is outside: X(3).Kp).
   */
  checkInstanceValue(k, specs, env, instance) {
    const spec = specs.get(k.name), parent = this.env(), lookup = (n) => (Object.hasOwn(env ?? {}, n) ? env[n] : parent(n));
    const value = tryEval(k.value, lookup);
    if (value === undefined) return;
    this.reportedValues ??= new Set();
    const key = `${instance}.${k.name}`;
    if (this.reportedValues.has(key)) return;
    // the limits are written in the submodel: they may use its own parameters (their defaults) and constants
    const own = new Map([...specs].map(([n, c]) => [n, c.args[0]]));
    const subEnv = (n) => (own.has(n) ? tryEval(own.get(n), () => undefined) : undefined);
    const kwArg = (n) => spec.kwargs.find((x) => x.name === n)?.value;
    for (const [lim, bad] of [['min', (v, l) => v < l], ['max', (v, l) => v > l]]) {
      const l = kwArg(lim) ? tryEval(kwArg(lim), subEnv) : undefined;
      if (typeof value === 'number' && typeof l === 'number' && bad(value, l)) {
        this.reportedValues.add(key);
        this.add('outOfRange', k.value, { name: key, value, limit: `${lim} = ${l}` });
        return;
      }
    }
    const choices = kwArg('choices');
    if (choices?.type === 'list' && typeof value === 'string') {
      const opts = choices.rows.flat().map((x) => (x.type === 'string' ? x.value : plain(x)));
      if (!opts.includes(value)) { this.reportedValues.add(key); this.add('badChoice', k.value, { value, arg: key, choices: opts.join(', '), did: closest(value, opts) ?? undefined }); }
    }
  }
  /**
   * W209: the value of a parameter that chooses a `case` of `variants` or is structural is needed before the run, to build this instance's own
   * version of the submodel (expand.js, elaborateInstances). One that only the `init` script knows cannot be used: the instance is built with
   * the default.
   */
  checkInstanceUse(k, sub, specs, env, instance) {
    const parent = this.env(), dflt = specs.get(k.name).args[0];
    if (!dflt || isDescriptorCall(dflt)) return;
    if (tryEval(k.value, (n) => (Object.hasOwn(env ?? {}, n) ? env[n] : parent(n))) !== undefined) return;
    const structural = specs.get(k.name).kwargs.some((x) => x.name === 'structural' && plain(x.value) === 'true');
    if (structural || sub.items.some((i) => i.type === 'variants' && i.param === k.name)) this.add('instanceChoiceIgnored', k, { name: `${instance}.${k.name}`, type: sub.sourceName ?? sub.name, value: formatExpr(dflt) });
  }
  /** W213: a connection of a port that this instance does not have, with the values it gives (`o = electrical(when=type == 'npc')`). */
  portOff(k, port, call, sub, env, instance, once) {
    const parent = this.env();
    if (instanceHasPort(port, call, sub, (n) => (Object.hasOwn(env ?? {}, n) ? env[n] : parent(n)))) return false;
    once(() => this.add('portOff', k, { name: instance, pin: k.name, when: formatExpr(port.value.kwargs.find((x) => x.name === 'when').value) }));
    return true;
  }
  /** A field of a bus written in this netlist must be one of its arguments (a bus port's fields come from outside and are not checked). */
  checkBusMember(head, member, node, once = (fn) => fn()) {
    const bus = this.components.get(head);
    if (bus?.value.callee !== 'bus' || member === undefined) return;
    const fields = bus.value.kwargs.map((k) => k.name);
    if (!fields.includes(member)) once(() => this.add('unknownSignal', node, { name: `${head}.${member}`, did: closest(member, fields) ?? undefined }));
  }
  /** The file a from_file reads: its name, or a parameter that holds it (its value and its choices are files of the model). */
  checkTable(v) {
    const name = v.type === 'string' ? v.value : plain(v), p = this.params.get(name);
    // the model keeps `file` as a text: a literal that is also the name of a parameter would be read as that parameter when it runs
    if (p && v.type === 'string') { this.add('fileParamName', v, { name }); return; }
    if (!p) { this.checkFile(v); return; }
    this.refs.add(name);
    const list = p.value.kwargs.find((x) => x.name === 'choices')?.value;
    for (const x of [p.value.args[0], ...(list?.type === 'list' ? list.rows.flat() : [])]) if (x?.type === 'string') this.checkFile(x);
  }
  checkFile(v) {
    const f = v.type === 'string' ? v.value : plain(v);
    if (f && !this.files.has(f)) this.add('unknownFile', v, { file: f, did: closest(f, [...this.files]) ?? undefined });
  }
  checkParamValue(type, spec, k, extra) {
    const v = k.value;
    if (spec.kind === 'choice') {
      const word = v.type === 'string' ? v.value : plain(v);
      if (word !== null && spec.choices.includes(word)) return;
      if (v.type === 'name' && (this.params.has(word) || this.constants.has(word))) { this.refs.add(word); return; }
      if (word !== null) { this.add('badChoice', v, { value: word, arg: k.name, choices: spec.choices.filter(Boolean).join(', '), did: closest(word, spec.choices.filter(Boolean)) ?? undefined }); return; }
      this.checkExpr(v);
      return;
    }
    if (spec.kind === 'text' && v.type === 'name') {
      this.refs.add(v.name);
      if (!this.known(v.name, extra)) this.add('undefinedName', v, { name: v.name, did: closest(v.name, [...this.functions, ...this.params.keys()]) ?? undefined });
      return;
    }
    this.checkExpr(v, extra);
  }
  /** Sample period of a block: 'inherit', 'discrete', 'continuous' or null (no period). */
  periodOf(call, cat, env) {
    if (!cat || !Object.hasOwn(cat.params, 'Ts')) return null;
    const arg = call.kwargs.find((k) => k.name === 'Ts');
    const resolve = (node, depth = 0) => {
      if (!node || depth > 8) return 'unknown';
      if (node.type === 'name') {
        if (node.name === 'inherit') return 'inherit';
        if (node.name === 'continuous') return 'continuous';
        const p = this.params.get(node.name) ?? this.constants.get(node.name);
        if (p) return resolve(p.value.args[0], depth + 1);
        return 'unknown';
      }
      const v = tryEval(node, (n) => env[n] ?? this.env()(n));
      return typeof v === 'number' ? (v > 0 ? 'discrete' : v === -1 ? 'inherit' : 'continuous') : 'unknown';
    };
    if (arg) return { kind: resolve(arg.value), node: arg };
    const d = Number(cat.params.Ts.default);
    return { kind: Number.isFinite(d) ? (d > 0 ? 'discrete' : d === -1 ? 'inherit' : 'continuous') : 'unknown', node: call };
  }

  /** E107, E108, E109, E106 (signal without source), E110, E111, W202 for one variant combination. */
  netRules(nets, comps) {
    const D = MESSAGES.en.domain;
    for (const [net, eps] of nets) {
      if (REFERENCE_NETS.includes(net)) continue;
      const known = eps.filter((e) => e.kind !== '?');
      const phys = known.filter((e) => PHYSICAL.has(e.kind)), sig = known.filter((e) => !PHYSICAL.has(e.kind));
      const domains = [...new Set(known.map((e) => domainOf(e.kind)))];
      if (domains.length === 2 && domains.includes('e') && domains.includes('ph')) {
        const a = known.find((e) => e.kind === 'ph'), b = known.find((e) => e.kind === 'e');
        this.add('phasorInstant', a === known[0] ? b.node : a.node, { net, first: at(a), second: at(b) });
        continue;
      }
      if (domains.length > 1) {
        const a = known.find((e) => domainOf(e.kind) === domains[0]), b = known.find((e) => domainOf(e.kind) === domains[1]);
        const words = (MESSAGES[this.lang] ?? MESSAGES['pt-BR']).domain ?? D;
        this.add('mixedDomains', b.node, { net, a: words[domains[0]] ?? domains[0], b: words[domains[1]] ?? domains[1], first: `${a.comp}.${a.pin}`, second: `${b.comp}.${b.pin}` });
        continue;
      }
      if (phys.length > 1) {
        // a catalog pin is one terminal (size 1); a size that cannot be computed here (null) is not compared
        const sized = phys.map((e) => ({ e, size: e.size === undefined ? 1 : e.size })).filter((x) => typeof x.size === 'number');
        const other = sized.find((x) => x.size !== sized[0].size);
        if (other) this.add('sizeMismatch', other.e.node, { net, first: at(sized[0].e), a: sized[0].size, second: at(other.e), b: other.size });
        const grouped = phys.filter((e) => e.conductors), otherSet = grouped.find((e) => e.conductors !== grouped[0].conductors);
        if (otherSet) this.add('conductorsMismatch', otherSet.node, { net, first: at(grouped[0]), a: grouped[0].conductors, second: at(otherSet), b: otherSet.conductors });
        const ph = phys.filter((e) => e.kind === 'ph' && e.representation), diff = ph.find((e) => e.representation !== ph[0]?.representation);
        if (diff) this.add('representationMismatch', diff.node, { net, first: at(ph[0]), a: ph[0].representation, second: at(diff), b: diff.representation });
        const based = ph.filter((e) => e.V_base !== undefined), other2 = based.find((e) => e.V_base !== based[0].V_base);
        if (other2) this.add('baseMismatch', other2.node, { net, first: at(based[0]), a: based[0].V_base, second: at(other2), b: other2.V_base });
      }
      if (sig.length) {
        const outs = sig.filter((e) => e.kind === 'out');
        if (outs.length > 1) this.add('twoSources', outs[1].node, { net, first: `${outs[0].comp}.${outs[0].pin}`, second: `${outs[1].comp}.${outs[1].pin}` });
        if (!outs.length && known.length === eps.length) {
          const sources = [...nets].filter(([, x]) => x.some((e) => e.kind === 'out')).map(([n]) => n);
          const first = sig.find((e) => e.kind === 'in');
          if (first) this.add('noSource', first.node, { net, did: closest(net, sources) ?? undefined });
        }
        const vec = sig.find((e) => e.vector === true), sc = sig.find((e) => e.vector === false);
        if (vec && sc) this.add('vectorScalar', sc.node, { net, from: `${vec.comp}.${vec.pin}`, to: `${sc.comp}.${sc.pin}` });
      }
      if (phys.length === 1 && eps.length === 1 && !phys[0].port && !this.mentioned(net)) {
        const others = [...nets].filter(([n, x]) => n !== net && x.some((e) => PHYSICAL.has(e.kind))).map(([n]) => n);
        this.add('singleTerminal', phys[0].node, { net, pin: `${phys[0].comp}.${phys[0].pin}`, did: closest(net, others) ?? undefined });
      }
    }
    // E110: electrical islands (pins of one component are joined) without gnd, a port or a pin we cannot see
    const parent = new Map(), find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const join = (a, b) => { [a, b].forEach((x) => { if (!parent.has(x)) parent.set(x, x); }); parent.set(find(a), find(b)); };
    for (const c of comps) {
      const e = c.endpoints.filter((x) => x.kind === 'e' || (c.unknownPins && x.kind === '?'));
      e.forEach((x) => join(x.net, e[0].net));
    }
    const grounded = new Set();
    for (const [net, eps] of nets) {
      if (!parent.has(net)) continue;
      if (REFERENCE_NETS.includes(net) || eps.some((e) => e.port || e.kind === '?')) grounded.add(find(net));
    }
    const reported = new Set();
    for (const [net, eps] of nets) {
      if (!parent.has(net) || grounded.has(find(net)) || reported.has(find(net))) continue;
      reported.add(find(net));
      const e = eps.find((x) => x.kind === 'e');
      if (e) this.add('noReference', e.node, { net });
    }
    // E111: inherit with no discrete origin (outside a triggered model)
    if (this.triggered) return;
    const discrete = new Set(comps.filter((c) => c.ts?.kind === 'discrete' || c.ts?.kind === 'unknown').map((c) => c.name));
    const byName = new Map(comps.map((c) => [c.name, c]));
    const sourcesOf = (c) => c.endpoints.filter((e) => e.kind === 'in').flatMap((e) => (nets.get(e.net) ?? []).filter((x) => x.kind === 'out' || x.kind === '?'));
    let changed = true;
    while (changed) {
      changed = false;
      for (const c of comps) {
        if (c.ts?.kind !== 'inherit' || discrete.has(c.name)) continue;
        if (sourcesOf(c).some((x) => x.port || x.kind === '?' || discrete.has(x.comp) || byName.get(x.comp)?.unknownPins)) { discrete.add(c.name); changed = true; }
      }
    }
    for (const c of comps) if (c.ts?.kind === 'inherit' && !discrete.has(c.name) && !c.disabled) this.add('inheritNoSource', c.ts.node, { name: c.name });
  }
  mentioned(net) { return (this.mentions ?? (this.mentions = this.collectMentions())).has(net) || Boolean(this.groupMentions?.has(net)); }
  collectMentions() {
    const out = new Set();
    for (const r of [...(this.signalRefs ?? []), ...this.wireRefs.map((node) => ({ node }))]) walk(r.node, (n) => { if (n.type === 'name') out.add(n.name.split('.')[0]); });
    return out;
  }

  /* ---------- references to nets and components ---------- */
  checkReferences() {
    const nets = [...this.allNets];
    for (const r of this.signalRefs ?? []) {
      const n = r.node;
      if (n.type === 'name') {
        const [head, pin] = n.name.split('.');
        this.refs.add(head);
        if (pin !== undefined) {
          if (this.buses.has(head)) { this.checkBusMember(head, pin, n); continue; }
          const c = this.components.get(head);
          if (!c) { this.add('unknownSignal', n, { name: n.name, did: closest(head, [...this.components.keys()]) ?? undefined }); continue; }
          this.checkPinRef(head, pin, n);
          continue;
        }
        if (this.allNets.has(head) || this.probeNames.has(head) || this.ports.has(head) || this.probeComponentName(head)) continue;
        this.add('unknownSignal', n, { name: head, did: closest(head, [...nets, ...this.probeNames]) ?? undefined });
      } else if (n.type === 'call' && !n.kwargs.length) {
        const lookup = this.env();
        const net = `${n.callee}(${n.args.map((a) => tryEval(a, lookup) ?? '?').join(',')})`;
        if (!this.allNets.has(net)) this.add('unknownSignal', n, { name: net, did: closest(net, nets) ?? undefined });
      } else if (r.kind !== 'probe') this.checkExpr(n);
    }
    this.checkRegions();
    for (const [name, node] of this.groupNodes ?? []) if (this.components.has(name) || this.expandedName(name)) this.add('groupName', node, { name });
    for (const n of this.checkScenarios ?? []) {
      if (!textList(n)) { this.add('checkScenario', n, {}); continue; }
      for (const x of n.type === 'list' ? n.rows.flat() : [n]) if (!this.scenarioNames.has(x.value)) this.add('unknownScenario', x, { value: x.value, did: closest(x.value, [...this.scenarioNames]) ?? undefined });
    }
    for (const r of this.scenarioOffRefs ?? []) if (!this.components.has(r.param) && !this.groups?.has(r.param) && !this.expandedName(r.param)) this.add('scenarioOff', r.node, { name: r.name, param: r.param });
    for (const s of this.layoutRefs) if (!this.components.has(s.name) && !this.ports.has(s.name) && !this.expandedName(s.name)) this.add('unknownComponentRef', s, { name: s.name, did: closest(s.name, [...this.components.keys()]) ?? undefined });
    const joints = new Set(callsOf(this.statementsOf('wires')).filter((s) => s.value.callee !== 'wire').map((s) => s.name));
    for (const a of this.wireRefs) {
      if (a.type === 'member' && a.object?.type === 'call' && typeof a.object.callee === 'string') {   // S(2).p: a pin of one instance of an array
        const head = a.object.callee;
        if (!this.components.has(head)) this.add('unknownComponentRef', a, { name: head, did: closest(head, [...this.components.keys()]) ?? undefined });
        else this.checkPinRef(head, a.name, a);
        continue;
      }
      if (a.type !== 'name') continue;
      const [head, pin] = a.name.split('.');
      if (pin === undefined) {   // a junction of this section or a port of the model
        if (!joints.has(head) && !this.ports.has(head)) this.add('unknownComponentRef', a, { name: head, did: closest(head, [...joints, ...this.ports.keys()]) ?? undefined });
        continue;
      }
      if (joints.has(head)) continue;   // the pin of a net label
      if (!this.components.has(head)) { this.add('unknownComponentRef', a, { name: head, did: closest(head, [...this.components.keys()]) ?? undefined }); continue; }
      this.checkPinRef(head, pin, a);
    }
  }
  expandedName(name) { const m = /^([A-Za-z_]\w*)\(/.exec(name); return m && this.components.has(m[1]); }
  probeComponentName(name) {
    return [...this.components.values()].some((s) => s.value.callee === 'probe' && s.value.kwargs.some((k) => k.name === 'name' && k.value.type === 'string' && k.value.value === name));
  }
  checkPinRef(compName, pin, node) {
    const s = this.components.get(compName), call = s.value, cat = component(call.callee), sub = this.submodels.get(call.callee);
    let ids = null;
    if (cat) {
      const literals = {};
      for (const k of call.kwargs) if (Object.hasOwn(cat.params, k.name)) { const v = this.literal(k.value, {}); if (v !== undefined) literals[k.name] = v; }
      // inputs=[...] and outputs=[...] of programmable blocks give the counts of the numbered pins u1.. and y1..
      for (const [list, count] of [['inputs', 'nin'], ['outputs', 'nout']]) {
        const v = call.kwargs.find((k) => k.name === list)?.value;
        const n = v?.type === 'list' ? v.rows.flat().length : v?.type === 'map' ? v.entries.length : null;
        if (n !== null && Object.hasOwn(cat.params, count) && !(count in literals)) literals[count] = n;
      }
      const p = portsOf(call.callee, literals, this.engine);
      if (p) ids = [...p.map((x) => x.id), ...Object.keys(NETLIST_EXTENSIONS[call.callee]?.pins ?? {})];
    } else if (sub) {
      ids = sub.items.filter((i) => i.type === 'section' && i.name === 'ports').flatMap((i) => callsOf(i.statements).map((p) => p.name));
    }
    if (ids && !ids.includes(pin)) this.add('unknownPinRef', node, { comp: compName, pin, did: closest(pin, ids) ?? undefined });
  }

  /* ---------- variants ---------- */
  checkVariants() {
    for (const v of this.variants) {
      for (const c of v.cases) for (const it of c.items) if (it.type === 'variants') this.add('nestedVariants', it, {});
      this.refs.add(v.param);
      const p = this.params.get(v.param), choices = p?.value.kwargs.find((k) => k.name === 'choices')?.value;
      if (!p || choices?.type !== 'list') { this.add('variantsParam', v, { param: v.param }); continue; }
      const opts = choices.rows.flat().map((x) => (x.type === 'string' ? x.value : plain(x)));
      const cases = v.cases.map((c) => ({ c, value: c.value.type === 'string' ? c.value.value : plain(c.value) }));
      for (const { c, value } of cases) if (!opts.includes(value)) this.add('variantUnknown', c.value, { value, param: v.param, choices: opts.join(', '), did: closest(String(value), opts) ?? undefined });
      for (const o of opts) if (!cases.some((x) => x.value === o)) this.add('variantMissing', v, { value: `'${o}'`, param: v.param });
    }
  }

  /* ---------- requirements ---------- */
  checkRequirements() {
    const lookup = this.env();
    for (const s of callsOf(this.statementsOf('requirements'))) {
      if (s.value.callee !== 'require' || !s.value.args[0]) continue;
      const v = tryEval(s.value.args[0], lookup);
      const msg = s.value.kwargs.find((k) => k.name === 'message')?.value;
      const message = msg?.type === 'string' ? msg.value : formatExpr(s.value.args[0]);
      const ok = v === undefined ? null : Boolean(v);
      this.requirements.push({ model: this.model.name, name: s.name, line: s.line, ok, message });
      if (ok === false) this.add('requirementFailed', s, { message });
    }
  }

  /* ---------- warnings ---------- */
  checkWarnings() {
    const code = this.fences.filter((f) => f.lang === 'c' || f.lang === 'evls');
    const words = new Set([...code.flatMap((f) => f.text.match(/[A-Za-z_]\w*/g) ?? []), ...this.reservedWords]);
    for (const [name, s] of [...this.params, ...this.constants]) {
      if (!this.refs.has(name) && !words.has(name)) this.add('unused', s, { name });
    }
    const declared = [...this.params.keys(), ...this.constants.keys()];
    for (let i = 0; i < declared.length; i++) {
      for (let j = i + 1; j < declared.length; j++) {
        const a = declared[i], b = declared[j];
        if (Math.min(a.length, b.length) < 3 || Math.abs(a.length - b.length) !== 1 || !levenshteinOne(a, b)) continue;
        this.add('similarNames', this.params.get(b) ?? this.constants.get(b), { a, b });
      }
    }
    const TRIVIAL = new Set([0, 1, 2, -1, 0.5]);
    const values = new Map();
    for (const [name, s] of this.params) {
      const d = s.value.args[0];
      const v = d?.type === 'number' ? d.value : d?.type === 'unary' && d.op === '-' && d.value.type === 'number' ? -d.value.value : undefined;
      if (v !== undefined && !Number.isInteger(v) && !TRIVIAL.has(v) && !values.has(v)) values.set(v, name);   // whole numbers repeat by chance (15 A, 60 Hz)
    }
    if (!values.size) return;
    for (const f of code) {
      f.text.split('\n').forEach((line, i) => {
        const body = line.replace(f.lang === 'c' ? /\/\/.*$|\/\*.*?\*\//g : /%.*$/g, '');
        for (const m of body.matchAll(/(?<![\w.])(\d+\.?\d*(?:[eE][-+]?\d+)?)[fF]?(?![\w.])/g)) {
          const param = values.get(Number(m[1]));
          if (param) this.add('literalInCode', { line: f.line + 1 + i, col: (f.col ?? 1) + m.index }, { value: m[1], param });
        }
      });
    }
  }
}
/** Distance of at most one edit: one letter added, dropped, swapped or changed, or only the case differs (W203 uses one letter added or dropped). */
function levenshteinOne(a, b) {
  if (a.toLowerCase() === b.toLowerCase()) return true;
  const s = a, t = b;
  if (Math.abs(s.length - t.length) > 1) return false;
  let i = 0;
  while (i < s.length && i < t.length && s[i] === t[i]) i++;
  if (s.length === t.length) return s.slice(i + 1) === t.slice(i + 1) || (s[i] === t[i + 1] && s[i + 1] === t[i] && s.slice(i + 2) === t.slice(i + 2));
  return s.length > t.length ? s.slice(i + 1) === t.slice(i) : s.slice(i) === t.slice(i + 1);
}
