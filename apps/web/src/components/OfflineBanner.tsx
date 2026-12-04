import { useEffect, useState } from 'react';

export function useOnline(): boolean {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function OfflineBanner({ forzar }: { forzar?: boolean }) {
  const online = useOnline();
  if (online && !forzar) return null;
  return (
    <div className="offline" role="alert">
      Sin conexión: podés seguir escribiendo y ejecutando, pero <b>los cambios no se guardan</b> ni se pueden entregar hasta que vuelva la conexión.
    </div>
  );
}
