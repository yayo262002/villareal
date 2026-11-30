import "server-only";
import { ejecutar, fila, filas, transaccion } from "./db";
import { redondear } from "./dinero";
import { mismoTelefono } from "./whatsapp";

export type TipoCliente = "detal" | "mayor";

export type Cliente = {
  id: number;
  nombre: string;
  telefono: string;
  cedula_rif: string;
  direccion: string;
  tipo: TipoCliente;
  nota: string;
  /** Cuántos días tiene para pagar cada nota. */
  dias_credito: number;
  /** El nombre legal del negocio, para la nota. Puede faltar. */
  razon_social: string;
  /** Dónde lo puso el mapa, si hizo falta buscarlo; null si no. */
  lat: number | null;
  lon: number | null;
  /** Cómo llama el mapa a ese sitio. */
  sitio: string;
  /** El enlace personal con el que ve su cuenta sin clave (`enlace-cuenta.ts`); null hasta que se crea. */
  enlace: string | null;
  /** 1 si es de la casa (la familia del dueño): lo que debe no se cobra. */
  de_la_casa: number;
  creado_en: string;
  /** La vendedora que lo lleva (Marisol): sus ventas nuevas salen a su nombre. Vacío: ninguna. */
  vendedora: string;
};

/**
 * Cómo se llama al cliente en las listas: la razón social si la hay, y si
 * no, el nombre. En SQL, para las consultas que juntan ventas y pagos con
 * su cliente (`c` es la tabla clientes).
 */
import { ROTULO_DEL_CLIENTE, rotuloDe } from "./rotulo";
export { ROTULO_DEL_CLIENTE, rotuloDe };

/** Cliente con lo que ha comprado, lo que ha pagado y lo que debe, todo en USD. */
export type ClienteConSaldo = Cliente & {
  /** La razón social si la hay; si no, el nombre. Lo que va en grande. */
  rotulo: string;
  total_comprado_usd: number;
  total_pagado_usd: number;
  saldo_usd: number;
  ultima_compra: string | null;
  /** Cuántos pedidos suyos faltan por entregar. */
  por_entregar: number;
};

export type DatosCliente = Omit<Cliente, "id" | "creado_en" | "lat" | "lon" | "sitio" | "enlace" | "de_la_casa" | "vendedora">;

/**
 * La vendedora que lleva al cliente. Sus ventas de ahora en adelante salen a su nombre; las de antes, si se pide, también
 * (`tambienLasDeAntes`), para cuando el cliente ya era suyo y se marca tarde.
 */
export async function ponerVendedora(id: number, vendedora: string, tambienLasDeAntes = false): Promise<number> {
  await ejecutar("update clientes set vendedora = ? where id = ?", [vendedora, id]);
  if (!tambienLasDeAntes) return 0;
  return (await ejecutar("update ventas set vendedora = ? where cliente_id = ?", [vendedora, id])).cambios;
}

/** Si a ese cliente se le cobra: a los de la casa (la familia del dueño), no. */
export function seLeCobra(c: { de_la_casa?: number | null }): boolean {
  return !Number(c.de_la_casa ?? 0);
}

/** Marca o desmarca a un cliente como de la casa. */
export async function ponerDeLaCasa(id: number, deLaCasa: boolean): Promise<void> {
  await ejecutar("update clientes set de_la_casa = ? where id = ?", [deLaCasa ? 1 : 0, id]);
}

export type SitioDelMapa = { lat: number; lon: number; sitio: string } | null;

const CONSULTA_CON_SALDO = `
  select
    c.*,
    coalesce((select sum(total_usd) from ventas v where v.cliente_id = c.id), 0) as total_comprado_usd,
    coalesce((select sum(monto_usd) from pagos p where p.cliente_id = c.id), 0) as total_pagado_usd,
    (select max(fecha) from ventas v where v.cliente_id = c.id) as ultima_compra,
    (select count(*) from ventas v where v.cliente_id = c.id and v.por_entregar = 1) as por_entregar
  from clientes c
`;

function conSaldo(f: ClienteConSaldo): ClienteConSaldo {
  const comprado = Number(f.total_comprado_usd);
  const pagado = Number(f.total_pagado_usd);
  return {
    ...f,
    total_comprado_usd: comprado,
    total_pagado_usd: pagado,
    saldo_usd: redondear(comprado - pagado),
    por_entregar: Number(f.por_entregar),
    rotulo: rotuloDe(f),
  };
}

export async function listarClientes(): Promise<ClienteConSaldo[]> {
  const f = await filas<ClienteConSaldo>(`${CONSULTA_CON_SALDO} order by (${ROTULO_DEL_CLIENTE}) collate nocase`);
  return f.map(conSaldo);
}

export async function buscarCliente(id: number): Promise<ClienteConSaldo | null> {
  const f = await fila<ClienteConSaldo>(`${CONSULTA_CON_SALDO} where c.id = ?`, [id]);
  return f ? conSaldo(f) : null;
}

/** El cliente dueño de ese enlace personal, con su saldo. Null si nadie lo tiene. */
export async function buscarClientePorEnlace(enlace: string): Promise<ClienteConSaldo | null> {
  const f = await fila<ClienteConSaldo>(`${CONSULTA_CON_SALDO} where c.enlace = ?`, [enlace]);
  return f ? conSaldo(f) : null;
}

/** Pone (o cambia) el enlace personal de un cliente. */
export async function ponerEnlace(id: number, enlace: string): Promise<void> {
  await ejecutar("update clientes set enlace = ? where id = ?", [enlace, id]);
}

/**
 * El cliente que ya tiene ese teléfono, se escriba como se escriba. Evita
 * registrar dos veces al mismo al dar de alta deprisa.
 */
export async function buscarClientePorTelefono(telefono: string, salvoId?: number): Promise<Cliente | null> {
  if (!telefono.trim()) return null;
  const conTelefono = await filas<Cliente>("select * from clientes where telefono <> ''");
  return conTelefono.find((c) => c.id !== salvoId && mismoTelefono(c.telefono, telefono)) ?? null;
}

export async function crearCliente(datos: DatosCliente, sitio: SitioDelMapa = null): Promise<number> {
  const r = await ejecutar(
    `insert into clientes (nombre, telefono, cedula_rif, direccion, tipo, nota, dias_credito, razon_social, lat, lon, sitio)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.nombre, datos.telefono, datos.cedula_rif, datos.direccion, datos.tipo, datos.nota, datos.dias_credito, datos.razon_social,
      sitio?.lat ?? null, sitio?.lon ?? null, sitio?.sitio ?? "",
    ],
  );
  return r.ultimoId;
}

/** Guarda los datos y, con ellos, lo que el mapa dijo de la dirección (o nada, si no hizo falta o no la encontró). */
export async function actualizarCliente(id: number, datos: DatosCliente, sitio: SitioDelMapa = null): Promise<void> {
  await ejecutar(
    `update clientes
     set nombre = ?, telefono = ?, cedula_rif = ?, direccion = ?, tipo = ?, nota = ?, dias_credito = ?, razon_social = ?,
         lat = ?, lon = ?, sitio = ?
     where id = ?`,
    [
      datos.nombre, datos.telefono, datos.cedula_rif, datos.direccion, datos.tipo, datos.nota, datos.dias_credito, datos.razon_social,
      sitio?.lat ?? null, sitio?.lon ?? null, sitio?.sitio ?? "", id,
    ],
  );
}

/** Solo lo que dijo el mapa, cuando se vuelve a buscar sin cambiar los datos. */
export async function guardarSitio(id: number, sitio: SitioDelMapa): Promise<void> {
  await ejecutar("update clientes set lat = ?, lon = ?, sitio = ? where id = ?", [sitio?.lat ?? null, sitio?.lon ?? null, sitio?.sitio ?? "", id]);
}

/** Cuánto hay del cliente: para decirlo antes de borrarlo. */
export async function loQueTieneElCliente(id: number): Promise<{ ventas: number; pagos: number; adjuntos: number }> {
  const f = await fila<{ ventas: number; pagos: number; adjuntos: number }>(
    `select
       (select count(*) from ventas where cliente_id = ?) as ventas,
       (select count(*) from pagos where cliente_id = ?) as pagos,
       (select count(*) from adjuntos where cliente_id = ?) as adjuntos`,
    [id, id, id],
  );
  return { ventas: Number(f?.ventas ?? 0), pagos: Number(f?.pagos ?? 0), adjuntos: Number(f?.adjuntos ?? 0) };
}

/**
 * Borra un cliente con todo lo suyo: ventas con sus líneas, abonos, fotos y recordatorios.
 * Todo o nada. Devuelve false si no existía. Quien llama ya pidió la clave.
 */
export async function eliminarCliente(id: number): Promise<boolean> {
  return transaccion(async (tx) => {
    await tx.execute({ sql: "delete from venta_lineas where venta_id in (select id from ventas where cliente_id = ?)", args: [id] });
    await tx.execute({ sql: "update pedidos_web set venta_id = null where venta_id in (select id from ventas where cliente_id = ?)", args: [id] });
    // Lo que entró al banco de este cliente vuelve a la bandeja de Pago móvil: el dinero entró, aunque el cliente ya no esté.
    await tx.execute({
      sql: "update movimientos_banco set estado = 'por_conciliar', como = '', cliente_id = null, pago_id = null, resuelto_en = null where cliente_id = ? and estado = 'aplicado'",
      args: [id],
    });
    for (const tabla of ["adjuntos", "ventas", "pagos", "recordatorios", "contactos", "precios_especiales", "pagadores", "avisos_de_pago", "nombres_en_notas"]) {
      await tx.execute({ sql: `delete from ${tabla} where cliente_id = ?`, args: [id] });
    }
    const r = await tx.execute({ sql: "delete from clientes where id = ?", args: [id] });
    return r.rowsAffected > 0;
  });
}

/** Cuántos clientes deben algo y cuánto suman. Para el resumen del panel. */
/** `todos`: los clientes ya leídos, si se tienen (el Resumen los lee una sola vez). Los de la casa no cuentan. */
export async function resumenDeudas(todos?: ClienteConSaldo[]): Promise<{ clientes_con_deuda: number; total_por_cobrar_usd: number }> {
  const clientes = (todos ?? (await listarClientes())).filter((c) => c.saldo_usd > 0 && seLeCobra(c));
  return {
    clientes_con_deuda: clientes.length,
    total_por_cobrar_usd: redondear(clientes.reduce((s, c) => s + c.saldo_usd, 0)),
  };
}
