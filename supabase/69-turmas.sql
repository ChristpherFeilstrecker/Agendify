-- Etapa 2 (tipos): turmas, alunos, chamada e valor diferenciado.
create table if not exists turmas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  nome text not null,
  profissional_id uuid references profissionais(id) on delete set null,
  plano_id uuid references planos_mensalidade(id) on delete set null,
  capacidade int,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create table if not exists turma_horarios (
  id uuid primary key default gen_random_uuid(),
  turma_id uuid not null references turmas(id) on delete cascade,
  dia_semana int not null check (dia_semana between 0 and 6),
  hora_inicio time not null,
  duracao_min int not null default 60
);
create table if not exists turma_alunos (
  id uuid primary key default gen_random_uuid(),
  turma_id uuid not null references turmas(id) on delete cascade,
  cliente_id uuid not null references clientes(id) on delete cascade,
  assinatura_id uuid references assinaturas_mensalidade(id) on delete set null,
  status text not null default 'ativa',
  criado_em timestamptz not null default now(),
  unique (turma_id, cliente_id)
);
create table if not exists turma_chamadas (
  id uuid primary key default gen_random_uuid(),
  turma_id uuid not null references turmas(id) on delete cascade,
  cliente_id uuid not null references clientes(id) on delete cascade,
  data date not null,
  presente boolean not null default true,
  unique (turma_id, cliente_id, data)
);
alter table assinaturas_mensalidade add column if not exists valor_personalizado numeric;
alter table empresas add column if not exists lembrete_mensalidade_dias int;
