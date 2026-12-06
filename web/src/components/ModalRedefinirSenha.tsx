import { useEffect, useState } from 'react';

export interface DadosRedefinicao {
  nome_usuario: string;
  email: string;
  senha_atual: string;
  nova_senha: string;
}

interface Props {
  aberto: boolean;
  aoFechar: () => void;
  nomeUsuarioAtual: string;
  emailAtual: string;
  aoSalvar: (dados: DadosRedefinicao) => Promise<void>;
}

/** Modal de redefinição de senha para quem já está logado:
 *  permite ajustar nome de usuário e e-mail junto da nova senha.
 *  A senha atual é exigida para confirmar que é o dono da conta. */
export default function ModalRedefinirSenha({ aberto, aoFechar, nomeUsuarioAtual, emailAtual, aoSalvar }: Props) {
  const [form, setForm] = useState({ nome_usuario: '', email: '', senha_atual: '', nova_senha: '', confirmar: '' });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (aberto) {
      setForm({ nome_usuario: nomeUsuarioAtual, email: emailAtual, senha_atual: '', nova_senha: '', confirmar: '' });
      setErro('');
    }
  }, [aberto, nomeUsuarioAtual, emailAtual]);

  if (!aberto) return null;

  async function salvar(ev: React.FormEvent) {
    ev.preventDefault();
    if (form.nova_senha !== form.confirmar) {
      setErro('A confirmação não bate com a nova senha.');
      return;
    }
    setErro('');
    setSalvando(true);
    try {
      await aoSalvar({
        nome_usuario: form.nome_usuario,
        email: form.email,
        senha_atual: form.senha_atual,
        nova_senha: form.nova_senha,
      });
      aoFechar();
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Redefinir senha</h2>
        <p className="muted">Você pode ajustar seu nome de usuário e e-mail junto com a nova senha. A senha atual confirma que é você.</p>
        <form onSubmit={salvar}>
          <label>Nome de usuário</label>
          <input value={form.nome_usuario} onChange={(e) => setForm({ ...form, nome_usuario: e.target.value })} required minLength={2} />
          <label>E-mail</label>
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          <label>Senha atual</label>
          <input type="password" value={form.senha_atual} onChange={(e) => setForm({ ...form, senha_atual: e.target.value })} required />
          <label>Nova senha</label>
          <input type="password" value={form.nova_senha} onChange={(e) => setForm({ ...form, nova_senha: e.target.value })} required minLength={6} />
          <label>Confirmar nova senha</label>
          <input type="password" value={form.confirmar} onChange={(e) => setForm({ ...form, confirmar: e.target.value })} required minLength={6} />
          {erro && <p className="erro">{erro}</p>}
          <div className="acoes">
            <button className="btn" type="submit" disabled={salvando}>{salvando ? 'Salvando…' : 'Redefinir senha'}</button>
            <button className="btn btn-secundario" type="button" onClick={aoFechar}>Cancelar</button>
          </div>
        </form>
      </div>
    </div>
  );
}
