# API — desenho (rascunho, passo 2)

**Data:** 2026-12-05 · **Status:** RASCUNHO para revisar, não é código.
Baseado só em `ESPECIFICACAO.md` e em `01-banco-supabase.sql`.
Nada aqui trava a escolha de linguagem, framework ou hospedagem — isso
ainda está em aberto (ver "Decisões em aberto" no fim). O objetivo é deixar
o passo 2 pronto para começar assim que o banco estiver rodando no Supabase
e o GitHub estiver conectado, sem precisar redesenhar os endpoints.

## 0. Convenções

- Todas as rotas são multi-tenant: o `:slug` é o `<nome-da-empresa>` da URL
  (tabela `empresas.slug`, minúsculo, sem espaços).
- Telefone: o front envia com máscara `(11) 99999-9999`; a API guarda e
  busca **só dígitos** (`11999999999`), como na tabela `clientes`.
- Datas/horas em UTC (`timestamptz`); o front converte para o horário de
  Brasília na exibição.
- Respostas de erro: `400` dados inválidos, `401` não autenticado,
  `403` sem permissão para aquele profissional/empresa, `404` empresa /
  profissional / serviço / agendamento não encontrado, `409` horário
  já ocupado (além da trava do banco).
- Regras de plano ficam centralizadas em `api/src/config/planos.ts`
  (preço, lembretes, financeiro, máx. de profissionais), com a
  referência discutida em 2026-12-05: Básico R$ 19,90, Intermediário
  R$ 29,90, Completo R$ 49,00. Mudar preço/regra não exige mudar o banco.

## 1. Cliente (sem senha)

| Método / rota | O que faz | Tabelas |
|---|---|---|
| `GET /api/empresas/:slug` | Nome, imagem e cores da empresa para o login | `empresas` |
| `POST /api/:slug/login` `{nome, telefone}` | Busca cliente por `(empresa_id, telefone)`. Se existir, reutiliza o `id` (o nome digitado é ignorado). Se não existir, cria o cliente com o nome digitado. Devolve o cliente (id, nome, telefone). | `clientes` |
| `GET /api/:slug/profissionais` | Profissionais ativos da empresa, com foto e especialidade (se houver) | `profissionais` |
| `GET /api/:slug/servicos?profissional_id=` | Serviços que aquele profissional faz, com preço e duração | `servicos`, `profissional_servicos` |
| `GET /api/:slug/disponibilidade?profissional_id=&servico_id=&data=YYYY-MM-DD` | Horários livres daquele dia (ver § 4) | `horarios_trabalho`, `agendamentos` |
| `POST /api/:slug/agendamentos` `{cliente_id, profissional_id, servico_id, data_hora_inicio}` | Cria o agendamento; a API calcula `data_hora_fim = início + duracao_minutos` e grava `preco_cobrado` (preço do serviço naquele momento). Se o horário colidir, devolve `409`. | `agendamentos` |
| `GET /api/:slug/meus-agendamentos?telefone=` | Agendamentos daquele cliente (telefone = chave) | `agendamentos`, `clientes` |
| `GET /api/:slug/agendamentos/:id` | Detalhe de um agendamento, com Pix: `pix_qr_code_url`, `pix_copia_cola` e o `preco_cobrado` a digitar no app do banco | `agendamentos`, `empresas` |

Ideias **não confirmadas** (não construir sem o Christopher aprovar):
cancelar/remarcar pelo cliente, confirmação de presença, avaliação
pós-serviço, "qualquer profissional / primeiro horário livre".

## 2. Admin (`/admin/:slug`, usuário + senha)

| Método / rota | O que faz |
|---|---|
| `POST /api/admin/:slug/login` `{nome_usuario, senha}` | Autentica contra `usuarios_admin` (comparar com `senha_hash`, nunca guardar senha em texto). Devolve sessão/token com `papel`, `empresa_id` e as permissões. |
| `POST /api/admin/:slug/esqueci-senha` `{email}` | Envia link de nova senha para o `email` cadastrado em `usuarios_admin`. Só para usuários do admin — o cliente final não tem senha. |
| `POST /api/admin/:slug/profissionais` e `PUT/DELETE .../:id` | CRUD de profissionais (nome, foto, especialidade, ativo). Criar profissional ≠ criar usuário de login (ver § 3). |
| `POST /api/admin/:slug/usuarios-profissionais` | O master cria usuário profissional (nome + senha + e-mail) e define `pode_ver_outros_profissionais` e `pode_ver_financeiro`. |
| `GET/POST/PUT/DELETE /api/admin/:slug/servicos...` | CRUD de serviços: nome, descrição, foto, preço, duração e quais profissionais fazem cada um (`profissional_servicos`). |
| `GET/POST/PUT/DELETE /api/admin/:slug/horarios...` | Horários de trabalho por profissional e dia da semana (`horarios_trabalho`). |
| `GET/POST/PUT/DELETE /api/admin/:slug/produtos...` | Produtos e custo, e o vínculo serviço ↔ produto (`servico_produtos`). |
| `GET /api/admin/:slug/agenda?data=&profissional_id=` | Agenda do dia. Master vê todos (com seletor de profissional); profissional sem a permissão vê só os dele. |
| `GET /api/admin/:slug/financeiro?de=&ate=&profissional_id=` | Por dia/semana/mês: serviços concluídos, quanto entrou (`preco_cobrado`), custo de produtos, comissão, `custo_whatsapp` do período (fechamento mensal, só entregues) e lucro = receita − produtos − comissão − WhatsApp. **Só conta `status = 'concluido'`.** |
| `GET/PUT /api/admin/:slug/empresa` | Perfil/personalização: nome de exibição, imagem/logo, cores, Pix (QR + copia e cola), WhatsApp da empresa e toggles dos lembretes (`lembrete_1_dia_ativo`, `lembrete_manha_ativo`). No plano Básico, ativar lembrete devolve `403`. |
| `GET /api/admin/:slug/whatsapp` | WhatsApp cadastrado, plano, toggles e status da conexão. |
| `GET /api/admin/:slug/whatsapp/uso?mes=YYYY-MM` | Contador do mês: enviadas (total e por tipo), grátis estimadas (serviço até 1.000), pagas estimadas e custo estimado total. |
| `GET /api/admin/:slug/pagamento` | Mensalidade do mês com breakdown: `valor_plano` + `valor_whatsapp` (fechamento do mês anterior, repasse sem margem) = `valor_total`, com `whatsapp_detalhes` + dados de recebimento da plataforma. Pagamento aguardando confirmação/confirmado nunca muda de valor. |
| `POST /api/admin/:slug/pagamento/comprovante` | Upload do comprovante (multipart, campo `comprovante`, imagem/PDF até 5MB) para o bucket privado `comprovantes`; status vira `aguardando_confirmacao`. Só o master da empresa. |
| `GET /api/admin/:slug/notificacoes` e `POST .../notificacoes/:id/lida` | Avisos da empresa (pop-up no admin); não lidas primeiro. |
| `GET/POST /api/admin/:slug/suporte` | Mensagens de suporte (`historico_chat`); a resposta da IA e o escalonamento para o WhatsApp do Christopher são da aplicação. |

## 3. Permissões (3 níveis)

- **Christopher (master geral):** área `/master`, login em
  `plataforma_admins` (bcrypt + JWT com papel `plataforma`, middleware
  próprio). Rotas: `POST /api/master/login`, `GET/PUT /api/master/config`
  (`plataforma_config`: QR Pix, copia e cola, e-mail e WhatsApp dele —
  ele **não** é uma empresa), `GET /api/master/empresas` (plano +
  pagamento do mês), `GET /api/master/relatorio-whatsapp?mes=YYYY-MM`
  (fechamento por empresa: custo Meta, total a receber e margem das
  mensalidades), `GET /api/master/pagamentos?status=`,
  `GET /api/master/pagamentos/:id/comprovante` (URL assinada de 5 min),
  `POST /api/master/pagamentos/:id/confirmar|recusar` (cria notificação
  para a empresa). Login criado com `npm run criar-master` na API.
- **Master da empresa:** `papel = 'master'`, um só por empresa (trava
  já no banco). Cria profissionais e usuários profissionais, troca a
  própria senha, **não** cria outro master. Vê todos os profissionais
  na Agenda e no Financeiro.
- **Profissional:** `papel = 'profissional'`. Por padrão só a Agenda
  dele. Se `pode_ver_outros_profissionais = true`, pode trocar de
  profissional; se `pode_ver_financeiro = true`, vê o Financeiro
  (dele, ou de todos se também puder ver os outros).

Toda rota do admin e do master verifica: (1) sessão válida,
(2) `empresa_id` da sessão = empresa da rota, (3) papel/permissão
para aquela ação. Nunca confiar só no `:slug` da URL.

## 4. Disponibilidade (o cálculo que mais precisa estar certo)

Para `profissional_id`, `servico_id` e uma data:

1. `duracao = servicos.duracao_minutos`.
2. Horários de trabalho daquele profissional naquele `dia_semana`
   (`horarios_trabalho`): gera janelas de início de `duracao` em
   `duracao` minutos, de `hora_inicio` até `hora_fim - duracao`.
3. Remove todo início cujo intervalo `[início, início + duracao)`
   sobreponha um agendamento do mesmo profissional com
   `status IN ('agendado', 'concluido')`. `cancelado` e `faltou`
   **não** bloqueiam.
4. Remove horários no passado.
5. O banco ainda trava a sobreposição (`agendamentos_sem_sobreposicao`
   no script 01), então mesmo com duas requisições ao mesmo tempo só
   uma consegue gravar — a outra recebe `409`.

## 5. WhatsApp (envio pelo número de cada empresa)

Decisão (2026-12-05): os envios saem pelo WhatsApp **de cada empresa**.
O telefone fica em `empresas.whatsapp_telefone`; a conexão, em
`whatsapp_conexoes`; a fila/log, em `whatsapp_mensagens`
(script `supabase/02-whatsapp.sql`).

Caminho recomendado e implementado: **API oficial da Meta (Cloud API)**,
com templates de utilidade aprovados (`confirmacao_agendamento`,
`lembrete_agendamento`). No Brasil, utilidade custa R$ 0,035 por
mensagem entregue e cada número tem 1.000 mensagens de serviço grátis
por mês (tabela Meta de 01/10/2026). Evolution/Z-API (conexão não
oficial via WhatsApp Web) ficam registrados como opção em
`whatsapp_conexoes.provedor`, com risco de banimento do número.

Eventos:

- `agendamento.criado` → confirmação no WhatsApp da empresa
  (todos os planos).
- `agendamento.lembrete_1_dia` e `agendamento.lembrete_manha` →
  lembretes 1 dia antes e na manhã do dia, só no Intermediário/
  Completo e só com o toggle correspondente ligado na empresa
  (`lembrete_1_dia_ativo` / `lembrete_manha_ativo`). O Básico
  recebe apenas a confirmação.
- `suporte.escalado` → mensagem para o WhatsApp do Christopher com
  empresa + resumo, quando a IA não resolver.

O webhook da Meta (`GET/POST /api/whatsapp/webhook`) registra cada
mensagem do cliente em `whatsapp_conversas` e abre a janela de 24h
dele; a primeira mensagem dispara a resposta automática com o link
de agendamento (no máximo 1x por hora por cliente). Ao enviar, a
API decide: janela aberta → texto livre de serviço (grátis até
1.000/mês por número); janela fechada → template de utilidade
(R$ 0,035). Na prática, a confirmação tende a ser grátis e só o
lembrete de outro dia custa.

A API enfileira em `whatsapp_mensagens` ao criar o agendamento
(confirmação em todos os planos; lembretes no Intermediário/Completo
com toggle ligado) e envia pela Cloud API com o
`meta_phone_number_id` da empresa. Cada mensagem guarda `categoria`
(`servico`/`utilidade`) e `custo_estimado`, que alimentam o contador
da aba WhatsApp: serviço grátis até 1.000/mês por número; utilidade
R$ 0,035 por mensagem entregue.



### Botões de confirmação e templates para aprovar na Meta

A confirmação e os lembretes levam botões de resposta rápida. O
payload de cada botão é `"<acao>:<agendamento_id>"`, com ações
`confirmar_presenca`, `nao_fui_eu` e `cancelar_agendamento`.
Dentro da janela de 24h a API envia mensagem interativa de
serviço; fora dela, template de utilidade com componentes de
botão `quick_reply` carregando o mesmo payload. O webhook
trata os cliques (`interactive.button_reply.id` e
`button.payload`), valida que o remetente é o telefone do
cliente do agendamento e aplica: confirmar → `presenca_confirmada`
+ aviso ao salão + agradecimento; "Não fui eu" → cancela com
`cancelado_motivo='telefone_incorreto'`, libera o horário, cancela
lembretes pendentes e avisa o salão; "Preciso cancelar" → cancela
com `cancelado_pelo_cliente`. Cliques repetidos são ignorados.

Templates de utilidade para aprovar na Meta (categoria
**Utilidade**, idioma **Português (BR)**). Os parâmetros do corpo
são, nesta ordem: `{{1}}` cliente, `{{2}}` serviço, `{{3}}`
profissional, `{{4}}` data/hora, `{{5}}` empresa. Títulos de
botão têm no máximo 20 caracteres (limite da Meta), por isso
"Não fui eu" em vez de "Não fiz este agendamento".

**`confirmacao_agendamento`**

- Corpo: `Agendamento confirmado! {{2}} com {{3}}, {{4}}. Te esperamos! — {{5}}`
- Botões (resposta rápida): `Confirmar presença` · `Não fui eu`

**`lembrete_agendamento`**

- Corpo: `Lembrete: {{2}} com {{3}}, {{4}}. — {{5}}`
- Botões (resposta rápida): `Confirmar presença` · `Preciso cancelar`

### Fechamento e repasse (quem paga a Meta é a plataforma)

A plataforma paga a Meta centralizado e cada empresa reembolsa o
uso junto com a mensalidade do mês seguinte, sem margem. O custo
real vem do webhook: `statuses[]` atualiza `whatsapp_mensagens`
(`entregue_em`, `meta_categoria`, `meta_billable`) e o fechamento
(`fecharUsoWhatsapp`) conta só mensagens **entregues** no mês:
serviço em ordem de entrega, 1.000 grátis e excedente a R$ 0,035;
utilidade a R$ 0,035; `billable=false` custa 0. O resultado grava
`custo_real` por mensagem e entra em
`pagamentos_assinatura.valor_whatsapp` da competência seguinte
(arredondado para centavos), com o breakdown em
`whatsapp_detalhes`. O Financeiro da empresa desconta o WhatsApp
do lucro e o master confere tudo em
`GET /api/master/relatorio-whatsapp`.

## 6. Decisões em aberto (antes ou durante a construção da API)

1. Nome do site / repositório e conexão do GitHub (travam o início).
2. Linguagem/framework da API e onde ela vai rodar (o Supabase resolve
   o banco e o upload de imagens; a API precisa de hospedagem à parte).
3. Como a sessão do cliente persiste (sem senha): o front guarda o
   `cliente_id`/telefone localmente, ou a API emite um token curto?
4. ~~Login do Christopher no master~~ — decidido: tabela `plataforma_admins` + script `criar-master`.
5. Conectar cada empresa na Meta (Embedded Signup/coexistência), aprovar os templates e agendar o processamento da fila (cron).
6. Planos finais (2 ou 3; financeiro em qual plano) — vira só
   configuração por plano (§ 0), não muda os endpoints.
7. Row Level Security (RLS) do Supabase: o script 01 deixou desligado
   de propósito para os primeiros testes; ligar depois, quando a
   API/auth estiver definida.

## 7. Ordem sugerida depois do banco

1. Rodar `01-banco-supabase.sql` a `05-whatsapp-fechamento.sql` no Supabase e confirmar as 18 tabelas.
2. Criar o repositório no GitHub (nome a definir) e subir este desenho
   + o SQL.
3. API mínima, nesta ordem: `GET /empresas/:slug` → login por telefone
   → profissionais/serviços → disponibilidade → criar agendamento.
4. Só depois: admin (login, CRUD, agenda, financeiro), master e
   WhatsApp.
