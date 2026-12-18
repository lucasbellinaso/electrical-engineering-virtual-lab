# Compilador/ofuscador separado para controlador caixa-preta (Wasm)

Ferramenta de linha de comando **independente do site do EEVL**: a página do Fast Sim nunca a
importa, e nenhum código roda no navegador. Um fabricante compila o C do controlador localmente
(`node src/cli.mjs`) e só o `.wasm` resultante — sem o C-fonte — é levado ao Fast Sim, para o bloco
controlador caixa-preta (importação ainda não implementada; ver "Próximas etapas").

Avaliação completa, alternativas e decisões em aberto: `plano-bloco-wasm-caixa-preta.md`, no projeto
Claude do autor (fora deste repositório, não versionado aqui).

## Instalação

```sh
cd tools/blackbox-wasm
npm install
```

A instalação é só desta ferramenta: o site continua sem dependências de execução (ver
`ARCHITECTURE.md` e `AGENTS.md` do repositório principal). `node_modules/` é ignorado pelo
`.gitignore` da raiz do repositório.

## Uso

```sh
node src/cli.mjs --out controller.wasm --level strip controller.c
```

`--level`: `none` (compila sem ofuscar) ou `strip` (padrão; ver "O que cada técnica protege"
abaixo). Vários arquivos `.c`/`.h` podem ser passados; todos os `.c` são compilados e vinculados.

## Contrato (igual ao bloco "Simple C Function" do Fast Sim)

O `.c` deve exportar, direta ou indiretamente, as mesmas três funções que
`assets/js/fastsim/simple-c.js` já exige do bloco `simple_c`
(`simpleCExports` nesse arquivo) — e nada além disso é necessário:

```c
float *__eevl_inputs(void);   // endereço de um vetor float[nin], escrito pelo motor antes do passo
float *__eevl_outputs(void);  // endereço de um vetor float[nout], lido pelo motor depois do passo
void   __eevl_step(void);     // um passo discreto; variáveis static guardam o estado entre passos
```

Exemplo mínimo (controlador PI com acumulador):

```c
static float integ = 0.0f;
static float kp = 1.7f, ki = 0.35f;
float *__eevl_inputs(void);
float *__eevl_outputs(void);
void __eevl_step(void){
  float *in = __eevl_inputs(); float *out = __eevl_outputs();
  float ref = in[0], meas = in[1], err = ref - meas;
  integ += ki * err;
  out[0] = kp * err + integ;
}
static float in_[2], out_[1];
float *__eevl_inputs(void){ return in_; }
float *__eevl_outputs(void){ return out_; }
```

Entradas e saídas são escalares `float` (32 bits), na ordem dos pinos do bloco que vai consumir o
módulo. Sem `sinf`/`sqrtf` no sysroot do WCC (limitação herdada do compilador existente, não desta
ferramenta); sem imports no módulo final.

## Como funciona (reaproveitamento, não um compilador novo)

1. **Compilação:** chama o mesmo compilador WCC já vendorizado em `assets/vendor/wcc/1/` e o mesmo
   núcleo `assets/js/c-compiler/compile-core.js` que o Fast Sim usa no navegador — só que a partir
   do Node, não de um Worker. Nenhuma parte do compilador muda; só onde ele roda.
2. **Ofuscação (`--level strip`):** a lista de passes e a validação ficam no módulo compartilhado `assets/js/c-compiler/harden.js` (usado também pela página no navegador); a CLI só fornece o pacote npm. Chama o Binaryen (ver licença abaixo) para remover nomes de
   função/local/produtor, eliminar código morto e reordenar funções e variáveis locais. É o mesmo
   binário já vem compilado como `.wasm`; a ofuscação só reescreve esse `.wasm`, nunca lê o C.

## Auditoria de licenças

| Componente | Licença | Observação |
|---|---|---|
| WCC/XCC (`assets/vendor/wcc/1/`) | MIT | Já vendorizado e auditado no repositório principal; ver `assets/vendor/wcc/README.md`. Reaproveitado sem alteração. |
| `browser-wasi-shim` (`assets/vendor/browser-wasi-shim/`) | MIT/Apache-2.0 (dupla) | Já vendorizado; usado pelo `compile-core.js` que esta ferramenta importa, sem alteração. |
| **Binaryen** (pacote npm `binaryen`, projeto `WebAssembly/binaryen`) | **Apache License 2.0** | Única dependência nova desta ferramenta. **Não é MIT** (correção a um pressuposto inicial da conversa que levou a esta etapa) — é permissiva, compatível com uso comercial e com a combinação com código MIT, mas é preciso preservar o aviso de copyright e a licença Apache-2.0 ao redistribuir o pacote (não aplicável aqui: `node_modules` não é commitado, e o `.wasm` de saída desta ferramenta não contém nem redistribui o binário do Binaryen, só o resultado de rodá-lo sobre o controlador). Pacote npm (`binaryen`) sem dependências de execução próprias (ver `package.json` do pacote). |

**Alternativa cogitada e descartada nesta etapa:** `wasm-mutate` (Bytecode Alliance), também
permissivo (`Apache-2.0 WITH LLVM-exception`), mas é uma crate Rust sem binário/pacote npm maduro
pronto para uso direto deste CLI em Node; fica para uma etapa futura, se o nível `strip` se mostrar
insuficiente.

## O que cada técnica protege (franqueza)

- **`strip` (esta etapa):** impede ver nomes de função/variável e a ordem original do C. Dificulta
  uma leitura casual do `.wasm` desmontado (`wasm2wat`, DevTools). **Não impede desmontagem**: o
  fluxo de controle, as constantes (ganhos, coeficientes) e a estrutura aritmética continuam
  visíveis a quem desmontar o módulo. Não é mais forte do que simplesmente não entregar o C.
- **Fora de escopo nesta etapa, considerado depois:** achatamento de fluxo de controle (control-flow
  flattening), predicados opacos e cifra de constantes — essas sim dificultam a leitura de verdade,
  mas exigem lógica própria (não existe ferramenta MIT/Apache pronta para isso) e têm custo de
  desempenho no laço do controlador. Ver avaliação completa linkada no topo para a comparação com
  proteção de uma DLL nativa ofuscada: nenhum nível de ofuscação em Wasm chega lá, porque o formato é
  sandboxed e autodescritivo por desenho.

## Testes

```sh
npm test
```

`test/pipeline.test.mjs`: compila um controlador com estado (PI com acumulador), ofusca com
`strip`, e compara as duas versões passo a passo contra 500 entradas aleatórias (PRNG determinístico
embutido, sem dependência externa) — exige saída bit-idêntica. Também verifica que o módulo
ofuscado preserva o contrato de exports/memória, que `--level none` não altera os bytes, e que um
erro de compilação chega com o diagnóstico do WCC.

## Próximas etapas (fora desta entrega)

- Bloco/modo no Fast Sim que importe um `.wasm` externo (sem `cSource`) usando este contrato —
  hoje o bloco `simple_c` exige o C-fonte e recompila no navegador.
- Limite de tempo/memória por passo ao executar módulo de terceiros (watchdog do Worker).
- Achatamento de fluxo de controle e cifra de constantes, se o nível `strip` não bastar.
- Empacotamento com hash/assinatura (`.eevlblock`), se adotado.
