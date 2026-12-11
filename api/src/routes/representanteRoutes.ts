import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errorHandler';
import {
  cadastrarEmpresaPeloRepresentante,
  criarRepresentante,
  loginRepresentante,
  painelRepresentante,
  verificarTokenRepresentante,
} from '../services/representanteService';

const router = Router();

router.post(
  '/entrar',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        nome: z.string().trim().min(2, 'Informe seu nome'),
        whatsapp: z.string().trim().min(10, 'Informe seu WhatsApp com DDD'),
        email: z.string().trim().email('E-mail inválido').optional().nullable(),
        cidade: z.string().trim().max(80).optional().nullable(),
        pix_chave: z.string().trim().max(77).optional().nullable(),
        senha: z.string().min(6, 'Senha: mínimo 6 caracteres'),
      })
      .parse(req.body);
    const { gerarSlug } = await import('../services/cadastroEmpresaService');
    const base = gerarSlug(body.nome) || 'representante';
    let representante = null;
    for (let i = 0; i < 20 && !representante; i++) {
      const codigo = i === 0 ? base : `${base}-${i + 1}`;
      try {
        representante = await criarRepresentante({
          nome: body.nome,
          codigo,
          whatsapp: body.whatsapp.replace(/\D/g, ''),
          cidade: body.cidade ?? null,
          pix_chave: body.pix_chave ?? null,
          senha: body.senha,
        });
      } catch (err) {
        if (err instanceof Error && /já está em uso|já é o endereço|reservado/.test(err.message)) continue;
        throw err;
      }
    }
    if (!representante) throw new Error('Não foi possível gerar seu código de representante');
    const resultado = await loginRepresentante(representante.codigo, body.senha);
    try {
      const { enviarEmail } = await import('../services/emailService');
      await enviarEmail({
        para: 'contato@pw.tec.br',
        assunto: `Novo representante: ${representante.nome} (${representante.codigo})`,
        texto: `Um representante se cadastrou pelo site.\n\nNome: ${representante.nome}\nCódigo/link: pw.tec.br/${representante.codigo}/cadastro\nWhatsApp: ${body.whatsapp}\nCidade: ${body.cidade ?? 'não informada'}`,
      });
      if (body.email) {
        await enviarEmail({
          para: body.email,
          assunto: 'Cadastro de representante PlinWeb confirmado 🎉',
          texto: `Olá, ${representante.nome}! Teu cadastro de representante da PlinWeb está confirmado.\n\nGuarda estes links — são as tuas ferramentas de venda:\n\n1) Teu painel de vendas (cadastrar clientes e acompanhar comissões):\nhttps://pw.tec.br/${representante.codigo}/cadastro\nLogin: teu código ${representante.codigo} e a senha que tu criaste.\n\n2) Tutoriais em vídeo (pra ti aprender e pra mostrar aos clientes):\nhttps://pw.tec.br/tutoriais\n\n3) Demonstração Studio Bella (pra ver o sistema funcionando):\nPágina de agendamento: https://pw.tec.br/studio-bella\nPainel de teste: https://pw.tec.br/admin/studio-bella — usuário admin, senha admin123\n\nBoas vendas!\nEquipe PlinWeb`,
        });
      }
    } catch { /* aviso é reserva */ }
    try {
      const { enviarConfirmacaoRepresentante } = await import('../services/vendasService');
      await enviarConfirmacaoRepresentante(representante.nome, representante.codigo, body.whatsapp);
    } catch { /* WhatsApp da Lia ainda não conectado: e-mail e tela confirmam */ }
    res.status(201).json({
      token: resultado.token,
      representante: { id: representante.id, nome: representante.nome, codigo: representante.codigo },
    });
  }),
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = z
      .object({
        codigo: z.string().trim().min(1),
        senha: z.string().min(1),
      })
      .parse(req.body);
    const resultado = await loginRepresentante(body.codigo, body.senha);
    res.json({
      token: resultado.token,
      representante: {
        id: resultado.representante.id,
        nome: resultado.representante.nome,
        codigo: resultado.representante.codigo,
      },
    });
  }),
);

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const token = verificarTokenRepresentante(req.headers.authorization);
    const painel = await painelRepresentante(token.sub);
    res.json(painel);
  }),
);

router.post(
  '/cadastro',
  asyncHandler(async (req, res) => {
    const token = verificarTokenRepresentante(req.headers.authorization);
    const body = z
      .object({
        nome_exibicao: z.string().trim().min(2, 'Informe o nome da empresa'),
        plano: z.enum(['basico', 'intermediario', 'completo']),
        whatsapp_telefone: z.string().trim().optional().nullable(),
        cortesia_meses: z.union([z.literal(1), z.literal(2)]),
        site_adicional: z.boolean().optional(),
        atendente_ia: z.boolean().optional(),
        tema_site: z.enum(['a', 'c', 'd', 'e']).optional(),
        extras: z.object({ produtos: z.boolean().optional(), turmas: z.boolean().optional() }).optional(),
        master: z.object({
          nome_usuario: z.string().trim().min(3, 'Usuário do cliente: mínimo 3 caracteres'),
          email: z.string().trim().email('E-mail do cliente inválido'),
          senha: z.string().min(6, 'Senha do cliente: mínimo 6 caracteres'),
        }),
      })
      .parse(req.body);
    const resultado = await cadastrarEmpresaPeloRepresentante(token.sub, body);
    res.status(201).json(resultado);
  }),
);

export default router;
