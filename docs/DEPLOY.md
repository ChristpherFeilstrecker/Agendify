# Publicar o Agendify grátis (Render + GitHub)

Objetivo: ver o site funcionando com link público, sem rodar nada
no PC. O Render conecta no GitHub e publica de novo a cada push
na branch `main`.

## O que é grátis aqui

- **API** (`agendify-api`): serviço web gratuito do Render.
  Dorme após 15 minutos sem uso e demora cerca de 1 minuto para
  acordar na primeira chamada. Bom para teste; para produção,
  o plano pago inicial remove o sono.
- **Front** (`agendify-web`): site estático gratuito.
- **Banco**: continua no Supabase gratuito.
- Sem cartão de crédito para começar.

## Passo a passo

1. Rode antes os scripts do banco no Supabase, incluindo o
   `07-seed-teste.sql` (trocando as senhas marcadas no arquivo).
2. Crie a conta no Render entrando com o GitHub.
3. No Render: **New → Blueprint** → selecione o repositório
   `Agendify`. Ele lê o `render.yaml` da raiz e cria os dois
   serviços.
4. Quando pedir as variáveis secretas, cole a
   `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Settings → API Keys).
   Ela fica só no painel do Render.
5. Depois do primeiro deploy, anote as duas URLs
   (algo como `agendify-api.onrender.com` e
   `agendify-web.onrender.com`) e ajuste:
   - Na **API**: `CORS_ORIGIN` e `PUBLIC_WEB_URL` = URL do site.
   - No **site**: `VITE_API_URL` = URL da API.
   Salvar variável no Render dispara um novo deploy.
6. Abra a URL do site com `/salao-teste` no final para testar o
   fluxo da cliente, `/admin/salao-teste` para o admin do salão
   e `/master` para o painel geral.

## Observações

- A primeira abertura depois de um tempo parado pode demorar
  cerca de 1 minuto (a API gratuita dorme). É normal no teste.
- O webhook do WhatsApp usa a URL pública da API
  (`/api/whatsapp/webhook`). Em produção, use um plano sem sono
  para não atrasar confirmações e lembretes.
- Nunca coloque a `service_role` no GitHub nem no chat.
