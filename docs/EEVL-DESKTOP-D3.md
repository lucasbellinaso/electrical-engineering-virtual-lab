# EEVL Desktop — D3: pacotes modulares assinados e instalador offline

**Estado:** etapa D3 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [D2](EEVL-DESKTOP-D2.md).

## O que a D3 entrega

- **Release com pacotes modulares** (`desktop/scripts/build-release.mjs`), todos de um commit:
  - `common`: o portal (Launcher) e o que todo aplicativo do catálogo compartilha, ou seja, os arquivos presentes no inventário de todos os simuladores de `data/offline-manifest.json`, mais as miniaturas do catálogo;
  - um pacote por aplicativo: seu inventário menos o que está em `common`, dependendo de `common`;
  - `runtime-<sistema>-<arquitetura>` (opção `--runtime`): o Electron fixado com o host em `resources/app` e o executável renomeado para `eevl-desktop`.
  Não há lista manual; arquivos idênticos ficam uma vez só, e cada arquivo tem tamanho e SHA-256.
- **Autenticação:** o índice `eevl-release.json` é assinado com Ed25519 (`eevl-release.sig`, criptografia nativa do Node, sem dependência nova). Para cada pacote o índice guarda o hash da lista de arquivos e o SHA-256 dos bytes exatos do seu `eevl-package.json` (`manifestHash`), então id, tipo, entrada, lista de apps e dependências também estão cobertos pela assinatura: um manifesto mudado, mesmo com os mesmos arquivos, é recusado. A pasta inteira também é assinada: `SHA256SUMS` lista o SHA-256 de todos os outros arquivos (scripts de instalação e runtime incluídos) e `SHA256SUMS.sig` é a assinatura Ed25519 dessa lista. Uma release só é aceita se a assinatura conferir com uma chave pública da lista de confiança, que nunca vem da própria release: pasta do sistema mantida pela TI (`/etc/eevl/trust` no Linux, `%ProgramData%\EEVL\trust` no Windows) ou `--trust`. O instalador mostra a impressão digital da chave para a TI comparar com a publicada. Sem assinatura, a release é de desenvolvimento e só entra com `--allow-unsigned`.
- **Instalador completo offline:** a pasta da release com o runtime é o instalador. Pode ser copiada por pendrive ou pela rede interna, e `install.sh` (ou `install.cmd` no Windows) roda `desktop/scripts/eevl-install.mjs` com o Node que vem dentro do runtime, sem internet e sem Node instalado. Ele instala em `<pasta>/runtime` (substituído só depois de conferido) e em `<pasta>/store` (pacotes). `uninstall` e `list` também estão disponíveis.
- **Instalação numa transação só, com o runtime** (`desktop/src/store.mjs`): a cópia de todos os pacotes e do runtime vai para `store/staging`, tudo é conferido (hash de cada arquivo, links para fora, caminhos, manifesto e pacote contra o índice assinado) e o novo conjunto de pacotes ativos é testado antes de mudar qualquer coisa: cada pacote precisa das versões de que depende e um mesmo caminho em dois pacotes precisa ter o mesmo conteúdo. Se atualizar um pacote quebraria outro já instalado (por exemplo, um arquivo compartilhado entre dois simuladores, ou um `common` novo), o outro é atualizado junto quando a release o traz; se não traz, nada muda e o instalador diz por quê. Depois vem a troca, com um diário (`transaction.json`): pacotes para `store/packages/<id>/<manifestHash>`, runtime atual para `runtime.prev` e o novo no lugar, e por fim `store/active.json` numa única renomeação. Uma falha ou queda de energia em qualquer fase é desfeita na próxima execução (`recover`): volta o runtime e o conjunto anteriores, inteiros. `rollback` volta para a versão anterior (pacotes e, se a última instalação trocou o runtime, o runtime), também com diário; numa parada entre quaisquer duas renomeações, a recuperação olha qual runtime está em cada pasta (cada uma guarda o seu manifesto assinado) e termina ou desfaz, sempre com runtime e pacotes da mesma versão. O diário e os ponteiros de versão são gravados em arquivo novo, descarregados no disco (`fsync`) e renomeados, e a pasta também é descarregada onde o sistema permite. Só uma instalação, rollback ou desinstalação por vez em cada pasta de instalação (`install.lock`). Uma trava deixada por um processo que terminou é retomada por um único processo: quem retoma cria antes um segundo arquivo exclusivo (`install.lock.break`) e só remove a trava se ela ainda for a abandonada que leu; um segundo processo que achou a mesma trava encontra a nova e é recusado. Cada processo só remove a própria trava. A desinstalação recusa remover um pacote de que outro depende. Projetos e dados do usuário ficam no perfil, nunca na loja.
- **Runtime instalado:** quando o host vem de `resources/app`, o runtime abre a loja ao lado (`<pasta>/store`), junta os pacotes ativos numa origem só (o mesmo caminho em dois pacotes precisa ter o mesmo hash) e verifica todos os arquivos ao iniciar. Quando a TI instalou a pasta de confiança no sistema, ele também confere a cada início que cada pacote ativo e as suas dependências são os da release assinada guardada em `store/releases` (`verification: signature`); sem ela, só a integridade (`integrity`). Em qualquer caso, uma pasta de pacote instalada com um arquivo a mais é recusada.
- **Atualização por pendrive:** uma release mais nova é instalada pelo instalador do EEVL já instalado (`<pasta>/runtime/... eevl-install.mjs install --from <pendrive>`), que confere a assinatura da pasta inteira antes de usar qualquer arquivo dela. Não há atualizador offline separado, como o plano pede.

### Primeira instalação: como autenticar a pasta antes de rodar `install.sh`

O `install.sh`/`install.cmd` e o runtime que ele usa vêm da própria pasta, então rodar o script sem conferir é confiar na pasta. O instalador confere tudo, mas quem roda primeiro é o script. Na primeira instalação, a TI confere a pasta antes com a chave pública institucional (impressão digital publicada):

```sh
openssl pkeyutl -verify -pubin -inkey lab.pem -rawin -in SHA256SUMS -sigfile SHA256SUMS.sig   # "Signature Verified Successfully"
sha256sum -c --quiet SHA256SUMS                                                                # nenhuma linha = todos conferem
diff <(find . -type f ! -name SHA256SUMS ! -name SHA256SUMS.sig | sed 's|^\./||' | sort) \
     <(cut -c67- SHA256SUMS | sort)                                                            # nenhuma linha = nada a mais
find . -type l                                                                                 # nenhuma linha = nenhum link
```

O `sha256sum -c` confere só os arquivos listados; as duas últimas linhas confirmam que a pasta não tem nada a mais. O instalador faz as três conferências sozinho: a pasta inteira e cada pacote só podem ter o que a lista assinada e o manifesto assinado dizem (nenhum arquivo a mais, nenhum link, nada que não seja arquivo comum), e da pasta da release só os arquivos listados no manifesto são copiados.

No Windows, o mesmo com o OpenSSL (vem com o Git for Windows) e, para os hashes, `Get-FileHash` no PowerShell; na D6 o `.exe` assinado resolve isso (decisão 2). A partir daí, atualizações passam pelo instalador já instalado.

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
| Pasta conferida com OpenSSL antes de rodar | `SHA256SUMS.sig` confere com a chave pública e `sha256sum -c` confere todos os arquivos |
| Instalação sem rede pelo próprio `install.sh` | ~2 s, 293 MiB instalados, com o Node de dentro do runtime; impressão digital da chave exibida |
| Runtime instalado | abre o Launcher da loja em menos de 1 s, conferindo as assinaturas no início (`signature`); FastSim abre pelo Launcher e simula (RL, 401 pontos); nenhum arquivo faltando e nenhuma rede |
| Release mais nova pelo instalador instalado | script alterado na pasta nova recusado antes de ser usado; atualização com runtime numa transação; dados do usuário mantidos |
| Rollback | runtime e pacotes anteriores abrem; dados mantidos |
| Desinstalação | `common` recusado enquanto o FastSim depende dele; FastSim removido volta a aparecer como Online; dados mantidos |
| Arquivo instalado alterado | o runtime não inicia e aponta o arquivo |
| Testes de Node, revisão 2 | arquivo a mais no runtime, na raiz da pasta e link a mais recusados (pela lista da pasta e, sem ela, pelo manifesto do pacote); arquivo a mais num pacote instalado recusado no início; processo morto em cada passo do rollback (antes, entre e depois das três renomeações e antes de gravar o diário), sempre com runtime e pacotes da mesma versão; segundo processo recusado enquanto o primeiro tem a trava, trava velha retomada; dependências conferidas pelo índice assinado |
| Testes de Node (`tests/desktop-store.test.mjs`) | release sem assinatura, chave não confiável, índice alterado depois de assinado e assinatura trocada recusados; script ou arquivo do runtime alterado na pasta (Node e OpenSSL), `SHA256SUMS` alterado; arquivo alterado, ausente ou link para fora; pacote reescrito de forma consistente, entrada trocada e caminho com `..` no manifesto (não conferem com o índice); atualização parcial que quebraria outro app recusada ou feita junto; `common` novo sem os apps instalados recusado; falha em cada fase e queda de energia (processo morto) em cada fase com runtime, desfeitas; rollback e queda no meio do rollback; disco cheio; lista de confiança vinda da própria release recusada |

## Limites e o que fica para depois

- **Instalador do sistema operacional** (`.exe`/`.msi` no Windows, AppImage/`.deb` no Linux) ainda não existe: a pasta com `install.sh`/`install.cmd` faz a instalação (decisão 2), mas não cria atalhos no menu nem entrada de desinstalação do sistema.
- Sem a pasta de confiança do sistema, o runtime confere só a integridade ao iniciar. Com ela, confere a assinatura, mas quem pode escrever na pasta de instalação pode trocar o próprio runtime; por isso no laboratório a instalação deve ficar somente leitura para os alunos. A atualização online autenticada vem na D6.
- A primeira instalação depende de a TI conferir a pasta com OpenSSL (acima) até existir o `.exe` assinado.
- Os testes de interrupção matam o processo em cada fase; a durabilidade numa queda de energia real vem do `fsync` do diário e dos ponteiros e não foi testada com corte físico.
- No Linux com restrição de user namespaces (Ubuntu 24.04 ou mais novo), o sandbox do Chromium precisa do auxiliar `chrome-sandbox` com setuid de root ou de um perfil do AppArmor. A instalação por máquina deve fazer isso com privilégio de administrador. Ainda não faz: fica junto com o instalador do sistema (decisão 2).
- O estado **Instalável** no Launcher depende de um índice de pacotes disponível para o computador (atualização online, D6).
- macOS: fora do escopo (decisão de 1º/01/2027, registrada na D9); no Mac, a PWA.
- Só testado em Linux x64; Windows é a próxima prova que só você pode fazer.

## Decisões

1. **Chave institucional de assinatura (decidido pelo Lucas em 01/01/2027).** Uma chave Ed25519 criada pelo Lucas, com a parte privada fora do repositório ; a proposta é guardá-la num ambiente protegido do GitHub com aprovação manual, usado só para releases, a detalhar na D6. A parte pública é publicada com a impressão digital e entregue à TI para a pasta de confiança. Até a chave existir, as releases de teste usam chaves efêmeras.
2. **Instalador do sistema (decidido pelo Lucas em 01/01/2027).** Por enquanto, a pasta com `install.cmd`/`install.sh`. O `.exe` fica para a D6: a proposta é empacotar a mesma pasta com electron-builder (MIT), gerando NSIS com instalação silenciosa e por máquina no Windows e AppImage/`.deb` no Linux, depois de auditar as dependências.
3. **Pasta padrão (ainda aberta; sigo com esta recomendação).** Recomendo `C:\Program Files\EEVL` (por máquina, pela TI) e `%LOCALAPPDATA%\EEVL` (por usuário); no Linux, `/opt/eevl` e `~/.local/share/eevl`.
