# Banana Ani 1.5.3

Aplicativo desktop **não oficial** para Windows 10/11, com catálogo, player e leitor de mangás do Tomato Animes — *animes e mangás no PC*.

O Banana Ani é o rebrand do TomaPC 1.3.0: novo nome, novo ícone (banana com selo de play), tema escuro com amarelo banana `#ffd43b`, identificadores próprios e uma pasta de dados própria. É um cliente independente, sem vínculo com o Tomato Animes, inspirado no app Android de referência **Tomato Anime V1.4.3**.

> O catálogo e a conta são acessados pela API oficial (`https://prod-api.tomatoanimes.com`) usando a sessão do próprio usuário. Nenhum DRM, captcha ou autenticação é contornado.

## Download e instalação

- **Página pública de atualizações:** [`tgcgore-cyber.github.io/banana-ani-updates`](https://tgcgore-cyber.github.io/banana-ani-updates/)
- **Manifesto público:** [`latest.json`](https://tgcgore-cyber.github.io/banana-ani-updates/latest.json)
- **Release 1.5.3:** [`v1.5.3`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.3)
- **Instalador:** [`BananaAni-Setup-1.5.3.exe`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/download/v1.5.3/BananaAni-Setup-1.5.3.exe) — `109.818.505` bytes (104,7 MiB)
- **Checksums da release:** [`SHA256SUMS.txt`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/download/v1.5.3/SHA256SUMS.txt)
- **Código-fonte:** [`tgcgore-cyber/banana-ani`](https://github.com/tgcgore-cyber/banana-ani) — licença MIT; repositório público de atualizações em [`banana-ani-updates`](https://github.com/tgcgore-cyber/banana-ani-updates)

Os artefatos das versões anteriores continuam preservados sem alteração nas releases [`v1.5.2`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.2), [`v1.5.1`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.1), [`v1.5.0`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.0) e [`v1.4.5`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.4.5).

Hashes SHA-256 da versão 1.5.3:

| Artefato | Tamanho | SHA-256 |
| --- | --- | --- |
| `BananaAni-Setup-1.5.3.exe` | `109.818.505` bytes | `BE187466C615ECD20E1074FBB1FC98304844AE83B39D9F6491824A9AF76AC92C` |
| `win-unpacked-BananaAni-1.5.3/BananaAni.exe` | `251.258.368` bytes | `7E949C2C8EDC80F112F893D946925442EAD0A877A0EEC7F3F2072D4FF1605B45` |
| `win-unpacked-BananaAni-1.5.3/resources/app.asar` | `3.877.627` bytes | `451121446101FDCC44F351C4B9E4D0DC84C1DB21E2AF59B8FCB7552D4C787DF8` |
| `win-unpacked-BananaAni-1.5.3/resources/icon.ico` | `372.526` bytes | `B5D2DF25C4D5B22013FA5223D69BB5F7CAC0B2377AC3456D98B6F71FB63A4D4F` |
| `win-unpacked-BananaAni-1.5.3/resources/icon.png` | `38.089` bytes | `00DFA6F81949FAAE5FA091A24C9FB98D1B95332E212CC99D641EE498FAF52E7C` |

O pacote descompactado tem 21 arquivos (`329.712.876` bytes). Para conferir o instalador baixado no Windows:

```powershell
Get-FileHash .\BananaAni-Setup-1.5.3.exe -Algorithm SHA256
```

O instalador é em português do Brasil, instala por usuário (sem exigir administrador), cria atalhos no Menu Iniciar e opcionalmente na Área de Trabalho, registra um desinstalador e grava o marcador `bananaani-install.json` na pasta de instalação. O destino padrão é `%LOCALAPPDATA%\Programs\Banana Ani`.

> **Aviso de assinatura:** o instalador e o `BananaAni.exe` **não são assinados digitalmente**. A candidatura do projeto à SignPath Foundation foi analisada e **não aprovada** (o programa exige mais visibilidade/adoção pública); o projeto segue sem certificado de assinatura — veja [Code signing policy](#code-signing-policy-política-de-assinatura-de-código). O Windows SmartScreen pode exibir um aviso na primeira execução (“Mais informações” → “Executar assim mesmo”); confira o SHA-256 publicado aqui, na página de atualizações, no `latest.json` e no `SHA256SUMS.txt` da release antes de executar.

Se o Windows SmartScreen exibir “O Windows protegeu o computador” ao abrir o instalador:

1. Clique em **Mais informações** e confira o nome do arquivo (`BananaAni-Setup-1.5.3.exe`).
2. No PowerShell, rode `Get-FileHash .\BananaAni-Setup-1.5.3.exe -Algorithm SHA256` e compare com o hash publicado acima (ou com [`SHA256SUMS.txt`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/download/v1.5.3/SHA256SUMS.txt)).
3. Só se o hash coincidir e você quiser instalar, clique em **Executar assim mesmo**. Se o hash não coincidir, não execute o arquivo.

### Primeiro uso

1. Execute `BananaAni-Setup-1.5.3.exe` e abra o **Banana Ani** pelo atalho criado. Ao instalar por cima de uma versão anterior, os atalhos são recriados com o novo AppUserModelID do Windows (`com.bananaani.pc.app`); se um botão antigo do app estiver fixado na barra de tarefas, desfixe e fixe novamente.
2. Na tela de entrada, use **Entrar** (e-mail e senha) ou **Criar conta** (nome de usuário, e-mail, senha e confirmação). O hCaptcha oficial aparece na própria tela de entrada.
3. O catálogo é sincronizado com a API oficial e indexado no SQLite local `%APPDATA%\Banana Ani\banana-ani.db`. A primeira sincronização pode levar alguns segundos; depois o catálogo e a busca funcionam localmente. Em sessões longas o catálogo é revalidado em segundo plano.
4. Abra uma capa para ver temporadas e episódios, use **Continuar assistindo** na página inicial e leia mangás pelo leitor integrado em **Mangás**.
5. As atualizações da 1.5.3 já saem configuradas no build empacotado para `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`. Para apontar outro servidor, use **Configurações → Atualizações do aplicativo → Servidor de atualizações** (veja [Atualizações](#atualizações)).

### O que mudou na 1.5.3

A versão 1.5.3 corrige a listagem de capítulos de mangás (alinhada ao contrato v3 oficial do Tomato Animes) e o ícone do aplicativo na barra de tarefas do Windows, preservando todas as funções da 1.5.2:

- **Capítulos de mangás:** `GET /v3/mangas/{id}/chapters?order=asc|desc&limit=100&offset=` com paginação por `offset` e `pagination.has_more` (e `total`), o mesmo contrato do aplicativo Android. A coleta percorre a ordem crescente nos offsets 0..1000 e, se ainda houver capítulos (`has_more` ou total não alcançado), completa os mais recentes em ordem decrescente nos offsets 0..1000, sem duplicar IDs. O endpoint legado `GET /manga/chapters/query/:id` só é usado como compatibilidade para sessões antigas (só token) quando a API v3 recusa o token; sessões v3 nunca caem no legado. Respostas `status:false` tratam 401/403 (sessão), 404 (mangá não encontrado) e mensagem de erro da API. O cache local passou para `manga_chapters:v2:<id>`.
- **Ícone na barra de tarefas:** o AUMID empacotado passou de `com.bananaani.pc` para `com.bananaani.pc.app`, pois o identificador antigo estava contaminado no cache de ícones do Windows pelo ícone padrão do Electron em execuções antigas de desenvolvimento; em desenvolvimento segue `com.bananaani.pc.dev`. O AppId do instalador e o marcador `bananaani-install.json` continuam `com.bananaani.pc` (a autoatualização não muda). Os atalhos do Menu Iniciar e da Área de Trabalho agora recebem `AppUserModelID: com.bananaani.pc.app`, e o pacote inclui `resources/icon.ico` (`extraResources`); `windowIconPath()` usa o ICO no Windows tanto no pacote quanto em desenvolvimento.
- **Testes:** 5 novos testes unitários do contrato v3 de capítulos de mangás (total 92), E2E 1347/1347 (208,1 s), QA visual 336/336 (69,1 s), smoke do pacote 21/21 e validação visual da barra de tarefas do pacote 1.5.3 com o novo AUMID exibindo o ícone banana. A validação real com conta e hCaptcha depende do usuário.
- **Escopo:** as demais funções da 1.5.2 foram mantidas; o timer de sono continua fora do escopo e não foi implementado.

### Base 1.5.2 (incluída na 1.5.3)

A versão 1.5.2 corrige o carregamento de episódios e do player para usar o contrato v3 oficial do Tomato Animes, o mesmo do aplicativo Android de referência:

- **Episódios:** `GET /v3/seasons/:id/episodes?order=asc|desc&limit=25&offset=` com paginação por `offset` e `pagination.has_more` (mantendo a ordenação e a normalização existentes). O endpoint legado `POST /season/:id/episodes` retornava `403 Unauthorized` com tokens v3.
- **Player/stream:** `GET /v3/episodes/:id/stream`, preservando qualidades (1080p/720p/480p), próximo/anterior, metadados do episódio e reprodução offline.
- **Sessões e erros:** sessões v3 nunca caem no fallback legado — erros de sessão (401/403) e episódio inexistente (404) são exibidos com mensagem clara, e a renovação em 401 continua repetindo a requisição v3. Sessões antigas (1.4.x/1.5.0, só token) seguem validadas por `/tokenlogin/` e usam os endpoints legados como compatibilidade quando a API v3 recusa o token antigo.
- **Testes:** 6 novos testes unitários do contrato v3 de episódios/stream (total 87), E2E 1347/1347, QA visual 336/336 e smoke do pacote 21/21. A validação real com conta e hCaptcha depende do usuário.
- **Escopo:** as demais funções da 1.5.1 foram mantidas; o timer de sono continua fora do escopo e não foi implementado.

### Base 1.5.1 (incluída na 1.5.3)

A versão 1.5.1 corrige o login e o cadastro para usar o contrato v3 oficial do Tomato Animes, o mesmo do aplicativo Android de referência:

- **Login e cadastro:** `POST /v3/auth/login` e `POST /v3/auth/register` enviam e-mail/usuário, senha, token do hCaptcha (`verification`), `fingerprint` no formato do app oficial, `refresh_token` local no formato canônico exigido pelo servidor (32 bytes aleatórios em base64url, 43 caracteres) e `device_model` desktop. A resposta é validada e o perfil vem da conta oficial.
- **Sessão v3:** `GET /v3/auth/session` valida a sessão ao abrir; `POST /v3/auth/refresh` renova o access token antes de expirar e após um 401 (single-flight), repetindo a requisição original; `POST /v3/auth/logout` avisa o servidor ao sair. Access token e refresh token ficam criptografados em `session.json` (`safeStorage`/DPAPI).
- **Compatibilidade:** sessões antigas salvas por 1.4.x/1.5.0 continuam válidas via `/tokenlogin/`; falhas de rede/servidor e bloqueios genéricos (403) não desconectam o usuário. Os erros do envelope v3 são traduzidos para mensagens claras em pt-BR.
- **Cadastro:** nome de usuário de 3 a 24 caracteres (letras, números e espaços; acentos normalizados) e senha de 6 a 127 caracteres, com confirmação e validação no formulário.
- **Testes:** 13 novos testes unitários do contrato v3 (total 81), E2E 1347/1347, QA visual 336/336 e smoke do pacote 21/21. A validação final do login/cadastro contra a API oficial depende de uma conta real e do hCaptcha preenchido pelo usuário.
- **Escopo:** as demais funções da 1.5.0 foram mantidas; o timer de sono continua fora do escopo e não foi implementado.

### Base 1.5.0 (incluída na 1.5.1)

A versão 1.5.0 reúne o lote de melhorias funcionais e as correções de integração com o Windows:

- **Episódios:** busca por número ou título, filtro “Não assistidos”, “Próximo não assistido” com realce temporário e marcar/desmarcar a temporada inteira como assistida; grade virtualizada em temporadas longas.
- **Player:** abertura por intervalo configurável por anime (`início` e `fim`, sem duração global) com “Pular abertura” dentro do intervalo, pulo automático opcional e ação **Desfazer**; salvamento e retomada de progresso refinados; mini player sempre no topo em janela própria; abertura em player externo (VLC ou MPV); reprodução offline.
- **Downloads offline:** fila sequencial por episódio, escolha de qualidade (MP4 ou HLS), página `#/downloads` com progresso, filtros, cancelar/retentar/remover, espaço livre em disco e reprodução sem rede pelo protocolo local `banana-media://offline/...`.
- **Leitor de mangás:** ajuste de página (livre, largura ou altura), sentido de leitura RTL, brilho (50–150%), filtro de cor (sépia, escala de cinza, alto contraste, quente), espaçamento webtoon, marcador por capítulo e lista de capítulos virtualizada.
- **Estatísticas do perfil:** tempo assistido na semana e no mês, episódios concluídos, top 5 animes por tempo e progresso de mangás (capítulos concluídos, em leitura e lista por mangá).
- **Backup local e armazenamento:** backups automáticos rotativos (diário ou semanal, mantendo os 5 mais recentes) e manuais na pasta de dados, com restauração pela lista; resumo de armazenamento por categoria (catálogo, capas/cache, páginas de mangá, downloads, atualizações e “Outros” protegido) com limpeza seletiva.
- **Integração com Windows:** minimizar para a bandeja, notificações nativas opcionais (desligadas por padrão, silenciosas, só aparecem com o app em segundo plano, consolidadas por atualização e deduplicadas em SQLite), controles de mídia na barra de tarefas e teclas de mídia, botões Voltar/Avançar do mouse, atalhos de busca `Ctrl+K` e `/` (fora de campos de texto) e opção de lembrar a última tela. O ícone da barra de tarefas e do modo de desenvolvimento voltou a ser o ícone banana (`build/icon.ico`, com AUMID próprio `com.bananaani.pc.dev` em desenvolvimento).
- **Configurações:** seletor de player externo e toggles de pulo automático de abertura, backup automático com frequência, minimizar para bandeja, notificações nativas e lembrar última tela.

### Base 1.4.5 (rebrand)

- Nome do produto **Banana Ani**, executável `BananaAni.exe`, instalador `BananaAni-Setup-1.4.5.exe`, AppId `com.bananaani.pc` e pasta de dados `%APPDATA%\Banana Ani`.
- Novo ícone e marca: banana com selo de play (`resources/icon.svg`), usado na barra lateral, login, splash e executável.
- Tema escuro mantido, com acento padrão amarelo banana (`#ffd43b`, forte `#f5c518`, profundo `#d9a900`, suave `#ffe27a`) e os outros cinco acentos preservados.
- Identificadores internos próprios: banco `banana-ani.db`, ponte `window.bananaAni`, protocolo local `banana-media://page/`, marcador `bananaani-install.json`, temporários em `%TEMP%\BananaAni-Update`, variáveis `BANANAANI_*` e bridge de atualizações em Configurações/Atualizações/Perfil.
- Compatibilidade intencional: a importação de backup aceita também o cabeçalho legado `TomaPC`/`tomapc-backup`; o acento legado `tomato` cai no padrão `banana`; e o fingerprint da API oficial (`user-agent: tomato-android`, `x-app: 1.4.3`) foi mantido para compatibilidade com o serviço. As funções de migração de chaves antigas de `localStorage` continuam no código, mas na prática a interface usa uma origem local com porta aleatória por execução; além disso, o token criptografado do TomaPC não pôde ser descriptografado pelo app novo, então **o login precisa ser refeito** no Banana Ani (os dados locais são preservados).

## Migração do TomaPC 1.3.0

O Banana Ani **não abre automaticamente** a pasta antiga nem a instalação antiga. Para levar histórico, favoritos, preferências e progresso de mangás, faça a cópia uma vez com os dois aplicativos fechados. **O login precisa ser refeito no Banana Ani:** o token antigo é criptografado pelo Electron/Windows e, no teste real da migração, o app novo não conseguiu descriptografá-lo (veja o passo 4).

1. Feche o TomaPC 1.3.0 e o Banana Ani. Faça backup da pasta de dados antiga. A 1.3.0 usa `%APPDATA%\Tomato PC` (instalações herdadas do Tomato PC) ou `%APPDATA%\TomaPC` (instalações novas) — confirme o caminho em **Perfil → Abrir pasta de dados** no TomaPC.
2. Crie `%APPDATA%\Banana Ani` (o app também cria essa pasta na primeira execução).
3. Copie o banco e arquivos auxiliares, renomeando o banco:
   - `tomato.db` → `banana-ani.db`
   - `tomato.db-wal` → `banana-ani.db-wal` e `tomato.db-shm` → `banana-ani.db-shm`, se existirem
4. Copie o arquivo `Preferences` e, opcionalmente, `manga-pages` (cache de páginas) para `%APPDATA%\Banana Ani`. Não é preciso copiar `Cache`, `GPUCache` ou logs. O `session.json` antigo **não restaura o login** no app novo: o token criptografado não pôde ser descriptografado após a troca de identidade do aplicativo — deixe-o na pasta antiga (ou guarde no backup), onde a sessão do TomaPC continua preservada. A pasta `Local Storage` também pode ficar na pasta antiga: a interface usa uma origem local com porta aleatória por execução, então as chaves antigas de navegador normalmente não são reaproveitadas; as preferências duráveis ficam no SQLite e são preservadas.
5. Instale o Banana Ani 1.5.3, abra e **entre novamente** com sua conta (e-mail e senha + hCaptcha). O acento antigo `tomato` é normalizado para `banana`; numa cópia manual do banco, ajuste `accent` para `banana` (ou deixe a normalização agir).
6. Se a instalação antiga tinha um servidor de atualizações salvo no SQLite em **Configurações → Atualizações do aplicativo → Servidor de atualizações**, limpe o campo ou substitua por `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json` para que o app use o manifesto público novo (na migração real, o campo antigo foi limpo para valer a URL embutida no build).
7. Depois de entrar, confirme histórico, favoritos, capas e leitura de mangá. Reajuste as preferências do leitor (modo/zoom/avanço automático) se quiser. Só depois, se quiser, desinstale o TomaPC antigo pelo Windows — o desinstalador remove o programa e preserva a pasta de dados antiga.

O backup exportado pelo Banana Ani usa `app: "Banana Ani"` e `kind: "bananaani-backup"` (versão 1). A importação também aceita um backup exportado pelo TomaPC (`app: "TomaPC"`, `kind: "tomapc-backup"`, versão 1) e mescla os dados no formato novo. Nenhum backup inclui token, sessão ou senha.

## Atualizações

O caminho público usa **GitHub Pages + GitHub Releases** no repositório [`tgcgore-cyber/banana-ani-updates`](https://github.com/tgcgore-cyber/banana-ani-updates) (o instalador tem ~105 MiB e fica no Releases, acima do limite de 100 MiB por arquivo do git/Pages):

| Item | URL |
| --- | --- |
| Manifesto consultado pelo app | `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json` |
| Página de status e download | `https://tgcgore-cyber.github.io/banana-ani-updates/` |
| Release `v1.5.3` | `https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.3` |
| Instalador | `https://github.com/tgcgore-cyber/banana-ani-updates/releases/download/v1.5.3/BananaAni-Setup-1.5.3.exe` |

O manifesto tem o formato `{ version, url, sha256, size, notes?, publishedAt }`. O endereço é resolvido por `resolveUpdateServer` (`src/shared/version.ts`) na prioridade:

1. `BANANAANI_UPDATE_URL` no ambiente de execução (`source: "env"`);
2. `settings.updateServerUrl`, salvo em **Configurações → Atualizações do aplicativo → Servidor de atualizações** (`source: "settings"`, validado: HTTPS ou HTTP só em loopback, sem credenciais);
3. URL embutida no build empacotado (`__BANANAANI_BUILD_UPDATE_URL__`, `source: "build"`). Em desenvolvimento e nos testes ela é ignorada (`app.isPackaged` precisa ser verdadeiro).

Comportamento:

- **Checagem automática:** cerca de 4 s após abrir, a cada 6 h enquanto aberto e ao recuperar o foco após ≥30 min; também pode ser disparada manualmente em Configurações. Sem servidor configurado, o status é `not-configured`, sem banner.
- **Banner e página Atualizações:** quando há versão mais nova, aparece um banner global dispensável (“Baixar atualização”, “Ver detalhes”, “Agora não”) e a seção “Aplicativo” em `#/atualizacoes` mostra servidor ativo e origem, notas da versão, tamanho e SHA-256.
- **Autoatualização real:** só ocorre em cópia instalada pelo Inno Setup no Windows (`bananaani-install.json` com `appId` `com.bananaani.pc`), com `url` HTTPS (ou loopback em teste), `sha256` e tamanho válidos, atualização automática ligada e `BANANAANI_DISABLE_AUTO_UPDATE` diferente de `1`. O app baixa para `%TEMP%\BananaAni-Update` (`.part`), confere tamanho e SHA-256, executa o instalador em silêncio (`/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /RELAUNCH=1`), fecha e reabre na versão nova. Cópias portáteis/desenvolvimento apenas avisam e abrem o download.
- **Publicar uma nova versão:** incremente a versão, gere o instalador (veja [`docs/BUILD.md`](docs/BUILD.md)) e rode:

  ```powershell
  npm run update-publish-github -- "release\BananaAni-Setup-<versão>.exe" --version <versão> --notes "Novidades da versão..."
  ```

  Requer o GitHub CLI autenticado (`gh auth login`) com escrita no repositório. O script valida o nome, calcula SHA-256/tamanho, envia o instalador e `latest.json` à release `v<versão>`, atualiza o Pages e aguarda o manifesto novo ficar público. Opções e detalhes em [`server/README.md`](server/README.md).

O servidor de atualizações local em Node puro (`server/update-server.mjs`) continua disponível como opção/rollback para loopback ou hospedagem própria com proxy HTTPS, mas não é necessário para o uso normal nem para publicar no GitHub Pages.

## Funcionalidades

- **Início:** “Continuar assistindo” com um único cartão por anime (episódio mais avançado em andamento), “Continuar lendo”, “Seus gêneros”, “Novos capítulos” dos mangás acompanhados, destaque rotativo, gêneros, novos episódios, recém-adicionados, populares/recomendados e fileiras por gênero.
- **Catálogo e busca:** catálogo real sincronizado com a API oficial em SQLite local, filtros de categoria combinados com ordenação (populares, recentes, ano, A–Z, nota, ordem do catálogo), paginação de 24 itens, busca instantânea por título/gênero/autor com destaque do termo, escopos anime/mangá, filtros, ordenação, sugestões e histórico de buscas.
- **Animes:** sinopse, gêneros, informações, progresso de episódios no cabeçalho, seletor de temporadas (incluindo dubladas, com selo DUB), ordenação de episódios, busca de episódios por número/título, filtro “Não assistidos”, “Próximo não assistido”, marcar/desmarcar temporada inteira, marcação de assistido/não assistido, selo **Offline** e botão de download por episódio, relacionados e favoritos. Grades longas são virtualizadas.
- **Mangás e leitor integrado:** feed, busca, detalhes, favoritos, progresso por capítulo/página, capítulos lidos, “Continuar lendo” e atualizações de capítulos novos com badge e página `#/atualizacoes`. O leitor abre capítulos do **Tomato Animes** (`source=4`, API oficial autenticada) e do **MangaDex** (`source=2`, API pública `at-home`), com modos página única, página dupla e rolagem vertical, ajuste de página livre/largura/altura, zoom de 60% a 200%, RTL, brilho (50–150%), filtros de cor, espaçamento webtoon, pré-carregamento, avanço automático, marcador por capítulo, cache local em disco e atalhos de teclado. Capítulos de fontes não compatíveis (NineManga BR e MangaLivre) exibem um aviso claro e o link da fonte quando disponível.
- **Player próprio:** MP4 (H.264/AAC) e HLS via `hls.js`, play/pause, barra de progresso, volume, mudo, ±10 s, tela cheia, Picture-in-Picture quando suportado, velocidade de 0,5× a 2×, troca de qualidade mantendo a posição, próximo/anterior, contagem regressiva para o próximo episódio, reassistir, retomada automática, abertura por intervalo configurável **por anime** (início/fim; “Pular abertura” só aparece dentro do intervalo), pulo automático opcional com **Desfazer**, ação rápida “Próximo episódio” na barra inferior, mini player sempre no topo, abertura em player externo (VLC ou MPV), reprodução offline, controles de mídia do Windows, reconexão automática, memória de qualidade/áudio/legenda por conteúdo e legendas locais `.srt`/`.vtt` por seletor ou arrastar e soltar, com ajuste de sincronia.
- **Downloads offline:** fila sequencial de downloads de episódios em MP4 ou HLS na qualidade escolhida, com progresso, cancelamento, retentativa, remoção, filtros, uso de espaço e reprodução sem conexão (inclusive de HLS local reescrito).
- **Favoritos e histórico:** favoritos de animes e mangás, filtros e busca, histórico com posição e percentual, aba de mangás com progresso e remoção individual/limpeza com confirmação.
- **Atualizações de mangás:** página dedicada com capítulos novos dos mangás favoritados ou em leitura, marcação de vistos por mangá ou de todos, badge na barra lateral, fileira na home e notificação nativa opcional (desligada por padrão, silenciosa e apenas em segundo plano).
- **Backup e restauração:** backup automático local rotativo (diário/semanal, 5 mais recentes) e backup manual na pasta de dados, com restauração pela lista; exporta/importa JSON local com histórico, favoritos, mangás, progresso, capítulos lidos, intervalos de abertura, preferências por conteúdo e configurações — sem tokens, sessão ou senha; valida o arquivo e mescla com os dados atuais.
- **Perfil, configurações e desktop:** estatísticas locais (tempo na semana/mês, episódios concluídos, top animes e progresso de mangás), diagnóstico copiável sem token/senha (inclui modo, servidor de atualizações ativo/origem e estado da atualização automática), 6 cores de destaque, reduzir animações, recolher barra lateral, padrões de qualidade/velocidade/volume, atalhos configuráveis com detecção de conflito, player externo, backup automático, notificações nativas (desligadas por padrão, silenciosas e só em segundo plano), minimizar para bandeja, lembrar última tela, resumo de armazenamento por categoria com limpeza seletiva (“Outros” protegido), verificar atualizações, limpar cache, abrir pasta de dados e restaurar padrões. A janela lembra posição/tamanho e suporta múltiplos monitores.
- **Atalhos e navegação:** além dos atalhos do player, `Ctrl+K` e `/` focam a busca global (ignorados durante gravação de atalho ou dentro de campos de texto), os botões Voltar/Avançar do mouse navegam no histórico e o app pode reabrir na última tela visitada.
- **Acessibilidade:** foco visível, nomes acessíveis em controles, textos alternativos em imagens, contraste WCAG AA e diálogos/toasts com ARIA, verificados no QA visual.

### Atalhos padrão do player

| Ação | Atalho |
| --- | --- |
| Reproduzir / pausar | `Espaço` |
| Avançar 10 s | `→` |
| Retroceder 10 s | `←` |
| Aumentar / diminuir volume | `↑` / `↓` |
| Silenciar | `M` |
| Tela cheia | `F` |
| Ligar/desligar legendas | `C` |
| Próximo / episódio anterior | `N` / `P` |

Todos podem ser alterados em **Configurações → Atalhos de teclado do player**; combinações repetidas são recusadas com aviso.

## Code signing policy (política de assinatura de código)

**Status atual (1.5.3): sem assinatura de código.** O `BananaAni-Setup-1.5.3.exe` e o `BananaAni.exe` **não têm assinatura Authenticode**. A candidatura do Banana Ani à SignPath Foundation foi analisada e **não aprovada** em dezembro de 2026: o programa Foundation exige um nível de visibilidade e adoção pública que o projeto ainda não tem (a resposta da SignPath não questiona a qualidade do projeto). O Banana Ani pode se candidatar novamente no futuro, depois de ganhar mais reconhecimento, ou usar um certificado/plano pago de assinatura de código; **não há assinatura prevista ou prometida**. Enquanto isso, o Windows SmartScreen pode alertar na primeira execução; os hashes SHA-256 publicados no README, na página de atualizações e no `latest.json` são a referência de integridade.

- **Papéis do time:** `tgcgore-cyber` é o mantenedor único (autoria, revisão e publicação).
- **Privacidade:** veja [`docs/PRIVACY.md`](docs/PRIVACY.md). O aplicativo não tem telemetria nem servidores próprios de dados.
- **Build verificável:** o workflow [`.github/workflows/build.yml`](.github/workflows/build.yml) (GitHub Actions, `windows-latest`) roda typecheck, testes unitários, empacota o app e gera `BananaAni-Setup-<versão>.exe` com SHA-256 como artifact — **sem assinatura**. O CI também gera uma **atestação de proveniência** (GitHub Artifact Attestations) para o instalador, que pode ser conferida com `gh attestation verify` nos builds gerados pelo workflow; isso comprova a origem no repositório, mas não substitui a assinatura Authenticode. Se um certificado de assinatura for obtido no futuro, a assinatura será feita nesse fluxo e o status será atualizado aqui. O histórico da candidatura, os motivos da recusa e as opções estão em [`docs/SIGNPATH.md`](docs/SIGNPATH.md).
- **Licença:** todo o código próprio é MIT, sem componentes proprietários ou duplo licenciamento comercial. Binários de runtime (Electron/Chromium) são dependências open source não assinadas pelo projeto.

## Privacidade e segurança

- **Dados locais:** ficam em `%APPDATA%\Banana Ani` (`banana-ani.db`, `session.json`, `Local Storage`, `Preferences`, `manga-pages`, `downloads` e `backups`). Os tokens de sessão (access token e refresh token, além de `session_id`, expiração e modelo de dispositivo nas sessões v3) são persistidos criptografados com o armazenamento seguro do sistema operacional (`safeStorage`/DPAPI); senha não é armazenada. Backups, diagnóstico copiado e logs nunca incluem token, sessão ou senha. Downloads offline e backups automáticos/manuais ficam somente nessa pasta local.
- **Conexões de rede:** somente API oficial do Tomato Animes (`prod-api.tomatoanimes.com`/`cdn.tomatoanimes.com`, incluindo login/cadastro/sessão v3 e `/tokenlogin/` para sessões antigas), hCaptcha no login/cadastro, MangaDex ao ler capítulos dessa fonte e o servidor de atualizações configurado (GitHub Pages/Releases por padrão). Sem telemetria, anúncios ou servidores próprios de dados. Detalhes em [`docs/PRIVACY.md`](docs/PRIVACY.md).
- **Proteções do Electron:** `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, preload mínimo com `contextBridge` (`window.bananaAni`), navegação externa bloqueada e aberta no navegador padrão, CSP no renderer e permissões restritas.
- **Atualizações:** o download exige HTTPS (HTTP apenas em loopback de teste), valida redirecionamentos, limita o arquivo a 512 MiB e só executa o instalador depois de conferir tamanho e SHA-256 em tempo constante. O nome do instalador é gerado pelo app a partir da versão, nunca do manifesto.
- **Servidor local opcional:** escuta só em loopback por padrão; fora de loopback exige URL pública HTTPS; revalida o registro interno e bloqueia travessia de caminho. Veja [`server/README.md`](server/README.md).
- **Conteúdo:** o app não remove DRM nem contorna proteções; reproduz o que a API oficial e o Chromium suportam.

## Desenvolvimento e testes

Requisitos: **Windows 10/11 x64**, **Node.js 26.13.1** (versão validada e usada no CI), npm e, para o instalador, **Inno Setup 6**. O SQLite usa `node:sqlite` (sem módulos nativos compilados); o servidor de atualizações opcional roda com Node ≥ 20.

```powershell
npm ci                 # instala dependências
npm run dev            # desenvolvimento com hot reload
npm run build          # compila main, preload e renderer em out/
npm run typecheck      # TypeScript (node + web)
npm run test:unit      # 92 testes unitários (node:test)
npm run test:e2e       # E2E A–AF com API oficial simulada (1347 verificações)
npm run test:visual    # QA visual, DPI e acessibilidade (336 verificações)
npm run test:installed # smoke do executável empacotado (21 verificações; requer test:e2e antes)
npm run icons          # regenera ícones a partir de resources/icon.svg
npm run package        # electron-builder --dir (veja docs/BUILD.md para saída segura)
npm run installer      # compila release/BananaAni-Setup-<versão>.exe
npm run dist           # package + installer
```

Para gerar o build com a URL pública embutida (o build 1.5.3 já foi gerado assim):

```powershell
$env:BANANAANI_UPDATE_URL = 'https://tgcgore-cyber.github.io/banana-ani-updates/latest.json'
npm run build
Remove-Item Env:BANANAANI_UPDATE_URL
```

Resultados desta versão (detalhes em [`docs/TESTING.md`](docs/TESTING.md)):

| Suíte | Resultado | Cobertura resumida |
| --- | --- | --- |
| `npm run test:unit` | **92/92** | helpers, autenticação v3 (refresh token canônico, login/cadastro/sessão/refresh/logout, erros e fallback legado), episódios/stream v3 (paginação, normalização, fallback legado em sessão antiga e sem fallback em sessão v3), capítulos de mangás v3 (paginação asc/desc, limite de offset, normalização, `status:false` e fallback legado), abertura por intervalo, backup, versão/manifesto/servidor, agendamento, autoatualizador e servidor de atualizações |
| `npm run test:e2e` | **1347/1347** em 208,1 s | 36 grupos (A–AF, com G2–G5), API oficial simulada, SQLite, player, mangás, abertura/Desfazer, backup, diagnóstico, atualizações, downloads offline, ferramentas de episódios, estatísticas, mini player, atalhos/última tela, opções do leitor, virtualização, armazenamento e players externos |
| `npm run test:visual` | **336/336** em 69,1 s | 5 perfis de tela/DPI, overflow, foco, nomes acessíveis, contraste AA e imagens (build 1.5.3) |
| `npm run test:installed` | **21/21** | primeira execução, sessão criptografada, home, SQLite, player MP4, leitor de mangás Tomato e MangaDex (pacote 1.5.3) |

As evidências locais de QA (relatórios e capturas) ficam em `docs/evidencias/`, pasta ignorada pelo Git e fora do repositório público. O guia completo de build, publicação, migração e solução de problemas está em [`docs/BUILD.md`](docs/BUILD.md); o servidor de atualizações e o publicador em [`server/README.md`](server/README.md); a arquitetura em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md); a paridade com o app Android em [`docs/PARITY.md`](docs/PARITY.md). Os resultados acima foram obtidos no código e no pacote da versão 1.5.3; os artefatos das versões 1.5.2, 1.5.1, 1.5.0 e 1.4.5 seguem preservados nas releases `v1.5.2`, `v1.5.1`, `v1.5.0` e `v1.4.5`.

## Estrutura do projeto

```text
build/          installer.iss e ícones gerados (icon.ico, icon.png, icon-512.png)
docs/           arquitetura, build, paridade, testes, privacidade, SignPath
resources/      icon.svg (fonte do logo banana + play) e ícones PNG gerados
scripts/        geração de ícones, build do instalador, QA visual e smoke do pacote
server/         servidor de atualizações local em Node puro e publicador GitHub Releases/Pages
src/main/       processo principal Electron: janela, IPC, API, SQLite, sessão, cache, autoatualizador
src/preload/    ponte segura contextBridge (window.bananaAni)
src/renderer/   interface React 19 + TypeScript + Vite (páginas, player, leitor, estilos)
src/shared/     tipos, padrões, tema, versão/manifesto, backup, legendas e helpers
tests/          E2E, API oficial simulada, fixtures e testes unitários (tests/unit/)
release/        artefatos gerados localmente (ignorado pelo Git; nunca versionar)
```

## Limitações conhecidas

| Limitação | Motivo | Alternativa |
| --- | --- | --- |
| Aviso do SmartScreen | Instalador/executável sem assinatura Authenticode (candidatura à SignPath Foundation não aprovada; projeto segue sem certificado) | Conferir o SHA-256 publicado antes de executar; “Mais informações” → “Executar assim mesmo” apenas após conferir. Não há previsão de assinatura até que um certificado seja obtido |
| Renovação de sessão v3 | O refresh do app oficial pode incluir um `proof` gerado por biblioteca nativa (`libtomatosign.so`) indisponível no desktop | O app envia `refresh_token`, `access_token` e `device_model`; se o servidor recusar a renovação, a sessão expira e o app pede novo login (e-mail/senha + hCaptcha) |
| Hospedagem própria | O caminho público padrão é GitHub Pages + Releases | Use o servidor local opcional atrás de proxy HTTPS com `--public-base-url https://...` ou configure outro servidor compatível em Configurações |
| Capítulos de fontes externas não compatíveis | O leitor integrado cobre Tomato Animes e MangaDex; NineManga BR e MangaLivre não têm contrato de páginas implementado | O capítulo exibe aviso claro e o botão “Abrir página da fonte” quando a obra informa o link |
| Busca textual remota | O endpoint de busca oficial não retorna resultados consistentes por consulta textual | O app indexa o catálogo em SQLite e busca localmente por título, gênero e autor |
| Player externo | Depende de VLC ou MPV instalado no Windows | Instale o VLC ou o MPV; o app detecta automaticamente ou permite escolher em Configurações → Reprodução |
| H.265/HEVC e AV1 | Suporte não garantido pelo Chromium/Electron em todos os hardwares | Use MP4 H.264/AAC e HLS nas qualidades oferecidas |
| Legendas | A API pode não fornecer faixas para todo episódio | Carregue legenda local `.srt`/`.vtt` pelo seletor ou arrastando para o player |

## Licença

MIT — veja [`LICENSE`](LICENSE). “Tomato”, “Tomato Animes”, “MangaDex” e marcas relacionadas pertencem aos seus respectivos donos. O Banana Ani é um cliente desktop independente e não oficial.
