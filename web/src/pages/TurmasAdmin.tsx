import { useEffect, useState } from 'react';
import { api, formatarPreco, mascaraTelefone } from '../api';

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DIAS_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

interface HorarioTurma { dia_semana: number; hora_inicio: string; duracao_min: number }
interface Turma {
  id: string;
  nome: string;
  profissional_id: string | null;
  capacidade: number | null;
  ativo: boolean;
  profissionais?: { nome: string } | null;
  planos_mensalidade?: { valor: number; dia_vencimento: number } | null;
  horarios: HorarioTurma[];
  alunos_ativos: number;
}
interface AlunoTurma {
  id: string;
  cliente_id: string;
  status: string;
  clientes?: { nome: string; telefone: string } | null;
  assinaturas_mensalidade?: { status: string; proximo_vencimento: string; valor_personalizado: number | null } | null;
}
interface AlunoGeral {
  id: string;
  turma_id: string;
  turma_nome: string;
  status: string;
  cliente?: { nome: string; telefone: string } | null;
  valor: number;
  valor_personalizado: number | null;
  proximo_vencimento: string | null;
  cobranca_atual: { id: string; valor: number; vencimento: string; status: string } | null;
  situacao: 'em_dia' | 'a_vencer' | 'vencida' | 'trancada';
}
interface Props {
  slug: string;
  token: string;
  profissionais: Array<{ id: string; nome: string }>;
  lembreteDias: number | null;
  subAbaExterna?: 'turmas' | 'cadastrar';
  aoMudarSubAba?: (sub: 'turmas' | 'cadastrar') => void;
}

function formatarData(iso: string | null): string {
  if (!iso) return '—';
  return iso.slice(0, 10).split('-').reverse().join('/');
}
function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function TurmasTab({ slug, token, profissionais, subAbaExterna, aoMudarSubAba }: Props) {
  const [subAbaInterna, setSubAbaInterna] = useState<'turmas' | 'cadastrar'>('turmas');
  const subAba = subAbaExterna ?? subAbaInterna;
  const setSubAba = (sub: 'turmas' | 'cadastrar') => { setSubAbaInterna(sub); aoMudarSubAba?.(sub); };
  const [turmas, setTurmas] = useState<Turma[]>([]);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [turmaAberta, setTurmaAberta] = useState<string | null>(null);
  const [alunos, setAlunos] = useState<AlunoTurma[]>([]);
  const [novoAluno, setNovoAluno] = useState({ nome: '', telefone: '', valor: '' });
  const [chamadaData, setChamadaData] = useState(hojeISO());
  const [chamada, setChamada] = useState<Array<{ cliente_id: string; nome: string; presente: boolean | null }>>([]);
  const [form, setForm] = useState({ nome: '', profissional_id: '', valor: '', dia_vencimento: '10', capacidade: '' });
  const [horariosForm, setHorariosForm] = useState<HorarioTurma[]>([{ dia_semana: 2, hora_inicio: '19:00', duracao_min: 60 }]);
  const [editando, setEditando] = useState<Turma | null>(null);

  const carregar = async () => {
    try {
      setTurmas(await api<Turma[]>(`/api/admin/${slug}/turmas`, {}, token));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível carregar as turmas.');
    }
  };
  useEffect(() => { void carregar(); }, []);

  const carregarAlunos = async (turmaId: string) => {
    setAlunos(await api<AlunoTurma[]>(`/api/admin/${slug}/turmas/${turmaId}/alunos`, {}, token).catch(() => []));
  };
  const carregarChamada = async (turmaId: string, data: string) => {
    const r = await api<{ alunos: Array<{ cliente_id: string; nome: string; presente: boolean | null }> }>(`/api/admin/${slug}/turmas/${turmaId}/chamada?data=${data}`, {}, token).catch(() => ({ alunos: [] }));
    setChamada(r.alunos);
  };

  const abrirTurma = (turma: Turma) => {
    if (turmaAberta === turma.id) { setTurmaAberta(null); return; }
    setTurmaAberta(turma.id);
    void carregarAlunos(turma.id);
    void carregarChamada(turma.id, chamadaData);
  };

  const salvarTurma = async () => {
    setErro(''); setAviso('');
    try {
      const corpo = {
        nome: form.nome.trim(),
        profissional_id: form.profissional_id || undefined,
        valor: Number(form.valor.replace(',', '.')),
        dia_vencimento: Number(form.dia_vencimento),
        capacidade: form.capacidade ? Number(form.capacidade) : undefined,
        horarios: horariosForm,
      };
      if (editando) {
        await api(`/api/admin/${slug}/turmas/${editando.id}`, { method: 'PUT', body: JSON.stringify(corpo) }, token);
        setAviso('Turma atualizada.');
      } else {
        await api(`/api/admin/${slug}/turmas`, { method: 'POST', body: JSON.stringify(corpo) }, token);
        setAviso('Turma cadastrada.');
      }
      setForm({ nome: '', profissional_id: '', valor: '', dia_vencimento: '10', capacidade: '' });
      setHorariosForm([{ dia_semana: 2, hora_inicio: '19:00', duracao_min: 60 }]);
      setEditando(null);
      setSubAba('turmas');
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar a turma.');
    }
  };

  const matricular = async (turmaId: string) => {
    setErro(''); setAviso('');
    try {
      await api(`/api/admin/${slug}/turmas/${turmaId}/alunos`, {
        method: 'POST',
        body: JSON.stringify({ nome: novoAluno.nome.trim(), telefone: novoAluno.telefone, valor_personalizado: novoAluno.valor ? Number(novoAluno.valor.replace(',', '.')) : undefined }),
      }, token);
      setNovoAluno({ nome: '', telefone: '', valor: '' });
      setAviso('Aluno matriculado. A primeira mensalidade vence neste mês.');
      await carregarAlunos(turmaId);
      await carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível matricular.');
    }
  };

  const salvarChamada = async (turmaId: string) => {
    setErro(''); setAviso('');
    try {
      await api(`/api/admin/${slug}/turmas/${turmaId}/chamada`, { method: 'PUT', body: JSON.stringify({ data: chamadaData, presencas: chamada.filter((c) => c.presente !== null).map((c) => ({ cliente_id: c.cliente_id, presente: c.presente })) }) }, token);
      setAviso('Chamada salva.');
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar a chamada.');
    }
  };

  return (
    <div className="card">
      <h2>Turmas</h2>
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}
      <div className="acoes subabas-conteudo" style={{ marginBottom: 12 }}>
        <button className={`btn ${subAba === 'turmas' ? '' : 'btn-secundario'}`} onClick={() => setSubAba('turmas')}>Turmas cadastradas ({turmas.length})</button>
        <button className={`btn ${subAba === 'cadastrar' ? '' : 'btn-secundario'}`} onClick={() => { setEditando(null); setSubAba('cadastrar'); }}>Cadastrar turma</button>
      </div>

      {subAba === 'cadastrar' && (
        <div>
          <h3>{editando ? `Editar turma: ${editando.nome}` : 'Nova turma'}</h3>
          <div className="grade-campos grade-2">
            <label>Nome da turma<input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Jiu-jitsu infantil" /></label>
            <label>Professor
              <select value={form.profissional_id} onChange={(e) => setForm({ ...form, profissional_id: e.target.value })}>
                <option value="">Sem professor definido</option>
                {profissionais.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </select>
            </label>
            <label>Mensalidade (R$)<input inputMode="decimal" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} placeholder="Ex.: 120,00" /></label>
            <label>Dia do vencimento<input inputMode="numeric" value={form.dia_vencimento} onChange={(e) => setForm({ ...form, dia_vencimento: e.target.value })} /></label>
            <label>Capacidade (alunos)<input inputMode="numeric" value={form.capacidade} onChange={(e) => setForm({ ...form, capacidade: e.target.value })} placeholder="Opcional" /></label>
          </div>
          <h4>Dias e horários das aulas</h4>
          {horariosForm.map((h, i) => (
            <div className="grade-campos grade-3" key={i}>
              <label>Dia
                <select value={h.dia_semana} onChange={(e) => setHorariosForm(horariosForm.map((x, j) => (j === i ? { ...x, dia_semana: Number(e.target.value) } : x)))}>
                  {DIAS.map((d, dia) => <option key={dia} value={dia}>{d}</option>)}
                </select>
              </label>
              <label>Hora<input type="time" value={h.hora_inicio} onChange={(e) => setHorariosForm(horariosForm.map((x, j) => (j === i ? { ...x, hora_inicio: e.target.value } : x)))} /></label>
              <label>Duração (min)<input inputMode="numeric" value={h.duracao_min} onChange={(e) => setHorariosForm(horariosForm.map((x, j) => (j === i ? { ...x, duracao_min: Number(e.target.value) || 60 } : x)))} /></label>
            </div>
          ))}
          <div className="acoes">
            <button className="btn btn-secundario" onClick={() => setHorariosForm([...horariosForm, { dia_semana: 4, hora_inicio: '19:00', duracao_min: 60 }])}>Adicionar outro dia</button>
            {horariosForm.length > 1 && <button className="btn btn-secundario" onClick={() => setHorariosForm(horariosForm.slice(0, -1))}>Remover último dia</button>}
            <button className="btn" onClick={() => void salvarTurma()}>{editando ? 'Salvar alterações' : 'Cadastrar turma'}</button>
          </div>
          <p className="muted">A mensalidade fica na turma. Aluno com valor diferente (bolsa, desconto) você ajusta dentro da turma, na lista de alunos.</p>
        </div>
      )}

      {subAba === 'turmas' && (
        <div>
          {turmas.length === 0 && <p className="muted">Nenhuma turma cadastrada ainda. Use a aba Cadastrar turma.</p>}
          {turmas.map((turma) => (
            <div key={turma.id} style={{ borderBottom: '1px solid var(--borda, #e5e5e5)', paddingBottom: 10, marginBottom: 10 }}>
              <div className="linha">
                <div>
                  <strong>{turma.nome}</strong>{turma.profissionais ? ` · ${turma.profissionais.nome}` : ''}
                  <div className="muted">
                    {turma.horarios.map((h) => `${DIAS_CURTO[h.dia_semana]} ${h.hora_inicio.slice(0, 5)}`).join(' · ')}
                    {turma.planos_mensalidade ? ` · ${formatarPreco(turma.planos_mensalidade.valor)}/mês (vence dia ${turma.planos_mensalidade.dia_vencimento})` : ''}
                    {` · ${turma.alunos_ativos}${turma.capacidade ? ` de ${turma.capacidade}` : ''} alunos`}
                  </div>
                </div>
                <div className="acoes">
                  <button className="btn btn-secundario" onClick={() => abrirTurma(turma)}>{turmaAberta === turma.id ? 'Fechar' : 'Abrir turma'}</button>
                  <button className="btn btn-secundario" onClick={() => { setEditando(turma); setForm({ nome: turma.nome, profissional_id: turma.profissional_id ?? '', valor: turma.planos_mensalidade ? String(turma.planos_mensalidade.valor).replace('.', ',') : '', dia_vencimento: String(turma.planos_mensalidade?.dia_vencimento ?? 10), capacidade: turma.capacidade ? String(turma.capacidade) : '' }); setHorariosForm(turma.horarios.map((h) => ({ dia_semana: h.dia_semana, hora_inicio: h.hora_inicio.slice(0, 5), duracao_min: h.duracao_min }))); setSubAba('cadastrar'); }}>Editar</button>
                </div>
              </div>

              {turmaAberta === turma.id && (
                <div style={{ marginTop: 8 }}>
                  <h4>Alunos da turma</h4>
                  {alunos.length === 0 && <p className="muted">Nenhum aluno matriculado ainda.</p>}
                  {alunos.map((aluno) => (
                    <div className="linha" key={aluno.id}>
                      <div>
                        <strong>{aluno.clientes?.nome}</strong> ({aluno.clientes?.telefone})
                        <div className="muted">
                          {aluno.status === 'trancada' ? 'Matrícula trancada' : `Mensalidade: ${formatarPreco(aluno.assinaturas_mensalidade?.valor_personalizado ?? turma.planos_mensalidade?.valor ?? 0)}${aluno.assinaturas_mensalidade?.valor_personalizado ? ' (valor diferenciado)' : ''} · próximo vencimento ${formatarData(aluno.assinaturas_mensalidade?.proximo_vencimento ?? null)}`}
                        </div>
                      </div>
                      <div className="acoes">
                        <button className="btn btn-secundario" onClick={() => {
                          const valor = window.prompt('Valor mensal deste aluno (deixe vazio para voltar ao valor da turma):', aluno.assinaturas_mensalidade?.valor_personalizado ? String(aluno.assinaturas_mensalidade.valor_personalizado).replace('.', ',') : '');
                          if (valor === null) return;
                          void api(`/api/admin/${slug}/turmas/${turma.id}/alunos/${aluno.id}`, { method: 'PUT', body: JSON.stringify({ valor_personalizado: valor.trim() ? Number(valor.replace(',', '.')) : null }) }, token).then(() => carregarAlunos(turma.id));
                        }}>Valor diferenciado</button>
                        <button className="btn btn-secundario" onClick={() => void api(`/api/admin/${slug}/turmas/${turma.id}/alunos/${aluno.id}`, { method: 'PUT', body: JSON.stringify({ status: aluno.status === 'trancada' ? 'ativa' : 'trancada' }) }, token).then(() => carregarAlunos(turma.id))}>{aluno.status === 'trancada' ? 'Retomar' : 'Trancar'}</button>
                        <button className="btn btn-secundario" onClick={() => { if (window.confirm(`Remover ${aluno.clientes?.nome} da turma? A mensalidade dele é cancelada.`)) void api(`/api/admin/${slug}/turmas/${turma.id}/alunos/${aluno.id}`, { method: 'DELETE' }, token).then(() => { void carregarAlunos(turma.id); void carregar(); }); }}>Remover</button>
                      </div>
                    </div>
                  ))}
                  <div className="grade-campos grade-3">
                    <label>Nome do aluno<input value={novoAluno.nome} onChange={(e) => setNovoAluno({ ...novoAluno, nome: e.target.value })} /></label>
                    <label>WhatsApp<input value={novoAluno.telefone} onChange={(e) => setNovoAluno({ ...novoAluno, telefone: mascaraTelefone(e.target.value) })} placeholder="(51) 99999-9999" /></label>
                    <label>Valor diferenciado (opcional)<input inputMode="decimal" value={novoAluno.valor} onChange={(e) => setNovoAluno({ ...novoAluno, valor: e.target.value })} placeholder="Vazio = valor da turma" /></label>
                  </div>
                  <button className="btn" onClick={() => void matricular(turma.id)}>Matricular aluno</button>

                  <h4 style={{ marginTop: 20 }}>Chamada</h4>
                  <div className="grade-campos grade-2">
                    <label>Data da aula<input type="date" value={chamadaData} onChange={(e) => { setChamadaData(e.target.value); void carregarChamada(turma.id, e.target.value); }} /></label>
                  </div>
                  {chamada.length === 0 && <p className="muted">Sem alunos ativos para chamar.</p>}
                  {chamada.map((c) => (
                    <div className="linha" key={c.cliente_id}>
                      <div><strong>{c.nome}</strong></div>
                      <div className="acoes">
                        <button className={`btn ${c.presente === true ? '' : 'btn-secundario'}`} onClick={() => setChamada(chamada.map((x) => (x.cliente_id === c.cliente_id ? { ...x, presente: true } : x)))}>Presente</button>
                        <button className={`btn ${c.presente === false ? '' : 'btn-secundario'}`} onClick={() => setChamada(chamada.map((x) => (x.cliente_id === c.cliente_id ? { ...x, presente: false } : x)))}>Faltou</button>
                      </div>
                    </div>
                  ))}
                  {chamada.length > 0 && <button className="btn" onClick={() => void salvarChamada(turma.id)}>Salvar chamada</button>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const ROTULO_SITUACAO: Record<AlunoGeral['situacao'], string> = {
  em_dia: 'Em dia',
  a_vencer: 'A vencer',
  vencida: 'Vencida',
  trancada: 'Trancada',
};

export function AlunosTab({ slug, token, lembreteDias }: Props) {
  const [alunos, setAlunos] = useState<AlunoGeral[]>([]);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [pix, setPix] = useState<{ aluno: string; valor: number; copia_cola: string; qr_code_url: string } | null>(null);
  const [lembrete, setLembrete] = useState<string>(lembreteDias === null || lembreteDias === undefined ? 'padrao' : String(lembreteDias));

  const carregar = async () => {
    try {
      setAlunos(await api<AlunoGeral[]>(`/api/admin/${slug}/alunos`, {}, token));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível carregar os alunos.');
    }
  };
  useEffect(() => { void carregar(); }, []);

  const gerarPix = async (aluno: AlunoGeral) => {
    if (!aluno.cobranca_atual) return;
    setErro('');
    try {
      const r = await api<{ valor: number; copia_cola: string; qr_code_url: string }>(`/api/admin/${slug}/mensalidades/cobrancas/${aluno.cobranca_atual.id}/pix`, { method: 'POST' }, token);
      setPix({ aluno: aluno.cliente?.nome ?? '', ...r });
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gerar o Pix.');
    }
  };

  const marcarPago = async (aluno: AlunoGeral) => {
    if (!aluno.cobranca_atual) return;
    await api(`/api/admin/${slug}/mensalidades/cobrancas/${aluno.cobranca_atual.id}/pago`, { method: 'PUT' }, token).catch(() => undefined);
    setAviso('Mensalidade marcada como paga.');
    await carregar();
  };

  const salvarLembrete = async (valor: string) => {
    setLembrete(valor);
    await api(`/api/admin/${slug}/alunos/lembrete`, { method: 'PUT', body: JSON.stringify({ dias: valor === 'padrao' ? null : Number(valor) }) }, token).catch(() => undefined);
    setAviso('Lembrete de mensalidade atualizado.');
  };

  return (
    <div className="card">
      <h2>Alunos</h2>
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}
      <div className="grade-campos grade-2">
        <label>Lembrete da mensalidade no WhatsApp
          <select value={lembrete} onChange={(e) => void salvarLembrete(e.target.value)}>
            <option value="padrao">Padrão (3 dias antes)</option>
            <option value="5">5 dias antes</option>
            <option value="3">3 dias antes</option>
            <option value="1">1 dia antes</option>
            <option value="0">No dia do vencimento</option>
            <option value="-1">Nunca (sem lembrete)</option>
          </select>
        </label>
      </div>
      {alunos.length === 0 && <p className="muted">Nenhum aluno matriculado ainda. Matricule na aba Turmas, dentro de cada turma.</p>}
      {alunos.map((aluno) => (
        <div className="linha" key={aluno.id}>
          <div>
            <strong>{aluno.cliente?.nome}</strong> ({aluno.cliente?.telefone}) · {aluno.turma_nome}
            <div className="muted">
              {ROTULO_SITUACAO[aluno.situacao]} · {formatarPreco(aluno.valor)}/mês{aluno.valor_personalizado ? ' (diferenciado)' : ''}
              {aluno.cobranca_atual ? ` · cobrança de ${formatarData(aluno.cobranca_atual.vencimento)}: ${aluno.cobranca_atual.status === 'pago' ? 'paga' : 'pendente'}` : ` · próximo vencimento ${formatarData(aluno.proximo_vencimento)}`}
            </div>
          </div>
          <div className="acoes">
            {aluno.cobranca_atual && aluno.cobranca_atual.status !== 'pago' && (
              <>
                <button className="btn btn-secundario" onClick={() => void gerarPix(aluno)}>Gerar Pix</button>
                <button className="btn btn-secundario" onClick={() => void marcarPago(aluno)}>Marcar pago</button>
              </>
            )}
            <a className="btn btn-secundario" href={`https://wa.me/${(aluno.cliente?.telefone ?? '').startsWith('55') ? aluno.cliente?.telefone : `55${aluno.cliente?.telefone ?? ''}`}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>
          </div>
        </div>
      ))}
      {pix && (
        <div className="modal-fundo" onClick={() => setPix(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Pix da mensalidade — {pix.aluno}</h2>
            <p><strong>{formatarPreco(pix.valor)}</strong></p>
            <img src={pix.qr_code_url} alt="QR Code Pix" style={{ maxWidth: 240, width: '100%' }} />
            <textarea readOnly value={pix.copia_cola} rows={4} style={{ width: '100%' }} />
            <div className="acoes">
              <button className="btn" onClick={() => void navigator.clipboard.writeText(pix.copia_cola)}>Copiar código</button>
              <button className="btn btn-secundario" onClick={() => setPix(null)}>Fechar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface FinanceiroMensal {
  mes: string;
  recebido: number;
  a_receber: number;
  atrasado: number;
  cobrancas: Array<{ id: string; valor: number; vencimento: string; status: string; aluno: string; turma: string; situacao: 'recebido' | 'a_receber' | 'atrasado' }>;
}

export function FinanceiroMensalTurmas({ slug, token }: { slug: string; token: string }) {
  const [mes, setMes] = useState(hojeISO().slice(0, 7));
  const [dados, setDados] = useState<FinanceiroMensal | null>(null);

  const carregar = async (m: string) => {
    setDados(await api<FinanceiroMensal>(`/api/admin/${slug}/financeiro-mensal?mes=${m}`, {}, token).catch(() => null));
  };
  useEffect(() => { void carregar(mes); }, []);

  const mudarMes = (delta: number) => {
    const [ano, m] = mes.split('-').map(Number);
    const d = new Date(Date.UTC(ano, m - 1 + delta, 1));
    const novo = d.toISOString().slice(0, 7);
    setMes(novo);
    void carregar(novo);
  };

  return (
    <div>
      <div className="acoes" style={{ marginBottom: 8 }}>
        <button className="btn btn-secundario" onClick={() => mudarMes(-1)}>‹ Mês anterior</button>
        <strong>{mes.split('-').reverse().join('/')}</strong>
        <button className="btn btn-secundario" onClick={() => mudarMes(1)}>Próximo mês ›</button>
      </div>
      {!dados && <p className="muted">Carregando…</p>}
      {dados && (
        <div>
          <p>Recebido: <strong>{formatarPreco(dados.recebido)}</strong> · A receber: <strong>{formatarPreco(dados.a_receber)}</strong> · Atrasado: <strong>{formatarPreco(dados.atrasado)}</strong></p>
          {dados.cobrancas.length === 0 && <p className="muted">Nenhuma mensalidade neste mês.</p>}
          {dados.cobrancas.map((c) => (
            <div className="linha" key={c.id}>
              <div><strong>{c.aluno}</strong> · {c.turma}<div className="muted">Vencimento {formatarData(c.vencimento)} · {c.situacao === 'recebido' ? 'Recebido' : c.situacao === 'atrasado' ? 'Atrasado' : 'A receber'}</div></div>
              <div>{formatarPreco(c.valor)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
