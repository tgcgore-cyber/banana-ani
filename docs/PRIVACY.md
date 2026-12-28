# Política de privacidade — Banana Ani

Última atualização: 28 de dezembro de 2026 — versão 1.5.3.

O Banana Ani é um cliente desktop **independente e não oficial** para Windows. O projeto não opera servidores próprios de conta, catálogo, telemetria ou anúncios e não coleta dados pessoais para si.

## Dados guardados neste computador

O aplicativo grava apenas dados locais, na pasta `%APPDATA%\Banana Ani`:

- `banana-ani.db` (SQLite): catálogo indexado, histórico, favoritos, progresso de leitura, preferências, fila de downloads, cache de respostas e a chave `notification_dedupe` (até 200 chaves de notificações já exibidas, com expiração de 30 dias);
- `session.json`: sessão de login criptografada com o armazenamento seguro do sistema operacional (DPAPI/Electron `safeStorage`), incluindo access token, refresh token, `session_id`, expiração e modelo de dispositivo quando a sessão usa a autenticação v3;
- `Local Storage` e `Preferences`: preferências da interface (por exemplo, aviso de atualização dispensado, preferências do leitor de mangá, marcadores de página e última tela visitada);
- `manga-pages/`: cache local das páginas de mangá já lidas;
- `downloads/`: episódios baixados manualmente para reprodução offline;
- `backups/`: backups automáticos (rotativos) e manuais criados pelo próprio aplicativo;
- `Cache` e demais pastas de cache do Chromium: capas e recursos de interface, que podem ser limpos em **Configurações → Armazenamento**.

O backup exportado pelo aplicativo e os backups locais são arquivos JSON e **não incluem token, sessão ou senha**. Notificações nativas, bandeja e controles de mídia do Windows são integrações locais e não enviam dados. As notificações nativas vêm **desligadas por padrão**; quando o usuário as ativa, são silenciosas, só aparecem com o aplicativo em segundo plano, agrupam capítulos novos em um único aviso e não repetem o mesmo aviso (a chave de deduplicação fica no SQLite local). A desinstalação remove o programa, mas preserva a pasta de dados; o usuário pode apagá-la manualmente ou limpar categorias específicas em **Configurações → Armazenamento** (a categoria “Outros”, que inclui backups e configurações, é protegida).

## Conexões de rede

O Banana Ani só se comunica com os serviços abaixo, sempre por HTTPS:

| Serviço | Endereço | Quando | Finalidade |
| --- | --- | --- | --- |
| API oficial do Tomato Animes | `https://prod-api.tomatoanimes.com` e CDN `https://cdn.tomatoanimes.com` | Login, cadastro, validação e renovação de sessão (`/v3/auth/*`, `/tokenlogin/` para sessões antigas), catálogo, episódios e streaming (API v3: `/v3/seasons/*/episodes`, `/v3/episodes/*/stream`), mangás e capas (API v3 de capítulos: `/v3/mangas/*/chapters`) | Autenticar com a conta do próprio usuário e obter o conteúdo oficial solicitado |
| hCaptcha | `https://*.hcaptcha.com` | Login e cadastro | Desafio de verificação usado pelo login oficial; sujeito às políticas do hCaptcha |
| MangaDex | `https://api.mangadex.org` e servidores de imagem indicados pela API | Ao abrir capítulos de mangá cuja fonte é o MangaDex | Obter capítulos e páginas públicas |
| Atualizações do Banana Ani | `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json` e `https://github.com/tgcgore-cyber/banana-ani-updates/releases/...` | Checagem automática de versão (~4 s após abrir, a cada 6 h e ao voltar o foco após 30 min) e download do instalador quando há versão nova | Verificar e baixar atualizações; a checagem envia apenas a requisição HTTP comum (IP, user agent e cabeçalhos padrão) |

As páginas do Tomato Animes, do repositório de atualizações e de download só são abertas no navegador padrão quando o usuário clica em um botão correspondente. O aplicativo não envia dados para outros sistemas além dos listados acima.

O usuário pode desligar a checagem automática de atualizações em **Configurações → Atualizações do aplicativo** (a checagem manual continua disponível), ativar ou desativar notificações nativas (elas já vêm desligadas por padrão) e backups automáticos, e limpar o cache de mangás pelo próprio leitor ou em **Configurações → Armazenamento**. A reprodução offline e o player externo usam os arquivos baixados localmente ou as mesmas fontes oficiais já listadas; o VLC/MPV é aberto localmente com a URL do stream ou o arquivo baixado, sem serviços adicionais do projeto.

## Credenciais e sessão

E-mail, senha e tokens são usados somente para autenticar na API oficial do Tomato Animes. A senha não é armazenada. O access token e o refresh token são mantidos em memória durante a sessão e persistidos criptografados em `session.json`; eles nunca são incluídos em backups, diagnósticos copiados ou enviados ao servidor de atualizações do projeto. O diagnóstico copiado pelo Perfil omite tokens, senha e cabeçalhos de autorização.

## Compartilhamento e direitos

O projeto não vende, aluga nem compartilha dados pessoais. Como o app é um cliente dos serviços citados, o tratamento feito por eles segue as políticas de cada um (Tomato Animes, hCaptcha, MangaDex e GitHub). Para exercer direitos ou tirar dúvidas, abra uma issue em [`github.com/tgcgore-cyber/banana-ani`](https://github.com/tgcgore-cyber/banana-ani/issues) ou remova os dados locais descritos acima.

## Alterações

Mudanças nesta política serão registradas no histórico público do repositório do projeto. A versão vigente acompanha a documentação da versão distribuída.
