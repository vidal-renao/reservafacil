import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

// Un salón o una página que no existen: mensaje traducido y una forma de continuar (NFR-004), dentro del diseño del idioma
// (con su atributo lang). Los enlaces de reserva inexistentes tienen su propio aviso y no pasan por aquí.
export default async function NotFoundPage() {
  const t = await getTranslations('common');
  return (
    <>
      <h1>{t('notFoundTitle')}</h1>
      <p className="notice error">{t('notFoundText')}</p>
      <p className="actions">
        <Link href="/">{t('backHome')}</Link>
      </p>
    </>
  );
}
