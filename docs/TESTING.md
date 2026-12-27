# Testes e QA — Banana Ani 1.4.5

Este documento descreve as suítes automatizadas, o que cada uma cobre, como reproduzir e onde ficam os artefatos. Nenhum teste usa credenciais reais: o E2E, o QA visual e o smoke usam a API oficial simulada em `tests/mockApi.mjs` com o token falso `mock-token-banana-ani`.

## 1. Estratégia e resultados

| Suíte | Comando | Resultado 1.4.5 | Duração |
| --- | --- | --- | --- |
| Typecheck | `npm run typecheck` | PASS | — |
| Testes unitários (`node:test`) | `npm run test:unit` | **65/65** | ~3,0 s |
| E2E funcional (API simulada) | `npm run test:e2e` | **963/963** em 27 grupos | 126,1 s |
| QA visual, DPI e acessibilidade | `npm run test:visual` | **336/336** em 5 perfis | 55,4 s |
| Smoke do executável empacotado | `npm run test:installed` | **21/21** | — |

Artefatos gerados (locais, fora do Git):
- `%TEMP%\opencode\e2e\` — `e2e_result.json`, `e2e_logs.json` e capturas (`shots/`), além de `run\userdata` (sessão e dados usados pelo smoke);
- `%TEMP%\opencode\visual-qa\` — `visual-qa.json` e `shots/`;
- `%TEMP%\opencode\installed-smoke\` — `packaged-smoke-result.json` e capturas do pacote;
- `docs/evidencias/` — pasta ignorada pelo `.gitignore` onde evidências locais selecionadas (relatórios, capturas e logs) podem ser guardadas; nunca versionar nem incluir tokens/dados pessoais.

## 2. Testes unitários (`npm run test:unit`)

O comando usa o runner nativo do Node com carregamento TypeScript por `tests/unit/ts-loader.mjs`:

```powershell
npm run test:unit
# equivalente: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./tests/unit/ts-loader.mjs --test tests/unit/
```

São **65 testes** em 10 arquivos:

| Arquivo | Testes | Cobertura |
| --- | ---: | --- |
| `tests/unit/highlight.test.mjs` | 6 | `foldText` (sem acentos/maiúsculas) e `highlightParts` para destaque de termos na busca, múltiplos termos e sobreposição |
| `tests/unit/chapters.test.mjs` | 6 | Extração de número do capítulo, filtro por título/número/scanlator, ordenação crescente/decrescente e detecção de capítulos novos com linha de base (`findNewChapters`) |
| `tests/unit/version.test.mjs` | 13 | Parsing/comparação semver; `parseUpdateManifest` (versão, notas ≤ 2000, `sha256`/`size` válidos, rejeição de manifesto inválido); `isSha256Hex`, `isLoopbackHost`, `isSecureUpdateUrl`; `autoUpdateUnavailableReason` (só cópia instalada no Windows com URL segura e SHA-256); `installerFileName`/`buildInstallerArgs` (`/NOCLOSEAPPLICATIONS`, `/RELAUNCH=1`, sem `/CLOSEAPPLICATIONS`); `resolveUpdateUrl`; `updateServerUrlError`/`normalizeUpdateServerUrl` (HTTPS ou HTTP só em loopback, sem credenciais); `resolveUpdateServer` (ambiente > Configurações > build) |
| `tests/unit/subtitles.test.mjs` | 6 | Conversão SRT → WebVTT (timestamps longos/curtos, BOM/CRLF, cue vazio) e validação de nomes `.srt`/`.vtt` |
| `tests/unit/backup.test.mjs` | 8 | Payload `Banana Ani`/`bananaani-backup` sem token/sessão, sanitização, ida e volta, rejeição de arquivos inválidos, normalização na importação e **aceitação do backup legado `TomaPC`/`tomapc-backup` com normalização para o cabeçalho novo** |
| `tests/unit/mergeHistory.test.mjs` | 4 | Mesclagem do histórico mantendo o item mais recente por episódio, sem mutar as entradas |
| `tests/unit/intro.test.mjs` | 4 | Duração da abertura por anime com fallback global, limites de 5–300 s e formatação `M:SS` |
| `tests/unit/updateSchedule.test.mjs` | 2 | Constantes de agendamento (atraso inicial e intervalos positivos) e `shouldRunScheduledCheck` respeitando o intervalo mínimo |
| `tests/unit/updater.test.mjs` | 9 | `UpdateManager` com servidor HTTP local em loopback e `spawn` injetado: download `.part`, verificação de tamanho/SHA-256 em tempo constante, renomeação para `BananaAni-Setup-<versão>.exe`, fases (`downloading`/`verifying`/`ready`/`installing`), `attempt.json`, espera do evento `spawn`, fechamento do app e execução do instalador; hash/tamanho divergentes descartam o `.part`; erro assíncrono de spawn mantém o app aberto e remove `attempt.json`; timeout; cooldown de 2 h e `startManual`; `dispose()`; `isInstalledCopy` pelo marcador `bananaani-install.json` |
| `tests/unit/update-server.test.mjs` | 7 | Validação de versão, nome `BananaAni-Setup-<versão>.exe`, base pública e registro interno; `publishRelease` copia com SHA-256/tamanho e grava `latest.json` atomicamente; rejeição de entradas inválidas sem corromper publicação existente; opções/ambiente (`resolveServerOptions` exige base pública fora do loopback); `createUpdateServer` recusa host público sem URL pública; servidor HTTP real em porta aleatória: `/health` (`service: "banana-ani-update-server"`), `/latest.json`, `/` com escape de HTML, download completo, `HEAD`, `Range`/`416`, `ETag`/`304`, `405`, bloqueio de travessia de caminho, `BANANAANI_PUBLIC_BASE_URL` no manifesto e `503`/`500` com registro corrompido |

Os testes não dependem de build (`out/`) nem de janela Electron.

## 3. Teste E2E (`npm run test:e2e`)

### 3.1 Como funciona

1. `tests/e2e.mjs` sobe a API oficial simulada (`startMockApi`) em uma porta aleatória de loopback.
2. Cria dados isolados em `%TEMP%\opencode\e2e\run\userdata` e abre o app com `playwright-core` (`_electron.launch`), usando `out/main/index.js`. **O build precisa estar atualizado:** rode `npm run build` antes (ou `npm run package`).
3. Variáveis passadas ao processo filho:
   - `BANANAANI_API_BASE=<url do mock>`
   - `BANANAANI_MANGADEX_API_BASE=<url do mock>` (MangaDex simulado no mesmo servidor)
   - `BANANAANI_USER_DATA=<pasta isolada>`
   - `BANANAANI_UPDATE_URL=<url do mock>/update/manifest.json`
   - `BANANAANI_TEST_SESSION=<JSON com token e perfil de teste>`
4. `BANANAANI_TEST_SESSION` só é aceito quando `!app.isPackaged` **e** `BANANAANI_USER_DATA` está definido. O seed é gravado e, ao iniciar, o app restaura a sessão, valida com `POST /tokenlogin` no mock e regrava `session.json` criptografado via `safeStorage`.
5. Stubs no processo principal capturam `dialog.showOpenDialog`, `shell.openExternal` e `shell.openPath` para inspecionar chamadas sem abrir janelas reais. A janela roda em viewport 1440×900.
6. Cada asserção vira um registro `{ section, name, pass, info }`. Falhas críticas interrompem o grupo com mensagem clara; em falha é salva uma captura.
7. Ao final, logs do main e do renderer são analisados:
   - o token de teste é redigido e qualquer vazamento marca `tokenLeak=true`;
   - ruído conhecido do Chromium é ignorado;
   - mensagens inofensivas conhecidas são permitidas (aviso de CSP do Electron por causa do hCaptcha, avisos de depreciação de `safeStorage.*` no Electron 45, Autofill, `DevTools listening`, `net::ERR_ABORTED`, `Failed to load resource: ... 500` dos cenários de erro e mensagens do depurador do Playwright);
   - qualquer outro log/erro de página reprova (`unexpectedLogs`/`pageErrors`).
8. Saem `%TEMP%\opencode\e2e\e2e_result.json` e `e2e_logs.json`; o código de saída é 0 só se `failures === 0 && unexpected === 0 && pageErrors === 0 && !tokenLeak`.

### 3.2 Mock e fixtures

`tests/mockApi.mjs` expõe:

- **30 animes:** 101 Aventura Estelar, 102 Batalha HLS, 103 Comédia na Escola, 104 Drama Perdido e 26 itens de preenchimento (901–926).
- **Mangás no mock:** 3 obras — 501 Crônica do Vento (`source=4`, Tomato Animes), 502 Escola Mágica (`source=2`, MangaDex) e 503 Lâmina Silenciosa (`source=1`, NineManga BR com `sourceUrl` externa). O feed `/v2/manga/feed` tem 2 fileiras e devolve 4 cartões (501 aparece em “Os mais lidos” e “Recomendados”, ao lado de 503 e 502).
- **Episódios:** 1011/1012 (T1 de 101), 1021 (T2 dublada), 2011/2012 (102, HLS), 3012 (102, sem fonte → indisponível), 4011 (104).
- **Mídia:** `tests/fixtures/media/ep1.mp4` (640×360, H.264/AAC, ~16 s) e HLS `fhd` (960×540) / `mhd` (640×360) em `tests/fixtures/media/hls/`.
- **Legenda:** `tests/fixtures/subtitles/legenda_teste.srt` com “Legenda de teste do Banana Ani” (cue 0–59:59) e “Segunda linha de legenda para validar o overlay” (2,0–4,5 s).
- **Capítulos e páginas:** `GET /manga/chapters/query/:id` (exige `Authorization: Bearer mock-token-banana-ani`); 501 → 2 capítulos Tomato (`source=4`); 502 → 2 capítulos MangaDex (`source=2` com UUID em `source_url`); 503 → 1 capítulo NineManga BR. Durante o E2E, `mock.addChapter()` acrescenta capítulos em memória (ex.: 50203, 50204, 50103). Páginas Tomato: `GET /manga/pages/query/:chapter` autenticado, 3 `page_url` SVG por capítulo. MangaDex: `GET /at-home/server/:uuid` → `{ baseUrl, chapter: { hash, data[] } }` com 3 arquivos SVG em `/data/:hash/:file`.
- **Manifesto de atualização:** `GET /update/manifest.json` (`state.updateManifest` mutável). O padrão é `{ version: '1.4.5', url: 'https://example.test/bananaani/download', notes: 'Correções e melhorias de teste.' }` (igual à versão atual, sem banner). Os cenários de versão nova do grupo W usam `1.5.0`. `POST /update/manifest-500` e `failOnce()` simulam falha HTTP 500.
- **Estado inspecionável:** `favorites`, `recentsPosts`, `requests`, `mediaRequests` (para comprovar cache local), `failOnce(prefixo, vezes)`, `addChapter`, `updateManifest`, `reset()` e `close()`; usuário de teste `Testador`.

O mock simula 5xx uma vez (`consumeFail` por prefixo de caminho) para validar mensagens amigáveis e retry em feed de mangás, capítulos, páginas Tomato, `at-home`/imagens MangaDex, mídia HLS, episódios, stream e endpoint de atualizações. Endpoints de capítulos/páginas Tomato validam `Authorization` e respondem 403 sem token, como a API real. O E2E não automatiza login nem hCaptcha nem usa credenciais reais.

### 3.3 Cobertura por grupo (27 grupos, 963 verificações)

| Grupo | Checks | Principais validações |
| --- | ---: | --- |
| A — Início | 15 | Bootstrap live, perfil, pasta de dados, marca **Banana Ani** na barra lateral, destaque, categorias, fileiras, sincronização 30/3, capas e navegação lateral |
| B — Catálogo | 28 | Título/subtítulo, paginação 24+6, filtro Ação (28), populares (101, 102), recentes (104, 103, 101, 102), limpar filtros, categoria via atalho da home e capas |
| C — Busca | 29 | Busca pela topbar e campo, URL com acentos, animes 101/103/104, histórico, limpar, estado vazio, escopo mangá 501/502 |
| D — Mangás | 89 | Feed/fileiras, busca, detalhes 501/502/503 (capítulos ordenados, fonte/metadados, botão de leitura), leitura real MangaDex (erro 5xx `at-home` + retry, 3 páginas, seletor, próximo/anterior, título da janela com “Banana Ani”), leitura real Tomato (erro 5xx em capítulos e páginas + retry, 3 páginas, autenticação, atalho `→`), fonte externa via shell, capítulo NineManga incompatível e refresh forçado |
| E — Anime 102 | 13 | Erro/retry de episódios, 2011/2012, favoritar, badge, persistência no mock e pôster |
| F — Anime 101 | 27 | Sinopses, 2 temporadas (DUB), seletor de temporadas (índice, ordem, `aria-selected`), episódios, alternar ordem, favoritar, badge 2, capas e “Assistir agora” |
| G — Player MP4 | 50 | Reprodução 640×360, volume/velocidade iniciais, título da janela, HUD, histórico, seek, Espaço, ±10 s, setas, volume/slider, mudo, tela cheia, painéis, qualidade, 7 velocidades e episódios |
| G2 — Próximo/anterior | 21 | Painel → 1012, anterior com retomada, próximo 1012 → 1011, ação rápida “Próximo episódio” no 1012 (rótulo `Ep. 3 — A Nova Jornada`, dentro de `.player-controls .player-quick-actions`, sem cópia flutuante) abrindo 1021, último episódio desabilita próximo e não mostra a ação, anterior 1012 → 1011 com retomada |
| G3 — Fim/replay | 10 | Overlay automático, contagem 1–5, próximo correto, cancelar, botões finais, reassistir e progresso parcial |
| G4 — Legendas | 28 | Legenda local SRT, opção ativa, toast, overlay “Legenda de teste do Banana Ani”, offset +0,5/0/−0,5/reset, persistência, desligar/reativar, seek 9 s e salvamento ~10 s |
| G5 — Concluir 1012 | 15 | 1012 até o fim, overlay, próximo manual 1021 com retomada, 1012 concluído, 1021 parcial e status na página do anime |
| H — Player HLS | 28 | HLS 960×540, títulos, qualidades fhd/mhd, troca mantendo posição e salvando preferência, retomada, próximo 2012 e voltar 2011 ~8 s |
| I — Erros/indisponível | 19 | Episódio 3012 indisponível, erro de stream 4011 + retry, episódio 3999 inexistente, ordem do histórico e itens inválidos ignorados |
| J — Favoritos | 11 | Lista 2 itens, hover + remover 102, toast, backend, badge e atualizar |
| K — Home/recents | 20 | Continuar assistindo com 3 animes e um cartão por anime (`4011,2012,1021`; 2012 escolhido em vez de 2011, o mais recente no histórico), retomada de 1021, salvamento, `POST /v2/anime/recents` (debounce 6 s), `recents`/`current_watching` 3 itens com ordem/chaves/inteiros, sem vazamento de token |
| L — Histórico | 24 | 6 itens, filtros concluído/andamento/todos, busca, remover 4011, refresh, modal limpar, cancelar e Escape |
| M — Perfil | 14 | Nome, estatísticas, diagnóstico copiado sem token/Bearer e com modo live, histórico, favoritos, **servidor de atualizações em uso**, `BANANAANI_UPDATE_URL` no diagnóstico, toast de cópia, pasta de dados e site oficial |
| N — Configurações | 63 | 6 seções, 10 atalhos, 6 cores (incluindo `accent-banana` e `#ffd43b`), reduzir animações, sidebar, qualidade, volume 55/80%, delay 3 s, “Pular abertura”, duração em 5 s, legendas, gravação de atalhos (K, conflito, Escape, Backspace, ↑), reset cancelado, limpar cache, pasta, continuar assistindo on/off e snapshot final |
| O — Fechar/reabrir | 48 | Novo processo restaura home, 2 animes em continuar assistindo (`1021,2012`), badge, snapshot, favoritos, histórico, 1012 concluído, 1021 retomável, ação “Pular abertura” (+0:05) na barra inferior, HUD “Abertura pulada (+0:05)” sem encerrar o episódio, persistência da cor banana e das configurações, restaurar atalhos |
| P — SQLite/segurança | 23 | Leitura direta de `banana-ani.db`: histórico, percentuais/posições, favoritos, settings (incluindo `accent: 'banana'`, `skipIntroEnabled`, `introDuration`), `catalog_index` (30/3), `catalog_sync`; `session.json` cifrado; posts de recentes sem vazamento |
| Q — Biblioteca de mangás e leitor | 119 | “Continuar lendo” (501/502), “Seus gêneros” (chip Ação → catálogo), badge de atualizações separado; leitor nos modos rolagem/única/dupla, zoom 100→110→100%, indicador de páginas, marcar/desmarcar capítulos lidos, contadores, CTA “Reler/Continuar”, busca/ordenação de capítulos, favoritar/desfavoritar mangás; Favoritos com abas Animes/Mangás; Histórico com abas; auto-avançar 50201→50202; preferências do leitor em `bananaani:mangaReaderPrefs:v1` |
| R — Player avançado | 63 | Cabeçalho “1 de 3 assistidos”, relacionados (102), marcar/desmarcar 1012, abertura por anime (global 5 s → 12 s no 101 → restaurar), preferência de qualidade por conteúdo (`content_prefs`), reconexão automática HLS (duas falhas 5xx + HUD, retry sem overlay), legenda `.srt` por arrastar e soltar e arquivo inválido mantendo a legenda anterior; legenda local permanece no episódio seguinte (2012 em 720p) |
| S — Backup e restauração | 36 | Exportação JSON com `app: 'Banana Ani'`, `kind: 'bananaani-backup'`, versão 1, histórico 5, favoritos, mangás, progresso, histórico de mangás, lidos, `contentPrefs`, configurações e **sem token/sessão/Bearer**; importação de backup mutado (acento esmeralda, reduzir animações, favoritos mesclados 101+103, mangás, progresso, episódio importado, lidos); backup inválido mostra “não é um backup do Banana Ani” e preserva dados; retorno ao acento banana e às configurações finais |
| T — Atualizações de mangás | 50 | Item Atualizações abre `#/atualizacoes`; verificação encontra 50203 (1 não visto, badge 1 fora de `.nav-badge`/`nav-item`); card “Novos capítulos” na home; abrir pelo card/lista não marca como visto; abrir pelo item marca como visto; nova verificação encontra 50204; “Marcar como visto” por mangá; nova verificação encontra 50103; “Marcar tudo como visto” zera resumo, lista e badge |
| U — Catálogo e busca | 51 | Ordenações por ano, A–Z e nota; URLs e títulos; filtro Ação combinado com ordenação; “Limpar filtros”; busca com filtro de gênero e ordenação preservando consulta/tag/sort; estado vazio em Comédia; destaque `<mark class="search-hit">` para “Estelar” (101) e “Vento” (501); aba de mangás |
| V — Cache e link direto do leitor | 11 | Link direto `#/manga/502/capitulo/50201` carrega 3 páginas e título da janela “Capítulo 1 — Primeira aula — Escola Mágica — Banana Ani”; pré-carregamento das 3 páginas; arquivos em `manga-pages/`; reabertura usa cache local **sem requisições de página à rede**; imagens via `banana-media://page/` |
| W — Checagem de nova versão e servidor | 58 | Automática: manifesto `1.5.0` sobre app `1.4.5` via `BANANAANI_UPDATE_URL` gera banner global (“Atualização disponível”, versões, botões) e status em Configurações; banner persiste em outras telas; “Baixar atualização” abre URL no navegador externo; “Ver detalhes” navega para `#/atualizacoes`; “Agora não” dispensa. Página Atualizações mostra seção “Aplicativo” com versão instalada `Banana Ani 1.4.5`, origem do servidor, notas em bloco próprio (`UpdateNotes`), data e “Abrir página de download”. Manual: “Verificar atualizações” com `1.5.0` mostra toast, status `available`, notas e metadados (tamanho/SHA-256); com `1.4.5` fica `up-to-date` sem toast/banner; HTTP 500 vira `error` sem toast. **Servidor em Configurações:** sem URL no ambiente build (`app.isPackaged=false`) o status é `not-configured` e não há botão de download; campo aceita digitação; URL HTTP fora de loopback (`http://example.test/latest.json`) é rejeitada com “Use HTTPS…” e não é salva; URL local do manifesto é aceita e salva em `settings.updateServerUrl`; salvar dispara nova checagem e encontra `1.5.0`, exibindo “Configurações do aplicativo” como origem; limpar remove a URL e volta a `not-configured` |

### 3.4 Resultado final

| Métrica | Valor |
| --- | --- |
| Resultado | **PASS** — 963/963, 0 falhas |
| Duração | 126,1 s |
| Logs inesperados | 0 |
| Erros de página | 0 |
| Vazamento de token | `false` |
| Logs permitidos | Avisos de CSP do Electron, depreciação de `safeStorage` no Electron 45, mensagens do depurador do Playwright e `Failed to load resource: ... 500` dos cenários de erro |

### 3.5 Teste manual da sessão real

O E2E não automatiza o hCaptcha nem usa credenciais reais. Para validar com a API oficial: abra o app normalmente, faça login na tela inicial (ou use “Entrar pelo app”), confira catálogo, detalhes, player e leitura de mangás. Na migração do TomaPC 1.3.0, histórico/favoritos/mangás/configurações do SQLite são preservados, mas **o login precisa ser refeito**: no teste real o token criptografado em `session.json` não pôde ser descriptografado pelo app novo (`Error while decrypting the ciphertext provided to safeStorage.decryptString.`), então a tela inicial correta é a de login do Banana Ani; depois de entrar, confirme os dados e o servidor ativo (`source: build`, manifesto `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`). Chaves antigas de `Local Storage` só migram se estiverem na mesma origem local (porta aleatória), então reajuste preferências do leitor se necessário. O teste de atualização real em cópia instalada deve usar backup prévio e pode ser conferido pelo marcador `bananaani-install.json`, pela versão exibida e pelo log `install-<versão>.log`.

## 4. QA visual, DPI e acessibilidade (`npm run test:visual`)

`scripts/visual-qa.mjs` abre o app a partir de `out/` (rode `npm run build` antes) com o mock e dados isolados em `%TEMP%\opencode\visual-qa`. Perfis avaliados:

| Perfil | Janela | Zoom |
| --- | --- | --- |
| `desktop-1440x900` | 1440×900 | 100% |
| `laptop-1366x768` | 1366×768 | 100% |
| `laptop-1366x768-dpi125` | 1366×768 | 125% |
| `laptop-1366x768-dpi150` | 1366×768 | 150% |
| `minimum-1024x768` | 1024×768 | 100% |

Telas e verificações:

- **10 telas** (`home`, `catalog`, `search`, `mangas`, `manga-detail`, `manga-reader`, `anime`, `updates`, `settings`, `player`) no plano de cada perfil, mais login nos perfis `desktop-1440x900`, `laptop-1366x768-dpi150` e `minimum-1024x768`, e captura extra `settings-updates` (checagem manual com manifesto `1.5.0`, banner global e seção de atualizações) no desktop;
- em cada tela: tela pronta, ausência de estouro horizontal (documento, conteúdo e elementos soltos), idioma `pt-BR`, controles interativos com nome acessível, imagens visíveis com `alt` e sem erro de carregamento, contraste mínimo WCAG AA (4,5:1 texto normal; 3:1 texto grande) e foco visível ao navegar por Tab na tela inicial e no login (widget externo do hCaptcha é ignorado).

Opções úteis:

```powershell
npm run test:visual
npm run test:visual -- --profiles=desktop-1440x900,minimum-1024x768 --screens=home,player
$env:VISUAL_QA_PUBLISH = '0'; npm run test:visual; Remove-Item Env:VISUAL_QA_PUBLISH
```

Quando tudo passa, as capturas selecionadas e o `visual-qa.json` são copiados para `docs/evidencias/visual-qa/` (pasta ignorada pelo Git). Com `VISUAL_QA_PUBLISH=0`, nada é copiado para o projeto. Artefatos completos ficam em `%TEMP%\opencode\visual-qa\`.

**Resultado 1.4.5:** PASS **336/336** em **55,4 s**; telas revisadas visualmente (tema escuro, acento banana `#ffd43b`, logo banana + play, contraste AA, sem overflow).

## 5. Smoke do pacote empacotado (`npm run test:installed`)

O script `scripts/smoke-installed.mjs` testa o executável empacotado (por padrão `release/win-unpacked-BananaAni-1.4.5/BananaAni.exe`; aceita outro caminho como argumento) com dados isolados em `%TEMP%\opencode\installed-smoke`.

Pré-requisitos:
1. `npm run test:e2e` executado antes — o smoke copia a sessão criptografada e a biblioteca local de `%TEMP%\opencode\e2e\run\userdata` (limpando o cache de respostas e recalculando as expectativas a partir do SQLite real);
2. `out/`/pacote atualizado; o caminho padrão pode ser sobrescrito: `node scripts/smoke-installed.mjs "release\win-unpacked-BananaAni-1.4.5\BananaAni.exe"`.

As **21 verificações** cobrem:

1. primeira execução limpa sem sessão (bootstrap com perfil nulo, tela de login visível, criação de `banana-ani.db`, ausência de `session.json` antes do login);
2. segunda execução com sessão persistida criptografada (`tokenlogin` no mock, perfil “Testador”), home renderizada, destaque carregado, “Continuar assistindo” com um cartão por anime, badge de favoritos restaurado, SQLite entregando histórico/favoritos, preferências padrão (atalho Espaço, volume 0,8) e catálogo local indexado (30 itens, 24 na página);
3. reprodução MP4 real no player empacotado: retomada do episódio 1021 na posição salva (640×360), pausa via Espaço e gravação do progresso no SQLite;
4. leitura de mangás no pacote: feed com 4 cards, detalhe do mangá 501 com 2 capítulos Tomato Animes, ausência do aviso de leitor indisponível, abertura do capítulo 50101 com 3 páginas carregadas; detalhe do mangá 502 com 2 capítulos MangaDex e abertura do capítulo 50201 com 3 páginas carregadas.

**Resultado 1.4.5:** PASS **21/21** no pacote `release/win-unpacked-BananaAni-1.4.5/BananaAni.exe` (20 arquivos, 329.106.517 bytes). O resultado fica em `%TEMP%\opencode\installed-smoke\packaged-smoke-result.json`.

## 6. Integridade de artefatos e evidências

- Antes de gerar novos artefatos, registre tamanhos e SHA-256 dos arquivos existentes; depois compare para provar que artefatos legados/de versões anteriores não foram alterados.
- Gere pacote/instalador em saída temporária e copie para uma pasta nova (`release/win-unpacked-BananaAni-<versão>`), nunca sobrescrevendo pastas antigas.
- Evidências locais podem ser salvas em `docs/evidencias/` (ignorada pelo Git), incluindo relatórios JSON, capturas e logs sem tokens/senhas. Não publique essa pasta no repositório.
- Para assinatura de código, o binário assinado precisaria ser gerado em CI (GitHub Actions) a partir do repositório público, com MFA. O workflow [`.github/workflows/build.yml`](../.github/workflows/build.yml) já gera o instalador **sem assinatura** como artifact; a candidatura à SignPath Foundation foi analisada e não aprovada, então não há binário assinado. Os testes locais acima servem para desenvolvimento/QA, não como origem de um binário assinado. Veja [`SIGNPATH.md`](SIGNPATH.md).

## 7. Logs esperados e inofensivos

| Log | Por que aparece | Ação |
| --- | --- | --- |
| `Electron Security Warning (Insecure Content-Security-Policy)` / `unsafe-eval` | O desafio hCaptcha do login oficial exige `unsafe-eval`; a CSP do renderer é restrita no restante | Permitido nos testes |
| `safeStorage.isEncryptionAvailable`/`encryptString` deprecated | Aviso do Electron 45 sobre API antiga | Inofensivo; acompanhar migração futura para `*Async` |
| `Debugger ending on ws://...` / `For help, see: ... debugging` | Conexão do Playwright CDP ao fechar | Inofensivo |
| `Failed to load resource: ... 500` | Cenários intencionais de erro 5xx do mock | Esperado nos grupos de erro |

Qualquer outro log inesperado reprova o E2E.

## 8. Reproduzindo a suíte completa

```powershell
npm ci
npm run typecheck
npm run test:unit

$env:BANANAANI_UPDATE_URL = 'https://tgcgore-cyber.github.io/banana-ani-updates/latest.json'
npm run build
Remove-Item Env:BANANAANI_UPDATE_URL

npm run test:e2e

# Opcional: não copiar capturas para docs/evidencias
$env:VISUAL_QA_PUBLISH = '0'
npm run test:visual
Remove-Item Env:VISUAL_QA_PUBLISH

# Requer o pacote em release/win-unpacked-BananaAni-1.4.5 (veja docs/BUILD.md)
npm run test:installed
```

> O E2E e o QA visual usam `out/`; rode `npm run build` após qualquer alteração de código. O smoke usa o pacote empacotado e depende dos dados gerados pelo E2E. Nenhum teste altera a instalação real nem `%APPDATA%` do usuário porque `BANANAANI_USER_DATA` isola os dados em `%TEMP%`.
