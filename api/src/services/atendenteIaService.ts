import { db, type Empresa } from './empresaService';
import { IA_TETO_SEGURANCA_MES, IA_USO_INCLUSO_MES, planoDe } from '../config/planos';
import { calcularDisponibilidade, garantirSemColisao, confirmarCapacidadeTurma } from './disponibilidadeService';
import { enfileirarMensagensAgendamento } from './whatsappService';
import { adicionarMinutos, instanteDeDataHora } from '../utils/phoneDates';

function dataHoraLocal(data: Date): { data: string; hora: string; diaSemana: number } {
  const local = new Date(data.getTime() - 3 * 60 * 60_000);
  return { data: local.toISOString().slice(0, 10), hora: local.toISOString().slice(11, 16), diaSemana: local.getUTCDay() };
}
import { env } from '../config/env';

/**
 * Atendente IA: responde as clientes no WhatsApp do salão usando
 * os dados reais do salão (serviços, preços, horários, endereço)
 * e agenda pela conversa. Adicional de R$ 49,90/mês com até
 * R$ 20 de uso de IA inclusos; acima disso, só o excedente é
 * cobrado na fatura seguinte (a IA não para). Teto de segurança
 * de R$ 200/mês: nele, volta ao modo simples até o mês virar.
 */


const DIAS_SEMANA_TEXTO: Array<{ dia: number; termos: string[] }> = [
  { dia: 0, termos: ['domingo'] },
  { dia: 1, termos: ['segunda'] },
  { dia: 2, termos: ['terça', 'terca'] },
  { dia: 3, termos: ['quarta'] },
  { dia: 4, termos: ['quinta'] },
  { dia: 5, termos: ['sexta'] },
  { dia: 6, termos: ['sábado', 'sabado'] },
];

/** Data (YYYY-MM-DD) da próxima ocorrência do dia da semana citado no texto. */
function dataDoDiaDaSemana(texto: string): string | null {
  const t = texto.toLowerCase();
  const achado = DIAS_SEMANA_TEXTO.find((d) => d.termos.some((termo) => t.includes(termo)));
  if (!achado) return null;
  const hoje = dataHoraLocal(new Date());
  let delta = (achado.dia - hoje.diaSemana + 7) % 7;
  if (delta === 0) delta = 7; // "quarta" dito na quarta = a próxima quarta
  return dataHoraLocal(new Date(Date.now() + delta * 24 * 60 * 60_000)).data;
}

interface RespostaIa {
  resposta: string;
  acao: 'nenhuma' | 'agendar' | 'escalar';
  nome_cliente?: string;
  servico?: string;
  profissional?: string;
  data?: string; // YYYY-MM-DD
  hora?: string; // HH:MM
}

function mesAtual(): string {
  return new Date(Date.now() - 3 * 60 * 60_000).toISOString().slice(0, 7);
}

async function custoMes(empresaId: string): Promise<number> {
  const { data } = await db().from('ia_uso').select('custo_estimado').eq('empresa_id', empresaId).eq('mes', mesAtual()).maybeSingle();
  return Number(data?.custo_estimado ?? 0);
}

export interface UsoIaMes {
  mensagens: number;
  custo: number;
  incluso: number;
  excedente: number;
}

/** Uso de IA de um mês (contador + custo estimado + excedente além do incluso). */
export async function usoIaMes(empresaId: string, mes: string): Promise<UsoIaMes> {
  const { data } = await db().from('ia_uso').select('mensagens, custo_estimado').eq('empresa_id', empresaId).eq('mes', mes).maybeSingle();
  const custo = Number(data?.custo_estimado ?? 0);
  return {
    mensagens: Number(data?.mensagens ?? 0),
    custo,
    incluso: IA_USO_INCLUSO_MES,
    excedente: Math.round(Math.max(0, custo - IA_USO_INCLUSO_MES) * 100) / 100,
  };
}

async function registrarUso(empresaId: string, tokensEntrada: number, tokensSaida: number): Promise<void> {
  const precoEntrada = Number(process.env.IA_PRECO_1M_ENTRADA ?? 0.9);
  const precoSaida = Number(process.env.IA_PRECO_1M_SAIDA ?? 3.6);
  const custo = (tokensEntrada / 1_000_000) * precoEntrada + (tokensSaida / 1_000_000) * precoSaida;
  const supabase = db();
  const { data: atual } = await supabase.from('ia_uso').select('*').eq('empresa_id', empresaId).eq('mes', mesAtual()).maybeSingle();
  if (atual) {
    await supabase
      .from('ia_uso')
      .update({
        mensagens: Number(atual.mensagens) + 1,
        tokens_entrada: Number(atual.tokens_entrada) + tokensEntrada,
        tokens_saida: Number(atual.tokens_saida) + tokensSaida,
        custo_estimado: Number(atual.custo_estimado) + custo,
      })
      .eq('id', atual.id);
  } else {
    await supabase.from('ia_uso').insert({ empresa_id: empresaId, mes: mesAtual(), mensagens: 1, tokens_entrada: tokensEntrada, tokens_saida: tokensSaida, custo_estimado: custo });
  }
}

async function enviarTexto(empresa: Empresa, telefone: string, texto: string): Promise<void> {
  const base = {
    empresa_id: empresa.id,
    telefone_destino: telefone,
    template_nome: null,
    parametros: { texto },
    categoria: 'servico',
    custo_estimado: 0,
    agendado_para: new Date().toISOString(),
  };
  const { error } = await db().from('whatsapp_mensagens').insert({ ...base, tipo: 'atendente_ia' });
  if (error) {
    // Script 67 ainda não rodado (constraint de tipo): 'resposta' tem o mesmo envio.
    console.error('[atendente-ia] insert atendente_ia falhou, usando resposta', error.message);
    await db().from('whatsapp_mensagens').insert({ ...base, tipo: 'resposta' });
  }
  const { processarFilaEmpresa } = await import('./whatsappService');
  await processarFilaEmpresa(empresa.id).catch((err) => console.error('[atendente-ia] falha na fila', err));
}


/** Cliente já cadastrada no salão (mesmo telefone): a IA cumprimenta pelo nome e não pergunta de novo. */
async function buscarClienteConhecido(empresaId: string, telefone: string): Promise<{ nome: string } | null> {
  const digitos = telefone.replace(/\D/g, '');
  const variantes = new Set<string>([digitos]);
  if (digitos.startsWith('55')) variantes.add(digitos.slice(2));
  for (const v of [...variantes]) {
    if (v.length === 11) variantes.add(`${v.slice(0, 2)}${v.slice(3)}`); // sem o 9
    if (v.length === 10) variantes.add(`${v.slice(0, 2)}9${v.slice(2)}`); // com o 9
  }
  const { data } = await db().from('clientes').select('nome, telefone').eq('empresa_id', empresaId).in('telefone', [...variantes]).limit(1);
  const cliente = (data ?? [])[0] as { nome?: string } | undefined;
  return cliente?.nome ? { nome: cliente.nome } : null;
}

async function contextoSalao(empresa: Empresa, nomeClienteConhecida?: string): Promise<string> {
  const supabase = db();
  const [{ data: profissionais }, { data: servicos }, { data: horarios }] = await Promise.all([
    supabase.from('profissionais').select('id, nome, especialidade').eq('empresa_id', empresa.id).eq('ativo', true),
    supabase.from('servicos').select('id, nome, preco, duracao_minutos, profissional_servicos(profissional_id, preco, duracao_minutos)').eq('empresa_id', empresa.id).eq('ativo', true),
    supabase.from('horarios_trabalho').select('profissional_id, dia_semana, hora_inicio, hora_fim').in('profissional_id', ((await supabase.from('profissionais').select('id').eq('empresa_id', empresa.id).eq('ativo', true)).data ?? []).map((p) => p.id)),
  ]);
  const dias = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const nomesProf = new Map((profissionais ?? []).map((p) => [p.id, p.nome]));
  const linhasServicos = (servicos ?? []).map((s) => {
    const vinculos = (s.profissional_servicos as Array<{ profissional_id: string; preco: number; duracao_minutos: number }> | null) ?? [];
    const detalhes = vinculos.map((v) => `${nomesProf.get(v.profissional_id) ?? 'profissional'}: R$ ${Number(v.preco).toFixed(2).replace('.', ',')} (${v.duracao_minutos} min)`).join('; ');
    return `- ${s.nome}${detalhes ? ` — ${detalhes}` : ` — R$ ${Number(s.preco).toFixed(2).replace('.', ',')}`}`;
  });
  const linhasHorarios = (horarios ?? [])
    .map((h) => `${nomesProf.get(h.profissional_id) ?? ''} ${dias[h.dia_semana]}: ${String(h.hora_inicio ?? '').slice(0, 5)} às ${String(h.hora_fim ?? '').slice(0, 5)}`)
    .join('; ');
  const hoje = dataHoraLocal(new Date());
  const calendario = Array.from({ length: 15 }, (_, i) => {
    const d = dataHoraLocal(new Date(Date.now() + i * 24 * 60 * 60_000));
    return `${dias[d.diaSemana]} ${d.data}`;
  }).join('; ');
  return [
    `Salão: ${empresa.nome_exibicao}`,
    (empresa as Empresa & { endereco?: string | null }).endereco ? `Endereço: ${(empresa as Empresa & { endereco?: string | null }).endereco}` : '',
    `Horários de atendimento por profissional: ${linhasHorarios || 'consulte ao agendar'}`,
    `Serviços e preços:\n${linhasServicos.join('\n')}`,
    `Link de agendamento online: ${env.publicWebUrl.replace(/\/$/, '')}/${empresa.slug}`,
    `Hoje é ${hoje.data} (${dias[hoje.diaSemana]}), agora são ${hoje.hora}.`,
    nomeClienteConhecida ? `A cliente que está falando já é conhecida do salão: ${nomeClienteConhecida}. Cumprimente pelo nome e NÃO pergunte o nome dela — use "${nomeClienteConhecida}" no campo nome_cliente.` : '',
    `Calendário dos próximos dias (use EXATAMENTE estas datas, nunca calcule de cabeça): ${calendario}. Quando a cliente disser um dia da semana (ex.: "quarta"), é a PRIMEIRA ocorrência desse dia no calendário a partir de amanhã; se ela disser "hoje" ou "amanhã", use hoje/amanhã do calendário. Se ela disser só o dia da semana, sem horário, use acao "agendar" com a data dessa ocorrência e deixe "hora" vazia — o sistema oferece os horários livres.`,
  ]
    .filter(Boolean)
    .join('\n');
}

async function chamarIa(contexto: string, historico: Array<{ papel: string; texto: string }>, mensagem: string, escolhas?: { profissionalNome?: string; servicoNome?: string; segmento?: string }): Promise<{ resposta: RespostaIa; tokensEntrada: number; tokensSaida: number } | null> {
  const chave = process.env.IA_API_KEY;
  if (!chave) return null;
  const url = process.env.IA_API_URL ?? 'https://api.openai.com/v1/chat/completions';
  const modelo = process.env.IA_MODELO ?? 'gpt-4o-mini';
  const { carregarFluxo: carregarFluxoIaEmp } = await import('./fluxoService');
  const instrucoesEmp = await carregarFluxoIaEmp('empresas').then((f) => f.instrucoes_ia).catch(() => null);
  const sistema = `Você é a atendente virtual do salão abaixo, conversando pelo WhatsApp com uma cliente. Seja simpática, breve e clara, em português brasileiro. Use SOMENTE os dados do salão abaixo — nunca invente preço, serviço ou horário.
${instrucoesEmp ? `\nInstruções do dono para o teu tom e foco (editor de conversas): ${instrucoesEmp.slice(0, 1200)}\n` : ''}
${contexto}

Você pode: responder dúvidas (preços, horários, endereço, serviços) e ajudar a agendar. Use acao "escalar" SOMENTE se a cliente pedir explicitamente para falar com uma pessoa, reclamar de algo, ou pedir algo que você não pode resolver (ex.: reembolso, problema com atendimento anterior). Negociação de dia/horário NUNCA é motivo para escalar — continue ajudando a agendar.

${escolhas?.segmento ? `Segmento desta conversa (definido no fluxo "empresa inicia"): ${escolhas.segmento === 'turmas' ? 'aulas e mensalidade' : escolhas.segmento === 'produtos' ? 'produtos e vitrine' : 'agendamento de horário'}. Conduza a conversa nesse segmento.` : ''}
${escolhas?.servicoNome ? `A cliente já escolheu pelo menu: serviço "${escolhas.servicoNome}"${escolhas.profissionalNome ? ` com "${escolhas.profissionalNome}"` : ''}. Não pergunte de novo serviço/profissional — peça só o nome dela e o dia/horário desejado, e use esses nomes nos campos servico/profissional.` : ''}
Para agendar, você precisa de: nome da cliente, serviço, profissional (se a cliente não escolher, pergunte a preferência ou sugira), data e hora. Peça o que faltar, uma coisa de cada vez. Quando tiver tudo, use acao "agendar" com os campos preenchidos (data no formato AAAA-MM-DD, hora HH:MM). O sistema vai mostrar a data exata para a cliente confirmar antes de agendar de verdade — nunca diga que já agendou.

Responda SEMPRE em JSON válido, sem markdown:
{"resposta": "texto para a cliente", "acao": "nenhuma"|"agendar"|"escalar", "nome_cliente": "...", "servico": "...", "profissional": "...", "data": "AAAA-MM-DD", "hora": "HH:MM"}
Inclua nome_cliente/servico/profissional/data/hora sempre que souber (mesmo em acao "nenhuma"), para não perder o fio da conversa.`;
  const mensagens = [
    { role: 'system', content: sistema },
    ...historico.slice(-10).map((h) => ({ role: h.papel === 'cliente' ? 'user' : 'assistant', content: h.texto })),
    { role: 'user', content: mensagem },
  ];
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chave}` },
    body: JSON.stringify({ model: modelo, messages: mensagens, temperature: 0.4, response_format: { type: 'json_object' } }),
  });
  if (!resp.ok) {
    console.error('[atendente-ia] IA respondeu', resp.status, (await resp.text().catch(() => '')).slice(0, 300));
    return null;
  }
  const corpo = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const texto = corpo.choices?.[0]?.message?.content ?? '';
  try {
    const parsed = JSON.parse(texto) as RespostaIa;
    if (!parsed.resposta) return null;
    return {
      resposta: { ...parsed, acao: parsed.acao ?? 'nenhuma' },
      tokensEntrada: Number(corpo.usage?.prompt_tokens ?? 0),
      tokensSaida: Number(corpo.usage?.completion_tokens ?? 0),
    };
  } catch {
    return null;
  }
}

async function tentarAgendar(empresa: Empresa, telefone: string, dados: RespostaIa): Promise<string> {
  const supabase = db();
  const { data: servicos } = await supabase
    .from('servicos')
    .select('id, nome, preco, duracao_minutos, vagas, profissional_servicos(profissional_id, preco, duracao_minutos)')
    .eq('empresa_id', empresa.id)
    .eq('ativo', true);
  const servico = (servicos ?? []).find((s) => s.nome.toLowerCase() === String(dados.servico ?? '').toLowerCase())
    ?? (servicos ?? []).find((s) => s.nome.toLowerCase().includes(String(dados.servico ?? '').toLowerCase()));
  if (!servico) return 'Não encontrei esse serviço aqui. Pode me dizer o nome exato do serviço que você quer?';
  const { data: profissionais } = await supabase.from('profissionais').select('id, nome').eq('empresa_id', empresa.id).eq('ativo', true);
  const vinculos = (servico.profissional_servicos as Array<{ profissional_id: string; preco: number; duracao_minutos: number }> | null) ?? [];
  const profissional = (profissionais ?? []).find((p) => p.nome.toLowerCase().includes(String(dados.profissional ?? '').toLowerCase()))
    ?? (profissionais ?? []).find((p) => vinculos.some((v) => v.profissional_id === p.id));
  if (!profissional) return 'Não encontrei essa profissional. Com quem você gostaria de agendar?';
  const vinculo = vinculos.find((v) => v.profissional_id === profissional.id);
  const preco = Number(vinculo?.preco ?? servico.preco);
  const duracao = Number(vinculo?.duracao_minutos ?? servico.duracao_minutos);
  const inicio = instanteDeDataHora(String(dados.data), String(dados.hora));
  if (inicio <= new Date()) return 'Esse horário já passou. Pode escolher outro dia e horário?';
  const fim = adicionarMinutos(inicio, duracao);
  try {
    await garantirSemColisao(profissional.id, inicio, fim, empresa.id, { servicoId: servico.id, vagas: Number(servico.vagas ?? 1) });
  } catch {
    const disponibilidade = await calcularDisponibilidade({ empresaId: empresa.id, profissionalId: profissional.id, servicoId: servico.id, data: String(dados.data) }).catch(() => null);
    const livres = (disponibilidade ?? []).slice(0, 4).map((h) => dataHoraLocal(new Date(h.inicio)).hora);
    return livres.length > 0
      ? `Esse horário está ocupado. Nesse dia, ${profissional.nome} tem livre: ${livres.join(', ')}. Algum serve para você?`
      : `Nesse dia não há mais horários livres com ${profissional.nome}. Quer tentar outro dia?`;
  }
  const digitos = telefone.replace(/\D/g, '');
  const { data: clienteExistente } = await supabase.from('clientes').select('id, nome').eq('empresa_id', empresa.id).eq('telefone', digitos).maybeSingle();
  let clienteId = clienteExistente?.id as string | undefined;
  let clienteNome = clienteExistente?.nome as string | undefined;
  if (!clienteId) {
    const { data: novo, error } = await supabase
      .from('clientes')
      .insert({ empresa_id: empresa.id, nome: dados.nome_cliente ?? 'Cliente', telefone: digitos })
      .select('id, nome')
      .single();
    if (error) throw error;
    clienteId = novo.id;
    clienteNome = novo.nome;
  }
  const { data: agendamento, error } = await supabase
    .from('agendamentos')
    .insert({
      empresa_id: empresa.id,
      cliente_id: clienteId,
      profissional_id: profissional.id,
      servico_id: servico.id,
      data_hora_inicio: inicio.toISOString(),
      data_hora_fim: fim.toISOString(),
      status: 'agendado',
      preco_cobrado: preco,
    })
    .select('id')
    .single();
  if (error) throw error;
  await confirmarCapacidadeTurma(agendamento.id, profissional.id, servico.id, inicio, fim, Number(servico.vagas ?? 1));
  await enfileirarMensagensAgendamento(empresa, {
    agendamentoId: agendamento.id,
    clienteId: clienteId!,
    clienteNome: clienteNome ?? dados.nome_cliente ?? 'Cliente',
    clienteTelefone: digitos,
    servicoNome: servico.nome,
    profissionalNome: profissional.nome,
    inicioISO: inicio.toISOString(),
  });
  const local = dataHoraLocal(inicio);
  return `Prontinho! Agendei ${servico.nome} com ${profissional.nome} para ${local.data.split('-').reverse().join('/')} às ${local.hora}. Você vai receber a confirmação aqui no WhatsApp. 💜`;
}

/* ------------------------------------------------------------------ */
/* Fluxo guiado (Christopher, 2026-12-10): menu com botões →           */
/* profissional → serviço → IA assume (nome, dia e hora).              */
/* ------------------------------------------------------------------ */

interface FluxoIa {
  etapa: 'menu' | 'profissional' | 'servico' | 'ia' | 'humano' | 'inicio_empresa';
  pausado_ate?: string;
  profissional_id?: string;
  servico_id?: string;
  /** Segmento escolhido no fluxo "empresa inicia": define como o bot continua. */
  segmento?: 'agendamento' | 'turmas' | 'produtos';
  /** Agendamento proposto aguardando o "sim" da cliente (confirmação da data). */
  pendente?: { data: string; hora: string; nome_cliente?: string; servico?: string; profissional?: string; opcoes?: Array<{ data: string; hora: string }> };
  atualizado_em: string;
}

type HistoricoIa = Array<{ papel: string; texto: string }>;

async function salvarConversaIa(empresaId: string, telefone: string, historico: HistoricoIa, fluxo: FluxoIa | null): Promise<void> {
  const supabase = db();
  const base = { historico, atualizado_em: new Date().toISOString() };
  const { data: existente } = await supabase.from('ia_conversas').select('id').eq('empresa_id', empresaId).eq('telefone_cliente', telefone).maybeSingle();
  const comFluxo = existente
    ? await supabase.from('ia_conversas').update({ ...base, fluxo }).eq('id', existente.id)
    : await supabase.from('ia_conversas').insert({ empresa_id: empresaId, telefone_cliente: telefone, ...base, fluxo });
  if (comFluxo.error) {
    // Script 62 (coluna fluxo) ainda não rodado: salva sem o fluxo.
    if (existente) await supabase.from('ia_conversas').update(base).eq('id', existente.id);
    else await supabase.from('ia_conversas').insert({ empresa_id: empresaId, telefone_cliente: telefone, ...base });
  }
}

async function enviarBotoesIa(empresa: Empresa, telefone: string, texto: string, botoes: Array<{ id: string; titulo: string }>): Promise<void> {
  const { buscarConexao, enviarInterativoMetaCloud } = await import('./whatsappService');
  const conexao = await buscarConexao(empresa.id).catch(() => null);
  if (conexao && botoes.length > 0) {
    await enviarInterativoMetaCloud(conexao, telefone, texto, botoes.slice(0, 3)).catch(async () => {
      await enviarTexto(empresa, telefone, `${texto}\n${botoes.map((b, i) => `${i + 1}. ${b.titulo}`).join('\n')}`);
    });
  } else {
    await enviarTexto(empresa, telefone, botoes.length > 0 ? `${texto}\n${botoes.map((b, i) => `${i + 1}. ${b.titulo}`).join('\n')}` : texto);
  }
}

async function profissionaisAtivos(empresaId: string): Promise<Array<{ id: string; nome: string }>> {
  const { data } = await db().from('profissionais').select('id, nome').eq('empresa_id', empresaId).eq('ativo', true).order('nome');
  return (data ?? []) as Array<{ id: string; nome: string }>;
}

async function servicosDoProfissional(empresaId: string, profissionalId?: string): Promise<Array<{ id: string; nome: string; preco: number }>> {
  const { data } = await db()
    .from('servicos')
    .select('id, nome, preco, profissional_servicos(profissional_id, preco)')
    .eq('empresa_id', empresaId)
    .eq('ativo', true)
    .order('nome');
  return ((data ?? []) as Array<{ id: string; nome: string; preco: number; profissional_servicos?: Array<{ profissional_id: string; preco: number }> | null }>)
    .filter((sv) => !profissionalId || (sv.profissional_servicos ?? []).some((v) => v.profissional_id === profissionalId))
    .map((sv) => ({
      id: sv.id,
      nome: sv.nome,
      preco: Number((sv.profissional_servicos ?? []).find((v) => v.profissional_id === profissionalId)?.preco ?? sv.preco),
    }));
}

function tituloBotaoIa(nome: string): string {
  return nome.length <= 20 ? nome : `${nome.slice(0, 19)}…`;
}

function precoTxt(valor: number): string {
  return `R$ ${valor.toFixed(2).replace('.', ',')}`;
}

async function enviarMenuIa(empresa: Empresa, telefone: string, historico: HistoricoIa): Promise<void> {
  const conhecida = await buscarClienteConhecido(empresa.id, telefone).catch(() => null);
  const { carregarFluxo, passoDoFluxo, aplicarVariaveis } = await import('./fluxoService');
  const fluxo = await carregarFluxo('empresas').catch(() => null);
  const passoSaudacao = fluxo ? passoDoFluxo(fluxo, conhecida ? 'saudacao_conhecida' : 'saudacao_nova') : null;
  const texto = passoSaudacao?.texto.trim()
    ? aplicarVariaveis(passoSaudacao.texto, { nome: conhecida ? conhecida.nome.split(' ')[0] : '', empresa: empresa.nome_exibicao })
    : conhecida
      ? `Oi, ${conhecida.nome.split(' ')[0]}! Que bom te ver de novo aqui no ${empresa.nome_exibicao}. Quer agendar um horário?`
      : `Olá! Sou a atendente virtual do ${empresa.nome_exibicao}. Quer agendar um horário?`;
  const botoesFluxo = passoSaudacao?.botoes.filter((b) => b.titulo.trim()) ?? [];
  const idsPorDestino: Record<string, string> = { agendar: 'ia_agendar', duvida: 'ia_duvida', equipe: 'ia_equipe' };
  await enviarBotoesIa(empresa, telefone, texto, botoesFluxo.length
    ? botoesFluxo.slice(0, 3).map((b) => ({ id: idsPorDestino[b.destino] ?? 'ia_agendar', titulo: b.titulo.slice(0, 20) }))
    : [
        { id: 'ia_agendar', titulo: 'Agendar atendimento' },
        { id: 'ia_duvida', titulo: 'Tirar uma dúvida' },
        { id: 'ia_equipe', titulo: 'Falar com a equipe' },
      ]);
  await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto }].slice(-12), { etapa: 'menu', atualizado_em: new Date().toISOString() });
}

async function enviarProfissionaisIa(empresa: Empresa, telefone: string, historico: HistoricoIa): Promise<void> {
  const profissionais = await profissionaisAtivos(empresa.id);
  if (profissionais.length <= 1) {
    await enviarServicosIa(empresa, telefone, historico, profissionais[0]?.id);
    return;
  }
  const { carregarFluxo: carregarFluxoProf, passoDoFluxo: passoProf } = await import('./fluxoService');
  const texto = await carregarFluxoProf('empresas').then((f) => passoProf(f, 'pergunta_profissional')?.texto.trim() || 'Com quem você quer agendar?').catch(() => 'Com quem você quer agendar?');
  if (profissionais.length <= 3) {
    await enviarBotoesIa(empresa, telefone, texto, profissionais.map((p) => ({ id: `ia_prof:${p.id}`, titulo: tituloBotaoIa(p.nome) })));
  } else {
    await enviarTexto(empresa, telefone, `${texto}\n${profissionais.map((p, i) => `${i + 1}. ${p.nome}`).join('\n')}\nResponda com o número ou o nome.`);
  }
  await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto }].slice(-12), { etapa: 'profissional', atualizado_em: new Date().toISOString() });
}

async function enviarServicosIa(empresa: Empresa, telefone: string, historico: HistoricoIa, profissionalId?: string): Promise<void> {
  const servicos = await servicosDoProfissional(empresa.id, profissionalId);
  if (servicos.length === 0) {
    await enviarTexto(empresa, telefone, 'No momento não há serviços disponíveis para agendar por aqui. Você pode agendar pelo link: ' + `${env.publicWebUrl.replace(/\/$/, '')}/${empresa.slug}`);
    await salvarConversaIa(empresa.id, telefone, historico, { etapa: 'ia', profissional_id: profissionalId, atualizado_em: new Date().toISOString() });
    return;
  }
  const { carregarFluxo: carregarFluxoServ, passoDoFluxo: passoServ } = await import('./fluxoService');
  const texto = await carregarFluxoServ('empresas').then((f) => passoServ(f, 'pergunta_servico')?.texto.trim() || 'Qual serviço você quer?').catch(() => 'Qual serviço você quer?');
  if (servicos.length <= 3) {
    await enviarBotoesIa(empresa, telefone, texto, servicos.map((sv) => ({ id: `ia_serv:${sv.id}`, titulo: tituloBotaoIa(sv.nome) })));
  } else {
    await enviarTexto(empresa, telefone, `${texto}\n${servicos.map((sv, i) => `${i + 1}. ${sv.nome} — ${precoTxt(sv.preco)}`).join('\n')}\nResponda com o número ou o nome do serviço.`);
  }
  await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto }].slice(-12), { etapa: 'servico', profissional_id: profissionalId, atualizado_em: new Date().toISOString() });
}

function escolherDaLista<T extends { id: string; nome: string }>(lista: T[], texto: string): T | null {
  const limpo = texto.trim().toLowerCase();
  const numero = Number(limpo);
  if (Number.isInteger(numero) && numero >= 1 && numero <= lista.length) return lista[numero - 1];
  return lista.find((item) => item.nome.toLowerCase() === limpo) ?? lista.find((item) => item.nome.toLowerCase().includes(limpo) && limpo.length >= 3) ?? null;
}

const PAUSA_HUMANO_HORAS = 8;

/**
 * A pessoa da equipe assumiu a conversa (respondeu pelo WhatsApp
 * Business ou tocou em "Assumir conversa" no painel): a IA e a
 * resposta automática param por 12h para aquela cliente. Cada nova
 * mensagem da equipe renova a pausa.
 */
export async function pausarIaHumano(empresaId: string, telefone: string): Promise<void> {
  const supabase = db();
  const { data: conversa } = await supabase.from('ia_conversas').select('historico, fluxo').eq('empresa_id', empresaId).eq('telefone_cliente', telefone).maybeSingle();
  const historico = ((conversa?.historico as HistoricoIa | null) ?? []).slice(-12);
  const fluxoAtual = (conversa as { fluxo?: FluxoIa | null } | null)?.fluxo ?? null;
  // Empresa chamou primeiro (sem conversa em andamento): o bot continua
  // quando a cliente responder, pelo fluxo "empresa inicia" — sem pausa.
  const semEngajamento = !fluxoAtual && historico.length === 0;
  if (semEngajamento) {
    await salvarConversaIa(empresaId, telefone, historico, {
      etapa: 'inicio_empresa',
      atualizado_em: new Date().toISOString(),
    });
    return;
  }
  await salvarConversaIa(empresaId, telefone, historico, {
    etapa: 'humano',
    pausado_ate: new Date(Date.now() + PAUSA_HUMANO_HORAS * 60 * 60_000).toISOString(),
    atualizado_em: new Date().toISOString(),
  });
}

export async function retomarIaHumano(empresaId: string, telefone: string): Promise<void> {
  const supabase = db();
  const { data: conversa } = await supabase.from('ia_conversas').select('historico').eq('empresa_id', empresaId).eq('telefone_cliente', telefone).maybeSingle();
  const historico = ((conversa?.historico as HistoricoIa | null) ?? []).slice(-12);
  await salvarConversaIa(empresaId, telefone, historico, null);
}

async function avisarEquipeIa(empresa: Empresa, telefone: string, texto: string): Promise<void> {
  await db().from('notificacoes').insert({
    empresa_id: empresa.id,
    tipo: 'atendente_ia_escalacao',
    titulo: 'Cliente quer falar com a equipe',
    mensagem: `A cliente do número ${telefone} pediu atendimento humano no WhatsApp. Última mensagem: "${texto.slice(0, 200)}"`,
  });
}

/**
 * Processa uma mensagem da cliente com o Atendente IA.
 * Começo padronizado por botões (menu → profissional → serviço);
 * depois a IA assume a conversa (nome, dia e hora). Dúvidas livres
 * vão direto para a IA. Retorna true se respondeu.
 */
export async function processarMensagemAtendenteIa(empresa: Empresa, telefone: string, texto: string, payloadBotao = ''): Promise<boolean> {
  const empresaIa = empresa as Empresa & { atendente_ia_ativo?: boolean };
  if (!empresaIa.atendente_ia_ativo) return false;
  if (!planoDe(empresa.plano).financeiro) return false;
  if (!process.env.IA_API_KEY) return false;
  if (!texto.trim() && !payloadBotao) return false;
  const supabase = db();
  try {
    if ((await custoMes(empresa.id)) >= IA_TETO_SEGURANCA_MES) {
      await enviarTexto(empresa, telefone, `Olá! Para agendar no ${empresa.nome_exibicao}, é só tocar aqui: ${env.publicWebUrl.replace(/\/$/, '')}/${empresa.slug} — ou me conte o que você precisa que a equipe te responde.`);
      await supabase.from('notificacoes').insert({
        empresa_id: empresa.id,
        tipo: 'atendente_ia_teto',
        titulo: 'Atendente IA no modo simples',
        mensagem: 'O limite mensal do Atendente IA foi atingido e ele passou a responder só com o link de agendamento. Fale com a PlinWeb para ampliar o pacote.',
      });
      return true;
    }
    const { data: conversa } = await supabase.from('ia_conversas').select('*').eq('empresa_id', empresa.id).eq('telefone_cliente', telefone).maybeSingle();
    let historico = ((conversa?.historico as HistoricoIa | null) ?? []).slice(-10);
    let fluxo = ((conversa as { fluxo?: FluxoIa | null } | null)?.fluxo ?? null) as FluxoIa | null;
    const agora = Date.now();
    if (fluxo && agora - new Date(fluxo.atualizado_em).getTime() > 6 * 60 * 60_000) {
      fluxo = null;
      historico = [];
    }
    const textoCliente = payloadBotao ? '' : texto;
    if (textoCliente) historico = [...historico, { papel: 'cliente', texto: textoCliente }].slice(-12);

    // Equipe assumiu: IA e resposta automática ficam em silêncio
    // até a pausa vencer (ou o painel devolver para a IA).
    if (fluxo?.etapa === 'humano') {
      if (fluxo.pausado_ate && new Date(fluxo.pausado_ate).getTime() > agora) {
        await salvarConversaIa(empresa.id, telefone, historico, fluxo);
        return true;
      }
      fluxo = null;
      historico = [];
    }

    const clienteConhecida = await buscarClienteConhecido(empresa.id, telefone).catch(() => null);
    // Empresa iniciou a conversa: o bot continua pelo fluxo editável
    // "empresa inicia" — abertura com o comando de segmento.
    if (fluxo?.etapa === 'inicio_empresa') {
      const { carregarFluxo, passoDoFluxo, aplicarVariaveis } = await import('./fluxoService');
      const fluxoInicio = await carregarFluxo('empresas_inicio').catch(() => null);
      const idsSeg: Record<string, 'agendamento' | 'turmas' | 'produtos'> = { ia_seg_agendamento: 'agendamento', ia_seg_turmas: 'turmas', ia_seg_produtos: 'produtos' };
      const passoSegId: Record<string, string> = { agendamento: 'seg_agendamento', turmas: 'seg_turmas', produtos: 'seg_produtos' };
      const segmentoEscolhido = idsSeg[payloadBotao]
        ?? (fluxoInicio ? (['agendamento', 'turmas', 'produtos'] as const).find((seg) => {
            const passo = passoDoFluxo(fluxoInicio, 'abertura');
            return passo?.botoes.some((b) => b.destino === passoSegId[seg] && b.titulo.trim().toLowerCase() === textoCliente.trim().toLowerCase());
          }) : undefined);
      if (!fluxo.segmento && segmentoEscolhido && fluxoInicio) {
        const passo = passoDoFluxo(fluxoInicio, passoSegId[segmentoEscolhido]);
        const textoSeg = passo?.texto.trim() ? aplicarVariaveis(passo.texto, { empresa: empresa.nome_exibicao, nome: clienteConhecida?.nome.split(' ')[0] ?? '' }) : 'Como posso te ajudar?';
        const idsPorDestino: Record<string, string> = { agendar: 'ia_agendar', duvida: 'ia_duvida', equipe: 'ia_equipe' };
        const botoes = (passo?.botoes.filter((b) => b.titulo.trim()) ?? []).slice(0, 3).map((b) => ({ id: idsPorDestino[b.destino] ?? 'ia_duvida', titulo: b.titulo.slice(0, 20) }));
        if (botoes.length) await enviarBotoesIa(empresa, telefone, textoSeg, botoes);
        else await enviarTexto(empresa, telefone, textoSeg);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: textoSeg }].slice(-12), { etapa: 'menu', segmento: segmentoEscolhido, atualizado_em: new Date().toISOString() });
        return true;
      }
      if (!fluxo.segmento && fluxoInicio) {
        const abertura = passoDoFluxo(fluxoInicio, 'abertura');
        const textoAbertura = abertura?.texto.trim() ? aplicarVariaveis(abertura.texto, { empresa: empresa.nome_exibicao, nome: clienteConhecida?.nome.split(' ')[0] ?? '' }) : `Oi! Aqui é a atendente virtual do ${empresa.nome_exibicao}. Como posso te ajudar?`;
        const botoes = (abertura?.botoes.filter((b) => b.titulo.trim()) ?? []).slice(0, 3).map((b) => ({ id: `ia_seg_${b.destino.replace('seg_', '')}`, titulo: b.titulo.slice(0, 20) }));
        if (botoes.length) await enviarBotoesIa(empresa, telefone, textoAbertura, botoes);
        else await enviarTexto(empresa, telefone, textoAbertura);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: textoAbertura }].slice(-12), { etapa: 'inicio_empresa', atualizado_em: new Date().toISOString() });
        return true;
      }
      fluxo = { etapa: 'menu', segmento: fluxo.segmento, atualizado_em: new Date().toISOString() };
    }

    const irParaIa = async (mensagemIa: string, fluxoAtual: FluxoIa | null): Promise<boolean> => {
      // A cliente insistiu no dia+hora ("tem que ser quarta às 10"):
      // oferece a outra semana — "próxima quarta" é a mais perto,
      // "outra quarta" é a da semana seguinte.
      // "Mais cedo" / "mais tarde": continua no mesmo dia, outro horário.
      if (fluxoAtual?.pendente?.opcoes?.length && fluxoAtual.servico_id && fluxoAtual.profissional_id && /mais cedo|antes das|mais tarde|depois das/i.test(textoCliente)) {
        const pend = fluxoAtual.pendente;
        const nomesDias = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
        const fmt = (data: string) => {
          const [ano, mes, dia] = data.split('-').map(Number);
          return `${nomesDias[new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay()]}, dia ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}`;
        };
        const slots = await calcularDisponibilidade({ empresaId: empresa.id, profissionalId: fluxoAtual.profissional_id, servicoId: fluxoAtual.servico_id, data: pend.data }).catch(() => []);
        const horas = slots.map((h) => dataHoraLocal(new Date(h.inicio)).hora);
        const maisCedo = /mais cedo|antes das/i.test(textoCliente);
        // "Mais cedo" é antes do horário mais cedo já oferecido (não do pedido original).
        const horasOferecidas = (pend.opcoes ?? []).map((o) => o.hora).sort();
        const horaAlvo = pend.hora || (maisCedo ? horasOferecidas[0] : horasOferecidas[horasOferecidas.length - 1]) || '10:00';
        const candidatas = maisCedo ? horas.filter((h) => h < horaAlvo) : horas.filter((h) => h > horaAlvo);
        const escolhida = candidatas.length > 0 ? (maisCedo ? candidatas[candidatas.length - 1] : candidatas[0]) : null;
        const textoNovo = escolhida
          ? `Na próxima ${fmt(pend.data)}, ${maisCedo ? 'mais cedo' : 'mais tarde'} tenho ${escolhida}. Pode ser?`
          : maisCedo
            ? `Na próxima ${fmt(pend.data)}, ${horaAlvo} é o horário mais cedo que tenho. Pode ser esse?`
            : `Na próxima ${fmt(pend.data)} não tenho horário mais tarde livre. Quer que eu veja outro dia?`;
        await enviarTexto(empresa, telefone, textoNovo);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: textoNovo }].slice(-12), { etapa: 'ia', profissional_id: fluxoAtual.profissional_id, servico_id: fluxoAtual.servico_id, pendente: { ...pend, hora: escolhida ?? horaAlvo, opcoes: escolhida ? [{ data: pend.data, hora: escolhida }] : [{ data: pend.data, hora: horaAlvo }] }, atualizado_em: new Date().toISOString() });
        return true;
      }
      const diaInsistido = dataDoDiaDaSemana(textoCliente);
      const horaInsistida = textoCliente.match(/\b(\d{1,2})[:h](\d{2})?\b/);
      const horaInsistidaFmt = horaInsistida ? `${String(Number(horaInsistida[1])).padStart(2, '0')}:${horaInsistida[2] ?? '00'}` : null;
      if (fluxoAtual?.pendente?.opcoes?.length && fluxoAtual.servico_id && fluxoAtual.profissional_id && ((diaInsistido && diaInsistido === fluxoAtual.pendente.data && horaInsistidaFmt === fluxoAtual.pendente.hora) || /tem que ser|só pode|precisa ser|somente/i.test(textoCliente))) {
        const pend = fluxoAtual.pendente;
        const nomesDias = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
        const fmt = (data: string) => {
          const [ano, mes, dia] = data.split('-').map(Number);
          return `${nomesDias[new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay()]}, dia ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}`;
        };
        const outraData = dataHoraLocal(new Date(new Date(`${pend.data}T12:00:00Z`).getTime() + 7 * 24 * 60 * 60_000)).data;
        const slots = await calcularDisponibilidade({ empresaId: empresa.id, profissionalId: fluxoAtual.profissional_id, servicoId: fluxoAtual.servico_id, data: outraData }).catch(() => []);
        const horas = slots.map((h) => dataHoraLocal(new Date(h.inicio)).hora);
        const horaAlvo = pend.hora || '10:00';
        let textoOutra: string;
        let opcoesOutra: Array<{ data: string; hora: string }> = [];
        if (horas.includes(horaAlvo)) {
          opcoesOutra = [{ data: outraData, hora: horaAlvo }];
          textoOutra = `Na próxima ${fmt(pend.data)}, às ${horaAlvo} não tem vaga. Na outra ${fmt(outraData)}, tenho ${horaAlvo} livre. Pode ser?`;
        } else if (horas.length > 0) {
          const proxima = horas.slice().sort((a, b) => Math.abs(Number(a.replace(':', '')) - Number(horaAlvo.replace(':', ''))) - Math.abs(Number(b.replace(':', '')) - Number(horaAlvo.replace(':', ''))))[0];
          opcoesOutra = [{ data: outraData, hora: proxima }];
          textoOutra = `Na próxima ${fmt(pend.data)}, às ${horaAlvo} não tem vaga. Na outra ${fmt(outraData)}, às ${horaAlvo} também não tem — o horário mais próximo é ${proxima}. Pode ser?`;
        } else {
          textoOutra = `Na outra ${fmt(outraData)} também não há horários livres. Quer que eu veja outro dia da semana?`;
        }
        await enviarTexto(empresa, telefone, textoOutra);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: textoOutra }].slice(-12), { etapa: 'ia', profissional_id: fluxoAtual.profissional_id, servico_id: fluxoAtual.servico_id, pendente: { ...pend, data: outraData, opcoes: opcoesOutra }, atualizado_em: new Date().toISOString() });
        return true;
      }
      // A cliente escolheu entre as opções oferecidas (dia/horário): agenda direto.
      if (fluxoAtual?.pendente?.opcoes?.length) {
        const opcoes = fluxoAtual.pendente.opcoes;
        const diaMatch = textoCliente.match(/dia\s*(\d{1,2})/i) ?? textoCliente.match(/\b(\d{1,2})\/(\d{1,2})\b/);
        const horaMatch = textoCliente.match(/\b(\d{1,2})[:h](\d{2})?\b/);
        const horaPedida = horaMatch ? `${String(Number(horaMatch[1])).padStart(2, '0')}:${horaMatch[2] ?? '00'}` : null;
        const numeroMatch = textoCliente.trim().match(/^(?:opção\s*)?([123])\b/i);
        const diaSemanaMatch = dataDoDiaDaSemana(textoCliente);
        let escolhida = numeroMatch && opcoes[Number(numeroMatch[1]) - 1]
          ? opcoes[Number(numeroMatch[1]) - 1]
          : diaMatch
            ? opcoes.find((o) => Number(o.data.slice(8, 10)) === Number(diaMatch[1]) && (!horaPedida || o.hora === horaPedida)) ?? opcoes.find((o) => Number(o.data.slice(8, 10)) === Number(diaMatch[1]))
            : diaSemanaMatch
              ? opcoes.find((o) => o.data === diaSemanaMatch && (!horaPedida || o.hora === horaPedida)) ?? opcoes.find((o) => o.data === diaSemanaMatch)
              : horaPedida
                ? opcoes.find((o) => o.hora === horaPedida)
                : /\b(sim|pode|confirmo|confirma|isso|ok|perfeito|fechado|agendar)\b/i.test(textoCliente)
                  ? opcoes.find((o) => o.hora === fluxoAtual.pendente!.hora) ?? opcoes[0]
                  : undefined;
        if (escolhida) {
          const pend = fluxoAtual.pendente;
          const respostaFinal = await tentarAgendar(empresa, telefone, { resposta: '', acao: 'agendar', nome_cliente: pend.nome_cliente, servico: pend.servico, profissional: pend.profissional, data: escolhida.data, hora: escolhida.hora });
          const agendou = respostaFinal.startsWith('Prontinho!');
          await enviarTexto(empresa, telefone, respostaFinal);
          await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: respostaFinal }].slice(-12), agendou ? null : { etapa: 'ia', profissional_id: fluxoAtual.profissional_id, servico_id: fluxoAtual.servico_id, atualizado_em: new Date().toISOString() });
          return true;
        }
      }
      // A cliente confirmou a data proposta: agenda direto, sem nova chamada à IA.
      if (fluxoAtual?.pendente && /\b(sim|pode|confirmo|confirma|isso|ok|perfeito|fechado|agendar)\b/i.test(textoCliente) && !dataDoDiaDaSemana(textoCliente)) {
        const pend = fluxoAtual.pendente;
        const respostaFinal = await tentarAgendar(empresa, telefone, { resposta: '', acao: 'agendar', nome_cliente: pend.nome_cliente, servico: pend.servico, profissional: pend.profissional, data: pend.data, hora: pend.hora });
        const agendou = respostaFinal.startsWith('Prontinho!');
        await enviarTexto(empresa, telefone, respostaFinal);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: respostaFinal }].slice(-12), agendou ? null : { etapa: 'ia', profissional_id: fluxoAtual.profissional_id, servico_id: fluxoAtual.servico_id, atualizado_em: new Date().toISOString() });
        return true;
      }
      const contexto = await contextoSalao(empresa, clienteConhecida?.nome);
      let escolhas: { profissionalNome?: string; servicoNome?: string; segmento?: string } | undefined;
      if (fluxoAtual?.segmento) escolhas = { segmento: fluxoAtual.segmento };
      if (fluxoAtual?.servico_id || fluxoAtual?.profissional_id) {
        const [profs, servs] = await Promise.all([profissionaisAtivos(empresa.id), servicosDoProfissional(empresa.id, fluxoAtual.profissional_id)]);
        escolhas = {
          ...escolhas,
          profissionalNome: profs.find((p) => p.id === fluxoAtual.profissional_id)?.nome,
          servicoNome: servs.find((sv) => sv.id === fluxoAtual.servico_id)?.nome,
        };
      }
      const resultado = await chamarIa(contexto, historico, mensagemIa, escolhas).catch((err) => {
        console.error('[atendente-ia] chamarIa lancou', err);
        return null;
      });
      if (!resultado) {
        // A IA falhou (rede/modelo): nunca deixa a cliente no vácuo —
        // pede nome e horário em texto e mantém o fluxo na etapa IA.
        console.error('[atendente-ia] IA sem resposta, usando texto de reserva');
        const reserva = escolhas?.servicoNome
          ? `Perfeito, ${escolhas.servicoNome}${escolhas.profissionalNome ? ` com ${escolhas.profissionalNome}` : ''}! Me conta teu nome e o dia e horário que tu prefere, que eu já verifico a agenda.`
          : 'Me conta teu nome e o dia e horário que tu prefere, que eu já verifico a agenda para ti.';
        await enviarTexto(empresa, telefone, reserva);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: reserva }].slice(-12), { etapa: 'ia', profissional_id: fluxoAtual?.profissional_id, servico_id: fluxoAtual?.servico_id, atualizado_em: new Date().toISOString() });
        return true;
      }
      await registrarUso(empresa.id, resultado.tokensEntrada, resultado.tokensSaida);
      const ia = resultado.resposta;
      if (escolhas?.servicoNome) ia.servico = escolhas.servicoNome;
      if (!ia.nome_cliente && clienteConhecida) ia.nome_cliente = clienteConhecida.nome;
      if (escolhas?.profissionalNome) ia.profissional = escolhas.profissionalNome;
      let respostaFinal = ia.resposta;
      let agendou = false;
      const dataCitada = dataDoDiaDaSemana(mensagemIa) ?? dataDoDiaDaSemana(historico.filter((h) => h.papel === 'cliente').map((h) => h.texto).join(' '));
      if (dataCitada && ia.data && ia.data !== dataCitada) ia.data = dataCitada;
      if (ia.acao === 'agendar' && ia.servico && ia.data && (ia.hora || dataCitada)) {
        const nomesDias = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
        const fmtData = (data: string) => {
          const [ano, mes, dia] = data.split('-').map(Number);
          return `${nomesDias[new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay()]}, dia ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}`;
        };
        // Cliente citou o dia da semana (com ou sem hora), sem o dia do mês:
        // poucas opções, uma por dia — nunca uma lista longa.
        if (dataCitada && fluxoAtual?.servico_id && fluxoAtual?.profissional_id) {
          const profId = fluxoAtual.profissional_id;
          const servId = fluxoAtual.servico_id;
          const slotsDe = async (data: string) => {
            const slots = await calcularDisponibilidade({ empresaId: empresa.id, profissionalId: profId, servicoId: servId, data }).catch(() => []);
            return slots.map((h) => dataHoraLocal(new Date(h.inicio)).hora);
          };
          const somaDias = (data: string, dias: number) => dataHoraLocal(new Date(new Date(`${data}T12:00:00Z`).getTime() + dias * 24 * 60 * 60_000)).data;
          const maisProxima = (horas: string[], alvo: string) => horas.slice().sort((a, b) => Math.abs(Number(a.replace(':', '')) - Number(alvo.replace(':', ''))) - Math.abs(Number(b.replace(':', '')) - Number(alvo.replace(':', ''))))[0];
          const opcoes: Array<{ data: string; hora: string }> = [];
          let textoOpcoes = '';
          if (ia.hora) {
            const horasDia = await slotsDe(dataCitada);
            if (horasDia.includes(ia.hora)) {
              // Tem vaga na próxima ocorrência: confirma direto.
              opcoes.push({ data: dataCitada, hora: ia.hora });
              textoOpcoes = `Pode ser na próxima ${fmtData(dataCitada)} às ${ia.hora}?`;
            } else {
              const manha = horasDia.filter((h) => h < '12:00');
              const mesmoDia = manha.length > 0 ? maisProxima(manha, ia.hora) : maisProxima(horasDia, ia.hora);
              if (mesmoDia) opcoes.push({ data: dataCitada, hora: mesmoDia });
              for (const delta of [-1, 1]) {
                const dataAlt = somaDias(dataCitada, delta);
                const horasAlt = await slotsDe(dataAlt);
                const escolhida = horasAlt.includes(ia.hora) ? ia.hora : maisProxima(horasAlt, ia.hora);
                if (escolhida) opcoes.push({ data: dataAlt, hora: escolhida });
              }
              textoOpcoes = opcoes.length > 0
                ? `Na próxima ${fmtData(dataCitada)} às ${ia.hora} não tem vaga. Tenho estas opções:\n${opcoes.map((o, i) => `${i + 1}. ${fmtData(o.data)} às ${o.hora}`).join('\n')}\nQual tu prefere?`
                : `Na próxima ${fmtData(dataCitada)} às ${ia.hora} não tem vaga e não achei horários próximos. Quer tentar outro dia?`;
            }
          } else {
            // Só o dia da semana, sem hora: um horário de manhã e um de tarde.
            const horasDia = await slotsDe(dataCitada);
            const manha = horasDia.find((h) => h < '12:00');
            const tarde = horasDia.find((h) => h >= '12:00');
            if (manha) opcoes.push({ data: dataCitada, hora: manha });
            if (tarde) opcoes.push({ data: dataCitada, hora: tarde });
            if (opcoes.length === 1 && horasDia.length > 1) opcoes.push({ data: dataCitada, hora: horasDia[1] });
            textoOpcoes = opcoes.length > 0
              ? `Para ${fmtData(dataCitada)}, tenho ${opcoes.map((o) => o.hora).join(' e ')}. Qual tu prefere?`
              : `${fmtData(dataCitada)} não tem horários livres. Quer tentar outro dia?`;
          }
          await enviarTexto(empresa, telefone, textoOpcoes);
          await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: textoOpcoes }].slice(-12), { etapa: 'ia', profissional_id: profId, servico_id: servId, pendente: { data: ia.data, hora: ia.hora ?? '', nome_cliente: ia.nome_cliente, servico: ia.servico, profissional: ia.profissional, opcoes }, atualizado_em: new Date().toISOString() });
          return true;
        }
        // Data exata informada: confirma antes de agendar.
        respostaFinal = `Só confirmando para não errar o dia: ${ia.servico}${ia.profissional ? ` com ${ia.profissional}` : ''}, ${fmtData(ia.data)} às ${ia.hora}. Posso agendar?`;
        await enviarTexto(empresa, telefone, respostaFinal);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: respostaFinal }].slice(-12), { etapa: 'ia', profissional_id: fluxoAtual?.profissional_id, servico_id: fluxoAtual?.servico_id, pendente: { data: ia.data, hora: ia.hora ?? '', nome_cliente: ia.nome_cliente, servico: ia.servico, profissional: ia.profissional }, atualizado_em: new Date().toISOString() });
        return true;
      } else if (ia.acao === 'escalar') {
        // Antes de chamar um humano, ela pergunta: agendar ou atendente?
        const textoPergunta = 'Desculpe, não entendi direito. Você quer agendar um horário ou prefere falar com um atendente?';
        await enviarBotoesIa(empresa, telefone, textoPergunta, [
          { id: 'ia_agendar', titulo: 'Quero agendar' },
          { id: 'ia_equipe', titulo: 'Falar com atendente' },
        ]);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: textoPergunta }].slice(-12), { etapa: 'ia', profissional_id: fluxoAtual?.profissional_id, servico_id: fluxoAtual?.servico_id, pendente: fluxoAtual?.pendente, atualizado_em: new Date().toISOString() });
        return true;
      }
      await enviarTexto(empresa, telefone, respostaFinal);
      await salvarConversaIa(
        empresa.id,
        telefone,
        [...historico, { papel: 'atendente', texto: respostaFinal }].slice(-12),
        agendou
          ? null
          : { etapa: 'ia', profissional_id: fluxoAtual?.profissional_id, servico_id: fluxoAtual?.servico_id, atualizado_em: new Date().toISOString() },
      );
      return true;
    };

    // Botões do fluxo guiado.
    if (payloadBotao === 'ia_agendar') {
      if (fluxo?.pendente?.opcoes?.length) {
        const nomesDias = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
        const fmtOp = (o: { data: string; hora: string }) => {
          const [ano, mes, dia] = o.data.split('-').map(Number);
          return `${nomesDias[new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay()]}, dia ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')} às ${o.hora}`;
        };
        const resposta = `Perfeito! As opções que tenho são: ${fluxo.pendente.opcoes.map(fmtOp).join(' ou ')}. Alguma serve? Se não, me diz outro dia ou horário que eu procuro.`;
        await enviarTexto(empresa, telefone, resposta);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: resposta }].slice(-12), fluxo);
        return true;
      }
      await enviarProfissionaisIa(empresa, telefone, historico);
      return true;
    }
    if (payloadBotao === 'ia_duvida') {
      const resposta = 'Pode perguntar! Preços, horários, endereço, serviços — o que você quer saber?';
      await enviarTexto(empresa, telefone, resposta);
      await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: resposta }].slice(-12), { etapa: 'ia', atualizado_em: new Date().toISOString() });
      return true;
    }
    if (payloadBotao === 'ia_equipe') {
      await avisarEquipeIa(empresa, telefone, 'Pediu para falar com a equipe pelo menu.');
      const resposta = `Certo! Aguarde alguns minutos que logo uma pessoa da equipe do ${empresa.nome_exibicao} vai te atender por aqui. 😊`;
      await enviarTexto(empresa, telefone, resposta);
      await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: resposta }].slice(-12), { etapa: 'humano', pausado_ate: new Date(Date.now() + PAUSA_HUMANO_HORAS * 60 * 60_000).toISOString(), atualizado_em: new Date().toISOString() });
      return true;
    }
    if (payloadBotao.startsWith('ia_prof:')) {
      await enviarServicosIa(empresa, telefone, historico, payloadBotao.slice('ia_prof:'.length));
      return true;
    }
    if (payloadBotao.startsWith('ia_serv:')) {
      const servicoId = payloadBotao.slice('ia_serv:'.length);
      const servicos = await servicosDoProfissional(empresa.id, fluxo?.profissional_id);
      const servico = servicos.find((sv) => sv.id === servicoId);
      const novoFluxo: FluxoIa = { etapa: 'ia', profissional_id: fluxo?.profissional_id, servico_id: servicoId, atualizado_em: new Date().toISOString() };
      return irParaIa(`Quero agendar ${servico?.nome ?? 'um serviço'}`, novoFluxo);
    }

    const textoNorm = textoCliente.trim().toLowerCase();
    const parecePergunta = textoCliente.includes('?') || /\b(preço|preco|quanto|horário|horario|endereço|endereco|onde|funciona|atende)\b/.test(textoNorm);

    const ehSaudacao = /^(oi|olá|ola|opa|e aí|eai|bom dia|boa tarde|boa noite)\b/i.test(textoNorm) && textoNorm.length <= 30;
    if (!fluxo || (fluxo.etapa === 'ia' && !fluxo.pendente && ehSaudacao)) {
      if (parecePergunta) return irParaIa(textoCliente, fluxo);
      await enviarMenuIa(empresa, telefone, historico);
      return true;
    }
    if (fluxo.etapa === 'menu') {
      if (/\b(agendar|marcar|hor[aá]rio|atendimento)\b/.test(textoNorm)) {
        await enviarProfissionaisIa(empresa, telefone, historico);
        return true;
      }
      if (/\b(equipe|respons[aá]vel|pessoa|humano|dona|dono)\b/.test(textoNorm)) {
        await avisarEquipeIa(empresa, telefone, textoCliente);
        const resposta = `Certo! Aguarde alguns minutos que logo uma pessoa da equipe do ${empresa.nome_exibicao} vai te atender por aqui. 😊`;
        await enviarTexto(empresa, telefone, resposta);
        await salvarConversaIa(empresa.id, telefone, [...historico, { papel: 'atendente', texto: resposta }].slice(-12), { etapa: 'humano', pausado_ate: new Date(Date.now() + PAUSA_HUMANO_HORAS * 60 * 60_000).toISOString(), atualizado_em: new Date().toISOString() });
        return true;
      }
      return irParaIa(textoCliente, fluxo);
    }
    if (fluxo.etapa === 'profissional') {
      const profissionais = await profissionaisAtivos(empresa.id);
      const escolhido = escolherDaLista(profissionais, textoCliente);
      if (escolhido) {
        await enviarServicosIa(empresa, telefone, historico, escolhido.id);
        return true;
      }
      if (parecePergunta) return irParaIa(textoCliente, fluxo);
      await enviarProfissionaisIa(empresa, telefone, historico);
      return true;
    }
    if (fluxo.etapa === 'servico') {
      const servicos = await servicosDoProfissional(empresa.id, fluxo.profissional_id);
      const escolhido = escolherDaLista(servicos, textoCliente);
      if (escolhido) {
        const novoFluxo: FluxoIa = { etapa: 'ia', profissional_id: fluxo.profissional_id, servico_id: escolhido.id, atualizado_em: new Date().toISOString() };
        return irParaIa(`Quero agendar ${escolhido.nome}`, novoFluxo);
      }
      if (parecePergunta) return irParaIa(textoCliente, fluxo);
      await enviarServicosIa(empresa, telefone, historico, fluxo.profissional_id);
      return true;
    }
    return irParaIa(textoCliente, fluxo);
  } catch (err) {
    console.error('[atendente-ia] erro ao processar', err);
    return false;
  }
}
