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
    .in('status', ['visita_pendente', 'visita_proposta', 'visita_agendada'])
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

async function buscarVisita(id: string): Promise<CasoFila | null> {
  const { data } = await db().from('fila_atendimento').select('*').eq('id', id).maybeSingle();
  return (data as CasoFila | null) ?? null;
}

/** Christopher confirma o dia que o cliente sugeriu: IA volta a falar com o cliente. */
export async function confirmarVisita(id: string): Promise<boolean> {
  const c = await buscarVisita(id);
  if (!c) return false;
  const dia = (c.contexto?.dia_sugerido as string | undefined) ?? '';
  await db().from('fila_atendimento').update({ status: 'visita_proposta' }).eq('id', id);
  const { enviarPropostaVisita } = await import('./vendasService');
  await enviarPropostaVisita(c.telefone, id, `Consegui ver minha agenda: posso ir ${dia} 😊 Combinado?`);
  return true;
}

/** Christopher não pode no dia sugerido: IA pede outro dia. */
export async function pedirOutroDiaVisita(id: string): Promise<boolean> {
  const c = await buscarVisita(id);
  if (!c) return false;
  const contexto = { ...(c.contexto ?? {}), dia_sugerido: null };
  await db().from('fila_atendimento').update({ status: 'visita_pendente', contexto }).eq('id', id);
  const { pedirOutroDiaConversa } = await import('./vendasService');
  await pedirOutroDiaConversa(c.telefone, id);
  return true;
}

/** Christopher propõe um dia/horário: IA pergunta se pode ser. */
export async function proporVisita(id: string, dataHoraIso: string): Promise<boolean> {
  const c = await buscarVisita(id);
  if (!c) return false;
  const contexto = { ...(c.contexto ?? {}), data_hora: dataHoraIso };
  await db().from('fila_atendimento').update({ status: 'visita_proposta', contexto }).eq('id', id);
  const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(dataHoraIso));
  const { enviarPropostaVisita } = await import('./vendasService');
  await enviarPropostaVisita(c.telefone, id, `Consigo passar aí ${quando} 😊 Pode ser?`);
  return true;
}

/** Cliente sugeriu dia/horário: grava no aviso da aba Metas. */
export async function registrarDiaSugerido(visitaId: string, texto: string): Promise<void> {
  const c = await buscarVisita(visitaId);
  if (!c) return;
  const contexto = { ...(c.contexto ?? {}), dia_sugerido: texto.slice(0, 300) };
  await db().from('fila_atendimento').update({ contexto }).eq('id', visitaId);
}

/** Cliente confirmou a proposta: visita agendada. */
export async function marcarVisitaAgendada(visitaId: string): Promise<void> {
  await db().from('fila_atendimento').update({ status: 'visita_agendada' }).eq('id', visitaId);
}

/** Pedidos do Figurix (aba Metas): produzido por venda, pagamento na retirada. */
export async function listarPedidos(): Promise<CasoFila[]> {
  const { data, error } = await db()
    .from('fila_atendimento')
    .select('*')
    .eq('origem', 'pedido')
    .in('status', ['pedido_produzir', 'pedido_pronto'])
    .order('criado_em', { ascending: true })
    .limit(100);
  if (error) return [];
  return (data ?? []) as CasoFila[];
}

export async function atualizarStatusPedido(id: string, status: string): Promise<boolean> {
  const { data: caso } = await db().from('fila_atendimento').select('*').eq('id', id).maybeSingle();
  if (!caso) return false;
  const c = caso as CasoFila;
  await db().from('fila_atendimento').update({ status, ...(status === 'pedido_entregue' || status === 'pedido_cancelado' ? { resolvido_em: new Date().toISOString() } : {}) }).eq('id', id);
  if (status === 'pedido_pronto') {
    try {
      const { conexaoVendasPublica } = await import('./vendasService');
      const { enviarTextoServicoMetaCloud } = await import('./whatsappService');
      const conexao = conexaoVendasPublica();
      const qtd = (c.contexto?.qtd as number | undefined) ?? '';
      if (conexao) await enviarTextoServicoMetaCloud(conexao, c.telefone, `Oi! Teus ${qtd} álbuns já estão prontos 😊 Me chama por aqui pra combinarmos a retirada/entrega. O pagamento é na retirada, tá? 🙏`);
    } catch (err) {
      console.error('[pedido] falha ao avisar cliente', err);
    }
  }
  return true;
}

async function pixDoPedido(c: CasoFila): Promise<{ copiaCola: string; qrDataUrl: string; valor: number } | null> {
  const { data: cfg } = await db().from('plataforma_config').select('pix_chave, pix_nome_recebedor, pix_cidade, nome_recebedor').eq('id', 1).maybeSingle();
  const conf = cfg as { pix_chave?: string | null; pix_nome_recebedor?: string | null; pix_cidade?: string | null; nome_recebedor?: string | null } | null;
  if (!conf?.pix_chave) return null;
  const valor = Number(c.contexto?.total ?? 0);
  if (!valor) return null;
  const { gerarPixComValor } = await import('./pixService');
  const pix = await gerarPixComValor({
    chave: conf.pix_chave,
    nomeRecebedor: conf.pix_nome_recebedor ?? conf.nome_recebedor ?? 'FIGURIX',
    cidade: conf.pix_cidade ?? 'ROLANTE',
    valor,
    txid: `FIGURIX${c.id.slice(0, 8)}`,
    descricao: `Album Biblia Kids ${String(c.contexto?.qtd ?? '')} un`,
  });
  return { copiaCola: pix.copia_cola, qrDataUrl: pix.qr_code_url, valor };
}

/** QR Pix do pedido para mostrar na tela (cliente escaneia do celular do Christopher). */
export async function gerarQrPedido(id: string): Promise<{ copiaCola: string; qrDataUrl: string; valor: number } | null> {
  const c = await buscarVisita(id);
  if (!c) return null;
  return pixDoPedido(c);
}

/** Envia o QR Pix do pedido no WhatsApp do cliente (quando ele quer pagar antes). */
export async function enviarQrPedido(id: string): Promise<boolean> {
  const c = await buscarVisita(id);
  if (!c) return false;
  const pix = await pixDoPedido(c);
  if (!pix) return false;
  const { conexaoVendasPublica } = await import('./vendasService');
  const { enviarImagemMetaCloud, enviarTextoServicoMetaCloud } = await import('./whatsappService');
  const conexao = conexaoVendasPublica();
  if (!conexao) return false;
  // Sobe o PNG do QR para o storage público e manda como imagem.
  const QRCode = await import('qrcode');
  const png = await QRCode.toBuffer(pix.copiaCola, { width: 480, margin: 1, errorCorrectionLevel: 'M' });
  const caminho = `figurix-qr/${id}.png`;
  await db().storage.from('imagens').upload(caminho, png, { contentType: 'image/png', upsert: true });
  const { data: pub } = db().storage.from('imagens').getPublicUrl(caminho);
  const valorTxt = pix.valor.toFixed(2).replace('.', ',');
  await enviarImagemMetaCloud(conexao, c.telefone, pub.publicUrl, `Pix de R$ ${valorTxt} — Álbum Bíblia Kids 😊 É só escanear ou copiar o código abaixo. Assim que cair aqui, te confirmo.`);
  await enviarTextoServicoMetaCloud(conexao, c.telefone, pix.copiaCola);
  return true;
}
