-- ------------------------------------------------------------
-- 38. Turmas: serviço com várias vagas no mesmo horário
--     (pilates, yoga, funcional). vagas=1 continua individual.
--     A trava de sobreposição sai do banco e passa a ser
--     conferida pela API com a capacidade da turma.
--     Decisão do Christopher em 2026-12-09.
-- ------------------------------------------------------------

alter table servicos
  add column if not exists vagas int not null default 1 check (vagas >= 1 and vagas <= 50);

alter table agendamentos
  drop constraint if exists agendamentos_sem_sobreposicao;
