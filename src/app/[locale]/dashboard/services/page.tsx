import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { assignEmployeesAction, createServiceAction, createServicesFromPresetsAction, updateServiceAction } from '@/app/[locale]/dashboard/actions';
import { Flash } from '@/components/flash';
import { first, pageLocale, type SearchParams } from '@/lib/page';
import { requireMembership } from '@/lib/membership';
import { normalizeServiceName, SERVICE_PRESETS } from '@/lib/service-presets';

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
  const employeeName = new Map(employees.map((employee) => [employee.id, employee.display_name]));
  const takenNames = new Set(services.map((service) => normalizeServiceName(service.name)));
  const availablePresets = SERVICE_PRESETS.filter((preset) => !takenNames.has(normalizeServiceName(t(`services.presets.${preset.key}`))));

  return (
    <>
      <h1>{t('services.title')}</h1>
      <Flash locale={locale} saved={first(query.saved)} error={first(query.error)} />

      <section className="service-add" aria-labelledby="presets-title">
        <h2 id="presets-title">{t('services.presetsTitle')}</h2>
        {availablePresets.length === 0 ? (
          <p className="hint">{t('services.presetsAllAdded')}</p>
        ) : (
          <form action={createServicesFromPresetsAction.bind(null, locale)} className="preset-form">
            <fieldset>
              <legend className="hint">{t('services.presetsHint')}</legend>
              <div className="chip-list">
                {availablePresets.map((preset) => (
                  <label key={preset.key} className="check chip">
                    <input type="checkbox" name="presetKeys" value={preset.key} />
                    <span>
                      {t(`services.presets.${preset.key}`)} <span className="chip-meta">· {t('services.minutes', { count: preset.durationMin })}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="submit">{t('services.presetsAdd')}</button>
          </form>
        )}

        <details className="service-manual">
          <summary>{t('services.summaryNew')}</summary>
          <form action={createServiceAction.bind(null, locale)}>
            <div className="service-grid">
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
                <input name="priceChf" inputMode="decimal" autoComplete="off" aria-describedby="price-hint" />
              </label>
            </div>
            <span className="hint" id="price-hint">
              {t('services.priceHint')}
            </span>
            <label className="check">
              <input type="checkbox" name="active" defaultChecked />
              {t('services.active')}
            </label>
            <button type="submit">{t('services.create')}</button>
          </form>
        </details>
      </section>

      <h2>{t('services.list')}</h2>
      {services.length === 0 ? <p>{t('services.none')}</p> : null}
      <ul className="plain service-list">
        {services.map((service) => {
          const assigned = new Set(assignments.filter((a) => a.service_id === service.id && activeEmployeeIds.has(a.employee_id)).map((a) => a.employee_id));
          const staffNames = [...assigned].map((id) => employeeName.get(id) ?? '').filter(Boolean);
          const price = service.price_chf === null ? null : Number(service.price_chf).toFixed(2);
          return (
            <li key={service.id} className={service.active ? 'service-card' : 'service-card is-inactive'}>
              <details>
                <summary>
                  <span className="service-name">{service.name}</span>
                  <span className="service-meta">
                    {t('services.minutes', { count: service.duration_min })} · {price === null ? t('services.noPrice') : `CHF ${price}`}
                  </span>
                  <span className={service.active ? 'badge ok' : 'badge off'}>{service.active ? t('services.active') : t('services.inactive')}</span>
                  <span className="service-staff">{staffNames.length > 0 ? staffNames.join(', ') : t('services.noStaffShort')}</span>
                  <span className="service-edit" aria-hidden="true">
                    {t('services.edit')}
                  </span>
                </summary>
                <div className="service-body">
                  <form action={updateServiceAction.bind(null, locale)}>
                    <input type="hidden" name="id" value={service.id} />
                    <div className="service-grid">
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
                        <input name="priceChf" inputMode="decimal" defaultValue={price ?? ''} autoComplete="off" />
                      </label>
                    </div>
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
                      <div className="chip-list">
                        {employees.map((employee) => (
                          <label key={employee.id} className="check chip">
                            <input type="checkbox" name="employeeIds" value={employee.id} defaultChecked={assigned.has(employee.id)} />
                            <span>{employee.display_name}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <button type="submit" className="secondary">
                      {t('services.saveAssign')}
                    </button>
                  </form>
                </div>
              </details>
              {service.active && assigned.size === 0 ? (
                <p role="status" className="notice error">
                  {t('services.noEmployees')}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
