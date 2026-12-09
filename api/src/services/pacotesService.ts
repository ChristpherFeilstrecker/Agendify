import { db } from './empresaService';

/**
 * Pacotes de serviços: a receita entra na venda; cada uso abate
 * 1 sessão e zera o preço cobrado do agendamento (sem contar
 * duas vezes no Financeiro). Cancelar devolve a sessão.
 */

export async function usarSessaoPacote(empresaId: string, agendamentoId: string): Promise<{ sessoes_restantes: number; pacote_nome: string }> {
  const supabase = db();
  const { data: agendamento } = await supabase
    .from('agendamentos')
    .select('id, cliente_id, servico_id, status, pacote_cliente_id')
    .eq('id', agendamentoId)
    .eq('empresa_id', empresaId)
    .maybeSingle();
  if (!agendamento) throw new Error('Agendamento não encontrado');
  if (agendamento.status === 'cancelado') throw new Error('Agendamento cancelado não usa pacote');
  if (agendamento.pacote_cliente_id) throw new Error('Este agendamento já usou o pacote');

  const agora = new Date().toISOString();
  const { data: candidatos } = await supabase
    .from('pacotes_clientes')
    .select('id, sessoes_restantes, expira_em, pacotes!inner(nome, servico_id)')
    .eq('empresa_id', empresaId)
    .eq('cliente_id', agendamento.cliente_id)
    .eq('status', 'ativo')
    .gt('sessoes_restantes', 0)
    .order('expira_em', { ascending: true, nullsFirst: false });
  const pacote = (candidatos ?? []).find(
    (c: { pacotes: unknown; expira_em: string | null }) => (c.pacotes as { servico_id: string }).servico_id === agendamento.servico_id && (!c.expira_em || c.expira_em > agora),
  );
  if (!pacote) throw new Error('A cliente não tem pacote ativo para este serviço');

  const restantes = pacote.sessoes_restantes - 1;
  const { error: erroPacote } = await supabase
    .from('pacotes_clientes')
    .update({ sessoes_restantes: restantes, status: restantes === 0 ? 'esgotado' : 'ativo' })
    .eq('id', pacote.id)
    .eq('sessoes_restantes', pacote.sessoes_restantes);
  if (erroPacote) throw erroPacote;
  await supabase.from('pacote_usos').insert({ pacote_cliente_id: pacote.id, agendamento_id: agendamentoId });
  const { error } = await supabase
    .from('agendamentos')
    .update({ pacote_cliente_id: pacote.id, pago: true, pago_em: agora, preco_cobrado: 0 })
    .eq('id', agendamentoId);
  if (error) throw error;
  return { sessoes_restantes: restantes, pacote_nome: (pacote.pacotes as unknown as { nome: string }).nome };
}

/** Devolve a sessão quando um agendamento com pacote é cancelado. */
export async function devolverSessaoPacote(agendamentoId: string): Promise<void> {
  try {
    const supabase = db();
    const { data: uso } = await supabase
      .from('pacote_usos')
      .select('id, pacote_cliente_id, devolvido_em')
      .eq('agendamento_id', agendamentoId)
      .is('devolvido_em', null)
      .maybeSingle();
    if (!uso) return;
    const { data: pacote } = await supabase
      .from('pacotes_clientes')
      .select('sessoes_restantes, status')
      .eq('id', uso.pacote_cliente_id)
      .maybeSingle();
    if (!pacote) return;
    await supabase
      .from('pacotes_clientes')
      .update({
        sessoes_restantes: pacote.sessoes_restantes + 1,
        status: pacote.status === 'esgotado' ? 'ativo' : pacote.status,
      })
      .eq('id', uso.pacote_cliente_id);
    await supabase.from('pacote_usos').update({ devolvido_em: new Date().toISOString() }).eq('id', uso.id);
    await supabase.from('agendamentos').update({ pacote_cliente_id: null }).eq('id', agendamentoId);
  } catch (err) {
    console.error('[pacotes] falha ao devolver sessão', err);
  }
}
