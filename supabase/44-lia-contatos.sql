-- 44: Contatos da Lia (leads de vendas) em tabela, gerenciáveis no Master.
-- Antes os leads viviam no código (leadsRolante.ts). Agora: tabela com
-- tipo e roteiro (v1 agendamento, v2 comércio, v3 academia, livrinho igreja).
-- Rodar no SQL Editor do Supabase. Pode rodar mais de uma vez sem duplicar.

create table if not exists public.lia_contatos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  telefone text not null unique, -- canônico Meta: DDD + 8 dígitos (sem 55, sem o 9 extra)
  tipo text not null default 'Salão de beleza',
  roteiro text not null default 'v1',
  cidade text,
  endereco text,
  situacao text not null default 'aguardando_sim',
  observacoes text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Seed: os 28 leads de Rolante/RS levantados em 2026-12-07.
insert into public.lia_contatos (nome, telefone, tipo, roteiro, cidade, situacao) values
  ('Academia Corpo e Forma', '5192434365', 'Academia', 'v3', 'Rolante/RS', 'aguardando_sim'),
  ('Academia Impact Fitness', '5195658681', 'Academia', 'v3', 'Rolante/RS', 'aguardando_sim'),
  ('Barbearia Barbados', '5199914055', 'Barbearia', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Barbearia Borba', '5198363350', 'Barbearia', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Clínica Odonto Excellence - Rolante', '5195122397', 'Clínica odontológica', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Clínica Veterinária Walkrupp', '5199954570', 'Clínica veterinária / pet', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Anahh Borba', '5195858981', 'Cílios, sobrancelhas, manicure', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Esmalteria Nossa Cor', '5192338235', 'Esmalteria', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Tevah esmalteria e estética', '5197239392', 'Esmalteria e estética', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Alana Rischter Estética', '5195467796', 'Estética', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Estética Gisa', '5199451312', 'Estética', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Buena Estética', '5198780560', 'Estética e massagem', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Maria Rodrigues Beauty Studio', '5193838589', 'Estúdio de beleza', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Eduardo K Franck Fisioterapeuta', '5196989675', 'Fisioterapia', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Ana Cristina nail spa', '5195465086', 'Manicure / nail spa', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Espaço Animal', '5199594956', 'Pet shop', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Luana Vieira - Pilates e Massoterapia', '5193578165', 'Pilates e massagem', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Déby Collioni Studio de beleza', '5197817007', 'Salão de beleza', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Gold - Salão de Beleza', '5195626063', 'Salão de beleza', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Karina Beauty', '5191420996', 'Salão de beleza', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Salão de Beleza Clarice', '5195749408', 'Salão de beleza', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Salão de Beleza Tere', '5193018513', 'Salão de beleza', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Tatiner Klein salão de beleza', '5196863964', 'Salão de beleza', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('TPZN Beauty', '5192279898', 'Salão de beleza', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Visualle Salão e Estética', '5198147204', 'Salão de beleza e estética', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Palace Tattoo - Rolante', '5180593598', 'Tatuagem', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Xameu Tattoo Studio', '5196443277', 'Tatuagem', 'v1', 'Rolante/RS', 'aguardando_sim'),
  ('Lucas Ferreira Laser Tattoo', '4896220413', 'Tatuagem / laser', 'v1', '', 'aguardando_sim')
on conflict (telefone) do nothing;
