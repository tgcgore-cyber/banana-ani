# Política de privacidade — Banana Ani

Última atualização: 25 de dezembro de 2026 — versão 1.4.5.

O Banana Ani é um cliente desktop **independente e não oficial** para Windows. O projeto não opera servidores próprios de conta, catálogo, telemetria ou anúncios e não coleta dados pessoais para si.

## Dados guardados neste computador

O aplicativo grava apenas dados locais, na pasta `%APPDATA%\Banana Ani`:

- `banana-ani.db` (SQLite): catálogo indexado, histórico, favoritos, progresso de leitura, preferências e cache de respostas;
- `session.json`: sessão de login criptografada com o armazenamento seguro do sistema operacional (DPAPI/Electron `safeStorage`);
- `Local Storage` e `Preferences`: preferências da interface (por exemplo, aviso de atualização dispensado);
- `manga-pages/`: cache local das páginas de mangá já lidas.

O backup exportado pelo aplicativo é um arquivo JSON escolhido pelo usuário e **não inclui token, sessão ou senha**. A desinstalação remove o programa, mas preserva a pasta de dados; o usuário pode apagá-la manualmente.

## Conexões de rede

O Banana Ani só se comunica com os serviços abaixo, sempre por HTTPS:

| Serviço | Endereço | Quando | Finalidade |
| --- | --- | --- | --- |
| API oficial do Tomato Animes | `https://prod-api.tomatoanimes.com` e CDN `https://cdn.tomatoanimes.com` | Login, cadastro, catálogo, episódios, mangás e capas | Autenticar com a conta do próprio usuário e obter o conteúdo oficial solicitado |
| hCaptcha | `https://*.hcaptcha.com` | Login e cadastro | Desafio de verificação usado pelo login oficial; sujeito às políticas do hCaptcha |
| MangaDex | `https://api.mangadex.org` e servidores de imagem indicados pela API | Ao abrir capítulos de mangá cuja fonte é o MangaDex | Obter capítulos e páginas públicas |
| Atualizações do Banana Ani | `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json` e `https://github.com/tgcgore-cyber/banana-ani-updates/releases/...` | Checagem automática de versão (~4 s após abrir, a cada 6 h e ao voltar o foco após 30 min) e download do instalador quando há versão nova | Verificar e baixar atualizações; a checagem envia apenas a requisição HTTP comum (IP, user agent e cabeçalhos padrão) |

As páginas do Tomato Animes, do repositório de atualizações e de download só são abertas no navegador padrão quando o usuário clica em um botão correspondente. O aplicativo não envia dados para outros sistemas além dos listados acima.

O usuário pode desligar a checagem automática de atualizações em **Configurações → Atualizações do aplicativo** (a checagem manual continua disponível) e pode limpar o cache de mangás pelo próprio leitor.

## Credenciais e sessão

E-mail, senha e token são usados somente para autenticar na API oficial do Tomato Animes. A senha não é armazenada. O token é mantido em memória durante a sessão e persistido criptografado em `session.json`; ele nunca é incluído em backups, diagnósticos copiados ou enviado ao servidor de atualizações do projeto. O diagnóstico copiado pelo Perfil omite token, senha e cabeçalhos de autorização.

## Compartilhamento e direitos

O projeto não vende, aluga nem compartilha dados pessoais. Como o app é um cliente dos serviços citados, o tratamento feito por eles segue as políticas de cada um (Tomato Animes, hCaptcha, MangaDex e GitHub). Para exercer direitos ou tirar dúvidas, abra uma issue em [`github.com/tgcgore-cyber/banana-ani`](https://github.com/tgcgore-cyber/banana-ani/issues) ou remova os dados locais descritos acima.

## Alterações

Mudanças nesta política serão registradas no histórico público do repositório do projeto. A versão vigente acompanha a documentação da versão distribuída.
