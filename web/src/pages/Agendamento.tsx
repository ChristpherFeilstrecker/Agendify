import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, aplicarCores, lerBrandingCache, chaveCliente, chaveSelecao, formatarDataHora, formatarHora, formatarPreco, type Cliente, type Profissional, type Servico } from '../api';

interface Slot { inicio: string; fim: string; vagas_restantes?: number }
interface SinalInfo { status: string; valor: number; br_code: string; qr_code_image: string | null; expira_em: string; prazo_min: number }
interface AgendamentoCriado { id: string; data_hora_inicio: string; data_hora_fim: string; preco_cobrado: number; sinal?: SinalInfo }
interface SinalStatus { status: string; sinal_status: string | null; sinal_valor: number | null; expira_em: string | null; br_code: string | null; qr_code_image: string | null }

function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function Agendamento() {
  const { empresa: slug = '' } = useParams();
  const navigate = useNavigate();
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [profissional, setProfissional] = useState<Profissional | null>(null);
  const [servico, setServico] = useState<Servico | null>(null);
  const [data, setData] = useState(hojeISO());
  const [horarios, setHorarios] = useState<Slot[]>([]);
  const [horario, setHorario] = useState<Slot | null>(null);
  const [erro, setErro] = useState('');
  const [confirmado, setConfirmado] = useState<AgendamentoCriado | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [promocao, setPromocao] = useState<{ id: string; titulo: string; preco_promocional: number } | null>(null);
  const [listaEsperaDisponivel, setListaEsperaDisponivel] = useState(false);
  const [sinalEmpresa, setSinalEmpresa] = useState<{ ativo: boolean; tipo?: string; valor?: number; prazo_min?: number } | null>(null);
  const [aguardandoSinal, setAguardandoSinal] = useState<{ agendamento: AgendamentoCriado; sinal: SinalInfo } | null>(null);
  const [sinalExpirado, setSinalExpirado] = useState(false);
  const [segundosRestantes, setSegundosRestantes] = useState(0);
  const [copiado, setCopiado] = useState(false);
  const [naListaEspera, setNaListaEspera] = useState(false);

  useEffect(() => {
    const cache = lerBrandingCache(slug);
    if (cache) aplicarCores(cache);
    api<{ sinal?: { ativo: boolean; tipo?: string; valor?: number; prazo_min?: number } }>(`/api/empresas/${slug}`)
      .then((r) => setSinalEmpresa(r.sinal ?? null))
      .catch(() => undefined);
  }, [slug]);

  // Tela do sinal: contagem regressiva + conferência do pagamento.
  useEffect(() => {
    if (!aguardandoSinal) return;
    const expira = new Date(aguardandoSinal.sinal.expira_em).getTime();
    const tick = () => setSegundosRestantes(Math.max(0, Math.floor((expira - Date.now()) / 1000)));
    tick();
    const relogio = setInterval(tick, 1000);
    const conferir = () => {
      api<SinalStatus>(`/api/${slug}/agendamentos/${aguardandoSinal.agendamento.id}/sinal`)
        .then((r) => {
          if (r.sinal_status === 'pago') {
            setConfirmado(aguardandoSinal.agendamento);
            setAguardandoSinal(null);
          } else if (r.sinal_status === 'expirado' || r.status === 'cancelado') {
            setSinalExpirado(true);
            setAguardandoSinal(null);
          }
        })
        .catch(() => undefined);
    };
    const poll = setInterval(conferir, 3000);
    return () => { clearInterval(relogio); clearInterval(poll); };
  }, [aguardandoSinal, slug]);

  useEffect(() => {
    const c = localStorage.getItem(chaveCliente(slug));
    const s = localStorage.getItem(chaveSelecao(slug));
    if (!c || !s) {
      navigate(`/${slug}`);
      return;
    }
    setCliente(JSON.parse(c) as Cliente);
    const selecao = JSON.parse(s) as { profissional: Profissional; servico: Servico; promocao_id?: string | null };
    setProfissional(selecao.profissional);
    setServico(selecao.servico);
    // Veio de uma promoção do site: confirma que ela ainda vale e mostra o preço especial.
    if (selecao.promocao_id) {
      api<{ promocoes?: { id: string; servico_id: string; titulo: string; preco_promocional: number }[] }>(`/api/${slug}/site`)
        .then((r) => {
          const achada = (r.promocoes ?? []).find((p) => p.id === selecao.promocao_id && p.servico_id === selecao.servico.id);
          if (achada) setPromocao(achada);
        })
        .catch(() => { /* sem promoção, segue pelo preço normal */ });
    }
  }, [slug, navigate]);

  useEffect(() => {
    if (!profissional || !servico || !data) return;
    setHorario(null);
    setErro('');
    setNaListaEspera(false);
    api<{ horarios: Slot[]; lista_espera_disponivel?: boolean }>(`/api/${slug}/disponibilidade?profissional_id=${profissional.id}&servico_id=${servico.id}&data=${data}`)
      .then((r) => { setHorarios(r.horarios); setListaEsperaDisponivel(Boolean(r.lista_espera_disponivel)); })
      .catch((err: Error) => setErro(err.message));
  }, [slug, profissional, servico, data]);

  async function entrarListaEspera() {
    if (!cliente || !profissional || !servico) return;
    setEnviando(true);
    setErro('');
    try {
      await api(`/api/${slug}/lista-espera`, {
        method: 'POST',
        body: JSON.stringify({ cliente_id: cliente.id, profissional_id: profissional.id, servico_id: servico.id, data }),
      });
      setNaListaEspera(true);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function confirmar() {
    if (!cliente || !profissional || !servico || !horario) return;
    setEnviando(true);
    setErro('');
    try {
      const criado = await api<AgendamentoCriado>(`/api/${slug}/agendamentos`, {
        method: 'POST',
        body: JSON.stringify({ cliente_id: cliente.id, profissional_id: profissional.id, servico_id: servico.id, data_hora_inicio: horario.inicio, ...(promocao ? { promocao_id: promocao.id } : {}) }),
      });
      if (criado.sinal) {
        setAguardandoSinal({ agendamento: criado, sinal: criado.sinal });
      } else {
        setConfirmado(criado);
      }
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (sinalExpirado) {
    return (
      <div className="container">
        <div className="card">
          <h1>Horário liberado</h1>
          <p className="erro">O prazo para pagar o sinal terminou e o horário foi liberado para outra cliente.</p>
          <div className="acoes">
            <button className="btn" onClick={() => { setSinalExpirado(false); setHorario(null); }}>Escolher outro horário</button>
            <Link className="btn btn-secundario" to={`/servicos/${slug}`}>Voltar</Link>
          </div>
        </div>
      </div>
    );
  }

  if (aguardandoSinal) {
    const mm = String(Math.floor(segundosRestantes / 60)).padStart(2, '0');
    const ss = String(segundosRestantes % 60).padStart(2, '0');
    return (
      <div className="container">
        <div className="card">
          <h1>Pague o sinal para confirmar</h1>
          <p className="muted">{servico?.nome} com {profissional?.nome} · {formatarDataHora(aguardandoSinal.agendamento.data_hora_inicio)}</p>
          <p>Para garantir seu horário, pague o sinal de <strong>{formatarPreco(aguardandoSinal.sinal.valor)}</strong> via Pix. O restante você paga no dia do atendimento.</p>
          {aguardandoSinal.sinal.qr_code_image && <img className="qr" src={aguardandoSinal.sinal.qr_code_image} alt="QR Code Pix do sinal" style={{ maxWidth: 260, display: 'block', margin: '12px auto' }} />}
          <div className="acoes">
            <button className="btn" onClick={() => { void navigator.clipboard.writeText(aguardandoSinal.sinal.br_code); setCopiado(true); }}>{copiado ? 'Pix copia e cola copiado' : 'Copiar Pix copia e cola'}</button>
          </div>
          <p className="muted" style={{ textAlign: 'center' }}>Seu horário está reservado por <strong>{mm}:{ss}</strong>. Assim que o Pix cair, seu agendamento confirma sozinho e você recebe a confirmação no WhatsApp.</p>
          <p className="muted" style={{ textAlign: 'center' }}><span className="spinner" /> Aguardando pagamento…</p>
        </div>
      </div>
    );
  }

  if (confirmado) {
    return (
      <div className="container">
        <div className="card">
          <h1>Agendamento confirmado</h1>
          <p className="ok">{servico?.nome} com {profissional?.nome}</p>
          <p>{formatarDataHora(confirmado.data_hora_inicio)} · {Number(confirmado.preco_cobrado) > 0 ? formatarPreco(confirmado.preco_cobrado) : 'Incluído na mensalidade'}</p>
          <div className="acoes">
            <Link className="btn" to={`/meus-agendamentos/${slug}`}>Ver meus agendamentos</Link>
            <Link className="btn btn-secundario" to={`/servicos/${slug}`}>Agendar outro</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="card">
        <h1>Escolher horário</h1>
        <p className="muted">
          {servico?.nome} com {profissional?.nome} · {promocao && servico ? <><span style={{ textDecoration: 'line-through' }}>{formatarPreco(servico.preco)}</span> {formatarPreco(promocao.preco_promocional)}</> : servico ? formatarPreco(servico.preco) : ''} · {servico?.duracao_minutos} min
        </p>
        {promocao && <p className="ok">Promoção aplicada: {promocao.titulo}</p>}
        {sinalEmpresa?.ativo && servico && (
          <p className="muted">Para confirmar, é preciso pagar um sinal via Pix de <strong>{formatarPreco(sinalEmpresa.tipo === 'percentual' ? Math.max(5, ((promocao?.preco_promocional ?? servico.preco) * Number(sinalEmpresa.valor ?? 30)) / 100) : Math.max(5, Number(sinalEmpresa.valor ?? 15)))}</strong> em até {sinalEmpresa.prazo_min ?? 15} minutos. O restante você paga no dia.</p>
        )}
        <label htmlFor="data">Dia</label>
        <input id="data" type="date" value={data} min={hojeISO()} onChange={(e) => setData(e.target.value)} />
        {erro && <p className="erro">{erro}</p>}
        {horarios.length === 0 && !erro && !naListaEspera && <p className="muted">Sem horários livres neste dia. Tente outro dia{listaEsperaDisponivel ? ' ou entre na lista de espera: se alguém cancelar, te chamamos no WhatsApp.' : '.'}</p>}
        {naListaEspera && <p className="ok">Você entrou na lista de espera deste dia. Se abrir um horário, te chamamos no WhatsApp.</p>}
        {horarios.length === 0 && listaEsperaDisponivel && !naListaEspera && (
          <div className="acoes">
            <button className="btn" disabled={enviando} onClick={entrarListaEspera}>{enviando ? <><span className="spinner" />Entrando…</> : 'Entrar na lista de espera'}</button>
          </div>
        )}
        <div className="horarios">
          {horarios.map((h) => (
            <button key={h.inicio} className={`horario ${horario?.inicio === h.inicio ? 'selecionado' : ''}`} onClick={() => setHorario(h)}>
              {formatarHora(h.inicio)}
              {h.vagas_restantes !== undefined && <span className="muted" style={{ display: 'block', fontSize: 11 }}>{h.vagas_restantes} {h.vagas_restantes === 1 ? 'vaga' : 'vagas'}</span>}
            </button>
          ))}
        </div>
        <div style={{ marginTop: 18 }} className="acoes">
          <button className="btn" disabled={!horario || enviando} onClick={confirmar}>{enviando ? <><span className="spinner" />Confirmando…</> : 'Confirmar agendamento'}</button>
          <Link className="btn btn-secundario" to={`/servicos/${slug}`}>Voltar</Link>
        </div>
      </div>
    </div>
  );
}
