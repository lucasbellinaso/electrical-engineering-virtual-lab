# EEVL Desktop — D3: pacotes modulares assinados e instalador offline

**Estado:** etapa D3 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [D2](EEVL-DESKTOP-D2.md).

## O que a D3 entrega

- **Release com pacotes modulares** (`desktop/scripts/build-release.mjs`), todos de um commit:
  - `common`: o portal (Launcher) e o que todo aplicativo do catálogo compartilha, ou seja, os arquivos presentes no inventário de todos os simuladores de `data/offline-manifest.json`, mais as miniaturas do catálogo;
  - um pacote por aplicativo: seu inventário menos o que está em `common`, dependendo de `common`;
  - `runtime-<sistema>-<arquitetura>` (opção `--runtime`): o Electron fixado com o host em `resources/app` e o executável renomeado para `eevl-desktop`.
  Não há lista manual; arquivos idênticos ficam uma vez só, e cada arquivo tem tamanho e SHA-256.
- **Autenticação:** o índice `eevl-release.json` é assinado com Ed25519 (`eevl-release.sig`, criptografia nativa do Node, sem dependência nova). Uma release só é aceita se a assinatura conferir com uma chave pública da lista de confiança, que nunca vem da própria release: pasta do sistema mantida pela TI (`/etc/eevl/trust` no Linux, `%ProgramData%\EEVL\trust` no Windows) ou `--trust`. O instalador mostra a impressão digital da chave para a TI comparar com a publicada. Sem assinatura, a release é de desenvolvimento e só entra com `--allow-unsigned`.
- **Instalador completo offline:** a pasta da release com o runtime é o instalador. Pode ser copiada por pendrive ou pela rede interna, e `install.sh` (ou `install.cmd` no Windows) roda `desktop/scripts/eevl-install.mjs` com o Node que vem dentro do runtime, sem internet e sem Node instalado. Ele instala em `<pasta>/runtime` (substituído só depois de conferido) e em `<pasta>/store` (pacotes). `uninstall` e `list` também estão disponíveis.
- **Loja instalada** (`desktop/src/store.mjs`): a cópia vai para `store/staging`, tudo é conferido (hash de cada arquivo, links para fora, caminhos, e o hash do pacote contra o índice assinado), o pacote é movido para `store/packages/<id>/<hash>` e só então `store/active.json` é trocado numa única renomeação. Uma falha em qualquer ponto (disco cheio, queda de energia, arquivo adulterado) deixa a instalação anterior como estava. A desinstalação recusa remover um pacote de que outro depende. Projetos e dados do usuário ficam no perfil, nunca na loja.
- **Runtime instalado:** quando o host vem de `resources/app`, o runtime abre a loja ao lado (`<pasta>/store`), junta os pacotes ativos numa origem só (o mesmo caminho em dois pacotes precisa ter o mesmo hash) e verifica todos os arquivos ao iniciar.
- Instalar de novo uma release completa mais nova pelo mesmo instalador atualiza sem rede, preservando os dados. Não há atualizador offline separado, como o plano pede.

## Como testar

```sh
openssl genpkey -algorithm ed25519 -out lab-private.pem          # chave de teste (a institucional: decisão 1)
mkdir trust && openssl pkey -in lab-private.pem -pubout -out trust/lab.pem
node desktop/scripts/build-release.mjs fast-sim --runtime --key lab-private.pem --key-id lab
artifacts/desktop/release/install.sh --to /tmp/eevl --trust trust
/tmp/eevl/runtime/eevl-desktop                                   # Launcher da instalação
xvfb-run -a node desktop/scripts/check-d3.mjs                    # checador completo (gera uma chave efêmera)
```

## O que foi testado (01/01/2027)

Linux x64 na nuvem, Xvfb, rede da máquina removida com `unshare -n`, usuário comum (sandbox do Chromium ativo):

| Verificação | Resultado |
|---|---|
| Release assinada com runtime | `common` 0,6 MiB (61 arquivos), `fast-sim` 19,6 MiB (1227), `runtime-linux-x64` 272,6 MiB (78); 293 MiB no total |
| Instalação sem rede pelo próprio `install.sh` | ~1,4 s, 293 MiB instalados, com o Node de dentro do runtime; impressão digital da chave exibida |
| Runtime instalado | abre o Launcher da loja (release assinada reconhecida) em ~1 s; FastSim abre pelo Launcher e simula (RL, 401 pontos); nenhum arquivo faltando e nenhuma rede |
| Reinstalação | os dados do usuário (armazenamento do FastSim) continuam lá |
| Desinstalação | `common` recusado enquanto o FastSim depende dele; FastSim removido volta a aparecer como Online; dados mantidos |
| Arquivo instalado alterado | o runtime não inicia e aponta o arquivo |
| Testes de Node (`tests/desktop-store.test.mjs`) | release sem assinatura, chave não confiável, índice alterado depois de assinado e assinatura trocada recusados; arquivo alterado, ausente ou link para fora; pacote reescrito de forma consistente (não confere com o índice); caminho com `..`; falha no meio da cópia (disco cheio) sem estragar a instalação anterior; lista de confiança vinda da própria release recusada |

## Limites e o que fica para depois

- **Instalador do sistema operacional** (`.exe`/`.msi` no Windows, AppImage/`.deb` no Linux) ainda não existe: a pasta com `install.sh`/`install.cmd` faz a instalação (decisão 2), mas não cria atalhos no menu nem entrada de desinstalação do sistema.
- O runtime confere os hashes ao iniciar, mas não verifica de novo a assinatura da release. Quem pode escrever na pasta de instalação pode trocá-la, por isso no laboratório a instalação deve ficar somente leitura para os alunos. A verificação da assinatura na atualização online vem na D6.
- No Linux com restrição de user namespaces (Ubuntu 24.04 ou mais novo), o sandbox do Chromium precisa do auxiliar `chrome-sandbox` com setuid de root ou de um perfil do AppArmor. A instalação por máquina deve fazer isso com privilégio de administrador. Ainda não faz: fica junto com o instalador do sistema (decisão 2).
- O estado **Instalável** no Launcher depende de um índice de pacotes disponível para o computador (atualização online, D6).
- macOS (estrutura `.app`, links no runtime) fica para a D9.
- Só testado em Linux x64; Windows é a próxima prova que só você pode fazer.

## Decisões

1. **Chave institucional de assinatura (decidido pelo Lucas em 01/01/2027).** Uma chave Ed25519 criada pelo Lucas, com a parte privada fora do repositório ; a proposta é guardá-la num ambiente protegido do GitHub com aprovação manual, usado só para releases, a detalhar na D6. A parte pública é publicada com a impressão digital e entregue à TI para a pasta de confiança. Até a chave existir, as releases de teste usam chaves efêmeras.
2. **Instalador do sistema (decidido pelo Lucas em 01/01/2027).** Por enquanto, a pasta com `install.cmd`/`install.sh`. O `.exe` fica para a D6: a proposta é empacotar a mesma pasta com electron-builder (MIT), gerando NSIS com instalação silenciosa e por máquina no Windows e AppImage/`.deb` no Linux, depois de auditar as dependências.
3. **Pasta padrão (ainda aberta; sigo com esta recomendação).** Recomendo `C:\Program Files\EEVL` (por máquina, pela TI) e `%LOCALAPPDATA%\EEVL` (por usuário); no Linux, `/opt/eevl` e `~/.local/share/eevl`.
