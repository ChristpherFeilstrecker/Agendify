-- ============================================================
-- Agendify — 10: período de teste (cortesia) e bloqueio
-- Rode no SQL Editor do Supabase (depois do 09).
--
-- teste_meses: quantos meses de cortesia a empresa ganhou no
-- cadastro (0 = já entra pagando). primeiro_mes_pago: primeira
-- competência cobrada (YYYY-MM). Exemplo: cadastro em dezembro
-- com 2 meses de cortesia -> usa dezembro e janeiro, primeira
-- mensalidade em fevereiro, com vencimento no dia 7. Sem
-- pagamento confirmado (nem comprovante enviado) depois do
-- vencimento, o sistema bloqueia admin e agendamentos até
-- regularizar. Empresas que já existiam ganham 2 meses.
-- ============================================================

alter table empresas
  add column if not exists teste_meses integer not null default 0,
  add column if not exists primeiro_mes_pago text;

update empresas
set teste_meses = 2,
    primeiro_mes_pago = to_char(now() + interval '2 months', 'YYYY-MM')
where primeiro_mes_pago is null;
