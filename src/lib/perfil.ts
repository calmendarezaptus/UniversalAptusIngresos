import { useEffect, useState } from 'react'

// Perfil del despacho (GET <Configuración>/<org>/perfil, docs/PERFIL_DESPACHO.md): por ahora, el nombre del impuesto
// que se muestra (IVA en México, ITBIS en República Dominicana). Sin respuesta, todo sigue como hoy: IVA.
// Mismo archivo en todas las pantallas que nombran el impuesto.
const SETTINGS_API = (import.meta.env.VITE_SETTINGS_API_URL
  || 'https://settingsforaptusfinancials-730085095.development.catalystserverless.com/server/aptus_settings_services').replace(/\/$/, '')
const DURACION_MS = 10 * 60 * 1000

export interface PerfilDespacho { pais: string | null; impuesto: string; delDespacho: boolean }
export const PERFIL_POR_OMISION: PerfilDespacho = { pais: null, impuesto: 'IVA', delDespacho: false }

// Respuesta de la función → perfil; lo que no sea válido se queda como hoy.
export function interpretarPerfil(data: unknown): PerfilDespacho {
  const d = data && typeof data === 'object' ? data as Record<string, unknown> : {}
  const imp = typeof d.impuesto === 'string' ? d.impuesto.trim() : ''
  const pais = typeof d.pais === 'string' && /^[A-Za-z]{2}$/.test(d.pais.trim()) ? d.pais.trim().toUpperCase() : null
  const valido = /^[\p{L}][\p{L} .-]{0,19}$/u.test(imp)
  return { pais, impuesto: valido ? imp : 'IVA', delDespacho: valido }
}

// "Con IVA" → "Con ITBIS": para textos fijos que nombran el impuesto.
export const conImpuesto = (texto: string, impuesto: string) => texto.replace(/\bIVA\b/g, impuesto)

let actual: PerfilDespacho = PERFIL_POR_OMISION
// Nombre del impuesto del despacho para código fuera de componentes (encabezados de CSV…); IVA hasta que cargue.
export const impuestoDespacho = () => actual.impuesto

const orgDeLaDireccion = () => {
  try { return new URLSearchParams(window.location.search).get('organization_id') } catch { return null }
}
const llave = (org: string) => `aptus-perfil:${org}`
const enCurso = new Map<string, Promise<PerfilDespacho>>()

export function perfilGuardado(org: string): PerfilDespacho | null {
  try {
    const g = JSON.parse(sessionStorage.getItem(llave(org)) || 'null')
    return g && typeof g.hasta === 'number' && g.hasta > Date.now() ? interpretarPerfil(g.perfil) : null
  } catch { return null }
}

export async function cargarPerfil(org: string, f: typeof fetch = fetch): Promise<PerfilDespacho> {
  const guardado = perfilGuardado(org)
  if (guardado) return (actual = guardado)
  if (!enCurso.has(org)) enCurso.set(org, (async () => {
    try {
      const r = await f(`${SETTINGS_API}/${encodeURIComponent(org)}/perfil`)
      if (!r.ok) return PERFIL_POR_OMISION
      const data = await r.json()
      const p = interpretarPerfil(data)
      if (p.delDespacho) try { sessionStorage.setItem(llave(org), JSON.stringify({ perfil: data, hasta: Date.now() + DURACION_MS })) } catch { /* sin almacenamiento */ }
      return p
    } catch { return PERFIL_POR_OMISION } finally { enCurso.delete(org) }
  })())
  const p = await enCurso.get(org)!
  return (actual = p)
}

// Perfil del despacho de la dirección (?organization_id=) o del indicado.
export function usePerfil(org?: string | null): PerfilDespacho {
  const o = org ?? orgDeLaDireccion()
  const [perfil, setPerfil] = useState<PerfilDespacho>(() => (o && perfilGuardado(o)) || PERFIL_POR_OMISION)
  useEffect(() => {
    if (!o) return
    let vivo = true
    void cargarPerfil(o).then(p => { if (vivo) setPerfil(p) })
    return () => { vivo = false }
  }, [o])
  return perfil
}
