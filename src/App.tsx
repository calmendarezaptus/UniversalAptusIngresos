import { useEffect, useRef, useState } from 'react'
import 'animate.css'
import { Toaster } from 'sonner'
import { AlertTriangle, CheckCircle2, FileSearch, Landmark, LayoutDashboard, ListTree, Loader2, RefreshCw } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { StatusModal, type StatusModalType } from '@/components/StatusModal'
import { ThemeMenu } from '@/components/ThemeMenu'
import { Conciliacion, Detalle, Resumen } from '@/components/IngresosViews'
import { cn } from '@/lib/utils'
import { CALENDAR_URL } from '@/lib/api'
import { inputCls, segCls, useTheme } from '@/lib/ui'
import { opcionesMoneda, useMonedas } from '@/lib/monedas'
import { dinero, edadCache, filtrosIniciales, formatFecha, getIngresos, monedaReporte, PRESETS, rango, validateFiltros, type Filtros, type IngresosResponse, type Preset } from '@/lib/ingresos'
import { MenuButton } from '@/components/MenuButton'
import { BotonPdf, EncabezadoImpresion } from '@/components/Exportar'
import { impuestoDespacho, usePerfil } from '@/lib/perfil'

type Modal = { isOpen: boolean; type: StatusModalType; title: string; message: string }
const REINTENTO_MS = 4000
const MAX_INTENTOS = 30 // el primer cálculo de un periodo largo tarda ~70 s en el servidor

const TABS = [
  { id: 'detalle', label: 'Detalle por factura', icon: ListTree },
  { id: 'resumen', label: 'Por responsable y abogado', icon: LayoutDashboard },
  { id: 'conciliacion', label: 'Conciliación CFDI', icon: FileSearch },
] as const
type Tab = typeof TABS[number]['id']
const miniLabel = 'text-[10px] font-semibold uppercase tracking-wide text-slate-500'

function App() {
  // Nombre del impuesto del despacho (IVA, ITBIS…) desde su perfil; los textos lo leen con impuestoDespacho().
  usePerfil()
  const [theme, setTheme] = useTheme()
  const [organizationId, setOrganizationId] = useState<string | null>(null)
  const monedas = useMonedas(organizationId)
  const [statusModal, setStatusModal] = useState<Modal>({ isOpen: false, type: 'info', title: '', message: '' })
  useEffect(() => {
    const orgId = new URLSearchParams(window.location.search).get('organization_id')
    if (!orgId) setStatusModal({ isOpen: true, type: 'error', title: 'Error de Inicialización', message: 'No se detectó la organización relacionada. Es necesario incluir el parámetro "organization_id" en la URL.' })
    else setOrganizationId(orgId)
  }, [])

  const [tab, setTab] = useState<Tab>('detalle')

  // ── Filtros ──
  const [filtros, setFiltros] = useState<Filtros>(() => filtrosIniciales())
  const [preset, setPreset] = useState<Preset>('mes_anterior')
  const [fechas, setFechas] = useState({ desde: filtros.desde, hasta: filtros.hasta })
  const errorFechas = preset === 'personalizado' ? validateFiltros({ ...filtros, ...fechas }) : null
  const elegirPreset = (p: Preset) => {
    setPreset(p)
    const r = rango(p)
    if (r) { setFechas(r); setFiltros(f => ({ ...f, ...r })) }
  }
  const set = <K extends keyof Filtros>(k: K, v: Filtros[K]) => setFiltros(f => ({ ...f, [k]: v }))

  // Nombres conocidos de responsables y abogados (se acumulan: con un filtro puesto la respuesta trae menos).
  const [nombres, setNombres] = useState<{ responsables: string[]; abogados: string[] }>({ responsables: [], abogados: [] })

  // ── Carga con reintento mientras el servidor calcula ({ listo: false }) ──
  const [data, setData] = useState<IngresosResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [preparando, setPreparando] = useState(0)
  const [loadError, setLoadError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const load = (forzar = false) => {
    if (!organizationId || validateFiltros(filtros)) return
    controller.current?.abort(); window.clearTimeout(timer.current)
    const ctrl = new AbortController(); controller.current = ctrl
    setLoading(true); setLoadError(''); setPreparando(0)
    const attempt = async (n: number, conForzar: boolean) => {
      try {
        const result = await getIngresos(organizationId, filtros, { forzar: conForzar, signal: ctrl.signal })
        if (ctrl.signal.aborted) return
        if ('listo' in result) {
          if (n >= MAX_INTENTOS) { setLoading(false); setPreparando(0); setLoadError('El reporte sigue calculándose en el servidor. Intenta de nuevo en unos minutos.'); return }
          setPreparando(n)
          timer.current = window.setTimeout(() => void attempt(n + 1, false), REINTENTO_MS)
          return
        }
        setData(result); setLoading(false); setPreparando(0)
        setNombres(prev => ({
          responsables: [...new Set([...prev.responsables, ...result.responsables.map(r => r.responsable)])].sort((a, b) => a.localeCompare(b, 'es')),
          abogados: [...new Set([...prev.abogados, ...result.resumen_abogados.filter(a => !a.sin_desglose || a.abogado !== 'Sin responsable').map(a => a.abogado)])].sort((a, b) => a.localeCompare(b, 'es')),
        }))
      } catch (error) {
        if (ctrl.signal.aborted || (error as Error)?.name === 'AbortError') return
        setLoading(false); setPreparando(0)
        setLoadError(error instanceof Error ? error.message : 'No se pudo cargar el reporte de ingresos.')
      }
    }
    void attempt(1, forzar)
  }
  useEffect(() => { load() }, [organizationId, filtros]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { controller.current?.abort(); window.clearTimeout(timer.current) }, [])

  function handleCancel() {
    const params = new URLSearchParams(window.location.search)
    const org = organizationId || params.get('organization_id') || ''
    try {
      const target = new URL(params.get('origin') || CALENDAR_URL)
      if (!target.searchParams.get('organization_id') && org) target.searchParams.set('organization_id', org)
      target.searchParams.set('_t', Date.now().toString())
      window.location.href = target.toString()
    } catch {
      window.location.href = `${CALENDAR_URL}?organization_id=${encodeURIComponent(org)}&_t=${Date.now()}`
    }
  }

  const incons = data?.inconsistencias?.length ?? 0
  const t = data?.totales
  // Moneda del reporte: la que manda el servidor (base del despacho); antes de cargar, la del despacho.
  const base = data ? monedaReporte(data) : monedas.base
  const conCuadre = !!data?.cuadre && typeof data.cuadre.diferencia === 'number'
  const cuadra = conCuadre && Math.abs(data!.cuadre!.diferencia as number) < 0.01
  // Con filtros que podan (responsable, abogado, moneda, desglose) los pagos del periodo ya no son los mostrados.
  const filtrado = !!data && (data.conteos?.facturas_mostradas ?? data.conteos?.facturas) !== data.conteos?.facturas
  const sel = (extra = '') => cn(inputCls, 'h-8 px-2 border', extra)

  return (
    <div className="min-h-screen bg-slate-50/50 p-2 sm:p-3 lg:p-4 print:p-0 flex justify-center items-start font-sans w-full">
      <Toaster position="top-center" richColors />
      <Card className="w-full bg-gradient-to-b from-[#F5F8FD] to-white border border-slate-200 rounded-[20px] overflow-hidden p-3 sm:p-4 print:p-0 print:border-0 print:shadow-none print:rounded-none print:bg-none print:bg-white relative animate__animated animate__fadeIn animate__faster">
        <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-theme-from/5 rounded-full blur-[80px] animate-blob pointer-events-none z-0 print:hidden"></div>
        <div className="absolute top-0 left-0 right-0 h-15 bg-gradient-to-b from-theme-light to-transparent pointer-events-none z-0 print:hidden"></div>

        {/* ── ENCABEZADO ─────────────────────────────────────────────────── */}
        <div className="flex flex-wrap justify-between items-center mb-3 gap-3 relative z-10 print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-theme-from to-theme-to flex items-center justify-center shrink-0 shadow-sm border border-black/5 text-white">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900 tracking-tight">Ingresos (Reporte 03)</h1>
                <ThemeMenu theme={theme} setTheme={setTheme} />
                <MenuButton />
              </div>
              <p className="text-slate-500 text-xs">Lo cobrado en el periodo por responsable de facturación, en {base}, con su conciliación de CFDI</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" type="button" onClick={() => load(true)} disabled={loading || !organizationId}
              className="h-9 px-3 rounded-lg border-slate-200 text-slate-700 gap-2">
              <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin')} />Recalcular
            </Button>
            <Button variant="outline" type="button" onClick={handleCancel}
              className="h-9 px-4 rounded-lg border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900 font-medium">
              Regresar
            </Button>
          </div>
        </div>

        {/* ── FILTROS (una barra) ─────────────────────────────────────────── */}
        <div className="relative z-10 border border-slate-200 rounded-xl bg-white px-3 py-2 mb-3 print:hidden">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-wrap gap-1 bg-slate-50 p-0.5 rounded-lg border border-slate-200" role="radiogroup" aria-label="Periodo">
              {PRESETS.map(p => <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} className={segCls(preset === p.id)} onClick={() => elegirPreset(p.id)}>{p.label}</button>)}
            </div>
            {preset === 'personalizado' && (
              <>
                <label className="flex flex-col gap-0.5"><span className={miniLabel}>Desde</span>
                  <Input type="date" className={cn(inputCls, 'h-8 w-36')} value={fechas.desde} onChange={e => setFechas(x => ({ ...x, desde: e.target.value }))} /></label>
                <label className="flex flex-col gap-0.5"><span className={miniLabel}>Hasta</span>
                  <Input type="date" className={cn(inputCls, 'h-8 w-36')} value={fechas.hasta} onChange={e => setFechas(x => ({ ...x, hasta: e.target.value }))} /></label>
                <Button type="button" className="h-8" disabled={!!errorFechas || loading || (fechas.desde === filtros.desde && fechas.hasta === filtros.hasta)}
                  onClick={() => setFiltros(f => ({ ...f, ...fechas }))}>Aplicar</Button>
              </>
            )}
            <label className="flex flex-col gap-0.5"><span className={miniLabel}>Responsable</span>
              <select className={sel('w-48')} value={filtros.responsable} onChange={e => set('responsable', e.target.value)}>
                <option value="">Todos</option>{nombres.responsables.map(n => <option key={n}>{n}</option>)}
              </select></label>
            <label className="flex flex-col gap-0.5"><span className={miniLabel}>Abogado</span>
              <select className={sel('w-48')} value={filtros.abogado} onChange={e => set('abogado', e.target.value)}>
                <option value="">Todos</option>{nombres.abogados.map(n => <option key={n}>{n}</option>)}
              </select></label>
            <label className="flex flex-col gap-0.5"><span className={miniLabel}>Moneda factura</span>
              <select className={sel('w-24')} value={filtros.moneda} onChange={e => set('moneda', e.target.value)}>
                <option value="">Todas</option>{opcionesMoneda(monedas, filtros.moneda).map(m => <option key={m}>{m}</option>)}
              </select></label>
            <label className="flex flex-col gap-0.5"><span className={miniLabel}>Concepto</span>
              <select className={sel('w-44')} value={filtros.concepto} onChange={e => set('concepto', e.target.value as Filtros['concepto'])}>
                <option value="">Honorarios y gastos</option><option value="honorarios">Solo honorarios</option>
              </select></label>
            <label className="flex flex-col gap-0.5"><span className={miniLabel}>Desglose por abogado</span>
              <select className={sel('w-44')} value={filtros.sin_desglose} onChange={e => set('sin_desglose', e.target.value as Filtros['sin_desglose'])}>
                <option value="">Todas las facturas</option><option value="excluir">Solo con desglose</option><option value="solo">Solo sin desglose</option>
              </select></label>
          </div>
          {errorFechas && <p role="alert" className="mt-1 text-xs text-red-700">{errorFechas}</p>}
          {filtros.abogado && <p className="mt-1 text-[11px] text-slate-500">Con abogado elegido, cada factura muestra solo sus honorarios (gastos en 0).</p>}
        </div>

        {/* ── CONTENIDO ───────────────────────────────────────────────────── */}
        <div className="relative z-10 space-y-2">
          {loadError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex flex-wrap items-center justify-between gap-2">
              {loadError}
              <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => load()}><RefreshCw className="w-3.5 h-3.5" />Reintentar</Button>
            </div>
          )}
          {loading && (
            <p className="text-sm text-slate-600 flex items-center gap-2" role="status">
              <Loader2 className="w-4 h-4 animate-spin text-theme-text" />
              {preparando ? `El servidor está calculando el periodo con los pagos de Books (intento ${preparando}). Puede tardar un par de minutos; se vuelve a consultar solo…` : 'Cargando ingresos…'}
            </p>
          )}
          {data && t && (
            <div className={cn('space-y-2 transition-opacity', loading && 'opacity-50 pointer-events-none')} aria-busy={loading}>
              <EncabezadoImpresion titulo={`Ingresos (Reporte 03) · ${TABS.find(x => x.id === tab)?.label}`} lineas={[
                [filtros.responsable && `Responsable: ${filtros.responsable}`, filtros.abogado && `Abogado: ${filtros.abogado}`, filtros.moneda && `Moneda factura: ${filtros.moneda}`,
                  filtros.concepto === 'honorarios' && 'Solo honorarios', filtros.sin_desglose === 'excluir' ? 'Solo con desglose por abogado' : filtros.sin_desglose === 'solo' ? 'Solo sin desglose por abogado' : ''].filter(Boolean).join(' · '),
              ]} />
              {/* Totales del periodo en una franja */}
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border border-slate-200 rounded-lg bg-white px-3 py-1.5 text-[11px] text-slate-500">
                <span>Cobrado <b className="text-sm text-slate-900 tabular-nums">{dinero(t.total_mxn)}</b> <span className="text-[10px]">{base}</span></span>
                <span>Honorarios <b className="text-slate-700 tabular-nums">{dinero(t.honorarios_mxn)}</b></span>
                <span>{impuestoDespacho()} hon. <b className="text-slate-700 tabular-nums">{dinero(t.iva_honorarios_mxn)}</b></span>
                {!data.solo_honorarios && <span>Gastos <b className="text-slate-700 tabular-nums">{dinero(t.gastos_mxn)}</b></span>}
                {!data.solo_honorarios && <span>{impuestoDespacho()} gastos <b className="text-slate-700 tabular-nums">{dinero(t.iva_gastos_mxn)}</b></span>}
                <span>{formatFecha(data.periodo.desde)} – {formatFecha(data.periodo.hasta)}{data.solo_honorarios ? ' · solo honorarios' : ''}</span>
                <span>{filtrado
                  ? `${data.conteos?.facturas_mostradas ?? 0} de ${data.conteos?.facturas ?? 0} facturas del periodo`
                  : `${data.conteos?.pagos ?? 0} pagos · ${data.conteos?.facturas ?? 0} facturas`}</span>
                {data.cuadre && (conCuadre
                  ? <span className={cn('inline-flex items-center gap-1 font-semibold', cuadra ? 'text-emerald-700' : 'text-red-700')}
                      title={`Cobrado en pagos ${dinero(data.cuadre.cobrado_pagos_mxn)} ${base} · repartido ${dinero(data.cuadre.repartido_mxn)} ${base}`}>
                      {cuadra ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                      {cuadra ? 'Cuadra con los pagos' : `Diferencia contra pagos ${dinero(data.cuadre.diferencia as number)} ${base}`}
                    </span>
                  : <span title={data.cuadre.nota || 'Con filtros el cuadre contra pagos no aplica.'}>Mostrado {dinero(data.cuadre.repartido_mxn)} de {dinero(data.cuadre.cobrado_pagos_mxn)} {base} cobrados</span>)}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
              <div className="flex gap-1 bg-slate-50 p-0.5 rounded-lg border border-slate-200 w-max max-w-full overflow-x-auto" role="tablist" aria-label="Secciones">
                {TABS.map(x => (
                  <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)} className={cn(segCls(tab === x.id), 'flex items-center gap-1.5')}>
                    <x.icon className="w-3.5 h-3.5" />{x.label}
                    {x.id === 'conciliacion' && !!incons && <span className="ml-0.5 text-[10px] rounded-full bg-amber-100 text-amber-800 px-1.5">{incons}</span>}
                  </button>
                ))}
              </div>
              <BotonPdf titulo={`Ingresos ${TABS.find(x => x.id === tab)?.label} ${data.periodo.desde} ${data.periodo.hasta}`} />
              </div>

              {tab === 'detalle' && <Detalle key={data.generado_en + data.periodo.desde + data.periodo.hasta} data={data} />}
              {tab === 'resumen' && <Resumen data={data} />}
              {tab === 'conciliacion' && <Conciliacion key={data.generado_en} data={data} />}
              <p className="text-[11px] text-slate-500">
                Base de efectivo: pagos del periodo repartidos en honorarios, {impuestoDespacho()} y gastos, en {base} al tipo de cambio de cada pago. "—" = cero.
                {' '}Calculado {edadCache(data.cache?.edad_s)}{data.actualizando || data.cache?.actualizando ? ' (actualizándose en segundo plano)' : ''}.
                {' '}Solo consulta: desde aquí no se escribe en Aptus ni en Books.
              </p>
            </div>
          )}
        </div>
      </Card>

      <StatusModal
        isOpen={statusModal.isOpen}
        onClose={statusModal.type === 'error' && !organizationId ? undefined : () => setStatusModal(prev => ({ ...prev, isOpen: false }))}
        type={statusModal.type} title={statusModal.title} message={statusModal.message}
      />
    </div>
  )
}

export default App
