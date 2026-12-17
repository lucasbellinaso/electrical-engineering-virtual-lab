# Referência local de Q1 e Q2

Com Roff de 1 GΩ nos seis IGBTs, o observador captura correntes de filtro e motor, fluxos de rotor e velocidade. A referência independente integra as equações elétricas e mecânicas com carga de 15 N·m, velocidade contínua, resistências paralelas de 1 MΩ nos indutores e três regiões de condução com ambas as portas desligadas. Os seis comandos vêm da própria execução de cada configuração do FastSim. O argumento `extrapolate` preserva o motor integrado.

O reinício para Q1 ocorre em 0,601641 s e o de Q2 em 0,601759 s. O OpenModelica integra 2 ms, com detecção de eventos nas desigualdades de condução. O estudo seleciona o primeiro microssegundo. As linhas repetidas do CSV no limiar fornecem os dois lados do evento. O verificador exige portas A desligadas e corrente de fase a menos de 0,1 nA do limiar de ±602 nA. Esse filtro identifica as linhas para análise, sem atuar sobre a busca de nenhum simulador.

As estatísticas auxiliares de grade usam somente os pontos disponíveis em 0 e 1 µs, com velocidade mecânica comparada na atualização inicial. A contagem de bordas gravadas e de pontos ausentes cobre a janela gerada de 2 ms. O OpenModelica pode omitir amostras regulares próximas a eventos. A comparação de instantes usa diretamente as linhas de evento. Não há validação externa da malha fechada completa neste ensaio.

## Reprodução

No diretório de trabalho preparado conforme o [estudo](README.md), com OpenModelica v1.28.0-dev.beta.1.29+g92298d6.cmake, Python 3, Node, GCC, G++ e Make, execute em Bash. A variável OMC pode apontar para o executável. Os arquivos intermediários são gerados em diretórios temporários separados.

```bash
set -e
d=scripts/validation/fastsim-diode-merged
logs=$(mktemp -d)
for mode in fast precise; do
  for win in 0.601641 0.601759; do
    for config in "1 256 1e-10" "1 256 1e-12" "1 1024 1e-12" "0.5 256 1e-12"; do
      read -r step div tol <<< "$config"
      DIODE_MODE=$mode DIVISIONS=$div python3 "$d/reference-compare.py" "$step" "$tol" 10 extrapolate "$win" > "$logs/$mode-$win-$step-$div-$tol.out"
    done
  done
done
python3 "$d/reference-summarize.py" "$logs"/*.out > "$d/reference-results.json"
node "$d/verify.mjs"
```
