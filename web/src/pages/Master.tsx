import { useCallback, useEffect, useState } from 'react';
import { api, chaveMaster, formatarDataHora, formatarPreco, ROTULO_STATUS_PAGAMENTO } from '../api';

interface SessaoMaster {
  token: string;
  usuario: { nome_usuario: string; email: string; papel: string };
}
interface EmpresaMaster {
  id: string;
  slug: string;
  nome_exibicao: string;
  plano: string;
  plano_nome: string;
  plano_preco: number;
  whatsapp_telefone: string | null;
  pagamento_mes: { status: string; valor: number; competencia: string };
}
interface PagamentoMaster {
  id: string;
  empresa_id: string;
  competencia: string;
  valor: number;
  valor_plano: number | null;
  valor_whatsapp: number;
  status: string;
  comprovante_path: string | null;
  pago_em: string | null;
  confirmado_em: string | null;
  observacao: string | null;
  criado_em: string;
  empresas?: { slug: string; nome_exibicao: string; plano: string } | null;
}
interface ConfigPlataforma {
  nome_recebedor: string | null;
  email: string | null;
  whatsapp_telefone: string | null;
  pix_qr_code_url: string | null;
  pix_copia_cola: string | null;
}
interface RelatorioWhatsapp {
  mes: string;
  empresas: Array<{
    empresa: { id: string; slug: string; nome_exibicao: string };
    plano: string;
    plano_nome: string;
    servico_total: number;
    servico_gratis: number;
    servico_pagas: number;
    utilidade_total: number;
    total_pagas: number;
    custo_whatsapp: number;
    valor_plano: number;
    total_a_receber: number;
  }>;
  totais: { custo_meta_total: number; total_a_receber: number; margem_mensalidades: number };
}

type Aba = 'empresas' | 'pagamentos' | 'config';

export default function Master() {
  const [sessao, setSessao] = useState<SessaoMaster | null>(() => {
    const s = localStorage.getItem(chaveMaster());
    return s ? (JSON.parse(s) as SessaoMaster) : null;
  });
  const [nomeUsuario, setNomeUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [aba, setAba] = useState<Aba>('empresas');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [empresas, setEmpresas] = useState<EmpresaMaster[]>([]);
  const [pagamentos, setPagamentos] = useState<PagamentoMaster[]>([]);
  const [filtroStatus, setFiltroStatus] = useState('aguardando_confirmacao');
  const [config, setConfig] = useState<ConfigPlataforma>({ nome_recebedor: '', email: '', whatsapp_telefone: '', pix_qr_code_url: '', pix_copia_cola: '' });
  const [observacoes, setObservacoes] = useState<Record<string, string>>({});
  const [mesRelatorio, setMesRelatorio] = useState(() => new Date().toISOString().slice(0, 7));
  const [relatorio, setRelatorio] = useState<RelatorioWhatsapp | null>(null);

  const token = sessao?.token;

  const carregar = useCallback(async () => {
    if (!token) return;
    const [emps, pags, cfg, rel] = await Promise.all([
      api<EmpresaMaster[]>('/api/master/empresas', {}, token),
      api<PagamentoMaster[]>(`/api/master/pagamentos${filtroStatus ? `?status=${filtroStatus}` : ''}`, {}, token),
      api<ConfigPlataforma>('/api/master/config', {}, token),
      api<RelatorioWhatsapp>(`/api/master/relatorio-whatsapp?mes=${mesRelatorio}`, {}, token),
    ]);
    setEmpresas(emps);
    setPagamentos(pags);
    setRelatorio(rel);
    setConfig({
      nome_recebedor: cfg.nome_recebedor ?? '',
      email: cfg.email ?? '',
      whatsapp_telefone: cfg.whatsapp_telefone ?? '',
      pix_qr_code_url: cfg.pix_qr_code_url ?? '',
      pix_copia_cola: cfg.pix_copia_cola ?? '',
    });
  }, [token, filtroStatus, mesRelatorio]);

  useEffect(() => {
    if (!token) return;
    carregar().catch((e: Error) => setErro(e.message));
  }, [token, carregar]);

  async function login(ev: React.FormEvent) {
    ev.preventDefault();
    setErro('');
    try {
      const r = await api<SessaoMaster>('/api/master/login', { method: 'POST', body: JSON.stringify({ nome_usuario: nomeUsuario, senha }) });
      localStorage.setItem(chaveMaster(), JSON.stringify(r));
      setSessao(r);
    } catch (err) {
      setErro((err as Error).message);
    }
  }

  function sair() {
    localStorage.removeItem(chaveMaster());
    setSessao(null);
  }

  async function acao(fn: () => Promise<void>, okMsg: string) {
    setErro('');
    setAviso('');
    try {
      await fn();
      setAviso(okMsg);
      await carregar();
    } catch (err) {
      setErro((err as Error).message);
    }
  }

  if (!sessao) {
    return (
      <div className="container">
        <div className="card">
          <h1>Master — Agendify</h1>
          <p className="muted">Área do dono da plataforma. O login é criado com <span className="codigo">npm run criar-master</span> na pasta da API.</p>
          <form onSubmit={login}>
            <label>Usuário</label>
            <input value={nomeUsuario} onChange={(e) => setNomeUsuario(e.target.value)} required />
            <label>Senha</label>
            <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} required />
            {erro && <p className="erro">{erro}</p>}
            <button className="btn" type="submit">Entrar</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="linha">
        <div>
          <h1 style={{ margin: 0 }}>Master — Agendify</h1>
          <p className="muted">{sessao.usuario.nome_usuario} (plataforma)</p>
        </div>
        <button className="btn btn-secundario" onClick={sair}>Sair</button>
      </div>
      <div className="abas">
        {(['empresas', 'pagamentos', 'config'] as Aba[]).map((a) => (
          <button key={a} className={aba === a ? 'ativa' : ''} onClick={() => setAba(a)}>
            {{ empresas: 'Empresas', pagamentos: 'Pagamentos', config: 'Configuração' }[a]}
          </button>
        ))}
      </div>
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}

      {aba === 'empresas' && (
        <div className="card">
          <h2>Empresas cadastradas</h2>
          {empresas.length === 0 && <p className="muted">Nenhuma empresa cadastrada ainda.</p>}
          {empresas.map((e) => (
            <div className="linha" key={e.id}>
              <div>
                <strong>{e.nome_exibicao}</strong> <span className="muted">/{e.slug}</span>
                <div className="muted">
                  Plano {e.plano_nome} ({formatarPreco(e.plano_preco)}/mês) · WhatsApp: {e.whatsapp_telefone ?? 'não cadastrado'}
                </div>
              </div>
              <span>{ROTULO_STATUS_PAGAMENTO[e.pagamento_mes.status] ?? e.pagamento_mes.status}</span>
            </div>
          ))}
        </div>
      )}

      {aba === 'pagamentos' && (
        <div className="card">
          <h2>Relatório de WhatsApp do mês</h2>
          <p className="muted">Você paga a Meta centralizado; cada empresa reembolsa o uso junto com a mensalidade do mês seguinte, sem margem. O fechamento conta só mensagens entregues.</p>
          <label>Mês do fechamento</label>
          <input type="month" value={mesRelatorio} onChange={(e) => setMesRelatorio(e.target.value)} />
          {relatorio ? (
            <>
              <p>Custo Meta total: <strong>{formatarPreco(relatorio.totais.custo_meta_total)}</strong> · Total a receber (mensalidades + WhatsApp): <strong>{formatarPreco(relatorio.totais.total_a_receber)}</strong> · Margem das mensalidades: <strong>{formatarPreco(relatorio.totais.margem_mensalidades)}</strong></p>
              <table>
                <thead><tr><th>Empresa</th><th>Plano</th><th>Serviço (grátis/pagas)</th><th>Utilidade</th><th>WhatsApp</th><th>Total a receber</th></tr></thead>
                <tbody>
                  {relatorio.empresas.map((l) => (
                    <tr key={l.empresa.id}>
                      <td>{l.empresa.nome_exibicao}</td>
                      <td>{l.plano_nome} · {formatarPreco(l.valor_plano)}</td>
                      <td>{l.servico_total} ({l.servico_gratis}/{l.servico_pagas})</td>
                      <td>{l.utilidade_total}</td>
                      <td>{formatarPreco(l.custo_whatsapp)}</td>
                      <td><strong>{formatarPreco(l.total_a_receber)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {relatorio.empresas.length === 0 && <p className="muted">Nenhuma empresa cadastrada.</p>}
            </>
          ) : (
            <p className="muted">Carregando relatório…</p>
          )}
          <h2 style={{ marginTop: 24 }}>Pagamentos das empresas</h2>
          <label>Filtrar por status</label>
          <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}>
            <option value="aguardando_confirmacao">Aguardando confirmação</option>
            <option value="aguardando_pagamento">Aguardando pagamento</option>
            <option value="confirmado">Confirmado</option>
            <option value="recusado">Recusado</option>
            <option value="">Todos</option>
          </select>
          {pagamentos.length === 0 && <p className="muted">Nenhum pagamento neste filtro.</p>}
          {pagamentos.map((p) => (
            <div className="linha" key={p.id}>
              <div>
                <strong>{p.empresas?.nome_exibicao ?? p.empresa_id}</strong> · {formatarPreco(p.valor)} · competência {p.competencia}
                <div className="muted">
                  Plano: {formatarPreco(p.valor_plano ?? p.valor)} · WhatsApp mês anterior: {formatarPreco(p.valor_whatsapp ?? 0)} · Total: {formatarPreco(p.valor)}
                </div>
                <div className="muted">
                  {ROTULO_STATUS_PAGAMENTO[p.status] ?? p.status}
                  {p.pago_em ? ` · comprovante enviado em ${formatarDataHora(p.pago_em)}` : ''}
                  {p.observacao ? ` · ${p.observacao}` : ''}
                </div>
                {p.status === 'aguardando_confirmacao' && (
                  <div style={{ marginTop: 8 }}>
                    <input
                      placeholder="Motivo (só para recusar)"
                      value={observacoes[p.id] ?? ''}
                      onChange={(e) => setObservacoes({ ...observacoes, [p.id]: e.target.value })}
                    />
                  </div>
                )}
              </div>
              <div className="acoes">
                {p.comprovante_path && (
                  <button
                    className="btn btn-secundario"
                    onClick={() =>
                      acao(async () => {
                        const r = await api<{ url: string }>(`/api/master/pagamentos/${p.id}/comprovante`, {}, token);
                        window.open(r.url, '_blank', 'noopener');
                      }, 'Comprovante aberto em nova aba (link válido por 5 minutos).')
                    }
                  >
                    Ver comprovante
                  </button>
                )}
                {p.status === 'aguardando_confirmacao' && (
                  <>
                    <button
                      className="btn"
                      onClick={() =>
                        acao(async () => {
                          await api(`/api/master/pagamentos/${p.id}/confirmar`, { method: 'POST' }, token);
                        }, 'Pagamento confirmado. A empresa verá o aviso no admin.')
                      }
                    >
                      Confirmar recebimento
                    </button>
                    <button
                      className="btn btn-perigo"
                      onClick={() =>
                        acao(async () => {
                          await api(`/api/master/pagamentos/${p.id}/recusar`, { method: 'POST', body: JSON.stringify({ observacao: observacoes[p.id] ?? '' }) }, token);
                        }, 'Pagamento recusado. A empresa foi avisada.')
                      }
                    >
                      Recusar
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {aba === 'config' && (
        <div className="card">
          <h2>Meus dados de recebimento</h2>
          <p className="muted">É este QR Pix e copia e cola que as empresas veem na aba Pagamento do admin delas.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void acao(async () => {
                await api('/api/master/config', {
                  method: 'PUT',
                  body: JSON.stringify({
                    nome_recebedor: config.nome_recebedor || null,
                    email: config.email || null,
                    whatsapp_telefone: config.whatsapp_telefone || null,
                    pix_qr_code_url: config.pix_qr_code_url || null,
                    pix_copia_cola: config.pix_copia_cola || null,
                  }),
                }, token);
              }, 'Configuração salva.');
            }}
          >
            <label>Nome do recebedor</label>
            <input value={config.nome_recebedor ?? ''} onChange={(e) => setConfig({ ...config, nome_recebedor: e.target.value })} />
            <label>E-mail</label>
            <input type="email" value={config.email ?? ''} onChange={(e) => setConfig({ ...config, email: e.target.value })} />
            <label>Meu WhatsApp</label>
            <input inputMode="tel" placeholder="(51) 99999-9999" value={config.whatsapp_telefone ?? ''} onChange={(e) => setConfig({ ...config, whatsapp_telefone: e.target.value })} />
            <label>URL da imagem do meu QR Code Pix</label>
            <input value={config.pix_qr_code_url ?? ''} onChange={(e) => setConfig({ ...config, pix_qr_code_url: e.target.value })} />
            {config.pix_qr_code_url && <img className="qr" src={config.pix_qr_code_url} alt="Meu QR Code Pix" />}
            <label>Meu Pix copia e cola</label>
            <textarea value={config.pix_copia_cola ?? ''} onChange={(e) => setConfig({ ...config, pix_copia_cola: e.target.value })} />
            <button className="btn" type="submit">Salvar</button>
          </form>
        </div>
      )}
    </div>
  );
}
