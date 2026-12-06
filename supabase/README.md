# Banco de dados (Supabase)

`01-banco-supabase.sql` cria as **18 tabelas** do Agendify (16 principais + 2 de ligação: `profissional_servicos` e `servico_produtos`): `empresas`, `usuarios_admin`, `profissionais`, `servicos`, `produtos`, `clientes`, `horarios_trabalho`, `agendamentos`, `historico_chat`, `whatsapp_conexoes`, `whatsapp_mensagens`, `whatsapp_conversas`, `plataforma_config`, `plataforma_admins`, `pagamentos_assinatura`, `notificacoes` e as 2 de ligação. Também cria o bucket privado `comprovantes` no Storage.

Ordem para o projeto que já existe (rode no SQL Editor, um de cada vez):

1. `01-banco-supabase.sql` — **já rodado com sucesso** em 2026-12-05, na versão com 11 tabelas.
2. `02-whatsapp.sql` — WhatsApp de cada empresa: `empresas.whatsapp_telefone`, `whatsapp_conexoes`, `whatsapp_mensagens`.
3. `03-whatsapp-custos-pagamentos.sql` — toggles dos lembretes, categoria/custo das mensagens, `plataforma_config` (dados de recebimento do Christopher), `plataforma_admins` (login do master), `pagamentos_assinatura`, `notificacoes` e o bucket `comprovantes`.

4. `04-whatsapp-janela.sql` — `whatsapp_conversas` (janela de 24h por cliente).
5. `05-whatsapp-fechamento.sql` — fechamento e repasse do WhatsApp: entrega/precificação da Meta em `whatsapp_mensagens` (`entregue_em`, `meta_categoria`, `meta_billable`, `custo_real`) e mensalidade composta em `pagamentos_assinatura` (`valor_plano` + `valor_whatsapp` do mês anterior = `valor`).
6. `06-botoes-confirmacao.sql` — botões de confirmação no WhatsApp: `presenca_confirmada`, `confirmado_em`, `cancelado_motivo` e `cancelado_em` em `agendamentos`, e o tipo `resposta` em `whatsapp_mensagens`.

Para um projeto novo, rode só o `01-banco-supabase.sql` atual: ele já inclui os scripts 02 a 06.

Não envie a senha do banco nem chaves para ninguém; a API usa `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` apenas no servidor (ver `api/.env.example`). O login do master geral é criado com `npm run criar-master` na pasta `api/` (ver README da raiz).

RLS está desligado por enquanto e deve ser ativado com políticas antes de produção pública.

A janela de 24h funciona assim: dentro dela, a confirmação sai como mensagem de serviço (grátis até 1.000/mês por número); fora dela, sai como template de utilidade (R$ 0,04). O fechamento mensal conta só mensagens entregues e o valor entra na mensalidade do mês seguinte, a R$ 0,04 por mensagem paga (tarifa da Meta arredondada).

`07-seed-teste.sql` cria a empresa de teste `salao-teste` (2 profissionais, 4 serviços, horários), o login master dela (`admin`) e o login do painel geral (`christopher`). Troque as senhas e o e-mail marcados no arquivo antes de rodar; as senhas são gravadas só como hash.

`08-redefinir-senha.sql` cria a tabela dos pedidos de "esqueci minha senha" (master geral e admin da empresa). Rode depois do 07. O envio do e-mail usa o Resend: configure `RESEND_API_KEY` e `EMAIL_FROM` no servidor; sem a chave, o link aparece no log do servidor (modo de teste).

`09-pix-valor-exato.sql` adiciona a chave Pix da empresa e da plataforma (o sistema gera o QR com o valor exato de cada agendamento ou da soma de vários) e a marcação de agendamento pago. Rode depois do 08.

`10-cortesia-bloqueio.sql` adiciona os meses de cortesia e o primeiro mês pago de cada empresa. A mensalidade vence 7 dias após o início do mês cobrado; sem pagamento ou comprovante, o sistema bloqueia agenda e agendamentos (Pagamento e Suporte continuam acessíveis). Rode depois do 09.

`11-bloqueio-manual.sql` adiciona o bloqueio manual de empresa pelo master. Rode depois do 10.

`12-limite-whatsapp-teste.sql` adiciona o limite de absorção de WhatsApp na cortesia, editável no master. Rode depois do 11.

`13-preco-por-profissional.sql` adiciona preço/duração por profissional no vínculo serviço×profissional. Rode depois do 12.
