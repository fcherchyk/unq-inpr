import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { post, type Usuario } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Logo } from '../components/Logo.tsx';

/** "Olvidé mi contraseña": asks for the email; the server mails a one-time link (valid 1 hour). */
export function Olvide() {
  const [email, setEmail] = useState('');
  const [hecho, setHecho] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setEnviando(true);
    try {
      const r = await post<{ mensaje: string }>('/api/auth/olvide', { email });
      setHecho(r.mensaje);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <div className="auth">
      <form onSubmit={enviar} className="card">
        <div className="auth-logo"><Logo size={56} /></div>
        <h1>Olvidé mi contraseña</h1>
        {hecho ? (
          <p className="aviso">{hecho}</p>
        ) : (
          <>
            <p className="muted">Escribí el email con el que entrás y te mandamos un enlace para elegir una contraseña nueva.</p>
            <label>
              Email
              <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </label>
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={enviando}>{enviando ? 'Enviando…' : 'Enviarme el enlace'}</button>
          </>
        )}
        <p className="centrado small"><Link to="/login">Volver a entrar</Link></p>
      </form>
    </div>
  );
}

/** Page the mailed link opens: choose a new password and enter. */
export function Restablecer() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { setUsuario } = useAuth();
  const nav = useNavigate();
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (nueva !== repetida) return setError('Las contraseñas no coinciden.');
    setError('');
    setEnviando(true);
    try {
      const r = await post<{ usuario: Usuario }>('/api/auth/restablecer', { token, nueva });
      setUsuario(r.usuario);
      nav('/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <div className="auth">
      <form onSubmit={enviar} className="card">
        <div className="auth-logo"><Logo size={56} /></div>
        <h1>Elegí una contraseña nueva</h1>
        {!token ? (
          <p className="error">Falta el código del enlace. Abrí el enlace completo que te llegó por mail.</p>
        ) : (
          <>
            <p className="muted">Mínimo 8 caracteres, con letras y números. Al guardarla se cierran tus otras sesiones.</p>
            <label>
              Contraseña nueva
              <input type="password" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} required minLength={8} autoFocus />
            </label>
            <label>
              Repetila
              <input type="password" autoComplete="new-password" value={repetida} onChange={(e) => setRepetida(e.target.value)} required />
            </label>
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar y entrar'}</button>
          </>
        )}
        <p className="centrado small"><Link to="/olvide">Pedir otro enlace</Link> · <Link to="/login">Volver a entrar</Link></p>
      </form>
    </div>
  );
}
