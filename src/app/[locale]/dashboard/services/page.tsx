import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { assignEmployeesAction, createServiceAction, updateServiceAction } from '@/app/[locale]/dashboard/actions';
import { Flash } from '@/components/flash';
import { first, pageLocale, type SearchParams } from '@/lib/page';
import { requireMembership } from '@/lib/membership';

const serviceRow = z.object({
  id: z.uuid(),
  name: z.string(),
  duration_min: z.number().int(),
  price_chf: z.union([z.number(), z.string()]).nullable(),
  active: z.boolean(),
});
const employeeRow = z.object({ id: z.uuid(), display_name: z.string() });
const assignmentRow = z.object({ employee_id: z.uuid(), service_id: z.uuid() });

export default async function ServicesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const locale = await pageLocale(params);
  const query = await searchParams;
  const t = await getTranslations({ locale, namespace: 'panel' });
  const d = await getTranslations({ locale, namespace: 'dashboard' });
  const m = await requireMembership(locale, '/dashboard/services');

  if (!m) {
    return (
      <p role="status" className="notice error">
        {d('noCompany')}
      </p>
    );
  }
  if (!m.isOwner) {
    return (
      <>
        <h1>{t('services.title')}</h1>
        <p role="alert" className="notice error">
          {t('ownerOnly')}
        </p>
      </>
    );
  }

  const [servicesResult, employeesResult, assignmentsResult] = await Promise.all([
    m.supabase.from('services').select('id, name, duration_min, price_chf, active').eq('company_id', m.companyId).order('name'),
    m.supabase.from('employees').select('id, display_name').eq('company_id', m.companyId).eq('active', true).order('sort_order').order('display_name'),
    m.supabase.from('employee_services').select('employee_id, service_id').eq('company_id', m.companyId),
  ]);
  const services = z.array(serviceRow).catch([]).parse(servicesResult.data);
  const employees = z.array(employeeRow).catch([]).parse(employeesResult.data);
  const assignments = z.array(assignmentRow).catch([]).parse(assignmentsResult.data);
  const activeEmployeeIds = new Set(employees.map((employee) => employee.id));

  return (
    <>
      <h1>{t('services.title')}</h1>
      <Flash locale={locale} saved={first(query.saved)} error={first(query.error)} />

      <h2>{t('services.new')}</h2>
      <form action={createServiceAction.bind(null, locale)}>
        <label>
          {t('services.name')}
          <input name="name" required maxLength={120} autoComplete="off" />
        </label>
        <label>
          {t('services.duration')}
          <input name="durationMin" type="number" min={15} max={480} step={15} defaultValue={30} required inputMode="numeric" />
        </label>
        <label>
          {t('services.price')}
          <input name="priceChf" inputMode="decimal" autoComplete="off" />
        </label>
        <span className="hint">{t('services.priceHint')}</span>
        <label className="check">
          <input type="checkbox" name="active" defaultChecked />
          {t('services.active')}
        </label>
        <button type="submit">{t('services.create')}</button>
      </form>

      <h2>{t('services.list')}</h2>
      {services.length === 0 ? <p>{t('services.none')}</p> : null}
      <ul className="plain stack">
        {services.map((service) => {
          const assigned = new Set(assignments.filter((a) => a.service_id === service.id && activeEmployeeIds.has(a.employee_id)).map((a) => a.employee_id));
          return (
            <li key={service.id}>
              <form action={updateServiceAction.bind(null, locale)}>
                <input type="hidden" name="id" value={service.id} />
                <label>
                  {t('services.name')}
                  <input name="name" defaultValue={service.name} required maxLength={120} autoComplete="off" />
                </label>
                <label>
                  {t('services.duration')}
                  <input name="durationMin" type="number" min={15} max={480} step={15} defaultValue={service.duration_min} required inputMode="numeric" />
                </label>
                <label>
                  {t('services.price')}
                  <input name="priceChf" inputMode="decimal" defaultValue={service.price_chf === null ? '' : Number(service.price_chf).toFixed(2)} autoComplete="off" />
                </label>
                <label className="check">
                  <input type="checkbox" name="active" defaultChecked={service.active} />
                  {t('services.active')}
                </label>
                <button type="submit">{t('services.save')}</button>
              </form>

              <form action={assignEmployeesAction.bind(null, locale)}>
                <input type="hidden" name="serviceId" value={service.id} />
                <fieldset>
                  <legend>{t('services.employees')}</legend>
                  {employees.map((employee) => (
                    <label key={employee.id} className="check">
                      <input type="checkbox" name="employeeIds" value={employee.id} defaultChecked={assigned.has(employee.id)} />
                      {employee.display_name}
                    </label>
                  ))}
                </fieldset>
                {service.active && assigned.size === 0 ? (
                  <p className="notice error">{t('services.noEmployees')}</p>
                ) : null}
                <button type="submit" className="secondary">
                  {t('services.saveAssign')}
                </button>
              </form>
            </li>
          );
        })}
      </ul>
    </>
  );
}
