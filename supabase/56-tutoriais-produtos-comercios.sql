-- 56: tutoriais de Produtos e de Comércios + reorganiza os vídeos
-- que estavam em tópicos trocados (o vídeo de comércios estava no
-- Financeiro e o de salões, no Começando).

insert into public.tutoriais (chave, titulo, descricao, ordem)
values
  ('produtos', 'Produtos e crediário', 'Venda produtos pelo link de agendamento: Pix, cartão, dinheiro ou crediário parcelado direto com você.', 11),
  ('comercios', 'Comércios (fruteira, ferragem, bar)', 'Venda por unidade, peso, metro ou dose, com Pix de valor exato e estoque automático.', 12)
on conflict (chave) do nothing;

-- O vídeo de comércios sai do Financeiro e vai para o tutorial de comércios.
update public.tutoriais_videos
set chave = 'comercios', topico = 'venda-com-pix-de-valor-exato'
where chave = 'financeiro' and topico = 'escolha-o-periodo';

-- O vídeo de salões sai do Começando (era apresentação, não passo a passo).
delete from public.tutoriais_videos
where chave = 'comecando' and topico = 'cadastre-sua-equipe-e-seus-servicos';

notify pgrst, 'reload schema';
