import { Link } from 'react-router-dom';

const LOGO =
  'https://mvfrgywpmpwwblkxyrci.supabase.co/storage/v1/object/public/imagens/39acb681-dfaf-4021-9423-693b72e8fe4b/1796675331297-5cf89d73.png';

export default function Privacidade() {
  return (
    <div className="landing">
      <header className="landing-topo">
        <img src={LOGO} alt="PlinWeb" className="landing-logo" />
        <Link to="/" className="btn-secundario landing-topo-btn">
          Voltar
        </Link>
      </header>

      <main className="privacidade">
        <h1>Política de Privacidade</h1>
        <p className="privacidade-data">Última atualização: 8 de dezembro de 2026</p>

        <p>
          A PlinWeb é um sistema de agendamento online para negócios que trabalham com horário
          marcado. Esta política explica, de forma simples, quais dados coletamos, por que
          coletamos e como você pode pedir a exclusão deles.
        </p>

        <h2>Quais dados coletamos</h2>
        <ul>
          <li>
            <strong>Das empresas que usam a PlinWeb:</strong> nome do negócio, endereço, número de
            WhatsApp, e-mail, serviços, preços, horários e dados de acesso ao painel.
          </li>
          <li>
            <strong>Dos clientes que agendam:</strong> nome e número de telefone informados no
            momento do agendamento, além do histórico de horários marcados.
          </li>
        </ul>

        <h2>Para que usamos esses dados</h2>
        <ul>
          <li>Permitir o agendamento online e a organização da agenda da empresa.</li>
          <li>
            Enviar mensagens pelo WhatsApp relacionadas ao agendamento, como confirmações e
            lembretes de horário.
          </li>
          <li>Enviar avisos importantes sobre a conta da empresa, como vencimentos.</li>
          <li>Melhorar o funcionamento e a segurança do sistema.</li>
        </ul>
        <p>
          Não vendemos dados pessoais e não usamos os dados dos clientes das empresas para
          publicidade própria.
        </p>

        <h2>WhatsApp</h2>
        <p>
          As mensagens automáticas são enviadas pela API oficial do WhatsApp (Meta). Ao agendar
          pelo sistema, o cliente concorda em receber mensagens sobre o seu horário no número
          informado. Cada empresa é responsável pelo relacionamento com os próprios clientes.
        </p>

        <h2>Compartilhamento</h2>
        <p>
          Compartilhamos dados apenas com os serviços necessários para o sistema funcionar, como
          hospedagem, banco de dados, envio de e-mails e a plataforma de mensagens da Meta. Não
          compartilhamos dados com terceiros para fins de marketing.
        </p>

        <h2>Exclusão de dados</h2>
        <p>
          Você pode pedir a exclusão dos seus dados a qualquer momento pelo e-mail{' '}
          <a href="mailto:contato@pw.tec.br">contato@pw.tec.br</a>, informando o nome e o
          telefone ou a empresa relacionada. Excluímos os dados em até 15 dias, salvo quando a
          lei exige a guarda por mais tempo (por exemplo, registros fiscais).
        </p>

        <h2>Segurança</h2>
        <p>
          Usamos conexão criptografada (HTTPS), senhas protegidas e acesso restrito ao banco de
          dados. Cada empresa enxerga apenas os próprios dados.
        </p>

        <h2>Contato</h2>
        <p>
          Dúvidas sobre privacidade: <a href="mailto:contato@pw.tec.br">contato@pw.tec.br</a>.
        </p>
      </main>

      <footer className="landing-rodape">
        <p>© 2026 PlinWeb — Agendamento online para negócios de horário marcado.</p>
      </footer>
    </div>
  );
}
