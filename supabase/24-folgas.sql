-- 24-folgas.sql
-- Férias e folgas: períodos em que a empresa ou um profissional não recebe agendamentos.
-- profissional_id nulo = empresa inteira. hora_inicio/hora_fim nulos = dias inteiros.
-- Rode no Supabase: SQL Editor > New query > cole tudo > Run.

create table if not exists folgas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  profissional_id uuid references profissionais(id) on delete cascade,
  data_inicio date not null,
  data_fim date not null,
  hora_inicio time,
  hora_fim time,
  motivo text not null default '',
  criado_em timestamptz not null default now(),
  check (data_fim >= data_inicio),
  check ((hora_inicio is null and hora_fim is null) or (hora_inicio is not null and hora_fim is not null and hora_fim > hora_inicio))
);

create index if not exists folgas_empresa_periodo_idx on folgas (empresa_id, data_inicio, data_fim);
