import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';

/** Página do link enviado por e-mail ("esqueci minha senha").
 *  Sem slug na URL = master geral; com slug = admin da empresa. */
export default function RedefinirSenha() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const slug = params.get('slug') ?? '';
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [erro, setErro] = useState('');
  const [feito, setFeito] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const destinoLogin = slug ? `/admin/${slug}` : '/master';

  async function salvar(ev: React.FormEvent) {
    ev.preventDefault();
    if (novaSenha !== confirmar) {
      setErro('A confirmação não bate com a nova senha.');
      return;
    }
    setErro('');
    setEnviando(true);
    try {
      const rota = slug ? `/api/admin/${slug}/redefinir-senha` : '/api/master/redefinir-senha';
      await api(rota, { method: 'POST', body: JSON.stringify({ token, nova_senha: novaSenha }) });
      setFeito(true);
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="container">
      <div className="card">
        <h1>Redefinir senha</h1>
        {!token ? (
          <p className="erro">Link inválido. Peça um novo em “Esqueci minha senha” na tela de login.</p>
        ) : feito ? (
          <>
            <p className="ok">Senha redefinida com sucesso.</p>
            <p><Link to={destinoLogin}>Ir para o login</Link></p>
          </>
        ) : (
          <form onSubmit={salvar}>
            <p className="muted">Crie uma nova senha para {slug ? 'o admin da empresa' : 'o master geral'}. O link vale por 1 hora e só pode ser usado uma vez.</p>
            <label>Nova senha</label>
            <input type="password" value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} required minLength={6} />
            <label>Confirmar nova senha</label>
            <input type="password" value={confirmar} onChange={(e) => setConfirmar(e.target.value)} required minLength={6} />
            {erro && <p className="erro">{erro}</p>}
            <button className="btn" type="submit" disabled={enviando}>{enviando ? 'Salvando…' : 'Redefinir senha'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
