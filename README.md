# AI Paid Manager powered by Blip · Copilot de Marketing

> Antigo ReadyAI. Identificadores internos (prefixo do banco `readyai-app:`, chaves do navegador `readyai_*`, slug padrão `readyai-<empresa>`) foram mantidos de propósito para não perder dados nem sessões.

Painel de marketing multicanal com um copilot conversacional.

- **Dados reais:** Meta Ads pela Marketing API (token de acesso), Google Ads pela API oficial do Google Ads (OAuth do próprio app) e ChatGPT Ads pela API de anúncios da OpenAI (chave da conta).
- **Copilot:** conversa usando Claude (Anthropic), ChatGPT (OpenAI) ou Groq com a chave de API da própria pessoa.
- Sem contas conectadas, o painel mostra dados de exemplo, com um aviso no topo.

## Estrutura

```
public/index.html   app completo (React via CDN, sem build)
api/chat.js         conversa do copilot -> Anthropic, OpenAI ou Groq
api/meta.js         Meta Ads -> Graph API v25 (contas, campanhas, 30 dias, semana, período anterior)
api/metamcp.js      Meta Ads -> MCP oficial da Meta (mcp.facebook.com/ads), mesmo formato do meta.js
api/google.js       Google Ads -> API oficial (status, autorização, contas, campanhas, desconectar)
api/google-callback.js  retorno do login do Google (guarda a autorização do cliente)
api/chatgptads.js   ChatGPT Ads -> API de anúncios da OpenAI (conta, campanhas, conversões e vendas)
api/_gads.js        OAuth e consultas GAQL à API do Google Ads (não vira rota)
api/_mcp.js         cliente MCP usado pelas rotas (não vira rota)
api/auth.js         login, sessão e aceite do convite
api/clients.js      cadastro de clientes: criar (com convite por e-mail), editar, excluir, reenviar convite
api/_store.js       banco (Upstash Redis), senhas, sessões e envio de e-mail (Resend)
vercel.json         config da Vercel (pasta public + timeout das funções)
```

Não há dependências para instalar.

## Banco e e-mail (convites)

Com o banco configurado, os clientes ficam no servidor. Cada pessoa entra do próprio computador, e o cadastro de um novo cliente envia um convite por e-mail.

**Como funciona o convite**
1. A gestora cria o cliente no console. O app envia um e-mail com o botão **Aceitar convite e criar senha**. O link vale 7 dias.
2. A pessoa abre o link, cria a senha e já entra na plataforma.
3. O console recebe o aceite: a lista se atualiza a cada 20 segundos e quando você volta para a aba. O cliente passa de "Convite enviado" para "Ativo", aparece "Aceito hoje, 10:01" e um aviso na tela. Com `NOTIFY_EMAIL` configurado, a gestora também recebe um e-mail.
4. Na ficha do cliente dá para **reenviar o convite** (gera um link novo e invalida o anterior), copiar o link quando o e-mail não sai e gerar uma senha temporária.
5. **Excluir cliente:** pelo ícone de lixeira na lista ou no fim da ficha, sempre com confirmação. Remove o acesso, as contas conectadas e o convite pendente.

**Configurar na Vercel**
1. **Banco:** em *Storage* (ou *Marketplace*), adicione **Upstash for Redis** e conecte ao projeto. Ele cria `KV_REST_API_URL` e `KV_REST_API_TOKEN`.
2. **E-mail:** crie uma conta no [Resend](https://resend.com) e gere uma API key. Na Vercel, crie `RESEND_API_KEY`.
3. **Remetente:**
   - Sem domínio verificado, o Resend usa `onboarding@resend.dev`, que **só entrega para o e-mail da sua própria conta do Resend**. Serve para testar com você mesma.
   - Para enviar a clientes, verifique um domínio no Resend (registros DNS) e crie `RESEND_FROM`, por exemplo `AI Paid Manager <convites@seudominio.com.br>`.
4. Faça um **Redeploy** depois de criar as variáveis.

| Variável | Obrigatória | Para quê |
|---|---|---|
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Sim | Banco (criadas pela integração do Upstash) |
| `RESEND_API_KEY` | Para enviar e-mail | Envio dos convites |
| `RESEND_FROM` | Para enviar a clientes | Remetente com domínio verificado |
| `SESSION_SECRET` | Recomendada | Assina as sessões (texto longo aleatório) |
| `ADMIN_PASSWORD` | Recomendada | Troca a senha da gestora (`ADMIN_EMAIL` troca o e-mail) |
| `APP_URL` | Opcional | Endereço usado no link do convite (padrão: o domínio da Vercel) |
| `NOTIFY_EMAIL` | Opcional | Recebe um e-mail quando um cliente aceita o convite |
| `RESEND_REPLY_TO` | Opcional | Endereço de resposta dos convites |

**Clientes antigos:** os cadastros feitos antes do banco ficam no navegador de quem cadastrou. Ao entrar no console com o banco ativo, aparece **Importar para o banco**, que leva senhas e contas conectadas sem enviar e-mail.

Sem banco, o app continua funcionando no modo local, com o aviso "Modo local" no console.

## Passo a passo: novo cliente com dados reais

1. Entre como admin (`admin@metrikabr.com`, ou o valor de `ADMIN_EMAIL`) e clique em **Novo cliente**. Informe empresa, gestor, e-mail, meta de ROAS e plano.
2. Na gaveta do cliente, clique em **Conectar contas deste cliente**. A plataforma abre como esse cliente, direto em Integrações.
3. **Meta Ads → Conectar:** cole o token, clique em *Validar e buscar contas*, escolha a conta de anúncio e clique em *Conectar conta*.
4. **Google Ads → Conectar:** clique em *Autorizar no Google*.
   - Abre uma janela do Google: quem tem acesso à conta faz o login e libera o acesso. A janela fecha sozinha.
   - As contas aparecem na gaveta (subcontas de MCC aparecem como "via MCC"). Escolha a conta e clique em *Conectar conta*.
5. O topo passa a mostrar **Dados reais** com as contas conectadas. Painel, campanhas, insights e copilot usam esses números.

### Meta: Marketing API ou MCP da Meta

Na conexão da Meta há duas formas, com o mesmo token:

- **Marketing API:** o servidor lê a Graph API v25. O token precisa de `ads_read`.
- **MCP da Meta:** o servidor chama o MCP oficial em `https://mcp.facebook.com/ads`, com o token no cabeçalho `Authorization: Bearer`, como a Meta documenta para integrações programáticas.
  - O token precisa de `ads_mcp_management` e `ads_read`.
  - Pelo MCP, a receita é calculada como investimento × ROAS de compras.
  - Campanhas de conversa ou lead usam o resultado que o MCP informa.

O painel, a carteira da agência e o copilot funcionam igual nos dois caminhos. Se o MCP recusar um token de usuário do sistema, use a Marketing API.

### Token da Meta

- **Para testar:** no [Graph API Explorer](https://developers.facebook.com/tools/explorer/), escolha um app, adicione a permissão `ads_read` e gere o token. Ele expira em poucas horas.
- **Para uso contínuo:** no Business Manager, em Configurações do negócio › Usuários do sistema, crie um usuário do sistema, dê acesso às contas de anúncio e gere um token com `ads_read`. Esse token não expira.

### Google Ads (API oficial)

O app fala direto com a API do Google Ads (REST, versão em `GOOGLE_ADS_API_VERSION`, padrão `v26`), com o login do Google feito pelo próprio app. A autorização de cada cliente (refresh token) fica só no banco, na chave `gads:<id do cliente>`, e nunca vai para o navegador. *Desconectar* apaga do banco e revoga no Google.

**Configurar no Google Cloud** (projeto do app):
1. Ative a **Google Ads API** e peça o acesso **Explorer** em *Google Ads API → Níveis de acesso*. Sem ele, a API só funciona com contas de teste. Desde setembro de 2026 não é preciso developer token nem conta MCC.
2. Em *Google Auth Platform*: Branding com os links de `/privacidade` e `/termos`, público **Externo**, escopo `https://www.googleapis.com/auth/adwords`.
3. Crie um cliente OAuth **Aplicativo da Web** com o redirecionamento `https://www.metrikabr.com/api/google-callback` (e `http://localhost:3000/api/google-callback` para testes).
4. Na Vercel: `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`. Opcionais: `GOOGLE_REDIRECT_URI` (se o endereço de retorno for outro), `GOOGLE_ADS_API_VERSION` e `GOOGLE_ADS_DEVELOPER_TOKEN` (ignorado pelo Google hoje).

Em modo **Teste**, só os usuários de teste cadastrados no Google Cloud conseguem autorizar, e a autorização expira em 7 dias. Para clientes de verdade, envie o app para verificação na *Central de verificação*.

### ChatGPT Ads (API de anúncios da OpenAI)

O app lê os anúncios dentro do ChatGPT pela API de anúncios da OpenAI (`https://api.ads.openai.com/v1`), com uma chave de API da conta.

1. No [Ads Manager do ChatGPT](https://ads.openai.com/), com um usuário administrador, vá em **Configurações › Geral › Chaves de API** e clique em **Criar nova chave**.
2. No app, em **Integrações › ChatGPT Ads › Conectar**, cole a chave e clique em *Validar chave*. A conta aparece com moeda e fuso. Clique em *Conectar conta*.

- Cada chave vale para **uma conta de anúncio**. Para outra conta, crie outra chave.
- Não é a chave do copilot (platform.openai.com). São chaves diferentes.
- Prefira uma chave com acesso somente leitura: o app só lê, e uma chave completa também permitiria alterar campanhas. A chave fica no cadastro do cliente como o token da Meta.
- Investimento, impressões e cliques vêm de `GET /ad_account/insights` por campanha. Conversões e vendas atribuídas vêm de `POST /conversions/insights` (Pixel e Conversions API da OpenAI). Campanhas sem venda atribuída ficam fora do ROAS e são avaliadas pelo CPA.
- Se a conta não mede conversões, o painel segue com investimento, impressões e cliques e mostra o motivo.
- Contas em outra moeda aparecem na moeda da conta, sem conversão para reais (com aviso).
- `OPENAI_ADS_API_URL` (opcional) troca o endereço da API, para testes.
- No app desktop, ChatGPT Ads não aparece (o desktop mostra só a Meta).

## Agência (plano Scale)

1. Crie o cliente com o plano **Scale** e clique em **Conectar contas deste cliente**.
2. Em **Meta Ads → Conectar**, cole o token e clique em *Validar e buscar contas*.
   - O app mostra todas as contas que o token acessa.
   - Clique em *Conectar carteira*.
3. Em **Carteira de clientes**, cada conta de anúncio aparece como um cliente, na lateral e na tabela.
   - A **Fila de hoje** mostra contas desativadas ou com pagamento pendente, ROAS de 7 dias abaixo de 1,5x, contas sem conversão na semana e oportunidades de escala.
4. Clique numa conta para abrir o painel dela com as campanhas reais. Para trocar de conta, use o seletor do topo.

Use um token de usuário do sistema do Business Manager da agência, com acesso a todas as contas dos clientes.

## App desktop (Windows e Mac): só Meta Ads

O app desktop abre `https://www.metrikabr.com/app` e se identifica com `AIPaidManagerDesktop/<versão>` no user agent. Quando a página detecta essa marca (`DESKTOP_APP` em `public/app/index.html`), ela mostra só a Meta:

- Dados de exemplo, criativos, insights e carteira da agência ficam só com campanhas e contas da Meta.
- Em Integrações, Google Ads e TikTok Ads aparecem como "Em breve", sem botão de conectar. Uma conexão do Google Ads já salva é ignorada no app. "Outras fontes" (Google Analytics 4 e WhatsApp Business) não aparece.
- Textos, sugestões e o prompt do copilot falam só de Meta Ads. O planejamento de mídia não oferece Google nem TikTok.
- A tela de login não oferece cadastro: contas novas são criadas no site.

No navegador, nada muda. Para ver o modo desktop no navegador, troque o user agent no DevTools para algo terminado em `AIPaidManagerDesktop/1.0.1`.

## Criar conta pelo app

A tela de login do site tem "Criar conta grátis", que abre o cadastro com teste grátis (o mesmo `POST /api/signup` da LP, com `source: "app"`). O link `/app/?cadastro` abre direto no cadastro. Precisa do banco configurado: sem ele, o app roda em modo de demonstração e não oferece cadastro.

## Copilot (Claude, ChatGPT ou Groq)

Em Integrações (ou no próprio chat), clique em **Conectar Claude**, **Conectar ChatGPT** ou **Conectar Groq** e cole a chave de API.

- A chave é de cada cliente: fica no cadastro dele (no banco, quando há banco) e não vale para as outras contas, mesmo no mesmo navegador.
- A cada pergunta, o app envia a conversa e os dados da conta aberta para `/api/chat`, que repassa ao provedor.
- Propostas de alteração (pausar, reativar, mudar orçamento) só valem com o clique em **Confirmar**, e por enquanto são simulação.

Onde criar as chaves:
- Claude: https://console.anthropic.com/settings/keys
- ChatGPT: https://platform.openai.com/api-keys
- Groq: https://console.groq.com/keys (modelo padrão `openai/gpt-oss-120b`; o plano gratuito tem limite de requisições por minuto e por dia)

## O que já é real e o que ainda é exemplo

| Parte | Com contas conectadas |
|---|---|
| Investimento, receita, compras/leads/conversas, ROAS, CPA, CTR | Real (Meta e Google) |
| Comparação com os 30 dias anteriores e variação da semana | Real |
| Insights, saúde da conta, recomendações por campanha, copilot | Calculados sobre os dados reais |
| Google Ads: receita e ROAS | Real, pelo valor de conversão. Campanhas sem valor de conversão (ex.: leads) ficam fora do ROAS |
| Gráfico diário, horário, público, região, criativos | Ainda de exemplo (sinalizado na tela) |
| ChatGPT Ads: investimento, cliques, conversões e vendas | Real, pela API de anúncios da OpenAI. Campanhas sem venda atribuída ficam fora do ROAS |
| TikTok Ads | Ainda sem conector |
| Carteira da agência (plano Scale) | Real para a Meta: cada conta de anúncio do token vira um cliente (até 100 contas) |
| Ritmo do mês na carteira | Ainda sem orçamento mensal por cliente |
| Google Ads, TikTok e ChatGPT Ads na carteira | Ainda não entram |
| Pausar e mudar orçamento | Simulação; nada muda nas contas |

Campanhas de leads, conversas ou alcance na Meta não entram no ROAS. Elas são avaliadas pelo custo por resultado.

## Publicar

1. **GitHub:** suba o conteúdo desta pasta (as pastas `public` e `api` e os arquivos da raiz) para o repositório.
2. **Vercel:** importe o repositório com *Framework Preset* **Other** e deixe os comandos de build vazios.

Cada `git push` publica de novo. Para testar localmente: `npm i -g vercel` e depois `vercel dev`.

## Acessos de demonstração (modo local)

O acesso da gestora não fica documentado aqui. Em produção, defina `ADMIN_EMAIL` e `ADMIN_PASSWORD` (como Secret) nas variáveis da Vercel.

| Perfil | E-mail | Senha |
|---|---|---|
| Cliente plano Pro | camila@lojaaurora.com.br | demo123 |
| Cliente plano Starter | marina@studiovitta.com.br | demo123 |
| Agência (plano Scale) | rafael@nortex.com.br | demo123 |

Com o banco ativo, só a gestora entra de cara (com a mesma senha, ou a de `ADMIN_PASSWORD`). Os clientes de demonstração entram depois de importados.

## Limites desta versão

- **Sem banco, tudo fica no navegador.** Sem o Upstash configurado, o app volta ao modo local: clientes, senhas e conexões ficam no localStorage de quem configurou, e não há convite por e-mail.
- **Admin no código.** O acesso da gestora tem senha padrão no código (só o hash). Troque com `ADMIN_PASSWORD` na Vercel.
- **Tokens no banco em texto.** Com banco, o token da Meta, a autorização do Google, a chave do ChatGPT Ads e a chave da IA ficam no cadastro de cada cliente, no Upstash, sem criptografia.
- **Pausar e mudar orçamento continuam simulação.**

## Landing page e teste grátis

- A LP fica em `/` (`public/index.html`) e o app em `/app` (`public/app/index.html`). `/login` e links de convite antigos (`/?convite=...`) redirecionam para `/app/`.
- O cadastro da LP chama `POST /api/signup`: cria o cliente com o plano escolhido e status **pendente** (sem cartão). A pessoa vê "Cadastro recebido" e **não entra** até a gestora aprovar.
- **Aprovação:** o console mostra no topo os cadastros aguardando aprovação, com **Aprovar** e **Recusar** (também na ficha do cliente). Aprovar libera o acesso, começa a contar o teste de 3 dias (`trialEndsAt`) e envia um e-mail de boas-vindas. Recusar mantém a conta bloqueada, sem e-mail; depois dá para excluir.
- **Alerta por e-mail:** cada cadastro novo envia um alerta para `NOTIFY_EMAIL` (aceita vários, separados por vírgula; sem ela, vai para `ADMIN_EMAIL`, se configurado), com um link que abre a ficha no console. O alerta marca e-mail descartável, e-mail pessoal e cadastro de fora do Brasil. Se o alerta não sair, o motivo aparece na ficha do cliente.
- A pessoa recebe um e-mail de "cadastro recebido" e outro quando for liberada. Os dois precisam do Resend com domínio verificado (`RESEND_FROM`); com `onboarding@resend.dev`, o Resend só entrega para o e-mail da própria conta do Resend.
- Quando o teste vence, o login e a sessão são bloqueados com uma mensagem para falar com o comercial. No console, a ficha do cliente tem **+7 dias** e **Virou cliente** (remove o teste). Contas em teste ou pendentes não entram no MRR.
- Limite de 5 cadastros por IP por hora, e um campo escondido contra robôs.
- Variáveis opcionais na Vercel: `TRIAL_DAYS` (padrão 3), `SALES_EMAIL` (contato mostrado quando o teste vence) e `NOTIFY_EMAIL` (recebe o alerta de cada cadastro novo, precisa do Resend).

## SEO e ícones

- Ícones em `public/`: `favicon.ico`, `favicon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` e `site.webmanifest`. Imagens de compartilhamento: `og-image.png` (LP) e `og-agencias.png`.
- Páginas indexáveis: `/`, `/agencias` e as calculadoras grátis em `/calculadoras` (índice), `/calculadora-roas`, `/calculadora-cpa` (CPA, CAC e custo por lead) e `/calculadora-roi` (ROI e ROAS x ROI). O estilo comum das calculadoras fica em `public/lp/tools.css`. Todas com título, descrição, canonical, Open Graph e dados estruturados (schema.org).
- `/app` fica fora do Google (`noindex`). `robots.txt` e `sitemap.xml` estão em `public/`.
- Depois de publicar: cadastre `https://www.metrikabr.com` no Google Search Console e no Bing Webmaster Tools e envie o `sitemap.xml`.
