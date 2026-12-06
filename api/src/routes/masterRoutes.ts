import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../services/empresaService';
import { assinarTokenPlataforma, authPlataforma } from '../middleware/authPlataforma';
import { asyncHandler } from '../middleware/errorHandler';
import { badRequest, notFound, unauthorized, unavailable } from '../utils/errors';
import { normalizarWhatsapp } from '../utils/phoneDates';
import { buscarConfigPlataforma, competenciaDe, criarNotificacao } from '../services/pagamentoService';
import { fecharUsoWhatsapp } from '../services/whatsappService';
import { planoDe } from '../config/planos';

const router = Router();

/* ---------- Login do master geral ---------- */
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = z.object({ nome_usuario: z.string().trim().min(1), senha: z.string().min(1) }).parse(req.body);
    const { data: admin, error } = await db()
      .from('plataforma_admins')
      .select('id, nome_usuario, email, senha_hash')
      .eq('nome_usuario', body.nome_usuario)
      .maybeSingle();
    if (error) throw error;
    if (!admin) throw unauthorized('Usuário ou senha inválidos');
    const ok = await bcrypt.compare(body.senha, admin.senha_hash);
    if (!ok) throw unauthorized('Usuário ou senha inválidos');
    const token = assinarTokenPlataforma({ sub: admin.id, papel: 'plataforma', nome_usuario: admin.nome_usuario });
    res.json({ token, usuario: { id: admin.id, nome_usuario: admin.nome_usuario, email: admin.email, papel: 'plataforma' } });
  }),
);

router.use(authPlataforma);

/* ---------- Configuração da plataforma (dados do Christopher) ---------- */
router.get(
  '/config',
  asyncHandler(async (_req, res) => {
    res.json(await buscarConfigPlataforma());
  }),
);

router.put(
  '/config',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome_recebedor: z.string().nullable().optional(),
        email: z.string().email().nullable().optional(),
        whatsapp_telefone: z.string().nullable().optional(),
        pix_qr_code_url: z.string().nullable().optional(),
        pix_copia_cola: z.string().nullable().optional(),
      })
      .parse(req.body);
    if (body.whatsapp_telefone) {
      const normalizado = normalizarWhatsapp(body.whatsapp_telefone);
      if (!normalizado) throw badRequest('WhatsApp inválido: informe DDD + número');
      body.whatsapp_telefone = normalizado;
    }
    await buscarConfigPlataforma();
    const { data, error } = await db()
      .from('plataforma_config')
      .update({ ...body, atualizado_em: new Date().toISOString() })
      .eq('id', 1)
      .select('*')
      .single();
    if (error) throw error;
    res.json(data);
  }),
);

/* ---------- Empresas ---------- */
router.get(
  '/empresas',
  asyncHandler(async (_req, res) => {
    const competencia = competenciaDe();
    const { data: empresas, error } = await db()
      .from('empresas')
      .select('id, slug, nome_exibicao, plano, whatsapp_telefone, criado_em')
      .order('nome_exibicao');
    if (error) throw error;
    const { data: pagamentos, error: pError } = await db()
      .from('pagamentos_assinatura')
      .select('empresa_id, status, valor, competencia')
      .eq('competencia', competencia);
    if (pError) throw pError;
    const porEmpresa = new Map((pagamentos ?? []).map((p) => [p.empresa_id, p]));
    res.json(
      (empresas ?? []).map((e) => ({
        ...e,
        plano_nome: planoDe(e.plano).nome,
        plano_preco: planoDe(e.plano).precoMensal,
        pagamento_mes: porEmpresa.get(e.id) ?? { status: 'aguardando_pagamento', valor: planoDe(e.plano).precoMensal, competencia },
      })),
    );
  }),
);

/* ---------- Relatório de WhatsApp (fechamento e repasse) ---------- */
// A plataforma paga a Meta centralizado; cada empresa reembolsa
// o uso junto com a mensalidade seguinte, sem margem. Este
// relatório mostra, por empresa, o custo do mês e o total a
// receber (plano + repasse). margem_mensalidades = soma dos
// planos (o WhatsApp é só repasse: entra e sai pelo mesmo valor).
router.get(
  '/relatorio-whatsapp',
  asyncHandler(async (req, res) => {
    const mes = String(req.query.mes ?? competenciaDe().slice(0, 7));
    if (!/^\d{4}-\d{2}$/.test(mes)) throw badRequest('Informe mes=YYYY-MM');
    const { data: empresas, error } = await db()
      .from('empresas')
      .select('id, slug, nome_exibicao, plano')
      .order('nome_exibicao');
    if (error) throw error;
    const linhas = [];
    let custoMetaTotal = 0;
    let totalAReceber = 0;
    let margemMensalidades = 0;
    for (const empresa of empresas ?? []) {
      const fechamento = await fecharUsoWhatsapp(empresa.id, mes);
      const valorPlano = planoDe(empresa.plano).precoMensal;
      const custoWhatsapp = Math.round(fechamento.custo_total * 100) / 100;
      const totalEmpresa = Math.round((valorPlano + custoWhatsapp) * 100) / 100;
      custoMetaTotal += custoWhatsapp;
      totalAReceber += totalEmpresa;
      margemMensalidades += valorPlano;
      linhas.push({
        empresa: { id: empresa.id, slug: empresa.slug, nome_exibicao: empresa.nome_exibicao },
        plano: empresa.plano,
        plano_nome: planoDe(empresa.plano).nome,
        servico_total: fechamento.servico_total,
        servico_gratis: fechamento.servico_gratis,
        servico_pagas: fechamento.servico_pagas,
        utilidade_total: fechamento.utilidade_total,
        total_pagas: fechamento.total_pagas,
        custo_whatsapp: custoWhatsapp,
        valor_plano: valorPlano,
        total_a_receber: totalEmpresa,
      });
    }
    res.json({
      mes,
      empresas: linhas,
      totais: {
        custo_meta_total: Math.round(custoMetaTotal * 100) / 100,
        total_a_receber: Math.round(totalAReceber * 100) / 100,
        margem_mensalidades: Math.round(margemMensalidades * 100) / 100,
      },
    });
  }),
);

/* ---------- Pagamentos da assinatura ---------- */
router.get(
  '/pagamentos',
  asyncHandler(async (req, res) => {
    let query = db()
      .from('pagamentos_assinatura')
      .select('*, empresas(slug, nome_exibicao, plano)')
      .order('criado_em', { ascending: false })
      .limit(200);
    if (typeof req.query.status === 'string' && req.query.status) {
      query = query.eq('status', req.query.status);
    }
    const { data, error } = await query;
    if (error) throw error;
    res.json(data ?? []);
  }),
);

router.get(
  '/pagamentos/:id/comprovante',
  asyncHandler(async (req, res) => {
    const { data: pagamento, error } = await db()
      .from('pagamentos_assinatura')
      .select('id, comprovante_path')
      .eq('id', String(req.params.id))
      .maybeSingle();
    if (error) throw error;
    if (!pagamento) throw notFound('Pagamento não encontrado');
    if (!pagamento.comprovante_path) throw notFound('Este pagamento ainda não tem comprovante');
    const { data, error: sError } = await db().storage.from('comprovantes').createSignedUrl(pagamento.comprovante_path, 300);
    if (sError || !data?.signedUrl) throw unavailable('Não foi possível gerar o link do comprovante');
    res.json({ url: data.signedUrl, expira_em_segundos: 300 });
  }),
);

router.post(
  '/pagamentos/:id/confirmar',
  asyncHandler(async (req, res) => {
    const { data: pagamento, error } = await db()
      .from('pagamentos_assinatura')
      .select('*')
      .eq('id', String(req.params.id))
      .maybeSingle();
    if (error) throw error;
    if (!pagamento) throw notFound('Pagamento não encontrado');
    const { data, error: uError } = await db()
      .from('pagamentos_assinatura')
      .update({
        status: 'confirmado',
        confirmado_em: new Date().toISOString(),
        confirmado_por: req.plataforma!.sub,
        observacao: null,
      })
      .eq('id', pagamento.id)
      .select('*')
      .single();
    if (uError) throw uError;
    await criarNotificacao(
      pagamento.empresa_id,
      'pagamento_confirmado',
      'Pagamento confirmado',
      'Recebemos o pagamento da sua mensalidade. Obrigado!',
    );
    res.json(data);
  }),
);

router.post(
  '/pagamentos/:id/recusar',
  asyncHandler(async (req, res) => {
    const body = z.object({ observacao: z.string().trim().min(1, 'Informe o motivo da recusa') }).parse(req.body);
    const { data: pagamento, error } = await db()
      .from('pagamentos_assinatura')
      .select('*')
      .eq('id', String(req.params.id))
      .maybeSingle();
    if (error) throw error;
    if (!pagamento) throw notFound('Pagamento não encontrado');
    const { data, error: uError } = await db()
      .from('pagamentos_assinatura')
      .update({
        status: 'recusado',
        confirmado_em: new Date().toISOString(),
        confirmado_por: req.plataforma!.sub,
        observacao: body.observacao,
      })
      .eq('id', pagamento.id)
      .select('*')
      .single();
    if (uError) throw uError;
    await criarNotificacao(
      pagamento.empresa_id,
      'pagamento_recusado',
      'Pagamento não confirmado',
      `Não conseguimos confirmar seu pagamento: ${body.observacao}. Envie um novo comprovante na aba Pagamento.`,
    );
    res.json(data);
  }),
);

export default router;
