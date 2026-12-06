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

- **Banco:** 18 tabelas. O script 01 (versão com 11 tabelas) já rodou com sucesso em 2026-12-05; rode também `supabase/02-whatsapp.sql`, `supabase/03-whatsapp-custos-pagamentos.sql`, `supabase/04-whatsapp-janela.sql`, `supabase/05-whatsapp-fechamento.sql` e `supabase/06-botoes-confirmacao.sql` no SQL Editor (nessa ordem).
- **RLS:** desligado por enquanto (rodado com “Run without RLS”); ativar com políticas quando a API/auth estiver fechada. A API usa a `service_role` apenas no servidor e nunca expõe essa chave no front.
- **API e web:** primeira versão funcional (fluxo do cliente + admin básico). WhatsApp: confirmação em todos os planos, com botões [Confirmar presença] e [Não fui eu] (telefone errado cancela e libera o horário); lembretes (1 dia antes e manhã do dia) só no Intermediário/Completo, com botões [Confirmar presença] e [Preciso cancelar], cada lembrete com toggle no admin e contador de uso/custo do mês. Presença confirmada aparece como selo na Agenda. Pagamento da assinatura: aba Pagamento no admin (Pix do Christopher + upload de comprovante) e confirmação manual no painel master (`/master`), com pop-up de aviso para a empresa. Pendentes: conectar os números na Meta e aprovar os templates, upload de imagens (logo/QR), RLS.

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

### 3. Criar o login do master geral (Christopher)

Com os scripts 02 e 03 rodados e o `api/.env` preenchido:

```bash
cd api
npm run criar-master -- <usuario> <email> <senha>
```

Isso grava só o hash bcrypt em `plataforma_admins` (nenhuma senha vai para o repositório). Depois entre em `http://localhost:5173/master`, cadastre seu QR Pix/copia e cola em **Configuração** e confirme os pagamentos das empresas em **Pagamentos**.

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

`/admin/<empresa>` com usuário + senha (JWT). Master da empresa vê tudo; profissional vê a agenda dele e, conforme as permissões, outros profissionais e o financeiro. Abas: Agenda, Profissionais, Serviços, Financeiro, WhatsApp (custos, toggles dos lembretes e contador do mês), Pagamento (mensalidade via Pix + comprovante), Perfil da empresa e Suporte (`historico_chat`). Notificações não lidas (ex.: pagamento confirmado) abrem em pop-up ao entrar.

## Planos e custos de WhatsApp

Referência atual (2026-12-05, em `api/src/config/planos.ts`): Básico R$ 19,90 (só confirmação no WhatsApp, 1 profissional), Intermediário R$ 29,90 (+ lembretes com toggles), Completo R$ 49,00 (+ financeiro e vários profissionais). Na API oficial da Meta (Brasil): 1.000 mensagens de serviço grátis/mês por número dentro da janela de 24h; lembrete fora da janela é template de utilidade a R$ 0,035 por mensagem entregue. A aba WhatsApp do admin mostra o contador do mês.

**Repasse do WhatsApp:** quem paga a Meta é a plataforma (Christopher), centralizado. O site verifica o custo real pelos status de entrega do webhook da Meta (só mensagem entregue conta; a categoria e o `billable` da Meta mandam no cálculo) e cada empresa reembolsa o uso junto com a mensalidade do mês seguinte, **sem margem sobre a tarifa**: `valor = valor_plano + valor_whatsapp` (fechamento do mês anterior, em `pagamentos_assinatura.whatsapp_detalhes`). A aba Pagamento mostra o breakdown, o Financeiro da empresa desconta o WhatsApp do lucro, e o master tem o relatório mensal (custo Meta total, total a receber e margem das mensalidades).

## Master da plataforma

`/master` é a área do Christopher: empresas e planos, relatório de WhatsApp do mês (custo Meta, total a receber por empresa e margem das mensalidades), pagamentos aguardando confirmação (com link temporário para o comprovante), confirmar/recusar com notificação para a empresa, e a configuração dos dados de recebimento dele (`plataforma_config` — ele não é uma empresa na tabela `empresas`).
