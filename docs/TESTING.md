# Testes e QA — Banana Ani 1.5.3

Este documento descreve as suítes automatizadas, o que cada uma cobre, como reproduzir e onde ficam os artefatos. Nenhum teste usa credenciais reais: o E2E, o QA visual e o smoke usam a API oficial simulada em `tests/mockApi.mjs` com o token falso `mock-token-banana-ani`.

## 1. Estratégia e resultados

| Suíte | Comando | Resultado | Duração |
| --- | --- | --- | --- |
| Typecheck | `npm run typecheck` | PASS | — |
| Build | `npm run build` | PASS | ~8 s |
| Testes unitários (`node:test`) | `npm run test:unit` | **92/92** | 4,8 s |
| E2E funcional (API simulada) | `npm run test:e2e` | **1347/1347** em 36 grupos | 208,1 s |
| QA visual, DPI e acessibilidade | `npm run test:visual` | **336/336** em 5 perfis (build 1.5.3) | 69,1 s |
| Smoke do executável empacotado | `npm run test:installed` | **21/21** (pacote 1.5.3) | — |

> Os resultados acima foram obtidos no código e no pacote da versão 1.5.3; o instalador e os artefatos públicos das releases 1.5.2, 1.5.1, 1.5.0 e 1.4.5 foram preservados sem alteração.

Artefatos gerados (locais, fora do Git):
- `%TEMP%\opencode\e2e\` — `e2e_result.json`, `e2e_logs.json` e capturas (`shots/`), além de `run\userdata` (sessão e dados usados pelo smoke);
- `%TEMP%\opencode\visual-qa\` — `visual-qa.json` e `shots/`;
- `%TEMP%\opencode\installed-smoke\` — `packaged-smoke-result.json` e capturas do pacote;
- `%TEMP%\opencode\taskbar-153.png` e `taskbar-153-zoom.png` — capturas da barra de tarefas do pacote 1.5.3 (cópias em `docs/evidencias/taskbar-1.5.3*.png`);
- `docs/evidencias/` — pasta ignorada pelo `.gitignore` onde evidências locais selecionadas (relatórios, capturas e logs) podem ser guardadas; nunca versionar nem incluir tokens/dados pessoais.

## 2. Testes unitários (`npm run test:unit`)

O comando usa o runner nativo do Node com carregamento TypeScript por `tests/unit/ts-loader.mjs`:

```powershell
npm run test:unit
# equivalente: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./tests/unit/ts-loader.mjs --test tests/unit/
```

São **92 testes** em 13 arquivos:

| Arquivo | Testes | Cobertura |
| --- | ---: | --- |
| `tests/unit/highlight.test.mjs` | 6 | `foldText` (sem acentos/maiúsculas) e `highlightParts` para destaque de termos na busca, múltiplos termos e sobreposição |
| `tests/unit/chapters.test.mjs` | 6 | Extração de número do capítulo, filtro por título/número/scanlator, ordenação crescente/decrescente e detecção de capítulos novos com linha de base (`findNewChapters`) |
| `tests/unit/version.test.mjs` | 13 | Parsing/comparação semver; `parseUpdateManifest` (versão, notas ≤ 2000, `sha256`/`size` válidos, rejeição de manifesto inválido); `isSha256Hex`, `isLoopbackHost`, `isSecureUpdateUrl`; `autoUpdateUnavailableReason` (só cópia instalada no Windows com URL segura e SHA-256); `installerFileName`/`buildInstallerArgs` (`/NOCLOSEAPPLICATIONS`, `/RELAUNCH=1`, sem `/CLOSEAPPLICATIONS`); `resolveUpdateUrl`; `updateServerUrlError`/`normalizeUpdateServerUrl` (HTTPS ou HTTP só em loopback, sem credenciais); `resolveUpdateServer` (ambiente > Configurações > build) |
| `tests/unit/subtitles.test.mjs` | 6 | Conversão SRT → WebVTT (timestamps longos/curtos, BOM/CRLF, cue vazio) e validação de nomes `.srt`/`.vtt` |
| `tests/unit/backup.test.mjs` | 8 | Payload `Banana Ani`/`bananaani-backup` sem token/sessão, sanitização (incluindo intervalos de abertura e novos campos de configurações), ida e volta, rejeição de arquivos inválidos, normalização na importação e **aceitação do backup legado `TomaPC`/`tomapc-backup` com normalização para o cabeçalho novo** |
| `tests/unit/mergeHistory.test.mjs` | 4 | Mesclagem do histórico mantendo o item mais recente por episódio, sem mutar as entradas |
| `tests/unit/intro.test.mjs` | 7 | Intervalo de abertura `{ start, end }` (limites 0–599 s/1–600 s e mínimo de 1 s), aceitação do formato legado numérico 5–300 s (`{ start: 0, end }`), rejeição de intervalos invertidos/inválidos, `introLength`/`formatIntroRange` (travessão `–`), `canSkipIntro` apenas dentro do intervalo (fim limitado à duração do vídeo) e formatação `M:SS` |
| `tests/unit/updateSchedule.test.mjs` | 2 | Constantes de agendamento (atraso inicial e intervalos positivos) e `shouldRunScheduledCheck` respeitando o intervalo mínimo |
| `tests/unit/updater.test.mjs` | 9 | `UpdateManager` com servidor HTTP local em loopback e `spawn` injetado: download `.part`, verificação de tamanho/SHA-256 em tempo constante, renomeação para `BananaAni-Setup-<versão>.exe`, fases (`downloading`/`verifying`/`ready`/`installing`), `attempt.json`, espera do evento `spawn`, fechamento do app e execução do instalador; hash/tamanho divergentes descartam o `.part`; erro assíncrono de spawn mantém o app aberto e remove `attempt.json`; timeout; cooldown de 2 h e `startManual`; `dispose()`; `isInstalledCopy` pelo marcador `bananaani-install.json` |
| `tests/unit/update-server.test.mjs` | 7 | Validação de versão, nome `BananaAni-Setup-<versão>.exe`, base pública e registro interno; `publishRelease` copia com SHA-256/tamanho e grava `latest.json` atomicamente; rejeição de entradas inválidas sem corromper publicação existente; opções/ambiente (`resolveServerOptions` exige base pública fora do loopback); `createUpdateServer` recusa host público sem URL pública; servidor HTTP real em porta aleatória: `/health` (`service: "banana-ani-update-server"`), `/latest.json`, `/` com escape de HTML, download completo, `HEAD`, `Range`/`416`, `ETag`/`304`, `405`, bloqueio de travessia de caminho, `BANANAANI_PUBLIC_BASE_URL` no manifesto e `503`/`500` com registro corrompido |
| `tests/unit/authV3.test.mjs` | 13 | Contrato de autenticação v3 oficial: geração de `refresh_token` canônico (32 bytes, base64url sem padding, 43 caracteres), validação das respostas de login/cadastro/refresh/sessão, tradução do envelope de erro v3 (incluindo `captcha_failed`, `invalid_refresh_token`, `session_revoked`, `account_locked`, `auth_rate_limited`, 5xx e 403 genérico do refresh como `FORBIDDEN`), payload e cabeçalhos de `LiveProvider.login`/`register` com retentativa única de `refresh_token`, erro de hCaptcha, validação via `GET /v3/auth/session`, renovação proativa e em `invalid_access_token`, logout do refresh recusado sem deslogar em falha transitória, fallback legado via `/tokenlogin/`, repetição de requisição autenticada após refresh em 401 e logout remoto em `/v3/auth/logout` sem `device_model` |
| `tests/unit/episodesV3.test.mjs` | 6 | Episódios e streaming na API v3 oficial: `getEpisodes` em `GET /v3/seasons/:id/episodes` com `order`, `limit=25` e paginação por `offset`/`pagination.has_more` (ordenação asc/desc, normalização de título/thumbnail/duração); ausência de fallback legado em sessões v3 para 401/403/404/405; fallback para `POST /season/:id/episodes` em sessão antiga (só token) quando v3 recusa; `getStream` em `GET /v3/episodes/:id/stream` com qualidades, próximo episódio e dados do episódio; ausência de fallback legado em sessão v3 e fallback em sessão antiga; renovação do token v3 em 401 via `/v3/auth/refresh` repetindo a requisição v3 |
| `tests/unit/mangasV3.test.mjs` | 5 | Capítulos de mangás na API v3 oficial: `getMangaChapters` em `GET /v3/mangas/:id/chapters` com `order=asc`, `limit=100`, paginação por `offset`/`pagination.has_more` e normalização/ordenação (título, número, data, `comments_count`, fonte Tomato/MangaDex, `sourceUrl`/UUID); complemento em `order=desc` nos offsets 0..1000 quando `asc` ainda tem `has_more` (1.210 capítulos sem duplicar IDs); ausência de fallback legado em sessões v3 para 401/403/404/405/500; `status:false` da v3 (401/403 → `AUTH`, 404 → `NOT_FOUND`, mensagem → `CHAPTERS`) sem cair no legado; fallback legado `/manga/chapters/query/:id` em sessão antiga quando a v3 recusa o token; cache `manga_chapters:v2:<id>` |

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
- **Episódios:** 1011/1012 (T1 de 101), 1021 (T2 dublada), 2011/2012 (102, HLS), 3012 (102, sem fonte → indisponível), 4011 (104). Durante o E2E, `mock.addSeason()` adiciona a temporada longa 4102 ao anime 104 com 45 episódios (104001–104045) para testar a virtualização.
- **Mídia:** `tests/fixtures/media/ep1.mp4` (640×360, H.264/AAC, ~16 s) e HLS `fhd` (960×540) / `mhd` (640×360) em `tests/fixtures/media/hls/`.
- **Legenda:** `tests/fixtures/subtitles/legenda_teste.srt` com “Legenda de teste do Banana Ani” (cue 0–59:59) e “Segunda linha de legenda para validar o overlay” (2,0–4,5 s).
- **Capítulos e páginas:** `GET /v3/mangas/:id/chapters` (exige autenticação; aceita token demo legado ou access token v3; `order=asc|desc`, `limit` até 100, `offset`, `pagination: { total, has_more, limit, offset }` e itens no formato oficial `{ id, name, number, date, comments_count, source, source_url }`); 501 → 2 capítulos Tomato (`source=4`); 502 → 2 capítulos MangaDex (`source=2` com UUID em `source_url`); 503 → 1 capítulo NineManga BR. A rota legada `GET /manga/chapters/query/:id` continua no mock para exercitar o fallback das sessões antigas. Durante o E2E, `mock.addChapter()` acrescenta capítulos em memória (ex.: 50203, 50204, 50103 e mais 60 capítulos ao 503, totalizando 61 para a lista virtualizada). Páginas Tomato: `GET /manga/pages/query/:chapter` autenticado, 3 `page_url` SVG por capítulo. MangaDex: `GET /at-home/server/:uuid` → `{ baseUrl, chapter: { hash, data[] } }` com 3 arquivos SVG em `/data/:hash/:file`.
- **Manifesto de atualização:** `GET /update/manifest.json` (`state.updateManifest` mutável). O padrão é `{ version: '1.5.3', url: 'https://example.test/bananaani/download', notes: 'Correções e melhorias de teste.' }` (igual à versão atual do app, sem banner). Os cenários de versão nova do grupo W e o `settings-updates` do QA visual usam `1.6.0`. `POST /update/manifest-500` e `failOnce()` simulam falha HTTP 500.
- **Episódios, stream e capítulos v3:** `GET /v3/seasons/:id/episodes` autenticado (aceita o token demo legado ou o access token v3), com `order=asc|desc`, `limit` até 25, `offset`, `pagination: { limit, offset, total, has_more }` e dados de temporada/conteúdo; `GET /v3/episodes/:id/stream` autenticado com o mesmo payload de qualidades/próximo episódio. As rotas legadas `POST /season/:id/episodes`, `GET /v2/anime/episode/:id/stream` e `GET /manga/chapters/query/:id` continuam no mock para exercitar o fallback das sessões antigas.
- **Autenticação simulada:** o mock mantém `POST /login`, `POST /register` e `POST /tokenlogin/` legados e também `POST /v3/auth/login`, `POST /v3/auth/register`, `GET /v3/auth/session`, `POST /v3/auth/refresh` e `POST /v3/auth/logout` (refresh token canônico, `access_token` v3 e envelope de erro `{ status: false, error }`). O E2E usa a sessão legada semeada via `BANANAANI_TEST_SESSION` para continuar cobrindo a retrocompatibilidade; os fluxos v3 são exercitados em `tests/unit/authV3.test.mjs` e `tests/unit/episodesV3.test.mjs`.
- **Estado inspecionável:** `favorites`, `recentsPosts`, `requests`, `mediaRequests` (para comprovar cache local), `failOnce(prefixo, vezes)`, `delay(prefixo, ms, vezes)` (atrasa mídia para testar progresso/cancelamento de download), `addChapter`, `addSeason`, `updateManifest`, `reset()` e `close()`; usuário de teste `Testador`.

O mock simula 5xx uma vez (`consumeFail` por prefixo de caminho) para validar mensagens amigáveis e retry em feed de mangás, capítulos (`/v3/mangas/501/chapters`), páginas Tomato, `at-home`/imagens MangaDex, mídia HLS, episódios (`/v3/seasons/2101/episodes`), stream (`/v3/episodes/4011/stream`) e endpoint de atualizações. Endpoints de capítulos/páginas Tomato e as rotas v3 de episódios/stream/capítulos validam `Authorization` e respondem 403 sem token, como a API real. O E2E não automatiza login nem hCaptcha nem usa credenciais reais.

### 3.3 Cobertura por grupo (36 grupos, 1347 verificações)

| Grupo | Checks | Principais validações |
| --- | ---: | --- |
| A — Início | 15 | Bootstrap live, perfil, pasta de dados, marca **Banana Ani** na barra lateral, destaque, categorias, fileiras, sincronização 30/3, capas e navegação lateral |
| B — Catálogo | 28 | Título/subtítulo, paginação 24+6, filtro Ação (28), populares (101, 102), recentes (104, 103, 101, 102), limpar filtros, categoria via atalho da home e capas |
| C — Busca | 29 | Busca pela topbar e campo, URL com acentos, animes 101/103/104, histórico, limpar, estado vazio, escopo mangá 501/502 |
| D — Mangás | 89 | Feed/fileiras, busca, detalhes 501/502/503, leitura real MangaDex (erro 5xx `at-home` + retry, 3 páginas, seletor, próximo/anterior, título da janela com “Banana Ani”), leitura real Tomato (erro 5xx em capítulos v3 `/v3/mangas/501/chapters` e páginas + retry, 3 páginas, autenticação, atalho `→`), fonte externa via shell, capítulo NineManga incompatível e refresh forçado |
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
| N — Configurações | 84 | 6 seções, 10 atalhos, 6 cores (incluindo `accent-banana` e `#ffd43b`), reduzir animações, sidebar, qualidade, volume 55/80%, delay 3 s, “Pular abertura”, “Pular automaticamente”, ausência da duração global, player externo (`auto`/`vlc`/`mpv`), legendas, gravação de atalhos (K, conflito, Escape, Backspace, ↑), reset cancelado, limpar cache, pasta, toggles de bandeja/notificações/última tela/backup automático (frequência), continuar assistindo on/off e snapshot final; notificações nativas começam desligadas |
| O — Fechar/reabrir | 53 | Novo processo reabre na última tela salva (`/configuracoes`) e volta à home, restaura 2 animes em continuar assistindo (`1021,2012`), badge, snapshot, favoritos, histórico, 1012 concluído, 1021 retomável; sem abertura configurada o botão “Pular abertura” não aparece; atalho personalizado K pausa/retoma e Espaço deixa de pausar; persistência de cor banana, configurações novas (auto-skip, player externo, bandeja, notificações nativas desligadas por padrão, lembrar tela, backup automático, continuar assistindo) e atalhos restaurados |
| P — SQLite/segurança | 23 | Leitura direta de `banana-ani.db`: histórico, percentuais/posições, favoritos, settings (incluindo `accent: 'banana'`, `skipIntroEnabled`, `autoSkipIntro`, `desktopNotifications: false`, integração desktop, player externo e backup automático), `catalog_index` (30/3), `catalog_sync`; `session.json` cifrado; posts de recentes sem vazamento |
| Q — Biblioteca de mangás e leitor | 123 | “Continuar lendo” (501/502), “Seus gêneros” (chip Ação → catálogo), badge de atualizações separado; leitor nos modos rolagem/única/dupla, zoom 100→110→100%, indicador de páginas, marcar/desmarcar capítulos lidos, contadores, CTA “Reler/Continuar”, busca/ordenação de capítulos, favoritar/desfavoritar mangás; Favoritos com abas Animes/Mangás; Histórico com abas; auto-avançar 50201→50202; preferências do leitor em `bananaani:mangaReaderPrefs:v1` |
| R — Player avançado | 80 | Cabeçalho “1 de 3 assistidos”, relacionados (102), marcar/desmarcar 1012, abertura por anime (intervalo `{start,end}` 1–12 s, validação de intervalo inválido, botão dentro do intervalo, desaparece após o fim, HUD, toast com Desfazer e restauração de posição, remoção da abertura, ausência de botão sem configuração), preferência de qualidade por conteúdo (`content_prefs`), reconexão automática HLS (duas falhas 5xx + HUD, retry sem overlay), legenda `.srt` por arrastar e soltar e arquivo inválido mantendo a legenda anterior; legenda local permanece no episódio seguinte (2012 em 720p) |
| S — Backup e restauração | 50 | Exportação JSON com `app: 'Banana Ani'`, `kind: 'bananaani-backup'`, versão 1, histórico 5, favoritos, mangás, progresso, histórico de mangás, lidos, `contentPrefs`, configurações e **sem token/sessão/Bearer**; importação de backup mutado (acento esmeralda, reduzir animações, favoritos mesclados 101+103, mangás, progresso, episódio importado, lidos); backup inválido mostra “não é um backup do Banana Ani” e preserva dados; retorno ao acento banana e às configurações finais; backup automático inicial e manual em `<userData>/backups`, lista ordenada, restauração pela interface com diálogo, preservação de dados e backups existentes |
| T — Atualizações de mangás | 50 | Item Atualizações abre `#/atualizacoes`; verificação encontra 50203 (1 não visto, badge 1 fora de `.nav-badge`/`nav-item`); card “Novos capítulos” na home; abrir pelo card/lista não marca como visto; abrir pelo item marca como visto; nova verificação encontra 50204; “Marcar como visto” por mangá; nova verificação encontra 50103; “Marcar tudo como visto” zera resumo, lista e badge |
| U — Catálogo e busca | 51 | Ordenações por ano, A–Z e nota; URLs e títulos; filtro Ação combinado com ordenação; “Limpar filtros”; busca com filtro de gênero e ordenação preservando consulta/tag/sort; estado vazio em Comédia; destaque `<mark class="search-hit">` para “Estelar” (101) e “Vento” (501); aba de mangás |
| V — Cache e link direto do leitor | 11 | Link direto `#/manga/502/capitulo/50201` carrega 3 páginas e título da janela “Capítulo 1 — Primeira aula — Escola Mágica — Banana Ani”; pré-carregamento das 3 páginas; arquivos em `manga-pages/`; reabertura usa cache local **sem requisições de página à rede**; imagens via `banana-media://page/` |
| W — Checagem de nova versão e servidor | 58 | Automática: manifesto `1.6.0` sobre app `1.5.3` via `BANANAANI_UPDATE_URL` gera banner global (“Atualização disponível”, versões, botões) e status em Configurações; banner persiste em outras telas; “Baixar atualização” abre URL no navegador externo; “Ver detalhes” navega para `#/atualizacoes`; “Agora não” dispensa. Página Atualizações mostra seção “Aplicativo” com versão instalada `Banana Ani 1.5.3`, origem do servidor, notas em bloco próprio (`UpdateNotes`), data e “Abrir página de download”. Manual: “Verificar atualizações” com `1.6.0` mostra toast, status `available`, notas e metadados (tamanho/SHA-256); com `1.5.3` fica `up-to-date` sem toast/banner; HTTP 500 vira `error` sem toast. **Servidor em Configurações:** sem URL no ambiente build (`app.isPackaged=false`) o status é `not-configured` e não há botão de download; campo aceita digitação; URL HTTP fora de loopback (`http://example.test/latest.json`) é rejeitada com “Use HTTPS…” e não é salva; URL local do manifesto é aceita e salva em `settings.updateServerUrl`; salvar dispara nova checagem e encontra `1.6.0`, exibindo “Configurações do aplicativo” como origem; limpar remove a URL e volta a `not-configured` |
| X — Downloads offline | 92 | Modal de download por episódio (qualidades e preferência mhd), download MP4 1011 (`video.mp4`, bytes/progresso, selo Offline), download HLS 2011 (`index.m3u8` + 4 segmentos locais sem URLs HTTP), episódio 3012 indisponível desabilita confirmação, falha de mídia 3011 apaga pasta e mostra erro, página `#/downloads` (resumo, espaço livre, filtros e contagens, retry até concluir, remover), reprodução offline MP4 e HLS sem requisição de mídia ao servidor, `getStream` offline com uma qualidade e sem legendas, cancelamento de download atrasado 1021 apaga pasta/item |
| Y — Ferramentas de episódios | 40 | Busca por número (2) e título (Portal), filtro “Não assistidos” (combinável com busca), estado vazio e limpar filtros, botão “Próximo não assistido” com realce temporário até sumir, marcar/desmarcar episódio, marcar/desmarcar temporada inteira no anime 104 com contagem singular e histórico refletindo 4011 |
| Z — Estatísticas do perfil | 8 | Página de perfil recarregada com contexto sincronizado; estatísticas de semana/mês, top 5 animes por tempo, episódios concluídos/em andamento, histórico e progresso de mangás (4 capítulos, 2 concluídos; 2 mangás, 1 em leitura) batendo com o banco |
| AA — Mini player | 15 | Retomada do episódio 1012 em 4 s salva ao voltar; mini player abre em nova janela na rota `/assistir/1012?anime=101&mini=1&t=4` sempre no topo (`floating`), esvazia o player principal, aplica modo compacto sem botão de mini nem toasts, reproduz do tempo informado; fechar encerra a janela compacta mantendo a principal na página do anime |
| AB — Atalhos, mouse e última tela | 14 | `Ctrl+K` e `/` focam e selecionam a busca global (fora de campos de texto; `/` digitado dentro do campo funciona), `Ctrl+K` é ignorado durante gravação de atalho; botões Voltar/Avançar do mouse navegam entre Catálogo e Mangás; última tela gravada em `bananaani:lastScreen:v1`, player não sobrescreve, retomada do episódio 1021 e atualização da última tela ao voltar do player |
| AC — Opções do leitor e marcadores | 37 | Painel de opções inicia fechado e abre pelo botão; ajuste de página livre/largura/altura; RTL; brilho 130%; filtros sépia/cinza/alto contraste/quente/nenhum; espaçamento webtoon 24 px; persistência em `bananaani:mangaReaderPrefs:v1`; modo página única com navegação e indicador; marcador por capítulo (marcar, rótulo, persistência zero-based, pular, remover), restauração de padrões e migração das preferências legadas `tomapc:mangaReaderPrefs:v1` preservando zoom 120% |
| AD — Virtualização e cache | 13 | Temporada longa 4102 com 45 episódios: grade virtualizada (espaçadores) e rolagem até o episódio 104045; mangá 503 com 61 capítulos: contador e lista virtualizada com rolagem até 50361; cache de páginas do capítulo 50101 é limpo, recarregado e regravado em disco |
| AE — Armazenamento e limpeza seletiva | 40 | Resumo de armazenamento (usado e livre no disco), lista das 6 categorias na ordem, “Outros” protegido sem botão Limpar e bloqueado pela API (`NOT_ALLOWED`, mensagem exata), botões de limpar acompanham o uso, confirmação/cancelamento e limpeza de downloads (banco, disco e página), páginas de mangá (disco), capas/cache do Chromium (redução do cache) e preservação de histórico, favoritos, mangás, backups e configurações |
| AF — Backup manual/restauração, toggles, auto-skip e players externos | 64 | Backup automático inicial e bloco de backup automático; criação manual com toast/nome, payload Banana Ani sem token com histórico/favoritos/mangás/progresso/aberturas; topo da lista e restauração com diálogo primário preservando dados e backups; toggles de backup automático/frequência, bandeja, notificações nativas (padrão `false`, só ligando o toggle é que passa a exibir) e lembrar última tela; abertura 1–8 s do anime 103, auto-skip com HUD e toast “Desfazer”, restauração da posição sem re-disparo no mesmo episódio, remoção da abertura; API de players externos (VLC disponível/MPV ausente no ambiente, ambos indisponíveis com caminhos vazios via env), painel com status, erros exatos para “auto” e VLC, persistência de `externalPlayer`, restauração do ambiente e estado final padrão |

### 3.4 Resultado final

| Métrica | Valor |
| --- | --- |
| Resultado | **PASS** — 1347/1347, 0 falhas |
| Duração | 208,1 s |
| Grupos | 36 (A–AF, com G2–G5) |
| Logs inesperados | 0 |
| Erros de página | 0 |
| Vazamento de token | `false` |
| Logs permitidos | Avisos de CSP do Electron, depreciação de `safeStorage` no Electron 45, mensagens do depurador do Playwright e `Failed to load resource: ... 500` dos cenários de erro |

### 3.5 Teste manual da sessão real

O E2E não automatiza o hCaptcha nem usa credenciais reais. Para validar com a API oficial: abra o app normalmente, faça login (ou crie uma conta) na tela inicial e confira catálogo, detalhes, player e leitura de mangás. A partir da 1.5.3 os capítulos de mangás usam o contrato v3 oficial (`GET /v3/mangas/:id/chapters?order=asc|desc&limit=100&offset=`, com `asc` até offset 1000 e complemento `desc` até offset 1000 quando ainda houver `has_more`); a validação final contra a API oficial depende de uma conta real e do hCaptcha preenchido pelo usuário. A partir da 1.5.2 episódios e streaming usam o contrato v3 oficial (`GET /v3/seasons/:id/episodes?order=&limit=25&offset=` e `GET /v3/episodes/:id/stream`). A partir da 1.5.1 o login e o cadastro usam o contrato v3 oficial (`/v3/auth/login`, `/v3/auth/register`, `/v3/auth/session` e `/v3/auth/refresh`). Sessões antigas salvas por 1.4.x/1.5.0 (só com `token`) continuam sendo validadas por `/tokenlogin/` sem deslogar em falha de rede/servidor, e usam os endpoints legados de episódios/stream/capítulos como compatibilidade quando a API v3 recusa o token antigo. Se o servidor exigir o campo `proof` no refresh (gerado no APK por biblioteca nativa indisponível no desktop), a renovação é recusada e o app pede novo login.

Na migração do TomaPC 1.3.0, histórico/favoritos/mangás/configurações do SQLite são preservados, mas **o login precisa ser refeito**: no teste real o token criptografado em `session.json` não pôde ser descriptografado pelo app novo (`Error while decrypting the ciphertext provided to safeStorage.decryptString.`), então a tela inicial correta é a de login do Banana Ani; depois de entrar, confirme os dados e o servidor ativo (`source: build`, manifesto `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`). Chaves antigas de `Local Storage` só migram se estiverem na mesma origem local (porta aleatória), então reajuste preferências do leitor se necessário. O teste de atualização real em cópia instalada deve usar backup prévio e pode ser conferido pelo marcador `bananaani-install.json`, pela versão exibida e pelo log `install-<versão>.log`.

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

- **10 telas** (`home`, `catalog`, `search`, `mangas`, `manga-detail`, `manga-reader`, `anime`, `updates`, `settings`, `player`) no plano de cada perfil, mais login nos perfis `desktop-1440x900`, `laptop-1366x768-dpi150` e `minimum-1024x768`, e captura extra `settings-updates` (checagem manual com manifesto `1.6.0`, banner global e seção de atualizações) no desktop;
- em cada tela: tela pronta, ausência de estouro horizontal (documento, conteúdo e elementos soltos), idioma `pt-BR`, controles interativos com nome acessível, imagens visíveis com `alt` e sem erro de carregamento, contraste mínimo WCAG AA (4,5:1 texto normal; 3:1 texto grande) e foco visível ao navegar por Tab na tela inicial e no login (widget externo do hCaptcha é ignorado).

Opções úteis:

```powershell
npm run test:visual
npm run test:visual -- --profiles=desktop-1440x900,minimum-1024x768 --screens=home,player
$env:VISUAL_QA_PUBLISH = '0'; npm run test:visual; Remove-Item Env:VISUAL_QA_PUBLISH
```

Quando tudo passa, as capturas selecionadas e o `visual-qa.json` são copiados para `docs/evidencias/visual-qa/` (pasta ignorada pelo Git). Com `VISUAL_QA_PUBLISH=0`, nada é copiado para o projeto. Artefatos completos ficam em `%TEMP%\opencode\visual-qa\`.

**Resultado 1.5.3:** PASS **336/336** em **69,1 s** no build 1.5.3; telas revisadas visualmente (tema escuro, acento banana `#ffd43b`, logo banana + play, contraste AA, sem overflow). A tela de login cobre os campos e o hCaptcha.

## 5. Smoke do pacote empacotado (`npm run test:installed`)

O script `scripts/smoke-installed.mjs` testa o executável empacotado (por padrão `release/win-unpacked-BananaAni-1.5.3/BananaAni.exe`; aceita outro caminho como argumento) com dados isolados em `%TEMP%\opencode\installed-smoke`.

Pré-requisitos:
1. `npm run test:e2e` executado antes — o smoke copia a sessão criptografada e a biblioteca local de `%TEMP%\opencode\e2e\run\userdata` (limpando o cache de respostas e recalculando as expectativas a partir do SQLite real);
2. `out/`/pacote atualizado; o caminho padrão pode ser sobrescrito: `node scripts/smoke-installed.mjs "release\win-unpacked-BananaAni-1.5.3\BananaAni.exe"`.

As **21 verificações** cobrem:

1. primeira execução limpa sem sessão (bootstrap com perfil nulo, tela de login visível, criação de `banana-ani.db`, ausência de `session.json` antes do login);
2. segunda execução com sessão persistida criptografada (`tokenlogin` no mock, perfil “Testador”), navegação explícita para a Home (o E2E termina em Configurações e o app restaura a última tela por padrão, então o smoke clica em “Início” depois da restauração), home renderizada, destaque carregado, “Continuar assistindo” com um cartão por anime, badge de favoritos restaurado, SQLite entregando histórico/favoritos, preferências padrão (atalho Espaço, volume 0,8) e catálogo local indexado (30 itens, 24 na página);
3. reprodução MP4 real no player empacotado: retomada do episódio 1021 na posição salva (640×360), pausa via Espaço e gravação do progresso no SQLite;
4. leitura de mangás no pacote: feed com 4 cards, detalhe do mangá 501 com 2 capítulos Tomato Animes, ausência do aviso de leitor indisponível, abertura do capítulo 50101 com 3 páginas carregadas; detalhe do mangá 502 com 2 capítulos MangaDex e abertura do capítulo 50201 com 3 páginas carregadas.

**Resultado 1.5.3:** PASS **21/21** no pacote `release/win-unpacked-BananaAni-1.5.3/BananaAni.exe` (21 arquivos, 329.712.876 bytes). O resultado fica em `%TEMP%\opencode\installed-smoke\packaged-smoke-result.json`.

### 5.1 Validação visual da barra de tarefas (1.5.3)

Além do smoke, o pacote 1.5.3 foi aberto em uma janela real com dados isolados (`BANANAANI_USER_DATA=%TEMP%\opencode\icon-window-test-153`, `BANANAANI_API_BASE=http://127.0.0.1:9`), o `BananaAni.exe` empacotado em primeiro plano e a barra de tarefas capturada (`%TEMP%\opencode\taskbar-153.png` e o recorte ampliado `taskbar-153-zoom.png`; cópias locais em `docs/evidencias/taskbar-1.5.3*.png`, ignoradas pelo Git). O botão do app apareceu com o ícone banana + play (não o ícone padrão do Electron), confirmando o novo AUMID `com.bananaani.pc.app` e o `resources/icon.ico` no pacote. A validação de atalhos com `AppUserModelID` no Menu Iniciar/Área de Trabalho depende de uma instalação real do `BananaAni-Setup-1.5.3.exe` (não foi instalada nesta rodada para não tocar em `%LOCALAPPDATA%\Programs\Banana Ani` nem em `%APPDATA%\Banana Ani`); o `build/installer.iss` foi conferido com `AppUserModelID: "{#MyAppAumid}"` nos dois atalhos.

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

# Requer o pacote em release/win-unpacked-BananaAni-1.5.3 (veja docs/BUILD.md)
npm run test:installed
```

> O E2E e o QA visual usam `out/`; rode `npm run build` após qualquer alteração de código. O smoke usa o pacote empacotado e depende dos dados gerados pelo E2E. Nenhum teste altera a instalação real nem `%APPDATA%` do usuário porque `BANANAANI_USER_DATA` isola os dados em `%TEMP%`.
