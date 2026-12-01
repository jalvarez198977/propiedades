import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PropertyDto } from '@propiedades/types';
import api from '@/api/axios';
import toast from 'react-hot-toast';

interface CuotaInfo {
  number: string;
  monthName: string;
  dueDate: Date;
  diffDays: number;
  isOverdue: boolean;
  isToday: boolean;
  isActiveWindow: boolean;
}

export function useCurrentTaxCuota(): CuotaInfo | null {
  return useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();

    // Las 4 cuotas oficiales de Contribuciones en Chile (TGR / SII)
    const cuotas = [
      { number: '1.ª Cuota', monthName: 'Abril', monthIndex: 3, day: 30 },
      { number: '2.ª Cuota', monthName: 'Junio', monthIndex: 5, day: 30 },
      { number: '3.ª Cuota', monthName: 'Septiembre', monthIndex: 8, day: 30 },
      { number: '4.ª Cuota', monthName: 'Noviembre', monthIndex: 10, day: 30 },
    ];

    for (const c of cuotas) {
      const dueDate = new Date(currentYear, c.monthIndex, c.day, 23, 59, 59);
      const diffTime = dueDate.getTime() - now.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      const isToday = now.getMonth() === c.monthIndex && now.getDate() === c.day;
      const isCurrentMonth = now.getMonth() === c.monthIndex;

      // La ventana activa es durante todo el mes de cobro hasta el día del vencimiento
      const isActiveWindow = isCurrentMonth;

      if (isActiveWindow) {
        return {
          number: c.number,
          monthName: c.monthName,
          dueDate,
          diffDays,
          isOverdue: diffDays < 0,
          isToday,
          isActiveWindow: true,
        };
      }
    }

    return null;
  }, []);
}

export default function TaxContributionsBanner() {
  const cuota = useCurrentTaxCuota();
  const dismissKey = cuota ? `dismiss_tax_${cuota.dueDate.getFullYear()}_${cuota.monthName}` : '';
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDismissed, setIsDismissed] = useState(() => (dismissKey ? localStorage.getItem(dismissKey) === 'true' : false));
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  const handleDismiss = () => {
    if (dismissKey) localStorage.setItem(dismissKey, 'true');
    setIsDismissed(true);
  };

  const { data: properties = [] } = useQuery<PropertyDto[]>({
    queryKey: ['properties'],
    queryFn: async () => {
      const resp = await api.get('/properties');
      return resp.data;
    },
    enabled: !!cuota,
  });

  const handleSendEmail = async () => {
    setIsSendingEmail(true);
    try {
      const resp = await api.post('/notifications/contributions/send-email');
      toast.success(`¡Recordatorio con la lista de ROLes enviado a ${resp.data.email || 'tu correo'}!`, { duration: 5000 });
    } catch (err: any) {
      toast.error('Error al enviar el correo. Verifica tu conexión.');
    } finally {
      setIsSendingEmail(false);
    }
  };

  if (!cuota || isDismissed) return null;

  const propertiesWithRol = properties.filter(p => !!p.rol && p.rol.trim() !== '');

  const getStatusText = () => {
    if (cuota.isToday) return '¡Hoy vence el plazo legal!';
    if (cuota.isOverdue) return `Plazo vencido el 30 de ${cuota.monthName} (hace ${Math.abs(cuota.diffDays)} días)`;
    return `Vence el 30 de ${cuota.monthName} (en ${cuota.diffDays} días)`;
  };

  return (
    <>
      <div 
        className="animate-slide-up"
        style={{
          background: cuota.isOverdue 
            ? 'linear-gradient(135deg, rgba(239, 68, 68, 0.08) 0%, rgba(220, 38, 38, 0.12) 100%)' 
            : 'linear-gradient(135deg, rgba(79, 70, 229, 0.08) 0%, rgba(99, 102, 241, 0.12) 100%)',
          border: `1.5px solid ${cuota.isOverdue ? 'rgba(239, 68, 68, 0.3)' : 'rgba(99, 102, 241, 0.3)'}`,
          borderRadius: '1rem',
          padding: '1.25rem 1.5rem',
          marginBottom: '2rem',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.03)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flex: 1, minWidth: '280px' }}>
          <div 
            style={{ 
              fontSize: '2rem', 
              width: '3.2rem', 
              height: '3.2rem', 
              borderRadius: '0.85rem', 
              backgroundColor: cuota.isOverdue ? 'rgba(239, 68, 68, 0.15)' : 'rgba(99, 102, 241, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
          >
            🏛️
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 800, fontSize: '1.05rem', color: cuota.isOverdue ? '#dc2626' : 'var(--primary)' }}>
                Alerta de Contribuciones: {cuota.number} ({cuota.monthName})
              </span>
              <span 
                className={`badge ${cuota.isOverdue ? 'badge-danger' : 'badge-primary'}`}
                style={{ fontSize: '0.7rem', fontWeight: 700 }}
              >
                {getStatusText()}
              </span>
            </div>
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Pago en Tesorería General de la República (TGR). Tienes <strong>{propertiesWithRol.length} propiedades con ROL SII</strong> listas para pago.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button
            onClick={() => setIsModalOpen(true)}
            className="btn btn-primary"
            style={{ 
              padding: '0.6rem 1.1rem', 
              fontSize: '0.85rem', 
              fontWeight: 700,
              backgroundColor: cuota.isOverdue ? '#dc2626' : undefined,
              borderColor: cuota.isOverdue ? '#dc2626' : undefined,
            }}
          >
            📋 Ver ROLes y Pagar
          </button>
          <button
            onClick={handleSendEmail}
            disabled={isSendingEmail}
            className="btn btn-outline"
            style={{ padding: '0.6rem 1rem', fontSize: '0.85rem', fontWeight: 700 }}
            title="Enviarme resumen de propiedades y ROLes a mi correo"
          >
            {isSendingEmail ? 'Enviando...' : '📧 Enviar a mi Correo'}
          </button>
          <a
            href="https://www.tgr.cl/pago-de-contribuciones/"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline"
            style={{ padding: '0.6rem 1rem', fontSize: '0.85rem', fontWeight: 700 }}
            title="Abrir portal de Tesorería General de la República"
          >
            TGR.cl ↗
          </a>
          <button
            onClick={handleDismiss}
            style={{ 
              background: 'none', 
              border: 'none', 
              cursor: 'pointer', 
              color: 'var(--text-muted)', 
              fontSize: '1.1rem', 
              padding: '0.4rem',
              lineHeight: 1
            }}
            title="Ocultar recordatorio por ahora"
          >
            ✕
          </button>
        </div>
      </div>

      {isModalOpen && (
        <TaxContributionsModal 
          isOpen={isModalOpen} 
          onClose={() => setIsModalOpen(false)} 
          cuota={cuota}
          properties={properties}
          onSendEmail={handleSendEmail}
          isSendingEmail={isSendingEmail}
        />
      )}
    </>
  );
}

function TaxContributionsModal({
  isOpen,
  onClose,
  cuota,
  properties,
  onSendEmail,
  isSendingEmail,
}: {
  isOpen: boolean;
  onClose: () => void;
  cuota: CuotaInfo;
  properties: PropertyDto[];
  onSendEmail: () => void;
  isSendingEmail: boolean;
}) {
  const [search, setSearch] = useState('');

  if (!isOpen) return null;

  const filteredProperties = properties.filter(p => {
    const q = search.toLowerCase();
    const nameMatch = (p.name || '').toLowerCase().includes(q);
    const addressMatch = (p.address || '').toLowerCase().includes(q);
    const rolMatch = (p.rol || '').toLowerCase().includes(q);
    const cityMatch = (p.city || '').toLowerCase().includes(q);
    return nameMatch || addressMatch || rolMatch || cityMatch;
  });

  const withRol = filteredProperties.filter(p => !!p.rol && p.rol.trim() !== '');
  const withoutRol = filteredProperties.filter(p => !p.rol || p.rol.trim() === '');

  const copyRol = (rol: string, propName: string) => {
    navigator.clipboard.writeText(rol.trim());
    toast.success(`ROL ${rol} copiado al portapapeles (${propName})`);
  };

  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 1000 }}>
      <div 
        className="modal-content animate-slide-up" 
        onClick={e => e.stopPropagation()} 
        style={{ maxWidth: '750px', width: '95%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: '2rem' }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-light)', paddingBottom: '1rem' }}>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <div style={{ fontSize: '2.5rem' }}>🏛️</div>
            <div>
              <h2 className="font-heading" style={{ fontSize: '1.5rem', margin: 0 }}>
                Contribuciones de Bienes Raíces
              </h2>
              <p className="text-muted" style={{ fontSize: '0.85rem', margin: '0.25rem 0 0 0' }}>
                {cuota.number} ({cuota.monthName}) • Vencimiento legal: <strong>30 de {cuota.monthName}</strong>
              </p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-muted)' }}
          >
            ✕
          </button>
        </div>

        {/* Buscador y Resumen */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="🔍 Buscar por nombre, dirección o ROL..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{
              padding: '0.65rem 1rem',
              borderRadius: '0.75rem',
              border: '1.5px solid var(--border)',
              fontSize: '0.85rem',
              flex: 1,
              minWidth: '220px'
            }}
          />
          <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem', fontWeight: 700 }}>
            <span className="badge badge-success" style={{ padding: '0.4rem 0.75rem' }}>
              ✓ {withRol.length} Con ROL
            </span>
            {withoutRol.length > 0 && (
              <span className="badge badge-warning" style={{ padding: '0.4rem 0.75rem' }}>
                ⚠️ {withoutRol.length} Sin ROL
              </span>
            )}
          </div>
        </div>

        {/* Tabla / Lista de Propiedades */}
        <div style={{ flex: 1, overflowY: 'auto', marginBottom: '1.5rem', paddingRight: '0.25rem' }}>
          {filteredProperties.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)' }}>
              No se encontraron propiedades que coincidan con la búsqueda.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {filteredProperties.map(prop => (
                <div 
                  key={prop.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '1rem 1.25rem',
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-light)',
                    borderRadius: '0.75rem',
                    gap: '1rem',
                    flexWrap: 'wrap'
                  }}
                >
                  <div style={{ flex: 1, minWidth: '200px' }}>
                    <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>{prop.name || prop.address}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {prop.address} {prop.city ? `• ${prop.city.toUpperCase()}` : ''}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    {prop.rol && prop.rol.trim() !== '' ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span 
                          style={{ 
                            fontFamily: 'monospace', 
                            fontSize: '0.85rem', 
                            fontWeight: 800, 
                            backgroundColor: 'rgba(99, 102, 241, 0.1)', 
                            color: 'var(--primary)',
                            padding: '0.35rem 0.65rem',
                            borderRadius: '0.5rem',
                            border: '1px solid rgba(99, 102, 241, 0.2)'
                          }}
                        >
                          ROL: {prop.rol}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyRol(prop.rol!, prop.name || prop.address)}
                          className="btn btn-outline"
                          style={{ padding: '0.35rem 0.6rem', fontSize: '0.75rem', fontWeight: 700 }}
                          title="Copiar ROL al portapapeles"
                        >
                          📋 Copiar
                        </button>
                      </div>
                    ) : (
                      <span className="badge badge-warning" style={{ fontSize: '0.7rem' }}>
                        Sin ROL registrado
                      </span>
                    )}

                    <a
                      href="https://www.tgr.cl/pago-de-contribuciones/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-outline"
                      style={{ padding: '0.35rem 0.65rem', fontSize: '0.75rem', fontWeight: 700 }}
                      title="Ir a pagar a TGR con este ROL"
                    >
                      Pagar en TGR ↗
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-light)', paddingTop: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            💡 En el portal de TGR solo debes ingresar la <strong>comuna</strong> y el <strong>ROL</strong> para consultar el monto exacto y pagar en línea.
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={onSendEmail}
              disabled={isSendingEmail}
              className="btn btn-outline"
              style={{ padding: '0.6rem 1.1rem', fontWeight: 700 }}
              title="Recibir este listado en mi correo"
            >
              {isSendingEmail ? 'Enviando...' : '📧 Enviarme por Correo'}
            </button>
            <button type="button" onClick={onClose} className="btn btn-outline" style={{ padding: '0.6rem 1.25rem', fontWeight: 700 }}>
              Cerrar
            </button>
            <a
              href="https://www.tgr.cl/pago-de-contribuciones/"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
              style={{ padding: '0.6rem 1.25rem', fontWeight: 800 }}
            >
              🏛️ Ir al Portal de Pago TGR
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
