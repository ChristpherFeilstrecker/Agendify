# Agendify

Sistema de agendamento multi-empresa para salões de beleza (cabeleireiro, manicure, pedicure): o cliente agenda pelo link `/<empresa>` enviado no WhatsApp, e cada empresa gerencia profissionais, serviços, agenda e financeiro no admin `/admin/<empresa>`.

## Estrutura

```text
agendify/
├─ api/        # Node + Express + TypeScript, fala com o Supabase (service_role só no servidor)
├─ web/        # React + Vite + TypeScript (cliente + admin)
├─ supabase/   # script do banco (já rodado no Supabase)
└─ docs/       # especificação, desenho da API e revisão do banco
```

## Status

- **Banco:** pronto no Supabase (11 tabelas, incluindo `historico_chat`), rodado com sucesso em 2026-12-05.
- **RLS:** desligado por enquanto (rodado com “Run without RLS”); ativar com políticas quando a API/auth estiver fechada. A API usa a `service_role` apenas no servidor e nunca expõe essa chave no front.
- **API e web:** primeira versão funcional (fluxo do cliente + admin básico). WhatsApp: fila de confirmação/lembretes pelo número de cada empresa implementada (script `supabase/02-whatsapp.sql`); falta conectar o número na Meta e aprovar os templates. Pendentes: painel master do Christopher, upload de imagens, RLS.

## Como rodar localmente

Pré-requisitos: Node 20+ e um projeto Supabase com o script de `supabase/01-banco-supabase.sql` já rodado.

### 1. API

```bash
cd api
cp .env.example .env   # preencha SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e JWT_SECRET
npm install
npm run dev            # http://localhost:3000  (GET /health)
```

### 2. Web

```bash
cd web
cp .env.example .env   # VITE_API_URL=http://localhost:3000
npm install
npm run dev            # http://localhost:5173
```

Na raiz também há atalhos: `npm run dev:api`, `npm run dev:web`, `npm run build`.

## Variáveis de ambiente

API (`api/.env`): `PORT`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (secreta, só servidor), `JWT_SECRET`, `CORS_ORIGIN`.

Web (`web/.env`): `VITE_API_URL` (URL pública da API; nenhuma chave secreta vai para o front).

Nunca commite `.env` nem chaves reais — use os `.env.example` como modelo.

## Fluxo do cliente

1. Abre `/<empresa>` — a API traz nome, logo e cores da empresa.
2. Login só com nome + telefone (máscara `(11) 99999-9999`); o telefone é a chave: na primeira vez cria o cliente, depois reutiliza o mesmo cadastro.
3. Em `/servicos/<empresa>` escolhe o profissional e, na mesma página, o serviço dele.
4. Em `/agendamento/<empresa>` escolhe dia e horário livre; o agendamento bloqueia exatamente a duração do serviço.
5. Em `/meus-agendamentos/<empresa>` vê os agendamentos e pode pagar via Pix (QR Code + copia e cola cadastrados pela empresa; o valor é digitado no app do banco).

## Admin

`/admin/<empresa>` com usuário + senha (JWT). Master da empresa vê tudo; profissional vê a agenda dele e, conforme as permissões, outros profissionais e o financeiro. Abas: Agenda, Profissionais, Serviços, Financeiro, Perfil da empresa e Suporte (`historico_chat`).
