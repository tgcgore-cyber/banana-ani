# Servidor de atualizações e publicação — Banana Ani

Ferramentas em **Node.js puro** (Node ≥ 20/22, sem dependências externas) para publicar o manifesto `latest.json` e o instalador do Banana Ani. O caminho público recomendado é **GitHub Pages + GitHub Releases** no repositório `tgcgore-cyber/banana-ani-updates`; o servidor HTTP local (`update-server.mjs`) é opcional, para loopback ou hospedagem própria atrás de um proxy HTTPS.

URLs públicas da versão 1.5.3:

| Item | URL |
| --- | --- |
| Manifesto (o app consulta) | `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json` |
| Página de status e download | `https://tgcgore-cyber.github.io/banana-ani-updates/` |
| Release `v1.5.3` | `https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.3` |
| Instalador | `https://github.com/tgcgore-cyber/banana-ani-updates/releases/download/v1.5.3/BananaAni-Setup-1.5.3.exe` |
| Checksums | `https://github.com/tgcgore-cyber/banana-ani-updates/releases/download/v1.5.3/SHA256SUMS.txt` |

O instalador 1.5.3 tem `109.818.505` bytes e SHA-256 `BE187466C615ECD20E1074FBB1FC98304844AE83B39D9F6491824A9AF76AC92C` (publicado no `latest.json`, na página e no `SHA256SUMS.txt`). As releases `v1.5.2`, `v1.5.1`, `v1.5.0` e `v1.4.5` e seus assets continuam preservados.

> O instalador 1.5.3 **não é assinado digitalmente**: a candidatura à SignPath Foundation foi analisada e não aprovada, e o projeto segue sem certificado de assinatura. A página pública e o manifesto exibem o SHA-256 e o aviso de SmartScreen. Veja [`../docs/SIGNPATH.md`](../docs/SIGNPATH.md).

## Arquivos

| Arquivo | Função |
| --- | --- |
| `update-server.mjs` | Servidor HTTP opcional: CLI (`--host`, `--port`, `--data-dir`, `--public-base-url`, `--log-file`), rotas e encerramento gracioso com `server.pid` |
| `lib.mjs` | Funções compartilhadas: normalização de versão, nome seguro `BananaAni-Setup-<versão>.exe`, validação de URL pública/base e registro interno, leitura do manifesto, publicação atômica e manifesto público |
| `publish.mjs` | Publica um instalador no servidor local (copia para `data/releases/`, calcula SHA-256/tamanho e grava `data/latest.json` atomicamente) |
| `publish-github.mjs` | Publica no GitHub: anexa instalador, `latest.json` e `SHA256SUMS.txt` à release `v<versão>`, grava `latest.json`/`index.html`/`README.md` no branch `gh-pages`, confere o asset e aguarda o Pages servir o manifesto novo |
| `install-server.ps1` | Registra o início automático no logon (`HKCU\...\Run\BananaAniUpdateServer`), inicia o servidor oculto via `wscript` e aguarda `/health` responder |
| `uninstall-server.ps1` | Remove o registro de logon e encerra o processo registrado em `server.pid`; preserva os dados por padrão (`-PurgeData` apaga) |
| `start-hidden.vbs` | Lançador sem janela de console usado pelo logon (`wscript.exe //B //NoLogo ...`) |
| `data/` | Dados gerados em runtime (ignorados pelo Git): `latest.json` (registro interno), `releases/BananaAni-Setup-<versão>.exe`, `server.pid`, `server.log` (e `server.log.1` após rotação) |

O `server/data/` é ignorado pelo `.gitignore`; nunca versione instaladores nem logs.

## Endpoints do servidor local

| Método e rota | Resposta |
| --- | --- |
| `GET /` (ou `/index.html`) | Página HTML de status (tema escuro): versão publicada, arquivo, tamanho, SHA-256, data, notas e link de download; `503` se o `latest.json` estiver corrompido; `200` sem publicação |
| `GET /health` (ou `/healthz`) | JSON `{ ok, service: "banana-ani-update-server", published, version?, size?, sha256?, publishedAt?, manifestError?, baseUrl, now }` |
| `GET /latest.json` | Manifesto público `{ version, url, sha256, size, notes?, publishedAt }`; `url` absoluta = `<base pública>/downloads/<arquivo>`; `503` se nada foi publicado; `500` se o registro estiver inválido |
| `GET`/`HEAD /downloads/<arquivo>` | Instalador publicado (`application/octet-stream`); suporta `Range` (`206`/`416`), `ETag`/`If-None-Match` (`304`), `Last-Modified`, `Accept-Ranges: bytes` e `HEAD` |
| Outros métodos | `405` com `Allow: GET, HEAD` |
| Outras rotas | `404` em JSON |

O registro interno (`data/latest.json`, gravado por `publish.mjs`) tem `version`, `file`, `sha256`, `size`, `notes` e `publishedAt` — **sem URL**. O endpoint `/latest.json` monta o manifesto público com `url` a partir da base efetiva (`--public-base-url` ou `http://<host>:<porta>`). O app valida tudo o que recebe.

## Publicar no GitHub (recomendado)

Pré-requisito: GitHub CLI (`gh`) instalado e autenticado (`gh auth login`) com permissão de escrita no repositório público de atualizações. O token fica no keyring do `gh`; nenhum token é gravado no projeto. O destino padrão é `tgcgore-cyber/banana-ani-updates` e pode ser trocado por `--repo owner/repo` ou pela variável `BANANAANI_GITHUB_REPO`.

O instalador deve estar em `release/BananaAni-Setup-<versão>.exe` (ou outro caminho com esse nome de arquivo):

```powershell
npm run update-publish-github -- "release\BananaAni-Setup-1.5.3.exe" --version 1.5.3 --notes "Novidades da versão..."
# ou, lendo notas de um arquivo UTF-8:
npm run update-publish-github -- "release\BananaAni-Setup-<versão>.exe" --version <versão> --notes-file notas.txt
```

Opções:

| Opção | Descrição |
| --- | --- |
| `--version <versão>` | Versão do instalador (padrão: `version` do `package.json`) |
| `--notes <texto>` | Notas da versão exibidas no app (até 2000 caracteres; `\n` separa parágrafos) |
| `--notes-file <arquivo>` | Lê as notas de um arquivo UTF-8 (exclusivo com `--notes`) |
| `--repo <owner/repo>` | Repositório público de atualizações (padrão: `tgcgore-cyber/banana-ani-updates`, ou `BANANAANI_GITHUB_REPO`) |
| `--branch <branch>` | Branch do GitHub Pages (padrão: `gh-pages`) |
| `--json` | Imprime o resultado em JSON |
| `--help` | Mostra a ajuda |

O que o script faz:

1. valida a versão (formato `1.2.3`, com `v` opcional) e exige que o arquivo se chame `BananaAni-Setup-<versão>.exe`, exista, seja um arquivo não vazio e tenha até 512 MiB;
2. calcula **SHA-256** e tamanho em streaming, sem alterar o instalador de origem;
3. confere o login do `gh` e o GitHub Pages; se o Pages ainda não estiver ativo, ativa a fonte na branch `gh-pages` (`/`);
4. cria a release `v<versão>` com `BananaAni-Setup-<versão>.exe`, `latest.json` e `SHA256SUMS.txt` e a marca como `--latest` (ou, se a release já existir, reenvia os assets com `--clobber` e edita a release);
5. verifica a URL pública do asset com `HEAD` seguindo redirecionamentos HTTPS e confere `Content-Length` (se o `HEAD` falhar, tenta `GET` com `Range: bytes=0-0`);
6. grava `latest.json`, `index.html` e `README.md` no branch `gh-pages` pela Contents API — a página gerada exibe versão, tamanho, SHA-256, link para `SHA256SUMS.txt`, notas, links, o passo a passo do SmartScreen e o aviso de que o instalador não é assinado;
7. aguarda o GitHub Pages servir o manifesto novo com `version`, `url`, `sha256`, `size`, `notes` e `publishedAt` iguais aos recém-gravados (polling de 4 s, limite de 180 s) e só então retorna sucesso. O Pages usa `cache-control: max-age=600`; por isso o script só conclui quando o conteúdo novo já está público.

Reexecutar a mesma versão é idempotente: os assets são reenviados com `--clobber`, a release é editada e o Pages é regravado. Se algo falhar depois da release, basta rodar novamente; em `HTTP 409`/`422` no Pages (outra publicação simultânea), rode de novo.

O instalador (~104,7 MiB) fica no GitHub Releases (limite de 2 GiB por asset) porque excede o limite de 100 MiB por arquivo do git/GitHub Pages. O manifesto `latest.json`, a página `index.html` e o `README.md` ficam no branch `gh-pages`, servido pelo GitHub Pages.

### Próximas versões

1. Incremente a versão em `package.json`/`package-lock.json`, `build/installer.iss` e constantes do app.
2. Gere o pacote e o instalador com o nome/versão novos (veja [`../docs/BUILD.md`](../docs/BUILD.md)); nunca sobrescreva artefatos legados.
3. Opcionalmente embuta a URL do Pages no build para novas instalações já saírem configuradas:

   ```powershell
   $env:BANANAANI_UPDATE_URL = 'https://tgcgore-cyber.github.io/banana-ani-updates/latest.json'
   npm run build
   ```

4. Publique com `npm run update-publish-github -- "release\BananaAni-Setup-<versão>.exe" --version <versão> --notes "..."`.
5. Confira `latest.json`, a página, a release e o asset públicos (HTTPS, tamanho e SHA-256).

Uma cópia instalada pelo Inno Setup no Windows, com `bananaani-install.json` (`appId: com.bananaani.pc`) e a atualização automática ligada, baixa o instalador da release, confere tamanho/SHA-256 e instala em silêncio na próxima checagem.

## Servidor local (opcional / rollback)

O uso normal não depende do servidor local. Para publicar por conta própria em loopback ou atrás de um proxy HTTPS:

### Publicar no servidor local

```powershell
node server/publish.mjs "release\BananaAni-Setup-1.5.3.exe" --version 1.5.3 --notes "Novidades da versão..."
# ou: npm run update-publish -- "release\BananaAni-Setup-1.5.3.exe" --version 1.5.3 --notes "..."
```

Opções:

| Opção | Descrição |
| --- | --- |
| `--version <versão>` | Versão do instalador (padrão: `version` do `package.json`) |
| `--notes <texto>` | Notas da versão (até 2000 caracteres; `\n` separa parágrafos) |
| `--notes-file <arquivo>` | Lê as notas de um arquivo UTF-8 (exclusivo com `--notes`) |
| `--data-dir <pasta>` | Pasta de dados do servidor (padrão: `server/data`, ou `BANANAANI_UPDATE_DATA_DIR`) |
| `--json` | Imprime o resultado em JSON |
| `--help` | Mostra a ajuda |

O que a publicação faz:

1. valida a versão e o instalador (arquivo existente, não vazio, até 512 MiB);
2. copia o instalador para `data/releases/BananaAni-Setup-<versão>.exe` via arquivo temporário + `rename` atômico, calculando **SHA-256** e tamanho durante a cópia (o instalador de origem nunca é alterado);
3. grava `data/latest.json` atomicamente (temporário + `rename`) apontando para o novo arquivo; avisa se a versão publicada for anterior à anterior;
4. o servidor em execução passa a servir a nova versão imediatamente, sem reiniciar.

O nome do arquivo publicado é sempre `BananaAni-Setup-<versão>.exe`; `sha256`/`size` do manifesto correspondem ao instalador copiado. O publicador só lê o arquivo de origem, nunca sobrescreve artefatos de `release/`.

### Instalar, iniciar e remover o servidor local

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File server\install-server.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File server\uninstall-server.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File server\uninstall-server.ps1 -PurgeData   # apaga latest.json, releases/ e logs
```

`install-server.ps1`:

- encerra uma instância anterior somente se o PID em `data/server.pid` ainda for um `node.exe` executando `update-server.mjs`;
- registra em `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` o valor `BananaAniUpdateServer` com `wscript.exe //B //NoLogo "<server\start-hidden.vbs>" "<node.exe>" "<server\update-server.mjs>" --host ... --port ... --data-dir "..."` (e `--public-base-url`, se informado);
- inicia o servidor oculto e aguarda `/health` responder `ok=true` com `service === "banana-ani-update-server"` (até ~7,5 s); se não responder, mostra as últimas linhas de `server.log` e falha.

Parâmetros de `install-server.ps1`: `-BindHost 127.0.0.1` (padrão), `-Port 47820` (padrão; `0` escolhe uma porta livre), `-DataDir <pasta>` (padrão `server\data`), `-PublicBaseUrl https://...`, `-NodePath <node.exe>`, `-NoAutostart` (não registra no logon) e `-NoStart` (apenas configura).

`uninstall-server.ps1` remove o registro de logon e encerra o processo registrado em `server.pid`; por padrão preserva os dados publicados (`-PurgeData` remove apenas `latest.json`, `releases`, `server.log` e `server.log.1`, nunca o código).

### Uso manual (sem logon)

```powershell
node server/update-server.mjs [--host 127.0.0.1] [--port 47820] [--data-dir server/data] [--public-base-url https://...] [--log-file caminho|off]
# ou: npm run update-server
```

| Opção | Variável de ambiente equivalente | Padrão |
| --- | --- | --- |
| `--host <endereço>` | `BANANAANI_UPDATE_SERVER_HOST` | `127.0.0.1` |
| `--port <porta>` | `BANANAANI_UPDATE_SERVER_PORT` | `47820` (`0` escolhe porta livre) |
| `--data-dir <pasta>` | `BANANAANI_UPDATE_DATA_DIR` | `server/data` |
| `--public-base-url <url>` | `BANANAANI_PUBLIC_BASE_URL` | vazio (usa `http://<host>:<porta>`) |
| `--log-file <arquivo\|off>` | `BANANAANI_UPDATE_LOG` (`off` desativa) | `<data-dir>/server.log` |

O log registra início, cada requisição (método, rota, status, duração e `User-Agent`) e erros; ao passar de 2 MiB é rotacionado para `server.log.1`. O servidor grava `server.pid` ao iniciar e o remove (se ainda for o próprio PID) ao encerrar por `SIGINT`/`SIGTERM`.

## Segurança e validação

- **Loopback por padrão:** escuta apenas em `127.0.0.1`; não há listagem de diretório nem escrita via HTTP.
- **Escuta fora de loopback:** `--host 0.0.0.0`/`::` (ou host não loopback) só inicia com `--public-base-url https://...` (ou `BANANAANI_PUBLIC_BASE_URL`); sem isso, o servidor recusa iniciar.
- **URL pública:** exige HTTPS fora de loopback (HTTP só em `localhost`/`127.0.0.1`/`[::1]`), não aceita usuário/senha, query string nem fragmento, e é normalizada sem barra final.
- **Downloads:** apenas nomes no formato `BananaAni-Setup-<versão>.exe` (`isSafeInstallerName`, sem `..` nem separadores), decodificação inválida → `400`, caminho fora de `releases/` ou arquivo ausente → `404`. Suporta um único intervalo `Range`; intervalos inválidos/múltiplos → `416` ou arquivo inteiro.
- **Manifesto:** o registro interno é sempre revalidado (`version`, `file` igual a `BananaAni-Setup-<version>.exe`, `sha256` de 64 hex, `size` inteiro entre 1 e 512 MiB, `notes` ≤ 2000); JSON inválido ou registro adulterado gera `500` em `/latest.json`, `503` na página `/` e `manifestError` em `/health` (nunca é servido como válido).
- **Página HTML:** todo texto vindo do registro (versão, arquivo, notas, sha256, erros) é escapado; CSP restritiva (`default-src 'none'; style-src 'unsafe-inline'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- **JSON/erros:** respostas JSON usam `Cache-Control: no-store`; o instalador usa `Cache-Control: public, max-age=300` com `ETag`; nenhuma credencial é armazenada ou registrada.
- **Publicação GitHub:** usa o `gh` autenticado; o token permanece no keyring e não é impresso nem enviado ao repositório.

## Hospedagem própria

Para que outras máquinas consultem um servidor próprio pela internet, é preciso um domínio e HTTPS (proxy reverso como nginx/Caddy/IIS ou hospedagem estática equivalente). O servidor em loopback sozinho não fica acessível externamente.

Esquema recomendado, mantendo o Node em loopback atrás de um proxy HTTPS:

1. configure o proxy HTTPS para encaminhar `/`, `/health`, `/latest.json` e `/downloads/*` para `http://127.0.0.1:47820`;
2. inicie o servidor com `powershell -NoProfile -ExecutionPolicy Bypass -File server\install-server.ps1 -PublicBaseUrl "https://atualizacoes.exemplo.com"` (ou `update-server.mjs --public-base-url ...`) para que o `url` do manifesto público saia como `https://atualizacoes.exemplo.com/downloads/BananaAni-Setup-<versão>.exe`;
3. publique o instalador com `server/publish.mjs`;
4. no app, configure **Configurações → Atualizações do aplicativo → Servidor de atualizações** com `https://atualizacoes.exemplo.com/latest.json` (ou defina `BANANAANI_UPDATE_URL` em runtime ou no build).

Sem proxy, `--host 0.0.0.0 --public-base-url https://...` também inicia, mas a terminação TLS precisa existir na frente do servidor: o app só aceita instalador por HTTPS (ou HTTP em loopback). Em hospedagem estática, publique primeiro o instalador e só depois substitua `latest.json`; o `sha256`/`size` do manifesto precisam corresponder ao arquivo servido.

## Integração com o aplicativo

O endereço do manifesto é resolvido por `resolveUpdateServer` (`src/shared/version.ts`) na prioridade:

1. `BANANAANI_UPDATE_URL` no ambiente de execução (`source: "env"`);
2. `settings.updateServerUrl`, salvo em **Configurações → Atualizações do aplicativo → Servidor de atualizações** (`source: "settings"`);
3. URL embutida no build (`__BANANAANI_BUILD_UPDATE_URL__`, usada somente com `app.isPackaged`; o build 1.5.3 embute `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`; `source: "build"`).

Sem nenhuma delas, o status é `not-configured` (`source: "none"`).

- O campo em Configurações valida a URL (HTTPS ou HTTP só em loopback, sem credenciais, até 2048 caracteres) antes de salvar no SQLite; “Salvar servidor” persiste e dispara uma nova checagem; “Limpar” restaura o padrão; a tela mostra o servidor ativo e a origem.
- A seção **“Aplicativo”** em `#/atualizacoes` mostra o servidor ativo/origem, notas da versão em bloco próprio, tamanho/SHA-256 quando o manifesto os informa, data da checagem e o botão **“Configurar servidor”**.
- O diagnóstico do Perfil inclui “Atualização automática: ativada/desativada” e “Servidor de atualizações: <url> (<origem>)”, sem token.
- A autoatualização real exige cópia instalada pelo Inno Setup no Windows (`bananaani-install.json` com `appId` `com.bananaani.pc`), `url` HTTPS (ou loopback em teste) e `sha256`/tamanho válidos no manifesto, atualização automática ligada e `BANANAANI_DISABLE_AUTO_UPDATE` diferente de `1`. Em cópias portáteis/desenvolvimento ou manifestos sem URL/hash, o app apenas avisa e abre o download.
- O download vai para `%TEMP%\BananaAni-Update` (`.part`), confere tamanho e SHA-256 em tempo constante, executa o instalador com `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /RELAUNCH=1 /LOG=...`, fecha o app e relança na versão nova. Falhas descartam o `.part`; cada versão tem cooldown de 2 h (`attempt.json`).

## Testes

```powershell
npm run test:unit                              # toda a suíte (92 testes, incluindo os 5 de capítulos de mangás v3, os 6 de episódios/stream v3, os 13 de auth v3 e os do servidor)
# equivalente ao arquivo do servidor:
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./tests/unit/ts-loader.mjs --test tests/unit/update-server.test.mjs   # 7 testes
```

`tests/unit/update-server.test.mjs` cobre validação de versão/registro/base pública, `publishRelease` (cópia atômica, SHA-256/tamanho, rejeição de entradas inválidas sem corromper a publicação), opções do servidor (host público só com base HTTPS, porta/log), `createUpdateServer` recusando host público sem URL pública, e o servidor HTTP real em porta aleatória: `/health` com `service: "banana-ani-update-server"`, `/latest.json`, `/` com escape de HTML, download completo, `HEAD`, `Range`/`416`, `ETag`/`304`, `405`, bloqueio de travessia de caminho, uso de `BANANAANI_PUBLIC_BASE_URL` e página `503`/manifesto `500` com `latest.json` corrompido. O E2E (`npm run test:e2e`, 1347 verificações) valida a integração do app com o manifesto e o campo de servidor em Configurações.
