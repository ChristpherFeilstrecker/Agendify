-- 23-tutoriais.sql
-- Vídeos de tutorial por aba do admin (gerenciados no Master).
-- Rode no Supabase: SQL Editor > New query > cole tudo > Run.

create table if not exists tutoriais (
  chave text primary key,
  titulo text not null,
  descricao text not null default '',
  video_url text,
  ordem int not null default 0,
  atualizado_em timestamptz not null default now()
);

insert into tutoriais (chave, titulo, descricao, ordem) values
  ('comecando', 'Começando no PlinWeb', 'Primeiros passos: entrar no painel e deixar seu negócio pronto para receber agendamentos.', 1),
  ('agenda', 'Agenda', 'Como ver, confirmar, cancelar e marcar pagamento dos agendamentos do dia.', 2),
  ('equipe', 'Equipe', 'Como cadastrar profissionais, horários de trabalho e acessos ao sistema.', 3),
  ('servicos', 'Serviços', 'Como cadastrar serviços com preço e duração de cada profissional.', 4),
  ('financeiro', 'Financeiro', 'Como acompanhar receitas, custos de produtos, comissões e lucro.', 5),
  ('whatsapp', 'WhatsApp', 'Como funcionam a confirmação, os lembretes e os custos das mensagens.', 6),
  ('site', 'Site do seu negócio', 'Como montar e editar a página do seu negócio: fotos, textos e cores.', 7),
  ('pagamento', 'Pagamento da mensalidade', 'Como pagar o plano pelo Pix e enviar o comprovante.', 8),
  ('perfil', 'Perfil da empresa', 'Como ajustar nome, logo, cores, Pix e dados do seu negócio.', 9),
  ('folgas', 'Férias e folgas', 'Como marcar férias, folgas e horários em que você não atende, sem mexer nos horários de trabalho.', 10)
on conflict (chave) do nothing;

-- Segurança (mesmo padrão do 16-rls-seguranca.sql): a API usa a
-- service_role e ignora o RLS; com o RLS ligado e sem políticas,
-- a chave pública (anon) não lê nem escreve nesta tabela.
alter table public.tutoriais enable row level security;
revoke all on public.tutoriais from anon, authenticated;
