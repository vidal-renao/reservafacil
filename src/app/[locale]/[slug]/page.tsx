import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { getEnv } from '@/lib/env';
import { pageLocale } from '@/lib/page';
import { serviceRpc } from '@/lib/rpc';
import { whatsappUrl } from '@/lib/whatsapp-link';

// Perfil público de una empresa (REQ-032): nombre, dirección, teléfono y servicios activos que alguien puede realizar.
// Se lee desde el servidor con la función concedida solo a service_role; no sale ningún identificador interno de la empresa.
// React escapa el texto: un nombre con HTML se muestra como texto.
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Siempre se genera en cada petición: el owner edita el perfil y un slug que todavía no existe puede crearse después. Sin
// esto Next podría servir una copia en caché (o un 404 en caché).
export const dynamic = 'force-dynamic';

export default async function PublicProfilePage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
  const locale = await pageLocale(params);
  const { slug } = await params;
  if (!SLUG.test(slug) || slug.length < 3 || slug.length > 40) notFound();

  const profile = await serviceRpc().getPublicProfile(slug);
  if (!profile.ok || !profile.company) notFound();

  const t = await getTranslations({ locale, namespace: 'public' });
  const { company } = profile;
  const services = profile.services ?? [];
  // Botón «Reservar por WhatsApp» (SPEC-002, nivel A): enlace wa.me con un mensaje preparado; la reserva sigue en la web.
  const whatsappHref = company.whatsapp_phone
    ? whatsappUrl(company.whatsapp_phone, t('whatsappMessage', { name: company.name, url: `${getEnv().APP_URL}/${locale}/${slug}` }))
    : null;
  const phoneHref = company.phone ? `tel:${company.phone.replace(/[^0-9+]/g, '')}` : null;

  return (
    <>
      <h1>{company.name}</h1>
      <dl className="salon-info">
        {company.address ? (
          <>
            <dt>{t('address')}</dt>
            <dd>{company.address}</dd>
          </>
        ) : null}
        {company.phone ? (
          <>
            <dt>{t('phone')}</dt>
            <dd>{phoneHref ? <a href={phoneHref}>{company.phone}</a> : company.phone}</dd>
          </>
        ) : null}
      </dl>
      {whatsappHref ? (
        <p>
          <a className="button secondary" href={whatsappHref} rel="noopener noreferrer">
            {t('whatsapp')}
          </a>
        </p>
      ) : null}

      <h2>{t('services')}</h2>
      {services.length === 0 ? (
        <p>{t('noServices')}</p>
      ) : (
        <ul className="plain">
          {services.map((service) => (
            <li key={service.id}>
              <span className="service-info">
                {service.name} · {t('minutes', { count: service.duration_min })}
                {service.price_chf === null ? '' : ` · CHF ${Number(service.price_chf).toFixed(2)}`}
              </span>
              <Link href={{ pathname: `/${slug}/book`, query: { service: service.id } }} className="button" aria-label={t('reserveFor', { service: service.name })}>
                {t('reserve')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
