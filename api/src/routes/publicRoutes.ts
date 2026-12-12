import { Router } from 'express';
import { z } from 'zod';
import { buscarEmpresaPorSlug, db, empresaPublica, siteAdicionalAtivo } from '../services/empresaService';
import { calcularDisponibilidade, confirmarCapacidadeTurma, garantirSemColisao } from '../services/disponibilidadeService';
import { asyncHandler } from '../middleware/errorHandler';
import { badRequest, forbidden, notFound } from '../utils/errors';
import { adicionarMinutos, somenteDigitos, telefoneValido } from '../utils/phoneDates';
import { enfileirarMensagensAgendamento } from '../services/whatsappService';
import { gerarPixComValor } from '../services/pixService';
import { situacaoAssinatura } from '../services/assinaturaService';
import { criarEmpresaComMaster } from '../services/cadastroEmpresaService';
import { enviarEmail } from '../services/emailService';
import { planoDe } from '../config/planos';
import { confirmarSinalPago, iniciarSinal, sinalHabilitado, type EmpresaSinal } from '../services/sinalService';
import { criarReservaProduto, listarProdutosVenda } from '../services/produtoReservasService';

const router = Router();

/* ---------- Autocadastro público de empresa ---------- */
const cadastrosRecentes = new Map<string, number[]>();

router.post(
  '/cadastro',
  asyncHandler(async (req, res) => {
    const ip = req.ip || 'desconhecido';
    const agora = Date.now();
    const recentes = (cadastrosRecentes.get(ip) ?? []).filter((t) => agora - t < 60 * 60 * 1000);
    if (recentes.length >= 5) throw badRequest('Muitos cadastros seguidos. Aguarde um pouco e tente de novo.');
    const body = z
      .object({
        nome_exibicao: z.string().trim().min(2, 'Informe o nome da empresa'),
        tipo: z.enum(['agendamento', 'turmas', 'loja', 'comercio']).default('agendamento'),
        slug: z.string().trim().optional(),
        plano: z.enum(['basico', 'intermediario', 'completo']),
        whatsapp_telefone: z.string().trim().min(1, 'Informe o WhatsApp da empresa'),
        site_adicional: z.boolean().default(false),
        atendente_ia: z.boolean().default(false),
        extras: z.object({ produtos: z.boolean().optional(), turmas: z.boolean().optional() }).optional(),
        dominio_tipo: z.enum(['plinweb', 'proprio']).optional(),
        dominio: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/).optional(),
        tema_site: z.enum(['a', 'c', 'd', 'e']).optional(),
        master: z.object({
          nome_usuario: z.string().trim().min(2, 'Informe um nome de usuário'),
          email: z.string().email('E-mail inválido'),
          senha: z.string().min(6, 'Senha com pelo menos 6 caracteres'),
        }),
      })
      .parse(req.body);
    const { empresa, master, slug } = await criarEmpresaComMaster({
      ...body,
      // Até 2 meses grátis: o segundo mês é para quem pega Intermediário
      // ou Completo com site E atendente IA (a IA é paga desde o
      // primeiro mês, sem cortesia). Sem a IA, 1 mês.
      extras: body.extras,
      teste_meses: (body.tipo === 'agendamento' || body.tipo === 'turmas') && body.plano !== 'basico' && body.site_adicional && body.atendente_ia ? 2 : 1,
    });
    recentes.push(agora);
    cadastrosRecentes.set(ip, recentes);
    if (body.dominio && body.dominio_tipo === 'plinweb') {
      const { avisarContratacaoDominio } = await import('../services/dominioService');
      await avisarContratacaoDominio(empresa as never).catch(() => undefined);
    }
    // Guarda os dados e links no e-mail da empresa, pra ela não perder.
    try {
      const base = (process.env.PUBLIC_WEB_URL || 'https://pw.tec.br').replace(/\/$/, '');
      const [ano, mes] = String(empresa.primeiro_mes_pago).split('-');
      const testeAte = `09/${mes}/${ano}`;
      const linhas = [
        `Olá! A empresa ${empresa.nome_exibicao} foi cadastrada no PlinWeb.`,
        '',
        'Guarde este e-mail: aqui estão os seus dados e links.',
        '',
        `Seu acesso de admin: ${base}/admin/${slug}`,
        `Usuário: ${master.nome_usuario}`,
        'Senha: a que você criou no cadastro (se esquecer, use "Esqueci minha senha" na tela de login).',
        '',
        `Link pros seus clientes agendarem: ${base}/${slug}`,
        ...(body.site_adicional ? [`Site do seu salão: ${base}/${slug}/site`] : []),
        ...(body.dominio && body.dominio_tipo === 'plinweb' ? [`Domínio ${body.dominio}: reservado! O registro de 1 ano (R$ 40,00) está na sua primeira mensalidade; após a confirmação do pagamento, registramos no seu nome.`] : []),
        ...(body.dominio && body.dominio_tipo === 'proprio' ? [`Domínio ${body.dominio}: vamos configurar o seu site nesse endereço. Qualquer dúvida, é só chamar.`] : []),
        '',
        `Você está no período de teste gratuito, que vai até ${testeAte}.`,
        '',
        'Primeiros passos no admin: cadastre suas profissionais e serviços na aba Equipe e Serviços, confira seus horários de trabalho e pronto, já pode mandar o link de agendamento pras clientes.',
        '',
        'Qualquer dúvida, é só chamar a gente.',
        'Equipe PlinWeb',
      ];
      await enviarEmail({ para: master.email, assunto: `Seu PlinWeb está pronto, ${empresa.nome_exibicao}!`, texto: linhas.join('\n') });
    } catch (e) {
      console.error('[cadastro] falha ao enviar e-mail de boas-vindas:', e);
    }
    res.status(201).json({
      empresa,
      master,
      links: { cliente: `/${slug}`, admin: `/admin/${slug}`, ...(body.site_adicional ? { site: `/${slug}/site` } : {}) },
    });
  }),
);

router.get(
  '/empresas/:slug',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const assinatura = await situacaoAssinatura(empresa);
    res.json({ ...empresaPublica(empresa), bloqueada: assinatura.bloqueada });
  }),
);

const loginSchema = z.object({ nome: z.string().trim().min(1, 'Informe o nome'), telefone: z.string().min(1, 'Informe o telefone') });

router.post(
  '/:slug/login',
  asyncHandler(async (req, res) => {
    const { nome, telefone } = loginSchema.parse(req.body);
    const digitos = somenteDigitos(telefone);
    if (!telefoneValido(digitos)) throw badRequest('Telefone inválido; use DDD + número');
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const assinatura = await situacaoAssinatura(empresa);
    if (assinatura.bloqueada) {
      throw badRequest('O agendamento online desta empresa está temporariamente indisponível. Fale com o salão pelo WhatsApp.');
    }
    const supabase = db();

    const { data: existente, error } = await supabase
      .from('clientes')
      .select('id, nome, telefone, empresa_id')
      .eq('empresa_id', empresa.id)
      .eq('telefone', digitos)
      .maybeSingle();
    if (error) throw error;
    if (existente) {
      // Telefone é a chave: reutiliza o cadastro, o nome digitado é ignorado.
      res.json({ cliente: existente, novo: false });
      return;
    }
    const { data: criado, error: insertError } = await supabase
      .from('clientes')
      .insert({ empresa_id: empresa.id, nome, telefone: digitos })
      .select('id, nome, telefone, empresa_id')
      .single();
    if (insertError) throw insertError;
    res.status(201).json({ cliente: criado, novo: true });
  }),
);

router.get(
  '/:slug/produtos',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    // Tipo agendamento sem o extra Produtos: a página da cliente é só agendamento.
    if ((empresa as { extras?: { produtos?: boolean } }).extras?.produtos === false && empresa.tipo !== 'loja' && empresa.tipo !== 'comercio') {
      res.json({ produtos: [], formas: { pix: true, cartao: true, dinheiro: true, crediario: false }, max_parcelas: 1, tipo: empresa.tipo });
      return;
    }
    res.json(await listarProdutosVenda(empresa as never));
  }),
);

router.post(
  '/:slug/produtos/reservar',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        cliente_id: z.string().uuid().optional(),
        nome: z.string().trim().min(2).max(120).optional(),
        telefone: z.string().trim().max(30).optional(),
        agendamento_id: z.string().uuid().optional(),
        forma_pagamento: z.enum(['pix', 'cartao', 'dinheiro', 'crediario']),
        parcelas: z.number().int().min(1).max(24).optional(),
        entrada: z.number().min(0).optional(),
        entrega_tipo: z.enum(['retirada', 'entrega']).optional(),
        endereco: z.string().trim().max(300).optional(),
        itens: z.array(z.object({ produto_id: z.string().uuid(), quantidade: z.number().positive().max(999) })).min(1),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const assinatura = await situacaoAssinatura(empresa);
    if (assinatura.bloqueada) throw badRequest('A loja online desta empresa está temporariamente indisponível. Fale com o salão pelo WhatsApp.');
    const supabase = db();
    let cliente: { id: string; nome: string; telefone: string } | null = null;
    if (body.cliente_id) {
      const { data } = await supabase.from('clientes').select('id, nome, telefone').eq('id', body.cliente_id).eq('empresa_id', empresa.id).maybeSingle();
      cliente = data;
    }
    if (!cliente) {
      if (!body.nome || !body.telefone) throw badRequest('Informe nome e telefone para reservar.');
      const digitos = somenteDigitos(body.telefone);
      if (!telefoneValido(digitos)) throw badRequest('Telefone inválido; use DDD + número');
      const { data: existente } = await supabase.from('clientes').select('id, nome, telefone').eq('empresa_id', empresa.id).eq('telefone', digitos).maybeSingle();
      if (existente) cliente = existente;
      else {
        const { data: criado, error } = await supabase.from('clientes').insert({ empresa_id: empresa.id, nome: body.nome, telefone: digitos }).select('id, nome, telefone').single();
        if (error) throw error;
        cliente = criado;
      }
    }
    if (!cliente) throw notFound('Cliente não encontrado');
    const resultado = await criarReservaProduto(empresa as never, {
      clienteId: cliente.id,
      clienteNome: cliente.nome,
      clienteTelefone: cliente.telefone,
      itens: body.itens,
      formaPagamento: body.forma_pagamento,
      agendamentoId: body.agendamento_id,
      parcelas: body.parcelas,
      entrada: body.entrada,
      entregaTipo: body.entrega_tipo,
      endereco: body.endereco,
    });
    res.status(201).json(resultado);
  }),
);

router.get(
  '/:slug/compras',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const clienteId = typeof req.query.cliente_id === 'string' ? req.query.cliente_id : '';
    const telefone = typeof req.query.telefone === 'string' ? somenteDigitos(req.query.telefone) : '';
    if (!clienteId && !telefone) throw badRequest('Informe o cliente');
    let query = db()
      .from('produto_reservas')
      .select('id, status, forma_pagamento, total, criado_em, pago_em, produto_reserva_itens(nome, quantidade, valor_unitario)')
      .eq('empresa_id', empresa.id)
      .order('criado_em', { ascending: false })
      .limit(50);
    query = clienteId ? query.eq('cliente_id', clienteId) : query.eq('cliente_telefone', telefone);
    const { data, error } = await query;
    if (error) throw error;
    const compras = data ?? [];
    res.json({
      reservados: compras.filter((c) => c.status === 'reservado'),
      comprados: compras.filter((c) => c.status === 'pago' || c.status === 'entregue'),
      cancelados: compras.filter((c) => c.status === 'cancelado'),
    });
  }),
);

router.get(
  '/:slug/profissionais',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const { data, error } = await db()
      .from('profissionais')
      .select('id, nome, foto_url, especialidade')
      .eq('empresa_id', empresa.id)
      .eq('ativo', true)
      .order('nome');
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.get(
  '/:slug/servicos',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const profissionalId = typeof req.query.profissional_id === 'string' ? req.query.profissional_id : '';
    const supabase = db();
    if (profissionalId) {
      const { data, error } = await supabase
        .from('profissional_servicos')
        .select('preco, duracao_minutos, servicos(id, nome, descricao, foto_url, preco, duracao_minutos, ativo, aula_regular)')
        .eq('profissional_id', profissionalId);
      if (error) throw error;
      type Linha = {
        preco: number | null;
        duracao_minutos: number | null;
        servicos: { id: string; nome: string; descricao: string | null; foto_url: string | null; preco: number; duracao_minutos: number; ativo: boolean; aula_regular?: boolean } | null;
      };
      const servicos = ((data ?? []) as unknown as Linha[])
        .filter((row) => row.servicos?.ativo)
        .map((row) => ({
          ...row.servicos!,
          preco: row.preco ?? row.servicos!.preco,
          duracao_minutos: row.duracao_minutos ?? row.servicos!.duracao_minutos,
        }));
      res.json(servicos);
      return;
    }
    const { data, error } = await supabase
      .from('servicos')
      .select('id, nome, descricao, foto_url, preco, duracao_minutos, aula_regular')
      .eq('empresa_id', empresa.id)
      .eq('ativo', true)
      .order('nome');
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.get(
  '/:slug/disponibilidade',
  asyncHandler(async (req, res) => {
    const profissionalId = String(req.query.profissional_id ?? '');
    const servicoId = String(req.query.servico_id ?? '');
    const data = String(req.query.data ?? '');
    if (!profissionalId || !servicoId || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      throw badRequest('Informe profissional_id, servico_id e data=YYYY-MM-DD');
    }
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const { data: profissional, error } = await db()
      .from('profissionais')
      .select('id')
      .eq('id', profissionalId)
      .eq('empresa_id', empresa.id)
      .eq('ativo', true)
      .maybeSingle();
    if (error) throw error;
    if (!profissional) throw notFound('Profissional não encontrado');
    const slots = await calcularDisponibilidade({ empresaId: empresa.id, profissionalId, servicoId, data });
    res.json({ data, horarios: slots, lista_espera_disponivel: planoDe(empresa.plano).listaEspera });
  }),
);

router.post(
  '/:slug/lista-espera',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        cliente_id: z.string().uuid(),
        profissional_id: z.string().uuid(),
        servico_id: z.string().uuid(),
        data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    if (!planoDe(empresa.plano).listaEspera) {
      throw badRequest('A lista de espera não está disponível para este negócio.');
    }
    const assinatura = await situacaoAssinatura(empresa);
    if (assinatura.bloqueada) {
      throw badRequest('O agendamento online desta empresa está temporariamente indisponível. Fale com o salão pelo WhatsApp.');
    }
    const supabase = db();
    const [{ data: cliente }, { data: profissional }, { data: servico }] = await Promise.all([
      supabase.from('clientes').select('id').eq('id', body.cliente_id).eq('empresa_id', empresa.id).maybeSingle(),
      supabase.from('profissionais').select('id').eq('id', body.profissional_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
      supabase.from('servicos').select('id').eq('id', body.servico_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
    ]);
    if (!cliente) throw notFound('Cliente não encontrado');
    if (!profissional) throw notFound('Profissional não encontrado');
    if (!servico) throw notFound('Serviço não encontrado');
    const { data: existente } = await supabase
      .from('lista_espera')
      .select('id, status')
      .eq('empresa_id', empresa.id)
      .eq('cliente_id', body.cliente_id)
      .eq('profissional_id', body.profissional_id)
      .eq('servico_id', body.servico_id)
      .eq('data_desejada', body.data)
      .in('status', ['aguardando', 'ofertado'])
      .maybeSingle();
    if (existente) {
      res.status(200).json(existente);
      return;
    }
    const { data: entrada, error } = await supabase
      .from('lista_espera')
      .insert({ empresa_id: empresa.id, cliente_id: body.cliente_id, profissional_id: body.profissional_id, servico_id: body.servico_id, data_desejada: body.data })
      .select('id, status')
      .single();
    if (error) throw error;
    res.status(201).json(entrada);
  }),
);

const agendamentoSchema = z.object({
  cliente_id: z.string().uuid(),
  profissional_id: z.string().uuid(),
  servico_id: z.string().uuid(),
  data_hora_inicio: z.string().min(1),
  promocao_id: z.string().uuid().optional(),
});

router.post(
  '/:slug/agendamentos',
  asyncHandler(async (req, res) => {
    const body = agendamentoSchema.parse(req.body);
    const inicio = new Date(body.data_hora_inicio);
    if (Number.isNaN(inicio.getTime())) throw badRequest('data_hora_inicio inválida');
    if (inicio <= new Date()) throw badRequest('Horário no passado');
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const assinatura = await situacaoAssinatura(empresa);
    if (assinatura.bloqueada) {
      throw badRequest('O agendamento online desta empresa está temporariamente indisponível. Fale com o salão pelo WhatsApp.');
    }
    const supabase = db();

    const [{ data: cliente }, { data: profissional }, { data: servico }, { data: vinculo }] = await Promise.all([
      supabase.from('clientes').select('id, nome, telefone').eq('id', body.cliente_id).eq('empresa_id', empresa.id).maybeSingle(),
      supabase.from('profissionais').select('id, nome').eq('id', body.profissional_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
      supabase.from('servicos').select('id, nome, preco, duracao_minutos, vagas, aula_regular').eq('id', body.servico_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
      supabase.from('profissional_servicos').select('profissional_id, preco, duracao_minutos').eq('profissional_id', body.profissional_id).eq('servico_id', body.servico_id).maybeSingle(),
    ]);
    if (!cliente) throw notFound('Cliente não encontrado');
    if (!profissional) throw notFound('Profissional não encontrado');
    if (!servico) throw notFound('Serviço não encontrado');
    if (!vinculo) throw badRequest('Este profissional não realiza este serviço');

    // Preço/duração do vínculo (profissional pode cobrar diferente).
    const aulaRegular = Boolean((servico as { aula_regular?: boolean }).aula_regular);
    let precoCobrado = aulaRegular ? 0 : (vinculo.preco ?? servico.preco);
    // Veio de uma promoção do site: cobra o preço promocional.
    if (body.promocao_id && !aulaRegular) {
      const [{ data: promocao }, { data: siteEmpresa }] = await Promise.all([
        supabase.from('promocoes').select('id, preco_promocional').eq('id', body.promocao_id).eq('empresa_id', empresa.id).eq('servico_id', body.servico_id).maybeSingle(),
        supabase.from('sites_empresa').select('promocoes_ativo').eq('empresa_id', empresa.id).maybeSingle(),
      ]);
      if (!promocao || !siteEmpresa?.promocoes_ativo) throw badRequest('Esta promoção não está mais disponível. Volte e agende pelo preço normal.');
      precoCobrado = Number(promocao.preco_promocional);
    }
    const duracao = vinculo.duracao_minutos ?? servico.duracao_minutos;
    const fim = adicionarMinutos(inicio, duracao);
    const vagasServico = Number((servico as { vagas?: number }).vagas ?? 1);
    await garantirSemColisao(body.profissional_id, inicio, fim, empresa.id, { servicoId: body.servico_id, vagas: vagasServico });

    const { data: criado, error } = await supabase
      .from('agendamentos')
      .insert({
        empresa_id: empresa.id,
        cliente_id: body.cliente_id,
        profissional_id: body.profissional_id,
        servico_id: body.servico_id,
        data_hora_inicio: inicio.toISOString(),
        data_hora_fim: fim.toISOString(),
        status: 'agendado',
        preco_cobrado: precoCobrado,
        ...(aulaRegular ? { pago: true } : {}),
      })
      .select('id, empresa_id, cliente_id, profissional_id, servico_id, data_hora_inicio, data_hora_fim, status, preco_cobrado, criado_em')
      .single();
    if (error) throw error;
    await confirmarCapacidadeTurma(criado.id, body.profissional_id, body.servico_id, inicio, fim, vagasServico);
    // Sinal via Pix: segura o horário e só confirma (WhatsApp) após o pagamento.
    if (!aulaRegular && sinalHabilitado(empresa as EmpresaSinal)) {
      try {
        const sinal = await iniciarSinal(empresa as EmpresaSinal, criado.id, Number(precoCobrado), servico.nome);
        res.status(201).json({ ...criado, sinal: { status: 'aguardando', ...sinal } });
        return;
      } catch (sinalError) {
        await supabase.from('agendamentos').delete().eq('id', criado.id);
        console.error('[sinal] falha ao gerar cobrança', sinalError);
        throw badRequest('Não foi possível gerar o Pix do sinal agora. Tente novamente em instantes.');
      }
    }
    // Confirmação/lembretes saem pelo WhatsApp desta empresa (fila).
    await enfileirarMensagensAgendamento(empresa, {
      agendamentoId: criado.id,
      clienteId: cliente.id,
      clienteNome: cliente.nome,
      clienteTelefone: cliente.telefone,
      servicoNome: servico.nome,
      profissionalNome: profissional.nome,
      inicioISO: inicio.toISOString(),
    });
    res.status(201).json(criado);
  }),
);

router.get(
  '/:slug/agendamentos/:id/sinal',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const id = String(req.params.id);
    const { data: ag, error } = await db()
      .from('agendamentos')
      .select('id, status, sinal_status, sinal_valor, sinal_expira_em')
      .eq('id', id)
      .eq('empresa_id', empresa.id)
      .maybeSingle();
    if (error) throw error;
    if (!ag) throw notFound('Agendamento não encontrado');
    if (ag.sinal_status === 'aguardando') {
      // Webhook pode atrasar: confere direto na Woovi.
      await confirmarSinalPago(id).catch(() => false);
      const { data: atualizado } = await db()
        .from('agendamentos')
        .select('status, sinal_status')
        .eq('id', id)
        .maybeSingle();
      if (atualizado) {
        ag.status = atualizado.status;
        ag.sinal_status = atualizado.sinal_status;
      }
    }
    const { data: pagamento } = await db()
      .from('pagamentos_pix')
      .select('br_code, qr_code_image, valor, expira_em, status')
      .eq('agendamento_id', id)
      .maybeSingle();
    res.json({
      agendamento_id: id,
      status: ag.status,
      sinal_status: ag.sinal_status,
      sinal_valor: ag.sinal_valor === null ? null : Number(ag.sinal_valor),
      expira_em: ag.sinal_expira_em,
      br_code: pagamento?.br_code ?? null,
      qr_code_image: pagamento?.qr_code_image ?? null,
    });
  }),
);

router.get(
  '/tutoriais',
  asyncHandler(async (_req, res) => {
    const { data, error } = await db().from('tutoriais').select('chave, titulo, descricao, video_url, ordem').order('ordem');
    if (error) {
      res.json({ tutoriais: [], videos: [] });
      return;
    }
    const { data: videos } = await db().from('tutoriais_videos').select('chave, topico, video_url');
    res.json({ tutoriais: data ?? [], videos: videos ?? [] });
  }),
);

router.get(
  '/:slug/meus-agendamentos',
  asyncHandler(async (req, res) => {
    const digitos = somenteDigitos(String(req.query.telefone ?? ''));
    if (!telefoneValido(digitos)) throw badRequest('Informe um telefone válido');
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const supabase = db();
    const { data: cliente, error } = await supabase
      .from('clientes')
      .select('id, nome, telefone')
      .eq('empresa_id', empresa.id)
      .eq('telefone', digitos)
      .maybeSingle();
    if (error) throw error;
    if (!cliente) {
      res.json({ cliente: null, agendamentos: [] });
      return;
    }
    const { data: agendamentos, error: agError } = await supabase
      .from('agendamentos')
      .select('id, data_hora_inicio, data_hora_fim, status, preco_cobrado, pago, profissional_id, servico_id, profissionais(nome), servicos(nome, duracao_minutos, aula_regular)')
      .eq('cliente_id', cliente.id)
      .order('data_hora_inicio', { ascending: false });
    if (agError) throw agError;
    res.json({ cliente, agendamentos: agendamentos ?? [] });
  }),
);

router.get(
  '/:slug/agendamentos/:id',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const { data, error } = await db()
      .from('agendamentos')
      .select('id, data_hora_inicio, data_hora_fim, status, preco_cobrado, comissao_valor, pago, criado_em, clientes(nome, telefone), profissionais(nome), servicos(nome, duracao_minutos)')
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Agendamento não encontrado');
    // Com chave Pix cadastrada, o sistema gera o código com o valor
    // exato deste agendamento; sem chave, usa o QR geral da empresa.
    const pix = empresa.pix_chave
      ? await gerarPixComValor({
          chave: empresa.pix_chave,
          nomeRecebedor: empresa.pix_nome_recebedor || empresa.nome_exibicao,
          cidade: empresa.pix_cidade || 'BRASIL',
          valor: Number(data.preco_cobrado),
          txid: `AGD${String(data.id).replace(/-/g, '').slice(0, 20)}`,
          descricao: `${(data as { servicos?: { nome?: string } }).servicos?.nome ?? 'Agendamento'} ${empresa.nome_exibicao}`,
        })
      : { valor: Number(data.preco_cobrado), valor_fixo: false, copia_cola: empresa.pix_copia_cola, qr_code_url: empresa.pix_qr_code_url };
    res.json({ ...data, pix });
  }),
);

/* Reagendamento pela própria cliente: troca o horário sem cancelar. */
router.post(
  '/:slug/agendamentos/:id/reagendar',
  asyncHandler(async (req, res) => {
    const body = z.object({ telefone: z.string().min(1), novo_inicio: z.string().min(1) }).parse(req.body);
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const supabase = db();
    const digitos = somenteDigitos(body.telefone);
    const { data: agendamento } = await supabase
      .from('agendamentos')
      .select('id, cliente_id, profissional_id, servico_id, data_hora_inicio, data_hora_fim, status, clientes(nome, telefone), profissionais(nome), servicos(nome, duracao_minutos, vagas)')
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .maybeSingle();
    if (!agendamento) throw notFound('Agendamento não encontrado');
    const cliente = agendamento.clientes as unknown as { nome: string; telefone: string } | null;
    if (!cliente || cliente.telefone !== digitos) throw notFound('Agendamento não encontrado');
    if (agendamento.status !== 'agendado') throw badRequest('Este agendamento não pode ser reagendado');
    const inicioAntigo = new Date(agendamento.data_hora_inicio);
    if (inicioAntigo <= new Date()) throw badRequest('Este horário já passou');
    const novoInicio = new Date(body.novo_inicio);
    if (Number.isNaN(novoInicio.getTime()) || novoInicio <= new Date()) throw badRequest('Escolha um horário futuro');
    const servico = agendamento.servicos as unknown as { nome: string; duracao_minutos: number; vagas?: number } | null;
    const duracao = Math.round((new Date(agendamento.data_hora_fim).getTime() - inicioAntigo.getTime()) / 60_000);
    const novoFim = adicionarMinutos(novoInicio, duracao);
    // Libera o próprio horário da checagem: cancela temporariamente a
    // contagem movendo o agendamento para fora da janela antiga.
    await garantirSemColisao(agendamento.profissional_id, novoInicio, novoFim, empresa.id, { servicoId: agendamento.servico_id, vagas: Number(servico?.vagas ?? 1) }, agendamento.id);
    const { error } = await supabase
      .from('agendamentos')
      .update({ data_hora_inicio: novoInicio.toISOString(), data_hora_fim: novoFim.toISOString(), presenca_confirmada: false, confirmado_em: null })
      .eq('id', agendamento.id);
    if (error) throw error;
    await confirmarCapacidadeTurma(agendamento.id, agendamento.profissional_id, agendamento.servico_id, novoInicio, novoFim, Number(servico?.vagas ?? 1));
    // Lembretes antigos saem; nova confirmação + lembretes entram.
    await supabase.from('whatsapp_mensagens').update({ status: 'cancelada' }).eq('agendamento_id', agendamento.id).eq('status', 'pendente');
    await enfileirarMensagensAgendamento(empresa, {
      agendamentoId: agendamento.id,
      clienteId: agendamento.cliente_id,
      clienteNome: cliente.nome,
      clienteTelefone: cliente.telefone,
      servicoNome: servico?.nome ?? 'Seu serviço',
      profissionalNome: (agendamento.profissionais as unknown as { nome: string } | null)?.nome ?? '',
      inicioISO: novoInicio.toISOString(),
    });
    // O horário antigo liberado pode ir para a lista de espera.
    try {
      const { ofertarVagaLiberada } = await import('../services/listaEsperaService');
      await ofertarVagaLiberada(empresa, { profissionalId: agendamento.profissional_id, inicio: inicioAntigo, fim: new Date(agendamento.data_hora_fim) });
    } catch (err) {
      console.error('[reagendar] falha ao ofertar vaga liberada', err);
    }
    res.json({ ok: true, data_hora_inicio: novoInicio.toISOString() });
  }),
);

/* Pix de um ou vários agendamentos somados (serviços combinados). */
router.post(
  '/:slug/pix',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        telefone: z.string().min(1, 'Informe o telefone'),
        agendamento_ids: z.array(z.string().uuid()).min(1, 'Selecione pelo menos um agendamento').max(20),
      })
      .parse(req.body);
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const digitos = somenteDigitos(body.telefone);
    const { data: cliente, error: clienteError } = await db()
      .from('clientes')
      .select('id, nome, telefone')
      .eq('empresa_id', empresa.id)
      .eq('telefone', digitos)
      .maybeSingle();
    if (clienteError) throw clienteError;
    if (!cliente) throw notFound('Nenhum agendamento encontrado para este telefone');
    const { data: itens, error } = await db()
      .from('agendamentos')
      .select('id, preco_cobrado, status, pago, servicos(nome)')
      .eq('empresa_id', empresa.id)
      .eq('cliente_id', cliente.id)
      .in('id', body.agendamento_ids);
    if (error) throw error;
    const validos = (itens ?? []).filter((i) => i.status !== 'cancelado' && !i.pago);
    if (validos.length === 0) throw badRequest('Nenhum agendamento em aberto para pagar');
    const valorTotal = validos.reduce((soma, i) => soma + Number(i.preco_cobrado), 0);
    const pix = empresa.pix_chave
      ? await gerarPixComValor({
          chave: empresa.pix_chave,
          nomeRecebedor: empresa.pix_nome_recebedor || empresa.nome_exibicao,
          cidade: empresa.pix_cidade || 'BRASIL',
          valor: valorTotal,
          txid: `AGD${Date.now().toString(36).toUpperCase()}${validos.length}`,
        })
      : { valor: valorTotal, valor_fixo: false, copia_cola: empresa.pix_copia_cola, qr_code_url: empresa.pix_qr_code_url };
    res.json({
      ...pix,
      itens: validos.map((i) => ({ id: i.id, servico: (i.servicos as { nome?: string } | null)?.nome ?? 'Serviço', valor: Number(i.preco_cobrado) })),
    });
  }),
);

export default router;

router.get(
  '/:slug/site',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    if (!(await siteAdicionalAtivo(empresa.id))) throw notFound('Este salão ainda não tem site.');
    const assinatura = await situacaoAssinatura(empresa);
    if (assinatura.bloqueada || assinatura.site_bloqueada) throw forbidden('Site temporariamente indisponível.');
    const { data: conteudo } = await db().from('sites_empresa').select('*').eq('empresa_id', empresa.id).maybeSingle();
    const { data: donoEmpresa } = await db().from('usuarios_admin').select('email').eq('empresa_id', empresa.id).neq('papel', 'profissional').order('criado_em', { ascending: true }).limit(1).maybeSingle();
    let profs = await db().from('profissionais').select('id, nome, especialidade, foto_url, descricao').eq('empresa_id', empresa.id).eq('ativo', true).order('nome');
    if (profs.error && (profs.error as { code?: string }).code === '42703') {
      profs = await db().from('profissionais').select('id, nome, especialidade, foto_url').eq('empresa_id', empresa.id).eq('ativo', true).order('nome') as typeof profs;
    }
    const profissionais = profs.data;
    const { data: servicos } = await db().from('servicos').select('id, nome, descricao, preco, duracao_minutos, aula_regular, vagas').eq('empresa_id', empresa.id).eq('ativo', true).order('nome');
    const { data: vinculos } = await db().from('profissional_servicos').select('profissional_id, servico_id, preco, duracao_minutos');
    const idsProf = (profissionais ?? []).map((p) => p.id);
    const { data: horarios } = idsProf.length
      ? await db().from('horarios_trabalho').select('profissional_id, dia_semana, hora_inicio, hora_fim').in('profissional_id', idsProf).order('dia_semana')
      : { data: [] };
    // Componentes do site (script 25): sem as tabelas, volta vazio.
    let promocoes: unknown[] = [];
    let combos: unknown[] = [];
    let destaques: unknown[] = [];
    try {
      const { data: promos, error: erroPromos } = await db().from('promocoes').select('id, servico_id, titulo, descricao, preco_promocional, servicos(nome)').eq('empresa_id', empresa.id).order('ordem').order('criado_em');
      if (!erroPromos) {
        promocoes = (promos ?? []).map((p) => ({ id: p.id, servico_id: p.servico_id, servico_nome: (p.servicos as { nome?: string } | null)?.nome ?? '', titulo: p.titulo, descricao: p.descricao, preco_promocional: Number(p.preco_promocional) }));
        const { data: combosDb } = await db().from('combos').select('id, titulo, descricao, preco, combo_servicos(servico_id, servicos(nome))').eq('empresa_id', empresa.id).order('ordem').order('criado_em');
        combos = (combosDb ?? []).map((c) => ({
          id: c.id, titulo: c.titulo, descricao: c.descricao, preco: Number(c.preco),
          servicos: ((c.combo_servicos as { servico_id: string; servicos?: { nome?: string } | null }[] | null) ?? []).map((cs) => ({ id: cs.servico_id, nome: cs.servicos?.nome ?? '' })),
        }));
        const { data: destaquesDb } = await db().from('instagram_destaques').select('id, imagem_url, categoria, legenda, link').eq('empresa_id', empresa.id).order('ordem').order('criado_em');
        destaques = destaquesDb ?? [];
      }
    } catch { /* mantém vazio */ }
    // Planos de mensalidade (academias, pilates): exibidos na seção Planos do site.
    let planosMensalidade: unknown[] = [];
    try {
      const { data: planosDb, error: erroPlanos } = await db().from('planos_mensalidade').select('id, nome, valor').eq('empresa_id', empresa.id).eq('ativo', true).order('criado_em');
      if (!erroPlanos) planosMensalidade = (planosDb ?? []).map((p) => ({ id: p.id, nome: p.nome, valor: Number(p.valor) }));
    } catch { /* mantém vazio */ }
    // Produtos (empresas de comércio/loja): seção Nossos produtos mostra os marcados
    // como destaque (script 77); sem a coluna, mostra os disponíveis para venda.
    let produtosSite: unknown[] = [];
    if ((empresa.tipo === 'comercio' || empresa.tipo === 'loja') && conteudo?.produtos_ativo !== false) {
      try {
        const buscar = (colunas: string, soDestaque: boolean) => {
          let q = db().from('produtos_comercio').select(colunas).eq('empresa_id', empresa.id).eq('ativo', true).eq('disponivel_venda', true);
          if (soDestaque) q = q.eq('destaque', true);
          return q.order('preco', { ascending: true });
        };
        let { data: produtosDb, error: erroProd } = await buscar('id, nome, preco, imagem_url, descricao', true);
        if (erroProd) ({ data: produtosDb, error: erroProd } = await buscar('id, nome, preco, imagem_url', true));
        if (erroProd) ({ data: produtosDb } = await buscar('id, nome, preco, imagem_url', false));
        produtosSite = ((produtosDb ?? []) as unknown as Array<Record<string, unknown>>).map((p) => ({ id: p.id, nome: p.nome, preco: Number(p.preco), imagem_url: p.imagem_url, descricao: p.descricao ?? null }));
      } catch { /* mantém vazio */ }
    }
    res.json({
      empresa: {
        slug: empresa.slug, nome_exibicao: empresa.nome_exibicao, imagem_url: empresa.imagem_url,
        cor_primaria: empresa.cor_primaria, cor_secundaria: empresa.cor_secundaria, whatsapp_telefone: empresa.whatsapp_telefone,
        email: donoEmpresa?.email ?? null, tipo: empresa.tipo,
      },
      conteudo: conteudo ?? null,
      profissionais: profissionais ?? [],
      servicos: servicos ?? [],
      vinculos: vinculos ?? [],
      horarios: horarios ?? [],
      promocoes,
      combos,
      destaques,
      planos_mensalidade: planosMensalidade,
      produtos: produtosSite,
    });
  }),
);
