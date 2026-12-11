import { db } from './empresaService';

/**
 * Fila do Dovakin: quando a IA da Lia não sabe responder, o caso entra aqui.
 * O Dovakin revisa (verificação periódica), responde pelo número da Lia se
 * conseguir resolver, e só escala para o Christopher se não conseguir.
 * Segurança: caso pendente há mais de 60 minutos escala sozinho.
 */

export interface CasoFila {
  id: string;
  telefone: string;
  nome: string | null;
  origem: string;
  pergunta: string;
  contexto: Record<string, unknown> | null;
  status: string;
  resposta: string | null;
  criado_em: string;
  resolvido_em: string | null;
}

export async function criarCasoFila(dados: {
  telefone: string;
  nome?: string | null;
  origem: string;
  pergunta: string;
  contexto?: Record<string, unknown> | null;
  status?: string;
}): Promise<CasoFila | null> {
  const { data, error } = await db()
    .from('fila_atendimento')
    .insert({
      telefone: dados.telefone,
      nome: dados.nome ?? null,
      origem: dados.origem,
      pergunta: dados.pergunta.slice(0, 2000),
      contexto: dados.contexto ?? null,
      ...(dados.status ? { status: dados.status } : {}),
    })
    .select('*')
    .single();
  if (error) {
    console.error('[fila] falha ao criar caso (script 73 rodado?)', error.message);
    return null;
  }
  return data as CasoFila;
}

export async function listarCasosFila(status = 'pendente'): Promise<CasoFila[]> {
  const { data, error } = await db()
    .from('fila_atendimento')
    .select('*')
    .eq('status', status)
    .order('criado_em', { ascending: true })
    .limit(50);
  if (error) return [];
  return (data ?? []) as CasoFila[];
}

/** Responde o caso pelo WhatsApp da Lia e libera a conversa. */
export async function responderCasoFila(id: string, texto: string): Promise<boolean> {
  const { data: caso } = await db().from('fila_atendimento').select('*').eq('id', id).maybeSingle();
  if (!caso) return false;
  const { conexaoVendasPublica, liberarConversaFila } = await import('./vendasService');
  const { enviarTextoServicoMetaCloud } = await import('./whatsappService');
  const conexao = conexaoVendasPublica();
  if (!conexao) return false;
  await enviarTextoServicoMetaCloud(conexao, (caso as CasoFila).telefone, texto);
  await db()
    .from('fila_atendimento')
    .update({ status: 'resolvido', resposta: texto.slice(0, 4000), resolvido_em: new Date().toISOString() })
    .eq('id', id);
  // Libera a conversa da Lia para continuar atendendo.
  await liberarConversaFila((caso as CasoFila).telefone).catch(() => undefined);
  return true;
}

/** Escala o caso para o Christopher (alerta no WhatsApp pessoal dele). */
export async function escalarCasoFila(id: string, motivo = 'Dovakin não conseguiu resolver'): Promise<boolean> {
  const { data: caso } = await db().from('fila_atendimento').select('*').eq('id', id).maybeSingle();
  if (!caso) return false;
  const c = caso as CasoFila;
  const { alertarChristopherFila } = await import('./vendasService');
  await alertarChristopherFila(c.telefone, c.nome, c.pergunta, motivo).catch((err) =>
    console.error('[fila] falha ao escalar', err),
  );
  await db()
    .from('fila_atendimento')
    .update({ status: 'escalado', resposta: motivo.slice(0, 500), resolvido_em: new Date().toISOString() })
    .eq('id', id);
  return true;
}

/** SLA: caso pendente há mais de 60 minutos escala sozinho para o Christopher. */
export async function verificarSlaFila(): Promise<void> {
  const limite = new Date(Date.now() - 60 * 60_000).toISOString();
  const { data } = await db()
    .from('fila_atendimento')
    .select('id')
    .eq('status', 'pendente')
    .lt('criado_em', limite)
    .limit(20);
  for (const linha of data ?? []) {
    await escalarCasoFila((linha as { id: string }).id, 'Caso aguardando há mais de 1 hora na fila').catch(() => undefined);
  }
}

/** Visitas combinadas pela Lia/Dovakin (aba Metas do Master). */
export async function listarVisitas(): Promise<CasoFila[]> {
  const { data, error } = await db()
    .from('fila_atendimento')
    .select('*')
    .eq('origem', 'visita')
    .in('status', ['visita_pendente', 'visita_agendada'])
    .order('criado_em', { ascending: true })
    .limit(100);
  if (error) return [];
  return (data ?? []) as CasoFila[];
}

/** Christopher agenda a visita: grava o dia e avisa o cliente no WhatsApp. */
export async function agendarVisita(id: string, dataHoraIso: string): Promise<boolean> {
  const { data: caso } = await db().from('fila_atendimento').select('*').eq('id', id).maybeSingle();
  if (!caso) return false;
  const c = caso as CasoFila;
  const contexto = { ...(c.contexto ?? {}), data_hora: dataHoraIso };
  await db().from('fila_atendimento').update({ status: 'visita_agendada', contexto }).eq('id', id);
  try {
    const { conexaoVendasPublica } = await import('./vendasService');
    const { enviarTextoServicoMetaCloud } = await import('./whatsappService');
    const conexao = conexaoVendasPublica();
    if (conexao) {
      const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(dataHoraIso));
      await enviarTextoServicoMetaCloud(conexao, c.telefone, `Oi! Consegui ver minha agenda 😊 Posso passar aí ${quando} pra te mostrar pessoalmente. Se esse dia não der pra ti, me avisa por aqui que a gente combina outro, tá?`);
    }
  } catch (err) {
    console.error('[visita] falha ao avisar cliente', err);
  }
  return true;
}

export async function concluirVisita(id: string, status: 'visita_concluida' | 'visita_cancelada'): Promise<boolean> {
  const { error } = await db().from('fila_atendimento').update({ status, resolvido_em: new Date().toISOString() }).eq('id', id);
  return !error;
}
