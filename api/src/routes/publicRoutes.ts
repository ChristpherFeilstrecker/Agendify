import { Router } from 'express';
import { z } from 'zod';
import { buscarEmpresaPorSlug, db, empresaPublica } from '../services/empresaService';
import { calcularDisponibilidade, garantirSemColisao } from '../services/disponibilidadeService';
import { asyncHandler } from '../middleware/errorHandler';
import { badRequest, notFound } from '../utils/errors';
import { adicionarMinutos, somenteDigitos, telefoneValido } from '../utils/phoneDates';
import { enfileirarMensagensAgendamento } from '../services/whatsappService';

const router = Router();

router.get(
  '/empresas/:slug',
  asyncHandler(async (req, res) => {
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    res.json(empresaPublica(empresa));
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
        .select('servicos(id, nome, descricao, foto_url, preco, duracao_minutos, ativo)')
        .eq('profissional_id', profissionalId);
      if (error) throw error;
      const servicos = (data ?? [])
        .map((row: { servicos: unknown }) => row.servicos)
        .filter((s): s is { ativo: boolean } => Boolean(s && typeof s === 'object' && (s as { ativo: boolean }).ativo));
      res.json(servicos);
      return;
    }
    const { data, error } = await supabase
      .from('servicos')
      .select('id, nome, descricao, foto_url, preco, duracao_minutos')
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
    res.json({ data, horarios: slots });
  }),
);

const agendamentoSchema = z.object({
  cliente_id: z.string().uuid(),
  profissional_id: z.string().uuid(),
  servico_id: z.string().uuid(),
  data_hora_inicio: z.string().min(1),
});

router.post(
  '/:slug/agendamentos',
  asyncHandler(async (req, res) => {
    const body = agendamentoSchema.parse(req.body);
    const inicio = new Date(body.data_hora_inicio);
    if (Number.isNaN(inicio.getTime())) throw badRequest('data_hora_inicio inválida');
    if (inicio <= new Date()) throw badRequest('Horário no passado');
    const empresa = await buscarEmpresaPorSlug(String(req.params.slug));
    const supabase = db();

    const [{ data: cliente }, { data: profissional }, { data: servico }, { data: vinculo }] = await Promise.all([
      supabase.from('clientes').select('id, nome, telefone').eq('id', body.cliente_id).eq('empresa_id', empresa.id).maybeSingle(),
      supabase.from('profissionais').select('id, nome').eq('id', body.profissional_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
      supabase.from('servicos').select('id, nome, preco, duracao_minutos').eq('id', body.servico_id).eq('empresa_id', empresa.id).eq('ativo', true).maybeSingle(),
      supabase.from('profissional_servicos').select('profissional_id').eq('profissional_id', body.profissional_id).eq('servico_id', body.servico_id).maybeSingle(),
    ]);
    if (!cliente) throw notFound('Cliente não encontrado');
    if (!profissional) throw notFound('Profissional não encontrado');
    if (!servico) throw notFound('Serviço não encontrado');
    if (!vinculo) throw badRequest('Este profissional não realiza este serviço');

    const fim = adicionarMinutos(inicio, servico.duracao_minutos);
    await garantirSemColisao(body.profissional_id, inicio, fim);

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
        preco_cobrado: servico.preco,
      })
      .select('id, empresa_id, cliente_id, profissional_id, servico_id, data_hora_inicio, data_hora_fim, status, preco_cobrado, criado_em')
      .single();
    if (error) throw error; // 23P01 (trava do banco) vira 409 no errorHandler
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
      .select('id, data_hora_inicio, data_hora_fim, status, preco_cobrado, profissionais(nome), servicos(nome, duracao_minutos)')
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
      .select('id, data_hora_inicio, data_hora_fim, status, preco_cobrado, comissao_valor, criado_em, clientes(nome, telefone), profissionais(nome), servicos(nome, duracao_minutos)')
      .eq('id', String(req.params.id))
      .eq('empresa_id', empresa.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound('Agendamento não encontrado');
    res.json({
      ...data,
      pix: { qr_code_url: empresa.pix_qr_code_url, copia_cola: empresa.pix_copia_cola, valor: data.preco_cobrado },
    });
  }),
);

export default router;
