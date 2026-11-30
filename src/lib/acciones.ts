"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cerrarSesion, cerrarTodasLasSesiones, claveEsCorrecta, exigirSesion, iniciarSesion } from "./sesion";
import { MINUTOS_QUE_VALE_EL_ENLACE, crearEnlaceDeRecuperacion, enlaceDeRecuperacionVale, gastarEnlaceDeRecuperacion, guardarClaveNueva, revisarClaveNueva } from "./clave";
import { correoConfigurado, correoDelDueno, correoDisimulado, enviarCorreo } from "./correo";
import {
  actualizarCliente,
  buscarCliente,
  listarClientes,
  buscarClientePorTelefono,
  crearCliente,
  eliminarCliente,
  guardarSitio,
  type ClienteConSaldo,
  type SitioDelMapa,
  type TipoCliente,
  ponerEnlace,
  ponerDeLaCasa,
  ponerVendedora,
} from "./clientes";
import { buscarEnElMapa, necesitaElMapa } from "./mapa";
import {
  actualizarProveedor,
  buscarCompra,
  buscarPagoProveedor,
  buscarProveedor,
  crearCompra,
  crearProveedor,
  eliminarCompra,
  eliminarPagoProveedor,
  eliminarProveedor,
  ponerEnlaceDeProveedor,
  registrarPagoProveedor,
  type LineaDeCompraNueva,
  pagoProveedorRepetidoReciente,
} from "./proveedores";
import { leerDiasDeCredito, sumarDias } from "./credito";
import { rotuloDe } from "./rotulo";
import { explicarMotivo, leerDireccion } from "./direcciones";
import { telefonoLegible } from "./whatsapp";
import {
  actualizarProducto,
  buscarProducto,
  cambiarActivo,
  categoriasDeProducto,
  crearProducto,
  eliminarProducto,
  guardarFotoDeProducto,
  ponerCategorias,
  ponerEstado,
  quitarFotoDeProducto,
  seccionesDeProducto,
  type DatosProducto,
  type PreciosProducto,
  type Producto,
  type Unidad,
} from "./productos";
import {
  actualizarFamilia,
  buscarFamilia,
  buscarFamiliaPorNombre,
  cambiarActivaFamilia,
  crearFamilia,
  eliminarFamilia,
  guardarFotoDeFamilia,
  quitarFotoDeFamilia,
  siguienteOrden,
  type DatosFamilia,
} from "./familias";
import { actualizarOferta, buscarOferta, crearOferta, eliminarOferta, esEstadoDeOferta, listarOfertas } from "./ofertas";
import { prepararCatalogoInicial } from "./preparar-catalogo";
import { esIcono } from "./iconos";
import {
  describirFuenteDeTasa,
  guardarTasa,
  ponerAlicuotaIva,
  ponerAvisoTasa,
  ponerEnlaceDeLaLista,
  ponerEnlaceDeMisPrecios,
  ponerEnlaceDeExistencias,
  ponerNumeracionDeFacturasDesde,
  ponerReglasDelDetal,
  ponerTasaAutomatica,
  quitarPreciosDeEjemplo,
  reglasDelDetal,
  tasaEnFecha,
} from "./ajustes";
import {
  actualizarArticuloDetal,
  buscarArticuloDetal,
  buscarArticuloDetalPorNombre,
  cambiarActivoDetal,
  cargarCompraDetal,
  crearArticuloDetal,
  lineasDeCostos,
  lineasDeFactura,
  quitarArticuloDetal,
  type DatosArticuloDetal,
  type ResultadoDeCarga,
} from "./detal";
import { esCategoriaDetal, esUnidadDetal, leerDivisor, leerLineasDeCostos, leerLineasDeFactura, leerMonto } from "./detal-calculo";
import { actualizarTasaOficial } from "./tasa-oficial";
import {
  VENTANA_MINUTOS,
  anotarEntradaFallida,
  direccionDeLaPeticion,
  entradaBloqueada,
  olvidarEntradasFallidas,
} from "./intentos";
import { buscarVenta, buscarVentaPorClavePos, crearVenta, eliminarVenta, lineasDeVenta, marcarEntrega, ultimoPrecioAlCliente, ventaRepetidaReciente, type LineaVenta, type Venta } from "./ventas";
import { KILOS_MAXIMOS, PRECIO_MAXIMO, lineaRellena, revisarFecha, revisarVenta, type LineaEscrita } from "./venta-sensata";
import { existenciaSinMarca, existenciasPorClave, registrarAjuste, registrarRecuento } from "./inventario";
import { leerRecuento } from "./existencias-por-familia";
import { ajustePorRecuento } from "./stock";
import { listarProductos } from "./productos";
import {
  actualizarVariante,
  buscarVariante,
  cambiarActivaVariante,
  crearVariante,
  eliminarVariante,
  guardarFotoDeVariante,
  listarVariantes,
  pasarAArticulo,
  quitarFotoDeVariante,
  type DatosVariante,
} from "./variantes";
import { buscarMarca, eliminarMarca, marcaPorNombre, renombrarMarca, unirMarcas } from "./marcas";
import { NOMBRE_ESTADO_PRODUCTO, claveDe, esEstadoDeProducto, estadoDeProducto, nombreDeVenta, vendiblesDe, type EstadoProducto } from "./catalogo";
import { nuevoEnlace } from "./enlace-cuenta";
import { numeroDeNota } from "./entregas";
import { buscarPago, eliminarPago, lasNotasDel, pagoRepetidoReciente, pagosDeVenta, registrarAbono, type Acomodo } from "./pagos";
import {
  abonarMovimientoA,
  cambiarEstadoDelMovimiento,
  crearClaveDelBanco,
  deshacerMovimiento,
  marcarDeLaCasa,
  olvidarDeLaCasa,
  quitarAvisoDePago,
  recibirDelBanco,
  unirPagoConElBanco,
  unirVentaConElBanco,
} from "./banco";
import { separarAvisos } from "./banco-calculo";
import { atenderPedidoConVenta, cambiarEstadoDelPedido, esEstadoDePedido } from "./pedidos-web";
import { anotarContacto, esTipoDeContacto, TIPOS_DE_CONTACTO } from "./contactos";
import { duenoDelCodigo, limpiarCodigo, limpiarSku, ponerCodigoAProducto, ponerCodigoAVariante } from "./codigos";
import { guardarPrecioEspecial, listarPreciosEspecialesDe, quitarPrecioEspecial } from "./precios-especiales";
import { catalogoDelPos, esMostrador, guardarVentaDelPos, type VentaDelPos } from "./pos";
import { FALTA_EL_COMPRADOR, FaltaElRif, anularConNotaDeCredito, buscarFactura, contarFacturas, controlYaUsado, documentosSinControl, emitirFacturaDeVenta, facturaVigenteDeVenta, ponerNumeroDeControl } from "./facturas";
import { limpiarNombreDeComprador } from "./compradores";
import { igualarCostosDelMayor, unirAlMayor } from "./costos-unidos";
import { borrarFacturaDeCompra, guardarFacturaDeCompra } from "./facturas-compra";
import { revisarFacturaDeCompra, totalesDeLineas } from "./libro-compras-calculo";
import { leerDocumento, problemaDelDocumento } from "./documento";
import { NOMBRE_DOCUMENTO, controlesSeguidos, esTipoIva, limpiarControl, numeroDeFactura } from "./factura-calculo";
import { revisarVentaPos, totalesDe } from "./pos-calculo";
import { permitirStockNegativo, ponerPermitirStockNegativo } from "./ajustes";
import { ponerAjustesDelDelivery } from "./ajustes";
import { TARIFAS_MAXIMAS, ajustesDelFormulario } from "./delivery";
import { ponerPartesDelReparto, ponerVendedoras } from "./ajustes";
import { PARTES_MAXIMAS, VENDEDORAS_MAXIMAS, partesDelFormulario, puntosDe, puntosEnTexto, vendedorasDelFormulario } from "./reparto-calculo";
import { anotarDescuentoDelMes, quitarDescuentoDelMes } from "./reparto";
import { agregarACompra, alternarEnCompra, destacharCompra, quitarDeCompra } from "./lista-compra";
import { esTipoDeCompra } from "./lista-compra-calculo";
import { empujarAviso, quitarTelefonoPorId } from "./push";
import { avisoDePrueba } from "./avisos";
import { negocio } from "@/config/negocio";
import { TAMANO_MAXIMO_ADJUNTO, buscarAdjunto, eliminarAdjunto, esTipoAdjunto, guardarAdjunto } from "./adjuntos";
import { anotarLecturaDeFoto, aparcarFoto, buscarFotoEnEspera, olvidarFotoEnEspera, pasarFotoAAdjuntos, pasarFotoAAdjuntosDeProveedor } from "./fotos-en-espera";
import { lectorDisponible, leerCaptura, leerNota, type ProductoDelCatalogo } from "./lector-de-notas";
import { compararNota, interpretarLectura, type NotaLeida, type VentaAnotada } from "./nota-leida";
import { aprenderNombreDeNota, nombresAprendidosDe } from "./nombres-en-notas";
import type { LecturaParaLaCaja } from "./nota-a-venta";
import { compararCaptura, describirCaptura, interpretarCaptura, propuestaDesdeCaptura, type CapturaLeida } from "./captura-leida";
import { guardarCopiaNube } from "./copias-nube";
import {
  buscarResena,
  crearResena,
  eliminarResena,
  esconderResena,
  guardarFotoDeResena,
  ponerResenasDeEjemplo,
  publicarResena,
  quitarFotoDeResena,
  quitarResenasDeEjemplo,
} from "./resenas";
import { leerResena } from "./resenas-texto";
import {
  METODOS_PAGO,
  bs,
  cantidad,
  diaDeLaSemana,
  esMetodoPago,
  esUnidad,
  fechaCorta,
  hoy,
  monedaDelMetodo,
  necesitaComprobante,
  redondear,
  usd,
  type MetodoPago,
  type Moneda,
  METODOS_EN_BOLIVARES,
} from "./dinero";

/**
 * Todas las acciones del panel. Cada una comprueba la sesión primero: una
 * acción del servidor se puede llamar con un POST directo, sin pasar por la
 * pantalla, así que el proxy no basta.
 *
 * Los formularios son HTML normal sin JavaScript en el cliente. Los errores
 * vuelven en la URL (`?error=`) y los aciertos también (`?ok=`): funciona
 * aunque el teléfono tenga mala señal y el script no llegue a cargar.
 */

function texto(datos: FormData, campo: string): string {
  const valor = datos.get(campo);
  return typeof valor === "string" ? valor.trim() : "";
}

function numero(datos: FormData, campo: string): number | null {
  const valor = texto(datos, campo).replace(",", ".");
  if (valor === "") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

/** La ruta con el aviso añadido, tenga ya parámetros o no. */
function conAviso(ruta: string, clave: "ok" | "error", mensaje: string): string {
  // El aviso va antes del «#»: lo que va detrás no llega al servidor.
  const [camino, ancla] = ruta.split("#", 2);
  return `${camino}${camino.includes("?") ? "&" : "?"}${clave}=${encodeURIComponent(mensaje)}${ancla ? `#${ancla}` : ""}`;
}

function volverConError(ruta: string, mensaje: string): never {
  redirect(conAviso(ruta, "error", mensaje));
}

function volverConExito(ruta: string, mensaje: string): never {
  // Todo lo público sale de la base: la portada y la página de cada producto.
  revalidatePath("/", "layout");
  redirect(conAviso(ruta, "ok", mensaje));
}

/**
 * A dónde volver después de una acción, cuando lo dice el formulario. Solo
 * se aceptan páginas del panel: un formulario manipulado no puede mandar
 * a otra web.
 */
function volverA(datos: FormData, porDefecto: string): string {
  const ruta = texto(datos, "volver_a");
  return /^\/admin(\/|\?|$)/.test(ruta) && !ruta.includes("//") && !ruta.includes("\\") ? ruta : porDefecto;
}

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : "No se pudo guardar.";
}

/**
 * Para lo que no tiene vuelta atrás, como borrar un cliente con todo lo
 * suyo: además de la sesión se pide la clave del panel otra vez. Los
 * fallos cuentan como los de la entrada, para que nadie la adivine desde
 * aquí probando.
 */
async function exigirClave(datos: FormData, volverA: string): Promise<void> {
  const direccion = await direccionDeLaPeticion();
  if (await entradaBloqueada(direccion)) {
    volverConError(volverA, `Demasiados intentos fallidos. Espera ${VENTANA_MINUTOS} minutos y vuelve a probar.`);
  }
  if (!(await claveEsCorrecta(texto(datos, "clave")))) {
    await anotarEntradaFallida(direccion);
    volverConError(volverA, "La clave no es correcta. No se borró nada.");
  }
}

/** Un archivo de un formulario, o null si no se eligió ninguno. */
function archivoDe(datos: FormData, campo: string): File | null {
  const valor = datos.get(campo);
  return valor instanceof File && valor.size > 0 ? valor : null;
}

/** La foto de la nota firmada que exige una entrega: una foto, de menos de 4 MB. Devuelve el motivo si no vale. */
function revisarFotoDeLaNota(foto: File): string | null {
  if (!esTipoAdjunto(foto.type) || foto.type === "application/pdf") return "La foto de la nota tiene que ser una foto (JPG, PNG o WebP).";
  if (foto.size > TAMANO_MAXIMO_ADJUNTO) return "La foto de la nota pesa más de 4 MB. Hazla con menos resolución.";
  return null;
}

const SIN_FOTO = "Si ya la entregaste, adjunta la foto de la nota firmada por el cliente.";

type FotoDeLaNota = { id: number; tipo: string; datos: Uint8Array; lectura: string | null };

/**
 * La foto de la nota firmada, recién hecha o aparcada de un intento
 * anterior. La recién hecha se aparca en el momento: si el formulario
 * vuelve con un aviso, la trae por su número y no hay que repetirla.
 * `mala` es el motivo si la foto nueva no vale.
 */
async function recogerFotoDeLaNota(datos: FormData): Promise<{ foto: FotoDeLaNota | null; mala: string | null }> {
  const nueva = archivoDe(datos, "foto");
  if (nueva) {
    const mala = revisarFotoDeLaNota(nueva);
    if (mala) return { foto: null, mala };
    const contenido = new Uint8Array(await nueva.arrayBuffer());
    const id = await aparcarFoto(nueva.type, contenido);
    return { foto: { id, tipo: nueva.type, datos: contenido, lectura: null }, mala: null };
  }
  const aparcada = await buscarFotoEnEspera(numero(datos, "foto_espera") ?? 0);
  if (!aparcada) return { foto: null, mala: null };
  return { foto: { id: aparcada.id, tipo: aparcada.tipo, datos: new Uint8Array(aparcada.datos), lectura: aparcada.lectura }, mala: null };
}

type Lectura = { nota: NotaLeida | null; intentada: boolean };

/**
 * Lee la nota con el lector, una sola vez por foto: lo leído se guarda con
 * ella. `intentada` dice si hay lector; `nota` es null si no se pudo leer.
 */
async function leerLaNota(foto: FotoDeLaNota, catalogo: ProductoDelCatalogo[]): Promise<Lectura> {
  if (!lectorDisponible()) return { nota: null, intentada: false };
  if (foto.lectura !== null) return { nota: interpretarLectura(foto.lectura), intentada: true };
  const nota = await leerNota(foto, catalogo);
  if (nota) await anotarLecturaDeFoto(foto.id, JSON.stringify(nota));
  return { nota, intentada: true };
}

type LecturaDeCaptura = { captura: CapturaLeida | null; intentada: boolean };

/** Lee la captura de un pago con el lector, una sola vez por foto: lo leído se guarda con ella. */
async function leerLaCaptura(foto: FotoDeLaNota): Promise<LecturaDeCaptura> {
  if (!lectorDisponible()) return { captura: null, intentada: false };
  if (foto.lectura !== null) return { captura: interpretarCaptura(foto.lectura), intentada: true };
  const captura = await leerCaptura(foto);
  if (captura) await anotarLecturaDeFoto(foto.id, JSON.stringify(captura));
  return { captura, intentada: true };
}

/** Lo que se le dice al dueño de la lectura, después de guardar. */
function comentarioDeLaLectura(lectura: Lectura, reparos: string[]): string {
  if (!lectura.intentada) return "";
  if (!lectura.nota) return " (La nota no se pudo leer esta vez.)";
  return reparos.length === 0 ? " La nota se leyó y cuadra con lo anotado." : " La nota se leyó y se guardó con los avisos que revisaste.";
}

/** El aviso con lo que no cuadra, y qué hacer. */
function avisoDeLaNota(reparos: string[], despues: string): string {
  return `${reparos.join(" ")} Revisa la foto y lo anotado; si está bien así, marca «Ya revisé la foto de la nota» y ${despues}.`;
}

/** La foto aparcada pasa a ser la de esa venta. */
async function guardarFotoDeLaNota(foto: FotoDeLaNota, clienteId: number, ventaId: number): Promise<void> {
  await pasarFotoAAdjuntos(foto.id, clienteId, ventaId, `Nota N.º ${numeroDeNota(ventaId)} firmada`);
}

/**
 * El cliente de la venta, para cotejar con él lo que dice la nota en «Señor(es)» y en «RIF», con lo aprendido de sus
 * otras notas. `confirmado`: el dueño ya dijo en la caja que la nota es suya.
 */
async function clienteParaCotejar(cliente: ClienteConSaldo, confirmado = false): Promise<NonNullable<VentaAnotada["cliente"]>> {
  return {
    datos: { id: cliente.id, rotulo: cliente.rotulo, nombre: cliente.nombre, razon_social: cliente.razon_social, cedula_rif: cliente.cedula_rif },
    aprendidos: await nombresAprendidosDe(cliente.id),
    confirmado,
  };
}

/** Lo que decía la nota de una venta ya guardada es de su cliente: la próxima nota con ese nombre ya sabe de quién es. */
async function aprenderDeLaNota(lectura: Lectura, cliente: ClienteConSaldo): Promise<void> {
  if (esMostrador(cliente) || !lectura.nota?.cliente?.nombre) return;
  await aprenderNombreDeNota(lectura.nota.cliente.nombre, cliente.id);
}

type Volver = (mensaje: string, como?: "error" | "ok", casilla?: "confirmar_captura" | "confirmar_monto" | "confirmar_repetido") => never;

type PagoRevisado = {
  /** El cliente o el proveedor. */
  id: number;
  fecha: string;
  metodo: MetodoPago;
  moneda: Moneda;
  monto: number;
  /** La tasa que se guarda: solo en bolívares. */
  tasa: number | null;
  /** « Tasa del 21/09/2026: Bs 36,50 por dólar (…).» si se usó la de ese día; si no, vacío. */
  notaDeTasa: string;
  foto: FotoDeLaNota | null;
  lectura: LecturaDeCaptura;
  reparos: string[];
  volver: Volver;
};

type QuienPaga = {
  campoId: "cliente_id" | "proveedor_id";
  sinId: string;
  /** El abono de un cliente exige la captura con pago móvil, transferencia, Zelle y Binance; el pago a un proveedor, no. */
  comprobanteObligatorio: boolean;
  nombre: "abono" | "pago";
  boton: string;
};

/**
 * Lo común del abono de un cliente y del pago a un proveedor. La captura se
 * aparca desde el principio (si el formulario vuelve, no hay que repetirla)
 * y, si hay lector, se lee: sin monto, el formulario vuelve relleno con lo
 * leído y el equivalente en dólares a la tasa de ese día; con monto, se
 * comprueba contra la captura. Un pago en bolívares sin tasa escrita toma
 * la que había el día del pago. Lo raro pide confirmar.
 */
async function revisarPago(datos: FormData, origen: string, quien: QuienPaga): Promise<PagoRevisado> {
  const id = numero(datos, quien.campoId);
  const fecha = texto(datos, "fecha");
  const metodo = texto(datos, "metodo");
  const monto = numero(datos, "monto");
  const tasa = numero(datos, "tasa");

  const { foto, mala: fotoMala } = await recogerFotoDeLaNota(datos);
  if (fotoMala) volverConError(origen, fotoMala);
  // Con lo escrito en la dirección, el formulario vuelve relleno.
  const escrito = new URLSearchParams();
  for (const campo of [quien.campoId, "fecha", "metodo", "monto", "tasa", "referencia", "nota"]) if (texto(datos, campo)) escrito.set(campo, texto(datos, campo));
  if (foto) escrito.set("foto_espera", String(foto.id));
  const volver: Volver = (mensaje, como = "error", casilla) => {
    if (casilla) escrito.set(casilla, "1");
    const destino = `${origen}${origen.includes("?") ? "&" : "?"}${escrito.toString()}`;
    if (como === "ok") volverConExito(destino, mensaje);
    volverConError(destino, mensaje);
  };

  if (!id) volver(quien.sinId);

  // Con la captura y sin monto, se lee y el formulario vuelve relleno para revisar.
  let lectura: LecturaDeCaptura = { captura: null, intentada: false };
  if (foto) lectura = await leerLaCaptura(foto);
  if (lectura.captura && (monto === null || monto <= 0)) {
    // El equivalente en dólares va con la tasa del día del pago que dice la captura.
    const diaDelPago = lectura.captura.fecha && lectura.captura.fecha <= hoy() ? lectura.captura.fecha : hoy();
    const tasaDelDia = (await tasaEnFecha(diaDelPago))?.valor ?? tasa;
    const propuesta = propuestaDesdeCaptura(lectura.captura, tasaDelDia, hoy());
    if (propuesta) {
      escrito.set("metodo", propuesta.metodo);
      escrito.set("monto", String(propuesta.monto));
      escrito.set("fecha", propuesta.fecha);
      if (propuesta.referencia) escrito.set("referencia", propuesta.referencia);
      if (propuesta.tasa) escrito.set("tasa", String(propuesta.tasa));
      escrito.set("leida", "1");
      volver(`${describirCaptura(lectura.captura, propuesta)} Revisa y pulsa «${quien.boton}».`, "ok");
    }
    volver(
      lectura.captura.esComprobante
        ? `No pude sacar el monto de la captura. Escríbelo tú y guarda: la captura queda con el ${quien.nombre}.`
        : "Esa foto no parece el comprobante de un pago. Si lo es, escribe el monto y guarda.",
    );
  }

  if (!fecha) volver("Falta la fecha.");
  if (!esMetodoPago(metodo)) volver(quien.nombre === "abono" ? "Elige cómo pagó el cliente." : "Elige cómo pagaste.");
  // Un pago móvil, una transferencia, un Zelle o un Binance dejan comprobante: el abono de un cliente no se registra sin su captura.
  if (quien.comprobanteObligatorio && necesitaComprobante(metodo) && !foto) {
    volver(`Falta adjuntar el comprobante de pago: la captura del ${METODOS_PAGO[metodo]}. Sin ella no se registra el abono.`);
  }
  if (monto === null || monto <= 0) volver(foto ? "Escribe el monto, o déjalo vacío para que se lea de la captura." : "El monto tiene que ser mayor que cero.");

  const moneda = monedaDelMetodo(metodo);
  // En bolívares hace falta la tasa: la escrita, o si no la que había el día del pago.
  let tasaUsada = tasa;
  let notaDeTasa = "";
  if (moneda === "VES" && (tasaUsada === null || tasaUsada <= 0)) {
    const deEseDia = await tasaEnFecha(fecha);
    if (!deEseDia) volver("Un pago en bolívares necesita la tasa (Bs por dólar) y no hay ninguna guardada: escríbela.");
    tasaUsada = deEseDia.valor;
    notaDeTasa = ` Tasa del ${fechaCorta(fecha)}: ${bs(deEseDia.valor)} por dólar (${describirFuenteDeTasa(deEseDia)}).`;
  }
  // Un monto en bolívares que no llega a un dólar casi siempre es un monto en dólares con el método equivocado.
  // (Lo que no llega ni a un centavo lo rechaza el registro sin preguntar.)
  if (moneda === "VES" && tasaUsada && monto < tasaUsada && redondear(monto / tasaUsada) >= 0.01 && texto(datos, "confirmar_monto") !== "1") {
    volver(
      `${bs(monto)} son ${usd(redondear(monto / tasaUsada))} a ${bs(tasaUsada)} por dólar. ¿Seguro que el ${quien.nombre} fue en bolívares? Si ${quien.nombre === "abono" ? "el cliente pagó" : "pagaste"} en dólares, elige un método en dólares; si está bien así, marca «El monto es correcto» y guarda otra vez.`,
      "error",
      "confirmar_monto",
    );
  }

  // Con el monto escrito, la captura se comprueba: lo que no cuadre se avisa antes de guardar.
  let reparos: string[] = [];
  if (lectura.captura) {
    reparos = compararCaptura(lectura.captura, { monto, moneda, fecha, metodo });
    if (reparos.length > 0 && texto(datos, "confirmar_captura") !== "1") {
      volver(`${reparos.join(" ")} Revisa la captura y lo escrito; si está bien así, marca «Ya revisé la captura» y guarda otra vez.`, "error", "confirmar_captura");
    }
  }

  return { id, fecha, metodo, moneda, monto, tasa: moneda === "VES" ? tasaUsada : null, notaDeTasa, foto, lectura, reparos, volver };
}

/** Lo que se le dice al dueño de la captura, después de guardar. */
function comentarioDeLaCaptura(p: PagoRevisado): string {
  if (!p.foto) return "";
  if (p.lectura.intentada && !p.lectura.captura) return " (La captura no se pudo leer; queda guardada igual.)";
  return p.reparos.length > 0 ? " Guardado con los avisos que revisaste." : "";
}

// ---------- Sesión ----------

export async function entrar(datos: FormData): Promise<void> {
  const direccion = await direccionDeLaPeticion();
  // Con demasiados fallos recientes ni se mira la clave: acertarla no sirve.
  if (await entradaBloqueada(direccion)) {
    volverConError("/admin/entrar", `Demasiados intentos fallidos. Espera ${VENTANA_MINUTOS} minutos y vuelve a probar.`);
  }
  if (!(await claveEsCorrecta(texto(datos, "clave")))) {
    await anotarEntradaFallida(direccion);
    volverConError("/admin/entrar", "La clave no es correcta.");
  }
  await olvidarEntradasFallidas(direccion);
  await iniciarSesion();
  redirect("/admin");
}

export async function salir(): Promise<void> {
  await cerrarSesion();
  redirect("/admin/entrar");
}

/**
 * «He olvidado la clave»: manda un enlace de un solo uso para poner una
 * clave nueva, al correo del dueño (si hay correo configurado) y como aviso
 * a los teléfonos con avisos. No pide ningún dato ni dice nada que no se
 * sepa ya. Con los mismos frenos que la entrada: desde una dirección con
 * demasiados fallos no se manda nada, y no se manda otro enlace si se pidió
 * uno hace un momento.
 */
export async function pedirRecuperacion(): Promise<void> {
  const direccion = await direccionDeLaPeticion();
  if (await entradaBloqueada(direccion)) {
    volverConError("/admin/entrar/olvide", `Demasiados intentos fallidos desde aquí. Espera ${VENTANA_MINUTOS} minutos y vuelve a probar.`);
  }
  const resultado = await crearEnlaceDeRecuperacion();
  if ("espera" in resultado) {
    volverConError("/admin/entrar/olvide", `Ya te mandé un enlace hace un momento: mira el correo (también la carpeta de spam) o el teléfono. Puedes pedir otro en ${resultado.espera} ${resultado.espera === 1 ? "minuto" : "minutos"}.`);
  }
  const enlace = `${negocio.web}/admin/entrar/nueva?clave=${resultado.token}`;
  const canales: string[] = [];
  const fallos: string[] = [];
  if (correoConfigurado()) {
    try {
      await enviarCorreo({
        asunto: `Clave nueva para el panel de ${negocio.nombre}`,
        texto: `Alguien pidió poner una clave nueva al panel de ${negocio.nombre} (seguramente tú).\n\nAbre este enlace para ponerla; vale ${MINUTOS_QUE_VALE_EL_ENLACE} minutos y se usa una sola vez:\n${enlace}\n\nSi no fuiste tú, no hagas nada: la clave de siempre sigue valiendo.`,
      });
      canales.push(`al correo ${correoDisimulado(correoDelDueno())}`);
    } catch (error) {
      console.error("No se pudo mandar el correo de recuperación:", mensajeDe(error));
      fallos.push("el correo no salió");
    }
  }
  const envio = await empujarAviso({
    titulo: `Clave nueva del panel de ${negocio.nombre}`,
    cuerpo: `Toca para poner una clave nueva. Vale ${MINUTOS_QUE_VALE_EL_ENLACE} minutos.`,
    url: enlace,
    etiqueta: "recuperacion",
  });
  if (envio.enviados > 0) canales.push(envio.enviados === 1 ? "como aviso al teléfono" : `como aviso a ${envio.enviados} teléfonos`);
  // En las pruebas locales no hay correo ni teléfono: el enlace sale por la consola del servidor.
  if (process.env.RECUPERACION_A_LA_CONSOLA === "1") {
    console.log(`[recuperacion] ${enlace}`);
    canales.push("a la consola del servidor");
  }
  if (canales.length === 0) {
    volverConError(
      "/admin/entrar/olvide",
      fallos.length > 0
        ? "No se pudo mandar el enlace: el correo falló y ningún teléfono tiene los avisos activados. Vuelve a probar en un rato."
        : "No hay adónde mandar el enlace: configura el correo (RESEND_API_KEY) o activa los avisos en un teléfono desde la campanita del panel.",
    );
  }
  volverConExito("/admin/entrar/olvide", `Enlace enviado ${canales.join(" y ")}. Vale ${MINUTOS_QUE_VALE_EL_ENLACE} minutos y se usa una sola vez.${fallos.length ? " (El correo no salió; mira el teléfono.)" : ""}`);
}

/** La clave nueva, desde el enlace de recuperación. Al guardarla caducan todas las sesiones abiertas. */
export async function ponerClaveNueva(datos: FormData): Promise<void> {
  const enlace = texto(datos, "enlace");
  if (!(await enlaceDeRecuperacionVale(enlace))) volverConError("/admin/entrar/olvide", "Ese enlace ya no vale: caducó o ya se usó. Pide otro.");
  const motivo = revisarClaveNueva(texto(datos, "clave"), texto(datos, "otra_vez"));
  if (motivo) volverConError(`/admin/entrar/nueva?clave=${encodeURIComponent(enlace)}`, motivo);
  await guardarClaveNueva(texto(datos, "clave"));
  await gastarEnlaceDeRecuperacion();
  await cerrarSesion();
  volverConExito("/admin/entrar", "Clave cambiada. Entra con la nueva.");
}

// ---------- Clientes ----------

function leerCliente(datos: FormData) {
  const nombre = texto(datos, "nombre");
  // El negocio vende solo al mayor: todos los clientes son mayoristas.
  const tipo: TipoCliente = "mayor";
  const telefono = telefonoLegible(texto(datos, "telefono"));
  return {
    // Sin nombre, el nombre queda vacío: las listas enseñan la razón social o, si no hay, el teléfono.
    nombre,
    telefono,
    cedula_rif: texto(datos, "cedula_rif"),
    direccion: texto(datos, "direccion"),
    tipo,
    nota: texto(datos, "nota"),
    dias_credito: leerDiasDeCredito(numero(datos, "dias_credito")),
    razon_social: texto(datos, "razon_social"),
  };
}

/**
 * Si la dirección no dice calle y carrera, se le pregunta al mapa. Lo que
 * conteste se guarda con el cliente; si no contesta, el cliente se guarda
 * igual y se avisa.
 */
async function sitioDe(direccion: string): Promise<SitioDelMapa> {
  return necesitaElMapa(direccion) ? await buscarEnElMapa(direccion) : null;
}

/** Lo que hay que decirle al dueño sobre la dirección: si sirve o no para la ruta. */
function avisoDeDireccion(direccion: string, sitio: SitioDelMapa): string {
  const lectura = leerDireccion(direccion);
  if (lectura.ubicada) return "";
  if (sitio) return ` La dirección no dice calle y carrera, pero el mapa la sitúa en: ${sitio.sitio}. Compruébalo.`;
  return ` Ojo: queda fuera de la ruta de despacho. ${explicarMotivo(lectura.motivo)}`;
}

/**
 * Alta rápida: basta el teléfono y la dirección. Vuelve a la cartera, no a
 * la ficha, para poder registrar el siguiente sin más toques.
 */
export async function guardarCliente(datos: FormData): Promise<void> {
  await exigirSesion();
  const cliente = leerCliente(datos);
  if (!cliente.nombre && !cliente.telefono && !cliente.razon_social) volverConError("/admin/clientes", "Escribe al menos el teléfono o el nombre.");

  const repetido = cliente.telefono ? await buscarClientePorTelefono(cliente.telefono) : null;
  if (repetido) {
    volverConError(`/admin/clientes/${repetido.id}`, "Ese teléfono ya es de este cliente. No se registró otra vez.");
  }

  const sitio = await sitioDe(cliente.direccion);
  const id = await crearCliente(cliente, sitio);
  revalidatePath("/admin", "layout");
  const sinNombre = !cliente.nombre && !cliente.razon_social ? " Sin nombre, por ahora." : "";
  redirect(
    `/admin/clientes?ok=${encodeURIComponent(`Cliente guardado: ${rotuloDe(cliente)}.${sinNombre}${avisoDeDireccion(cliente.direccion, sitio)}`)}&nuevo=${id}`,
  );
}

export async function editarCliente(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  if (!id) volverConError("/admin/clientes", "No se encontró el cliente.");
  const cliente = leerCliente(datos);
  if (!cliente.nombre && !cliente.telefono && !cliente.razon_social) volverConError(`/admin/clientes/${id}`, "Escribe al menos el teléfono o el nombre.");

  const repetido = cliente.telefono ? await buscarClientePorTelefono(cliente.telefono, id) : null;
  if (repetido) {
    volverConError(`/admin/clientes/${id}`, `Ese teléfono ya es de otro cliente: ${rotuloDe(repetido)}.`);
  }

  // Si la dirección no cambió, lo que dijo el mapa sigue valiendo y no se vuelve a preguntar.
  const anterior = await buscarCliente(id);
  const mismaDireccion = anterior !== null && anterior.direccion.trim() === cliente.direccion.trim();
  const sitio: SitioDelMapa =
    mismaDireccion && anterior.lat !== null && anterior.lon !== null
      ? { lat: anterior.lat, lon: anterior.lon, sitio: anterior.sitio }
      : await sitioDe(cliente.direccion);
  await actualizarCliente(id, cliente, sitio);
  await ponerDeLaCasa(id, texto(datos, "de_la_casa") === "1");
  // La vendedora que lo lleva: sus ventas nuevas salen a su nombre (y, si se marca, también las de antes).
  let sobreVendedora = "";
  if (datos.has("vendedora")) {
    const vendedora = texto(datos, "vendedora").slice(0, 40);
    const antes = anterior?.vendedora ?? "";
    const pasadas = await ponerVendedora(id, vendedora, texto(datos, "vendedora_antes") === "1");
    if (vendedora !== antes) sobreVendedora = vendedora ? ` Sus ventas nuevas salen a nombre de ${vendedora}.` : " Ya no tiene vendedora.";
    if (pasadas > 0) sobreVendedora += ` ${pasadas === 1 ? "Su venta de antes también" : `Sus ${pasadas} ventas de antes también`}.`;
  }
  volverConExito(`/admin/clientes/${id}`, `Datos guardados.${sobreVendedora}${avisoDeDireccion(cliente.direccion, sitio)}`);
}

/** Cuántos clientes se buscan en el mapa por cada pulsación: el mapa pide ir despacio, una consulta por segundo. */
const CLIENTES_POR_TANDA = 8;

/**
 * El botón de la cartera «Buscar en el mapa a los que faltan»: los clientes
 * cuya dirección no dice calle y carrera y a los que el mapa no ha situado
 * todavía (los de antes de tener mapa, o los que fallaron). De ocho en ocho.
 */
export async function situarClientesQueFaltan(): Promise<void> {
  await exigirSesion();
  const pendientes = (await listarClientes()).filter((c) => necesitaElMapa(c.direccion) && c.lat === null);
  const tanda = pendientes.slice(0, CLIENTES_POR_TANDA);
  let situados = 0;
  for (const [i, c] of tanda.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, 1100));
    const sitio = await buscarEnElMapa(c.direccion);
    if (!sitio) continue;
    await guardarSitio(c.id, sitio);
    situados++;
  }
  const quedan = pendientes.length - tanda.length;
  volverConExito(
    "/admin/clientes?orden=ruta",
    `El mapa situó a ${situados} de ${tanda.length}.${quedan > 0 ? ` Quedan ${quedan}: pulsa otra vez.` : ""}${tanda.length > situados ? " A los que no encontró, escríbeles la calle y la carrera o el nombre del sitio." : ""}`,
  );
}

/** El botón «Buscar la dirección en el mapa» de la ficha: para volver a intentarlo o para los clientes de antes. */
export async function situarClienteEnElMapa(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const cliente = id ? await buscarCliente(id) : null;
  if (!id || !cliente) volverConError("/admin/clientes", "No se encontró el cliente.");
  if (!cliente.direccion.trim()) volverConError(`/admin/clientes/${id}`, "Escribe primero la dirección.");
  if (leerDireccion(cliente.direccion).ubicada) volverConError(`/admin/clientes/${id}`, "Esa dirección ya se entiende por su calle y su carrera: no hace falta el mapa.");

  const sitio = await buscarEnElMapa(cliente.direccion);
  await guardarSitio(id, sitio);
  if (!sitio) volverConError(`/admin/clientes/${id}`, "El mapa no encuentra esa dirección. Prueba con el nombre del sitio o de la avenida, sin más detalles.");
  volverConExito(`/admin/clientes/${id}`, `El mapa la sitúa en: ${sitio.sitio}. Compruébalo con «Ver en el mapa».`);
}

/**
 * Borra un cliente con sus ventas, abonos y fotos. Pide la clave del panel:
 * la confirmación está en `/admin/clientes/[id]/eliminar`.
 */
export async function borrarCliente(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const cliente = id ? await buscarCliente(id) : null;
  if (!id || !cliente) volverConError("/admin/clientes", "No se encontró el cliente.");
  await exigirClave(datos, `/admin/clientes/${id}/eliminar`);

  await eliminarCliente(id);
  volverConExito("/admin/clientes", `Cliente ${rotuloDe(cliente)} eliminado con todo lo suyo.`);
}

// ---------- Proveedores ----------

function leerProveedor(datos: FormData) {
  const telefono = telefonoLegible(texto(datos, "telefono"));
  return {
    nombre: texto(datos, "nombre") || telefono,
    telefono,
    cedula_rif: texto(datos, "cedula_rif"),
    direccion: texto(datos, "direccion"),
    nota: texto(datos, "nota"),
    dias_credito: leerDiasDeCredito(numero(datos, "dias_credito")),
  };
}

export async function guardarProveedor(datos: FormData): Promise<void> {
  await exigirSesion();
  const proveedor = leerProveedor(datos);
  if (!proveedor.nombre) volverConError("/admin/proveedores", "Escribe al menos el nombre o el teléfono.");
  const id = await crearProveedor(proveedor);
  redirect(`/admin/proveedores/${id}?ok=${encodeURIComponent(`Proveedor guardado: ${proveedor.nombre}.`)}`);
}

export async function editarProveedor(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  if (!id) volverConError("/admin/proveedores", "No se encontró el proveedor.");
  const proveedor = leerProveedor(datos);
  if (!proveedor.nombre) volverConError(`/admin/proveedores/${id}`, "Escribe al menos el nombre o el teléfono.");
  await actualizarProveedor(id, proveedor);
  volverConExito(`/admin/proveedores/${id}`, "Datos guardados.");
}

/** Pide la clave, como borrar un cliente. La confirmación está en `/admin/proveedores/[id]/eliminar`. */
export async function borrarProveedor(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const proveedor = id ? await buscarProveedor(id) : null;
  if (!id || !proveedor) volverConError("/admin/proveedores", "No se encontró el proveedor.");
  await exigirClave(datos, `/admin/proveedores/${id}/eliminar`);

  await eliminarProveedor(id);
  volverConExito("/admin/proveedores", `Proveedor ${proveedor.nombre} eliminado con sus compras y sus pagos.`);
}

/**
 * Una compra como la nota del proveedor: por cada producto (o marca) las
 * piezas si se anotaron, los kilos o cartones y lo que costó cada uno, más
 * lo que no es producto (flete, hielo). El total sale de ahí, y con las
 * líneas entra el inventario. Lo raro (un costo por encima del precio de
 * venta) pide confirmar; el formulario vuelve con lo escrito.
 */
export async function guardarCompra(datos: FormData): Promise<void> {
  await exigirSesion();
  const proveedorId = numero(datos, "proveedor_id");
  const proveedor = proveedorId ? await buscarProveedor(proveedorId) : null;
  if (!proveedorId || !proveedor) volverConError("/admin/proveedores", "No se encontró el proveedor.");
  const [productos, variantes] = await Promise.all([listarProductos(true), listarVariantes()]);
  const vendibles = vendiblesDe(productos, variantes);

  // Con lo escrito en la dirección, el formulario de la compra vuelve relleno.
  const escrito = new URLSearchParams();
  for (const campo of ["fecha", "otros_usd", "descripcion", "nota"]) if (texto(datos, campo)) escrito.set(campo, texto(datos, campo));
  for (const v of vendibles) {
    for (const campo of ["piezas", "cantidad", "precio"]) {
      const valor = texto(datos, `${campo}_${v.clave}`);
      if (valor) escrito.set(`${campo}_${v.clave}`, valor);
    }
  }
  const volver: (mensaje: string, confirmar?: boolean) => never = (mensaje, confirmar) => {
    if (confirmar) escrito.set("confirmar", "1");
    volverConError(`/admin/proveedores/${proveedorId}?${escrito.toString()}`, mensaje);
  };

  const fecha = texto(datos, "fecha");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(new Date(fecha + "T00:00:00Z").getTime())) volver("Falta la fecha de la compra.");
  if (fecha > hoy()) volver("La fecha de la compra no puede ser de mañana en adelante.");
  const otros = numero(datos, "otros_usd") ?? 0;
  if (otros < 0 || otros > 100000) volver("Revisa el monto de las otras cosas.");

  const errores: string[] = [];
  const avisos: string[] = [];
  const lineas: LineaDeCompraNueva[] = [];
  for (const v of vendibles) {
    const piezas = numero(datos, `piezas_${v.clave}`);
    const kilos = numero(datos, `cantidad_${v.clave}`);
    const costo = numero(datos, `precio_${v.clave}`);
    if (piezas === null && kilos === null && costo === null) continue;
    const unidades = v.unidad === "kg" ? "kilos" : v.unidad === "carton" ? "cartones" : "unidades";
    if (kilos === null || !(kilos > 0)) errores.push(`${v.nombre}: escribe los ${unidades}.`);
    else if (kilos > KILOS_MAXIMOS * 10) errores.push(`${v.nombre}: ${kilos} ${unidades} no puede ser.`);
    if (costo === null || !(costo > 0)) errores.push(`${v.nombre}: escribe el costo en dólares.`);
    else if (costo > PRECIO_MAXIMO) errores.push(`${v.nombre}: ${usd(costo)} no puede ser.`);
    if (piezas !== null && (!Number.isInteger(piezas) || piezas <= 0)) errores.push(`${v.nombre}: las piezas son un número entero, 1 o más.`);
    if (kilos === null || costo === null || !(kilos > 0) || !(costo > 0)) continue;
    if (v.precio_usd !== null && costo > v.precio_usd) avisos.push(`${v.nombre}: lo compras a ${usd(costo)} y lo vendes a ${usd(v.precio_usd)}.`);
    lineas.push({ producto_id: v.producto_id, variante_id: v.variante_id, nombre: v.nombre, unidad: v.unidad, piezas, cantidad: kilos, costo_unitario_usd: costo });
  }
  if (errores.length > 0) volver(errores.join(" "));
  if (lineas.length === 0 && !(otros > 0)) volver("Escribe los kilos y el costo de al menos un producto, o el monto de otras cosas.");
  if (lineas.length === 0 && !texto(datos, "descripcion")) volver("Di qué compraste: sin productos, hace falta la descripción.");
  if (avisos.length > 0 && texto(datos, "confirmar") !== "1") volver(`${avisos.join(" ")} Si es así, marca «Lo escrito es correcto» y guarda otra vez.`, true);

  try {
    // La compra va con la tasa del día de la compra, aunque se registre después.
    const tasa = await tasaEnFecha(fecha);
    await crearCompra({
      proveedor_id: proveedorId,
      fecha,
      descripcion: texto(datos, "descripcion"),
      otros_usd: otros,
      nota: texto(datos, "nota"),
      tasa: tasa?.valor ?? null,
      lineas,
    });
  } catch (error) {
    volver(mensajeDe(error));
  }
  volverConExito(`/admin/proveedores/${proveedorId}`, lineas.length > 0 ? "Compra registrada. El inventario ya la cuenta." : "Compra registrada.");
}

/**
 * Un recuento (lo contado manda y el sistema anota la diferencia), una
 * merma (resta) o una entrada sin compra (suma), desde Inventario.
 */
export async function guardarAjusteDeInventario(datos: FormData): Promise<void> {
  await exigirSesion();
  const volverA = "/admin/inventario";
  const existencias = await existenciasPorClave();
  const e = existencias.get(texto(datos, "clave"));
  if (!e) volverConError(volverA, "Elige un producto.");
  const tipo = texto(datos, "tipo");
  const escrita = numero(datos, "cantidad");
  if (escrita === null || escrita < 0 || escrita > KILOS_MAXIMOS * 10) volverConError(volverA, `${e.nombre}: escribe la cantidad.`);
  let cambio = 0;
  let mensaje = "";
  let motivo = texto(datos, "motivo");
  if (tipo === "recuento") {
    cambio = ajustePorRecuento(e.existencia, escrita);
    if (cambio === 0) volverConExito(volverA, `${e.nombre}: el inventario ya decía ${cantidad(escrita, e.unidad)}. Nada que corregir.`);
    motivo ||= "Recuento";
    mensaje = `${e.nombre}: la existencia pasa de ${cantidad(e.existencia, e.unidad)} a ${cantidad(escrita, e.unidad)}.`;
  } else if (tipo === "merma" || tipo === "entrada") {
    if (!(escrita > 0)) volverConError(volverA, `${e.nombre}: la cantidad tiene que ser más de cero.`);
    cambio = tipo === "merma" ? -escrita : escrita;
    motivo ||= tipo === "merma" ? "Merma" : "Entrada sin compra";
    const quedan = Math.round((e.existencia + cambio) * 1000) / 1000;
    mensaje = `${e.nombre}: ${tipo === "merma" ? "merma" : "entrada"} anotada, quedan ${cantidad(quedan, e.unidad)}.`;
  } else {
    volverConError(volverA, "Elige qué pasó.");
  }
  await registrarAjuste({ fecha: hoy(), producto_id: e.producto_id, variante_id: e.variante_id, cantidad: cambio, motivo });
  volverConExito(volverA, mensaje);
}

/**
 * El recuento general (`/admin/inventario/contar`): lo contado de cada artículo,
 * de una vez. Cada casilla rellena deja su ajuste (lo contado menos lo que
 * decía el sistema), con la fecha de hoy; las vacías no se tocan. Si alguna
 * no se entiende, se guarda lo demás y se dice cuál falta.
 */
export async function guardarRecuentoGeneral(datos: FormData): Promise<void> {
  await exigirSesion();
  const existencias = await existenciasPorClave();
  const entradas: [string, string][] = [];
  for (const [campo, valor] of datos.entries()) {
    if (campo.startsWith("contado_") && typeof valor === "string") entradas.push([campo.slice("contado_".length), valor]);
  }
  const { cambios, errores } = leerRecuento(entradas, existencias);
  if (cambios.length === 0) {
    volverConError("/admin/inventario/contar", errores.length ? `No entendí lo escrito en: ${errores.join(", ")}.` : "No escribiste ninguna cantidad.");
  }
  await registrarRecuento(hoy(), texto(datos, "motivo").slice(0, 120) || "Recuento general", cambios);
  const corregidos = cambios.filter((c) => c.cambio !== 0).length;
  const hecho = `Recuento guardado: ${cambios.length} ${cambios.length === 1 ? "artículo contado" : "artículos contados"}, ${corregidos} ${corregidos === 1 ? "corregido" : "corregidos"}.`;
  if (errores.length) volverConError("/admin/inventario/contar", `${hecho} No entendí lo escrito en: ${errores.join(", ")}. Escríbelo otra vez.`);
  volverConExito("/admin/inventario", hecho);
}

/** Crea (o renueva) el enlace con el que la vendedora ve lo que hay, desde su teléfono y sin clave. */
export async function crearEnlaceDeExistencias(datos: FormData): Promise<void> {
  await exigirSesion();
  const renovar = texto(datos, "renovar") === "1";
  await ponerEnlaceDeExistencias(nuevoEnlace());
  volverConExito(
    "/admin/inventario#vendedora",
    renovar ? "Enlace renovado: el anterior ya no funciona. Manda el nuevo." : "Enlace creado. Mándaselo por WhatsApp: con él ve lo que hay, sin clave y sin costos.",
  );
}

/** La confirmación está en `/admin/compras/[id]/eliminar`. */
export async function borrarCompra(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const compra = id ? await buscarCompra(id) : null;
  if (!id || !compra) volverConError("/admin/proveedores", "No se encontró la compra.");
  await eliminarCompra(id);
  volverConExito(`/admin/proveedores/${compra.proveedor_id}`, "Compra eliminada.");
}

/**
 * Un pago al proveedor. Mismo formulario y misma captura que el abono de
 * un cliente (aquí la captura no es obligatoria: se guarda si la hay) y
 * la misma tasa: la del día del pago si no se escribe otra.
 */
export async function guardarPagoProveedor(datos: FormData): Promise<void> {
  await exigirSesion();
  const proveedorId = numero(datos, "proveedor_id");
  const origen = volverA(datos, proveedorId ? `/admin/proveedores/${proveedorId}` : "/admin/proveedores");
  const p = await revisarPago(datos, origen, { campoId: "proveedor_id", sinId: "Elige un proveedor.", comprobanteObligatorio: false, nombre: "pago", boton: "Registrar pago" });
  if (!(await buscarProveedor(p.id))) volverConError("/admin/proveedores", "No se encontró el proveedor.");
  // Igual que con los abonos: el mismo pago anotado hace un momento se pregunta antes de guardar.
  if (texto(datos, "confirmar_repetido") !== "1" && (await pagoProveedorRepetidoReciente({ proveedor_id: p.id, fecha: p.fecha, metodo: p.metodo, moneda: p.moneda, monto: p.monto }))) {
    p.volver("Hace un momento registraste un pago igual a este, y ya está guardado. Si de verdad son dos pagos, marca «Sí, es otro pago» y guarda otra vez.", "error", "confirmar_repetido");
  }

  let pagoId = 0;
  try {
    pagoId = await registrarPagoProveedor({
      proveedor_id: p.id,
      fecha: p.fecha,
      metodo: p.metodo,
      moneda: p.moneda,
      monto: p.monto,
      tasa: p.tasa,
      referencia: texto(datos, "referencia"),
      nota: texto(datos, "nota"),
    });
    if (p.foto) await pasarFotoAAdjuntosDeProveedor(p.foto.id, p.id, pagoId, `Captura del pago del ${fechaCorta(p.fecha)}`);
  } catch (error) {
    // Si el pago ya entró y solo falló la captura, no se vuelve al formulario: se anotaría dos veces.
    if (pagoId) volverConExito(`/admin/proveedores/${p.id}`, `Pago registrado, pero la captura no se guardó: ${mensajeDe(error)}`);
    p.volver(mensajeDe(error));
  }
  volverConExito(`/admin/proveedores/${p.id}`, `Pago al proveedor registrado${p.foto ? " con su captura" : ""}.${p.notaDeTasa}${comentarioDeLaCaptura(p)}`);
}

/** La confirmación está en `/admin/pagos-proveedor/[id]/eliminar`. */
export async function borrarPagoProveedor(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const pago = id ? await buscarPagoProveedor(id) : null;
  if (!id || !pago) volverConError("/admin/proveedores", "No se encontró el pago.");
  await eliminarPagoProveedor(id);
  volverConExito(`/admin/proveedores/${pago.proveedor_id}`, "Pago eliminado.");
}

// ---------- El enlace de cuenta del cliente ----------

/**
 * El enlace personal con el que el cliente ve su cuenta sin clave. Se crea
 * una vez; «renovar» pone otro y el anterior deja de funcionar, por si se
 * compartió de más.
 */
export async function cambiarEnlaceDeCuenta(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const cliente = id ? await buscarCliente(id) : null;
  if (!id || !cliente) volverConError("/admin/clientes", "No se encontró el cliente.");
  const renovar = texto(datos, "enlace_de_cuenta") === "renovar";
  if (cliente.enlace && !renovar) volverConExito(`/admin/clientes/${id}#enlace`, "Este cliente ya tiene su enlace.");
  await ponerEnlace(id, nuevoEnlace());
  volverConExito(
    `/admin/clientes/${id}#enlace`,
    renovar ? "Enlace renovado: el anterior ya no funciona. Mándale el nuevo." : "Enlace creado. Mándaselo por WhatsApp: con él ve su cuenta al día.",
  );
}

/** El enlace personal con el que el proveedor ve nuestra cuenta con él. Igual que el del cliente. */
export async function cambiarEnlaceDeProveedor(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const proveedor = id ? await buscarProveedor(id) : null;
  if (!id || !proveedor) volverConError("/admin/proveedores", "No se encontró el proveedor.");
  const renovar = texto(datos, "enlace_de_cuenta") === "renovar";
  if (proveedor.enlace && !renovar) volverConExito(`/admin/proveedores/${id}#enlace`, "Este proveedor ya tiene su enlace.");
  await ponerEnlaceDeProveedor(id, nuevoEnlace());
  volverConExito(
    `/admin/proveedores/${id}#enlace`,
    renovar ? "Enlace renovado: el anterior ya no funciona. Mándale el nuevo." : "Enlace creado. Mándaselo por WhatsApp: con él ve nuestra cuenta con él, al día.",
  );
}

// ---------- Productos ----------

/**
 * Costo, margen y precio de un formulario de producto. Si están costo y
 * margen, el precio de venta sale de ahí; si no, vale el precio escrito.
 */
function leerPrecios(datos: FormData, volver: (mensaje: string) => never): PreciosProducto {
  const precios: PreciosProducto = {
    costo_usd: numero(datos, "costo_usd"),
    margen_pct: numero(datos, "margen_pct"),
    precio_usd: numero(datos, "precio_usd"),
  };
  for (const valor of Object.values(precios)) {
    if (valor !== null && valor < 0) volver("Costo, margen y precio no pueden ser negativos.");
  }
  // Con marcas, el margen es para sacar el precio de cada una de su costo: el tipo no necesita costo propio.
  if (precios.costo_usd === null && precios.margen_pct !== null && texto(datos, "precios_de") !== "marcas") {
    volver("Para usar un margen hace falta el costo. Escríbelo, o pon el precio de venta a mano.");
  }
  return precios;
}

function leerUnidad(datos: FormData): Unidad {
  const valor = texto(datos, "unidad");
  return esUnidad(valor) ? valor : "kg";
}

const iconoDe = (valor: string) => (esIcono(valor) ? valor : "otros");

/** Los campos del formulario de producto que vuelven escritos si algo falla. */
const CAMPOS_DEL_PRODUCTO = [
  "tipo",
  "nombre",
  "descripcion",
  "unidad",
  "costo_usd",
  "margen_pct",
  "precio_usd",
  "precio_detal_usd",
  "marca",
  "marca_lista",
  "presentacion",
  "presentacion_lista",
  "contenido",
  "codigo_barras",
  "sku",
  "iva",
  "familia_id",
  "estado",
  "destacado",
  "en_oferta",
  "existencia",
  "nueva_familia_nombre",
  "nueva_familia_descripcion",
  "nueva_familia_icono",
  "nueva_familia_orden",
  "nueva_familia_coleccion",
  "seccion",
];

/**
 * La marca y la presentación llegan de dos sitios: una lista para elegir
 * (`marca_lista`, `presentacion_lista`) y un campo para escribir una nueva
 * (`marca`, `presentacion`). Lo escrito manda; «nueva» en la lista sin
 * escribir nada es nada.
 */
function marcaEscrita(datos: FormData): string {
  const lista = texto(datos, "marca_lista");
  return texto(datos, "marca") || (lista && lista !== "nueva" ? lista : "");
}

function presentacionEscrita(datos: FormData): string {
  const lista = texto(datos, "presentacion_lista");
  return texto(datos, "presentacion") || (lista && lista !== "nueva" ? lista : "");
}

/** Lo escrito en el formulario de producto, para que vuelva relleno: `relleno` dice que lo de la dirección manda. */
function escritoDelProducto(datos: FormData): URLSearchParams {
  const escrito = new URLSearchParams();
  for (const campo of CAMPOS_DEL_PRODUCTO) {
    const valor = texto(datos, campo);
    if (valor) escrito.set(campo, valor);
  }
  for (const categoria of datos.getAll("categoria")) if (typeof categoria === "string" && categoria) escrito.append("categoria", categoria);
  for (const [campo, valor] of datos.entries()) if (campo.startsWith("seccion_") && typeof valor === "string" && valor.trim()) escrito.set(campo, valor);
  escrito.set("relleno", "1");
  return escrito;
}

/**
 * «Crear la familia y elegirla», dentro del formulario de producto: crea la
 * familia y vuelve al formulario con todo lo escrito y la familia nueva ya
 * elegida. Sin JavaScript: la foto del producto, si se había puesto, hay
 * que volver a ponerla.
 */
async function crearFamiliaDesdeElProducto(datos: FormData, origen: string): Promise<never> {
  const escrito = escritoDelProducto(datos);
  const volver = (mensaje: string): never => volverConError(`${origen}?${escrito.toString()}`, mensaje);
  const nombre = texto(datos, "nueva_familia_nombre");
  if (!nombre) volver("Escribe el nombre de la familia nueva.");
  if (await buscarFamiliaPorNombre(nombre)) volver(`Ya hay una familia «${nombre}»: elígela en la lista.`);
  const id = await crearFamilia({
    nombre,
    descripcion: texto(datos, "nueva_familia_descripcion"),
    icono: iconoDe(texto(datos, "nueva_familia_icono")),
    orden: numero(datos, "nueva_familia_orden") ?? (await siguienteOrden()),
    activa: texto(datos, "nueva_familia_activa") === "1",
    coleccion: texto(datos, "nueva_familia_coleccion") === "1",
  });
  let aviso = "";
  const portada = archivoDe(datos, "nueva_familia_portada");
  if (portada) {
    try {
      await guardarFotoDeFamilia(id, portada.type, new Uint8Array(await portada.arrayBuffer()));
    } catch (error) {
      aviso = ` La portada no se guardó: ${mensajeDe(error)}`;
    }
  }
  for (const campo of ["nueva_familia_nombre", "nueva_familia_descripcion", "nueva_familia_icono", "nueva_familia_orden"]) escrito.delete(campo);
  escrito.set("familia_id", String(id));
  volverConExito(`${origen}?${escrito.toString()}`, `Familia «${nombre}» creada y elegida.${aviso} Sigue con el producto y guárdalo.`);
}

type FormularioDeProducto = {
  datos: DatosProducto;
  estado: EstadoProducto;
  categorias: number[] | null;
  /** La sección en cada otra familia, si el formulario las trae. */
  secciones: Map<number, string> | null;
  existencia: number | null;
  /** Si la marca escrita no existía y se acaba de crear. */
  marcaNueva: string | null;
};

/**
 * Lee el formulario de un producto. El formulario entero lleva
 * `formulario=completo`: entonces una casilla sin marcar es un «no» y la
 * familia es obligatoria. Un campo de texto que no viene se deja como
 * estaba: así sirve el mismo destino para cambiar solo el precio, y un
 * campo que el formulario no enseña (la marca de un producto con varias)
 * no se borra.
 */
async function leerFormularioDeProducto(datos: FormData, actual: Producto | null, volver: (mensaje: string) => never): Promise<FormularioDeProducto> {
  const completo = texto(datos, "formulario") === "completo";
  const viene = (campo: string) => datos.has(campo) || (completo && !actual);
  const nombre = viene("nombre") ? texto(datos, "nombre") : (actual?.nombre ?? "");
  if (!nombre) volver("El nombre es obligatorio.");
  const precios = datos.has("costo_usd") || datos.has("precio_usd") ? leerPrecios(datos, volver) : (actual ?? { costo_usd: null, margen_pct: null, precio_usd: null });
  const detal = viene("precio_detal_usd") ? numero(datos, "precio_detal_usd") : (actual?.precio_detal_usd ?? null);
  if (detal !== null && detal < 0) volver("El precio al detal no puede ser negativo.");
  const familia = viene("familia_id") ? numero(datos, "familia_id") : (actual?.familia_id ?? null);
  if (completo && (!familia || !(await buscarFamilia(familia)))) volver("Elige a qué familia pertenece el producto.");
  const categorias = completo ? datos.getAll("categoria").map(Number).filter((n) => Number.isSafeInteger(n) && n > 0) : null;
  // La sección en cada otra familia: la escrita, o la que tenía si el formulario no la trae.
  let secciones: Map<number, string> | null = null;
  if (categorias) {
    const antes = actual ? await seccionesDeProducto(actual.id) : new Map<number, string>();
    secciones = new Map(categorias.map((f) => [f, datos.has(`seccion_${f}`) ? texto(datos, `seccion_${f}`) : (antes.get(f) ?? "")]));
  }
  const estadoEscrito = texto(datos, "estado");
  const estado: EstadoProducto = esEstadoDeProducto(estadoEscrito) ? estadoEscrito : actual ? estadoDeProducto(actual) : "activo";
  const existencia = numero(datos, "existencia");
  if (existencia !== null && (existencia < 0 || existencia > KILOS_MAXIMOS * 100)) volver("Revisa la existencia: lo que contaste, en kilos o unidades.");
  // La marca escrita es una de la lista o una nueva, que se crea aquí: ya no hay nada más que revisar.
  let marca = { nombre: actual?.marca ?? "", id: actual?.marca_id ?? null };
  let marcaNueva: string | null = null;
  if (datos.has("marca") || datos.has("marca_lista")) {
    const elegida = await marcaPorNombre(marcaEscrita(datos));
    marca = { nombre: elegida.marca?.nombre ?? "", id: elegida.marca?.id ?? null };
    if (elegida.nueva && elegida.marca) marcaNueva = elegida.marca.nombre;
  }
  // El código de barras es del lector y no puede estar en dos sitios; el SKU es un nombre corto, opcional.
  const codigoBarras = viene("codigo_barras") ? limpiarCodigo(texto(datos, "codigo_barras")) : (actual?.codigo_barras ?? "");
  if (codigoBarras) {
    const dueno = await duenoDelCodigo(codigoBarras);
    if (dueno && !(dueno.tipo === "producto" && dueno.id === actual?.id)) volver(`El código de barras ${codigoBarras} ya es de «${dueno.nombre}»: un código no puede estar en dos artículos.`);
  }
  const ivaEscrito = texto(datos, "iva");
  return {
    datos: {
      nombre,
      unidad: viene("unidad") ? leerUnidad(datos) : (actual?.unidad ?? "kg"),
      iva: viene("iva") && esTipoIva(ivaEscrito) ? ivaEscrito : (actual?.iva ?? "general"),
      codigo_barras: codigoBarras,
      sku: viene("sku") ? limpiarSku(texto(datos, "sku")) : (actual?.sku ?? ""),
      descripcion: viene("descripcion") ? texto(datos, "descripcion") : (actual?.descripcion ?? ""),
      costo_usd: precios.costo_usd,
      margen_pct: precios.margen_pct,
      precio_usd: precios.precio_usd,
      precio_detal_usd: detal,
      familia_id: familia,
      marca: marca.nombre,
      marca_id: marca.id,
      seccion: viene("seccion") ? texto(datos, "seccion") : (actual?.seccion ?? ""),
      presentacion: viene("presentacion") || datos.has("presentacion_lista") ? presentacionEscrita(datos) : (actual?.presentacion ?? ""),
      contenido: viene("contenido") ? texto(datos, "contenido") : (actual?.contenido ?? ""),
      destacado: completo ? texto(datos, "destacado") === "1" : Boolean(actual?.destacado),
      en_oferta: completo ? texto(datos, "en_oferta") === "1" : Boolean(actual?.en_oferta),
    },
    estado,
    categorias,
    secciones,
    existencia,
    marcaNueva,
  };
}

/** Lo que va después de guardar el producto: sus otras familias, su foto y, si se escribió, la existencia contada. */
async function despuesDeGuardar(id: number, formulario: FormularioDeProducto, datos: FormData): Promise<string> {
  if (formulario.categorias) await ponerCategorias(id, formulario.categorias, formulario.datos.familia_id, formulario.secciones ?? undefined);
  let aviso = formulario.marcaNueva ? ` Marca «${formulario.marcaNueva}» creada.` : "";
  const foto = archivoDe(datos, "foto");
  if (foto) {
    try {
      await guardarFotoDeProducto(id, foto.type, new Uint8Array(await foto.arrayBuffer()));
      aviso += " Con su foto.";
    } catch (error) {
      aviso += ` La foto no se guardó: ${mensajeDe(error)}`;
    }
  }
  if (formulario.existencia !== null) {
    const cambio = ajustePorRecuento(await existenciaSinMarca(id), formulario.existencia);
    if (cambio !== 0) {
      await registrarAjuste({ fecha: hoy(), producto_id: id, variante_id: null, cantidad: cambio, motivo: "Recuento desde la ficha del producto" });
    }
    aviso += ` Existencia: ${cantidad(formulario.existencia, formulario.datos.unidad)}.`;
  }
  return aviso;
}

const DESPUES_DE_CREAR: Record<EstadoProducto, string> = {
  borrador: "en borrador: no sale en la web hasta que lo actives",
  activo: "y publicado: ya sale en la web",
  inactivo: "oculto: no sale en la web hasta que lo actives",
};

export async function guardarProducto(datos: FormData): Promise<void> {
  await exigirSesion();
  const origen = "/admin/productos/nuevo";
  if (texto(datos, "crear_familia") === "1") await crearFamiliaDesdeElProducto(datos, origen);
  const volver = (mensaje: string): never => volverConError(`${origen}?${escritoDelProducto(datos).toString()}`, mensaje);
  const formulario = await leerFormularioDeProducto(datos, null, volver);
  const id = await crearProducto(formulario.datos, formulario.estado);
  const aviso = await despuesDeGuardar(id, formulario, datos);
  volverConExito(
    `/admin/productos/${id}`,
    `Producto «${formulario.datos.nombre}» creado ${DESPUES_DE_CREAR[formulario.estado]}.${aviso} Sus marcas y presentaciones se añaden abajo, en «Marcas y presentaciones».`,
  );
}

/**
 * Guarda la ficha de un producto. Los campos que el formulario no traiga se
 * dejan como estaban, así el mismo destino sirve para cambiar solo el
 * precio.
 */
export async function editarProducto(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const producto = id ? await buscarProducto(id) : null;
  if (!id || !producto) volverConError("/admin/productos", "No se encontró el producto.");
  const origen = `/admin/productos/${id}`;
  if (texto(datos, "crear_familia") === "1") await crearFamiliaDesdeElProducto(datos, origen);
  const completo = texto(datos, "formulario") === "completo";
  const volver = (mensaje: string): never => volverConError(completo ? `${origen}?${escritoDelProducto(datos).toString()}` : volverA(datos, origen), mensaje);
  const formulario = await leerFormularioDeProducto(datos, producto, volver);
  await actualizarProducto(id, formulario.datos);
  if (formulario.estado !== estadoDeProducto(producto)) await ponerEstado(id, formulario.estado);
  const aviso = await despuesDeGuardar(id, formulario, datos);
  volverConExito(volverA(datos, origen), `«${formulario.datos.nombre}» guardado.${aviso} La web ya lo muestra así.`);
}

export async function retirarFotoDeProducto(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const producto = id ? await buscarProducto(id) : null;
  if (!id || !producto) volverConError("/admin/productos", "No se encontró el producto.");
  await quitarFotoDeProducto(id);
  volverConExito(volverA(datos, `/admin/productos/${id}`), `Foto quitada de «${producto.nombre}»: la web vuelve a enseñar la foto de referencia.`);
}

/**
 * Solo la foto de un tipo de producto, desde la galería de Fotos: se
 * guarda centrada, sobre blanco y del tamaño de todas (800 × 800); una sin
 * fondo (PNG transparente) queda sobre blanco, no sobre negro.
 */
export async function cambiarFotoDeProducto(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const producto = id ? await buscarProducto(id) : null;
  if (!id || !producto) volverConError("/admin/fotos", "No se encontró el producto.");
  const vuelta = volverA(datos, `/admin/productos/${id}`);
  const foto = archivoDe(datos, "foto");
  if (!foto) volverConError(vuelta, `Elige la foto de ${producto.nombre}.`);
  try {
    await guardarFotoDeProducto(id, foto.type, new Uint8Array(await foto.arrayBuffer()));
  } catch (error) {
    volverConError(vuelta, `La foto no se guardó: ${mensajeDe(error)}`);
  }
  volverConExito(vuelta, `Foto de «${producto.nombre}» cambiada: la web ya la enseña, centrada y sobre blanco.`);
}

export async function cambiarFotoDeVariante(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "variante_id");
  const variante = id ? await buscarVariante(id) : null;
  if (!id || !variante) volverConError("/admin/fotos", "No se encontró la marca o presentación.");
  const vuelta = volverA(datos, `/admin/productos/${variante.producto_id}`);
  const foto = archivoDe(datos, "foto");
  if (!foto) volverConError(vuelta, `Elige la foto de ${variante.nombre}.`);
  try {
    await guardarFotoDeVariante(id, foto.type, new Uint8Array(await foto.arrayBuffer()));
  } catch (error) {
    volverConError(vuelta, `La foto no se guardó: ${mensajeDe(error)}`);
  }
  volverConExito(vuelta, `Foto de «${variante.nombre}» cambiada: la web ya la enseña, centrada y sobre blanco.`);
}

/** La confirmación está en `/admin/productos/[id]/eliminar`. Uno ya vendido, comprado o contado no se borra: se esconde. */
export async function borrarProducto(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const producto = id ? await buscarProducto(id) : null;
  if (!id || !producto) volverConError("/admin/productos", "No se encontró el producto.");
  const resultado = await eliminarProducto(id);
  if (resultado === "con_movimientos") {
    volverConError(`/admin/productos/${id}`, `«${producto.nombre}» no se puede borrar: ya tiene ventas, compras o recuentos que lo nombran. Escóndelo de la web.`);
  }
  volverConExito("/admin/productos", `Producto «${producto.nombre}» borrado.`);
}

/** Crea en borrador los productos y los combos del catálogo inicial que falten. */
export async function prepararCatalogo(): Promise<void> {
  await exigirSesion();
  const { productos, ofertas } = await prepararCatalogoInicial();
  if (productos === 0 && ofertas === 0) volverConExito("/admin/productos", "El catálogo inicial ya estaba preparado: no faltaba nada.");
  volverConExito(
    "/admin/productos?estado=borrador",
    `Preparados ${productos} productos y ${ofertas} combos en borrador: sin precio y sin publicar. Completa los que vendas y actívalos; borra los que no.`,
  );
}

// ---------- Artículos: cada marca y presentación de un tipo de producto ----------

/**
 * Marca, presentación, contenido, descripción, costo y precio de un
 * artículo, del formulario. La marca es una de la lista o una nueva, que
 * se crea al guardar; hace falta la marca o la presentación.
 */
async function leerVariante(datos: FormData, origen: string): Promise<{ variante: DatosVariante; marcaNueva: string | null }> {
  const escrita = marcaEscrita(datos);
  const presentacion = presentacionEscrita(datos);
  const contenido = texto(datos, "contenido");
  if (!escrita && !presentacion && !contenido) {
    volverConError(origen, "Escribe la marca (o elígela de la lista), la presentación o las dos: «Guaralact», «Bolsa de 1 kg».");
  }
  const costo = numero(datos, "costo_usd");
  const precio = numero(datos, "precio_usd");
  for (const valor of [costo, precio]) {
    if (valor !== null && valor < 0) volverConError(origen, "Costo y precios no pueden ser negativos.");
  }
  const { marca, nueva } = await marcaPorNombre(escrita);
  // El código de barras no puede estar en dos artículos; al editar, el propio artículo no cuenta.
  const codigoBarras = limpiarCodigo(texto(datos, "codigo_barras"));
  if (codigoBarras) {
    const dueno = await duenoDelCodigo(codigoBarras);
    const propio = numero(datos, "variante_id");
    if (dueno && !(dueno.tipo === "variante" && dueno.id === propio)) volverConError(origen, `El código de barras ${codigoBarras} ya es de «${dueno.nombre}»: un código no puede estar en dos artículos.`);
  }
  return {
    variante: {
      marca_id: marca?.id ?? null,
      marca: marca?.nombre ?? "",
      presentacion,
      contenido,
      descripcion: texto(datos, "descripcion"),
      costo_usd: costo,
      precio_usd: precio,
      codigo_barras: codigoBarras,
      sku: limpiarSku(texto(datos, "sku")),
    },
    marcaNueva: nueva && marca ? marca.nombre : null,
  };
}

/** La foto de una variante, si viene en el formulario. */
async function ponerFotoDeVariante(datos: FormData, varianteId: number): Promise<string> {
  const foto = archivoDe(datos, "foto");
  if (!foto) return "";
  try {
    await guardarFotoDeVariante(varianteId, foto.type, new Uint8Array(await foto.arrayBuffer()));
    return " Con su foto.";
  } catch (error) {
    return ` La foto no se guardó: ${mensajeDe(error)}`;
  }
}

/**
 * Añade un artículo (una marca o presentación) a un tipo de producto. Si el
 * tipo se vendía hasta ahora sin separar artículos, lo que vendía pasa
 * antes a la lista (`pasarAArticulo`): así no desaparece de la web. Desde
 * «Agregar producto», el formulario trae también las otras categorías del
 * tipo, que se guardan con él.
 */
export async function guardarVariante(datos: FormData): Promise<void> {
  await exigirSesion();
  const productoId = numero(datos, "producto_id");
  const producto = productoId ? await buscarProducto(productoId) : null;
  if (!productoId || !producto) volverConError("/admin/productos", "No se encontró el producto.");
  const origen = volverA(datos, `/admin/productos/${producto.id}`);
  const { variante, marcaNueva } = await leerVariante(datos, origen);
  if (!variante.marca && !variante.presentacion && !variante.contenido && texto(datos, "tipo")) {
    volverConError(origen, `${producto.nombre} ya está: para añadirle un artículo di su marca (de la lista o una nueva), su presentación o su contenido.`);
  }
  const pasado = await pasarAArticulo(producto);
  const id = await crearVariante(producto, variante);
  const foto = await ponerFotoDeVariante(datos, id);
  // Desde «Agregar producto»: las casillas marcadas se suman a las categorías del tipo (quitarle una se hace en su ficha),
  // marcarlo destacado lo destaca, y el estado elegido se le aplica (así un borrador se publica al darle su primera marca).
  if (texto(datos, "categorias_del_tipo") === "1") {
    const marcadas = datos.getAll("categoria").map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
    const deAntes = await categoriasDeProducto(producto.id);
    await ponerCategorias(producto.id, [...new Set([...deAntes, ...marcadas])], producto.familia_id);
    if (texto(datos, "destacado") === "1" && !producto.destacado) {
      await actualizarProducto(producto.id, { ...producto, destacado: true, en_oferta: Boolean(producto.en_oferta) });
    }
  }
  const estadoPedido = texto(datos, "estado");
  const publicado = esEstadoDeProducto(estadoPedido) && estadoPedido !== estadoDeProducto(producto) ? estadoPedido : null;
  if (publicado) await ponerEstado(producto.id, publicado);
  const etiqueta = nombreDeVenta(producto.nombre, (await buscarVariante(id))?.nombre);
  const antes = pasado ? ` Lo que ya vendías de ${producto.nombre} pasó a la lista como un artículo más.` : "";
  const estadoAviso = publicado ? ` ${producto.nombre} queda ${NOMBRE_ESTADO_PRODUCTO[publicado].toLowerCase()}.` : "";
  volverConExito(
    `/admin/productos/${producto.id}#marcas`,
    `«${etiqueta}» añadido.${marcaNueva ? ` Marca «${marcaNueva}» creada.` : ""}${foto}${antes}${estadoAviso} La web ya lo enseña dentro de ${producto.nombre}.`,
  );
}

/**
 * «Agregar producto», en un solo formulario: si el tipo elegido es uno que
 * ya está, se le añade el artículo (marca, presentación, precio, foto); si
 * es «nuevo», se crea el tipo con todo lo escrito, como siempre.
 */
export async function agregarProducto(datos: FormData): Promise<void> {
  // El tipo viene del selector; un formulario de antes lo manda como `producto_id`.
  const tipo = texto(datos, "tipo") || texto(datos, "producto_id");
  if (!tipo || tipo === "nuevo") return guardarProducto(datos);
  datos.set("producto_id", tipo);
  datos.set("categorias_del_tipo", "1");
  if (!texto(datos, "volver_a")) datos.set("volver_a", `/admin/productos/nuevo?tipo=${encodeURIComponent(tipo)}`);
  return guardarVariante(datos);
}

export async function editarVariante(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "variante_id");
  const variante = id ? await buscarVariante(id) : null;
  const producto = variante ? await buscarProducto(variante.producto_id) : null;
  if (!id || !variante || !producto) volverConError("/admin/productos", "No se encontró la marca o presentación.");
  const { variante: nueva, marcaNueva } = await leerVariante(datos, `/admin/productos/${producto.id}`);
  await actualizarVariante(id, producto, nueva);
  const foto = await ponerFotoDeVariante(datos, id);
  const etiqueta = nombreDeVenta(producto.nombre, (await buscarVariante(id))?.nombre);
  volverConExito(`/admin/productos/${producto.id}#marcas`, `«${etiqueta}» guardado.${marcaNueva ? ` Marca «${marcaNueva}» creada.` : ""}${foto}`);
}

// ---------- Marcas ----------

export async function cambiarNombreDeMarca(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const marca = id ? await buscarMarca(id) : null;
  if (!id || !marca) volverConError("/admin/marcas", "No se encontró la marca.");
  const nombre = texto(datos, "nombre");
  const resultado = await renombrarMarca(id, nombre);
  if (resultado === "vacio") volverConError("/admin/marcas", "Escribe el nombre de la marca.");
  if (resultado === "ya_existe") volverConError("/admin/marcas", `Ya hay una marca «${nombre}». Si es la misma, únelas.`);
  volverConExito("/admin/marcas", `«${marca.nombre}» ahora se llama «${nombre.trim()}», también en sus artículos.`);
}

/** Une dos marcas que son la misma (por una errata): todo lo de una pasa a la otra. */
export async function juntarMarcas(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const destino = numero(datos, "destino");
  const [marca, otra] = await Promise.all([id ? buscarMarca(id) : null, destino ? buscarMarca(destino) : null]);
  if (!id || !destino || !marca || !otra) volverConError("/admin/marcas", "Elige con qué marca unirla.");
  const resultado = await unirMarcas(id, destino);
  if (resultado === "misma") volverConError("/admin/marcas", "Es la misma marca.");
  volverConExito("/admin/marcas", `«${marca.nombre}» unida a «${otra.nombre}»: sus artículos ya dicen «${otra.nombre}».`);
}

export async function borrarMarca(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const marca = id ? await buscarMarca(id) : null;
  if (!id || !marca) volverConError("/admin/marcas", "No se encontró la marca.");
  const resultado = await eliminarMarca(id);
  if (resultado === "en_uso") volverConError("/admin/marcas", `«${marca.nombre}» todavía tiene artículos: cámbialos de marca o únela con otra.`);
  volverConExito("/admin/marcas", `Marca «${marca.nombre}» borrada.`);
}

export async function alternarVariante(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "variante_id");
  const variante = id ? await buscarVariante(id) : null;
  if (!id || !variante) volverConError("/admin/productos", "No se encontró la marca o presentación.");
  const activa = texto(datos, "activo") === "1";
  await cambiarActivaVariante(id, activa);
  volverConExito(`/admin/productos/${variante.producto_id}`, activa ? `«${variante.nombre}» vuelve a estar en la web.` : `«${variante.nombre}» escondida: no sale en la web ni en las ventas.`);
}

export async function retirarFotoDeVariante(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "variante_id");
  const variante = id ? await buscarVariante(id) : null;
  if (!id || !variante) volverConError("/admin/productos", "No se encontró la marca o presentación.");
  await quitarFotoDeVariante(id);
  volverConExito(volverA(datos, `/admin/productos/${variante.producto_id}`), `Foto quitada de «${variante.nombre}».`);
}

/** Solo se borra la que no se vendió nunca: las notas nombran a las demás. */
export async function borrarVariante(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "variante_id");
  const variante = id ? await buscarVariante(id) : null;
  if (!id || !variante) volverConError("/admin/productos", "No se encontró la marca o presentación.");
  const resultado = await eliminarVariante(id);
  if (resultado === "con_ventas") {
    volverConError(`/admin/productos/${variante.producto_id}`, `«${variante.nombre}» ya está en alguna nota de venta: no se puede borrar. Escóndela y dejará de salir en la web y en las ventas.`);
  }
  volverConExito(`/admin/productos/${variante.producto_id}`, `«${variante.nombre}» eliminada.`);
}

export async function confirmarPrecios(): Promise<void> {
  await exigirSesion();
  await quitarPreciosDeEjemplo();
  volverConExito("/admin/productos", "Hecho. Los precios publicados se dan por tuyos.");
}

// ---------- Tasa del día ----------

export async function cambiarTasa(datos: FormData): Promise<void> {
  await exigirSesion();
  const tasa = numero(datos, "tasa");
  if (tasa === null || tasa <= 0) volverConError("/admin/productos", "Escribe la tasa: bolívares por dólar.");
  await guardarTasa(tasa, "manual");
  await ponerAvisoTasa(null);
  volverConExito("/admin/productos", "Tasa del día guardada. La web ya muestra los precios en bolívares con ella.");
}

/** Enciende o apaga que la tasa se traiga sola del BCV cada mañana. */
export async function alternarTasaAutomatica(datos: FormData): Promise<void> {
  await exigirSesion();
  const encender = texto(datos, "encender") === "1";
  await ponerTasaAutomatica(encender);
  volverConExito(
    "/admin/productos",
    encender
      ? "La tasa se traerá sola del BCV cada mañana."
      : "La tasa ya no se actualiza sola. Vale la que escribas tú.",
  );
}

/** El botón «Traer la del BCV ahora»: funciona aunque lo automático esté apagado. */
export async function traerTasaOficial(): Promise<void> {
  await exigirSesion();
  const resultado = await actualizarTasaOficial({ forzar: true });
  if (resultado.estado === "actualizada") {
    volverConExito(
      "/admin/productos",
      resultado.delLunes
        ? `Tasa del ${diaDeLaSemana(resultado.delLunes)} ${fechaCorta(resultado.delLunes)} puesta: ${resultado.valor} bolívares por dólar. Desde el viernes en la noche y el fin de semana vale la del lunes, como en los comercios.`
        : `Tasa del BCV puesta: ${resultado.valor} bolívares por dólar.`,
    );
  }
  if (resultado.estado === "se_queda") volverConExito("/admin/productos", `La tasa se queda en ${resultado.valor}: ${resultado.motivo}.`);
  const motivo = resultado.estado === "apagada" ? "la actualización está apagada" : resultado.motivo;
  volverConError("/admin/productos", `No se cambió la tasa: ${motivo}.`);
}

/** Publicar u ocultar un producto. Publicar un borrador lo saca del borrador. */
export async function alternarProducto(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const producto = id ? await buscarProducto(id) : null;
  if (!id || !producto) volverConError("/admin/productos", "No se encontró el producto.");
  const activo = texto(datos, "activo") === "1";
  if (activo && producto.combo_detal) volverConError(volverA(datos, `/admin/productos/${id}`), "Un combo del detal no se publica en la web, que es al mayor: se vende en la caja.");
  await cambiarActivo(id, activo);
  volverConExito(
    volverA(datos, "/admin/productos"),
    activo ? `«${producto.nombre}» publicado: ya sale en la web.` : `«${producto.nombre}» oculto: no sale en la web ni en las ventas.`,
  );
}

// ---------- Ventas ----------

/**
 * Guarda una venta como la nota de papel: por cada producto, las piezas si
 * se anotaron, los kilos (o cartones) y el precio en dólares, que se
 * escribe cada vez. Si algo no tiene sentido se vuelve al formulario con
 * lo escrito y el motivo; si solo es raro (un precio muy distinto del de
 * la lista), se pide confirmar.
 */
export async function guardarVenta(datos: FormData): Promise<void> {
  await exigirSesion();
  const clienteId = numero(datos, "cliente_id");
  const fecha = texto(datos, "fecha");
  // Una fila por producto; de los que tienen marcas o presentaciones, una por cada una.
  const [productos, variantes, existencias] = await Promise.all([listarProductos(true), listarVariantes(), existenciasPorClave()]);
  const vendibles = vendiblesDe(productos, variantes);

  // Con lo escrito en la dirección, el formulario vuelve relleno.
  const escrito = new URLSearchParams();
  for (const campo of ["cliente_id", "fecha", "entrega", "entrega_prevista", "nota"]) if (texto(datos, campo)) escrito.set(campo, texto(datos, campo));
  for (const v of vendibles) {
    for (const campo of ["piezas", "cantidad", "precio"]) {
      const valor = texto(datos, `${campo}_${v.clave}`);
      if (valor) escrito.set(`${campo}_${v.clave}`, valor);
    }
  }
  // La foto de la nota se aparca desde el principio: si el formulario vuelve con un aviso, no hay que repetirla.
  const { foto, mala: fotoMala } = await recogerFotoDeLaNota(datos);
  if (foto) escrito.set("foto_espera", String(foto.id));
  // Con el tipo escrito aparte, TypeScript sabe que después de `volver` no se sigue.
  const volver: (mensaje: string, casilla?: "confirmar" | "confirmar_nota") => never = (mensaje, casilla) => {
    if (casilla) escrito.set(casilla, "1");
    volverConError(`/admin/ventas/clasica?${escrito.toString()}`, mensaje);
  };

  if (!clienteId) volver("Elige un cliente.");
  const cliente = await buscarCliente(clienteId);
  if (!cliente) volver("No se encontró el cliente.");
  const malaFecha = revisarFecha(fecha, hoy());
  if (malaFecha) volver(malaFecha);

  const escritas: (LineaEscrita & { producto_id: number; variante_id: number | null })[] = [];
  for (const v of vendibles) {
    const inventario = existencias.get(v.clave);
    const linea = {
      producto_id: v.producto_id,
      variante_id: v.variante_id,
      producto: v.nombre,
      unidad: v.unidad,
      piezas: numero(datos, `piezas_${v.clave}`),
      cantidad: numero(datos, `cantidad_${v.clave}`),
      precio: numero(datos, `precio_${v.clave}`),
      precioDeLista: v.precio_usd,
      ultimoPrecio: null as number | null,
      // Lo que hay (si el inventario sigue este producto) y lo que suele pesar una pieza: para avisar si no cuadra.
      existencia: inventario?.seguido ? inventario.existencia : null,
      pesoTipico: inventario?.pesoPorPieza ?? null,
    };
    if (!lineaRellena(linea)) continue;
    linea.ultimoPrecio = await ultimoPrecioAlCliente(clienteId, v.producto_id, v.variante_id);
    escritas.push(linea);
  }

  const revision = revisarVenta(escritas);
  if (revision.errores.length > 0) volver(revision.errores.join(" "));
  const lineas: LineaVenta[] = escritas.map((l) => ({
    producto_id: l.producto_id,
    variante_id: l.variante_id,
    cantidad: l.cantidad!,
    precio_unitario_usd: l.precio!,
    piezas: l.piezas,
  }));
  // La misma venta anotada hace un momento es casi siempre el botón pulsado dos veces: se pregunta antes de guardar.
  if (texto(datos, "confirmar") !== "1") {
    const igual = await ventaRepetidaReciente(clienteId, fecha, lineas);
    if (igual) {
      volver(
        `Hace un momento registraste una venta igual a esta: la nota ${numeroDeNota(igual.id)}, con los mismos productos, cantidades y precios, y ya está guardada. Si de verdad son dos ventas, marca «Lo escrito es correcto» y guarda otra vez.`,
        "confirmar",
      );
    }
  }
  if (revision.avisos.length > 0 && texto(datos, "confirmar") !== "1") {
    volver(`${revision.avisos.join(" ")} Si es así, marca «Lo escrito es correcto» y guarda otra vez.`, "confirmar");
  }
  // El mismo total que calcula `crearVenta`, para compararlo con el de la nota.
  const total = redondear(lineas.reduce((s, l) => s + l.cantidad * l.precio_unitario_usd, 0));

  // Lo que se lleva al cliente queda por entregar y entra en el despacho.
  // La entrega se elige a mano: si ya se entregó, va con la foto de la nota firmada; si no, con el día previsto.
  const entrega = texto(datos, "entrega");
  if (entrega !== "local" && entrega !== "despacho") volver("Elige si ya la entregaste o si queda por entregar.");
  const porEntregar = entrega === "despacho";
  const entregaPrevista = texto(datos, "entrega_prevista");
  let lectura: Lectura = { nota: null, intentada: false };
  let reparos: string[] = [];
  // «Ya la entregué» con un día previsto de entrega no puede ser: una de las dos cosas está mal.
  if (!porEntregar && entregaPrevista) {
    volver(
      `Marcaste «Sí, ya la entregué» y a la vez pusiste un día previsto de entrega (${fechaCorta(entregaPrevista)}). Si ya la entregaste, borra ese día; si queda por entregar, elige «No, queda por entregar».`,
    );
  }
  if (!porEntregar) {
    if (fotoMala) volver(fotoMala);
    if (!foto) volver(SIN_FOTO);
    // La foto se lee y se coteja con el pedido línea a línea: si no es la nota, o algo no cuadra, se avisa antes de guardar.
    lectura = await leerLaNota(foto, vendibles);
    const anotadas = escritas.map((l) => ({
      clave: claveDe(l.producto_id, l.variante_id),
      nombre: l.producto,
      unidad: l.unidad,
      piezas: l.piezas,
      cantidad: l.cantidad!,
      precio: l.precio!,
      importe: redondear(l.cantidad! * l.precio!),
    }));
    reparos = lectura.nota ? compararNota(lectura.nota, { fecha, total, lineas: anotadas, cliente: await clienteParaCotejar(cliente) }) : [];
    if (reparos.length > 0 && texto(datos, "confirmar_nota") !== "1") volver(avisoDeLaNota(reparos, "guarda otra vez"), "confirmar_nota");
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(entregaPrevista) || Number.isNaN(new Date(entregaPrevista + "T00:00:00Z").getTime())) {
    volver("Escribe el día previsto de entrega, para que el resumen te lo recuerde.");
  } else if (entregaPrevista < fecha) {
    volver("El día previsto de entrega no puede ser antes de la fecha de la nota.");
  } else if (entregaPrevista > sumarDias(hoy(), 30) && texto(datos, "confirmar") !== "1") {
    volver(`El día previsto de entrega (${fechaCorta(entregaPrevista)}) está a más de un mes. Si es así, marca «Lo escrito es correcto» y guarda otra vez.`, "confirmar");
  }

  let ventaId = 0;
  try {
    // La nota va con la tasa del día de la nota, aunque se registre días después.
    const tasa = await tasaEnFecha(fecha);
    ventaId = await crearVenta(clienteId, fecha, lineas, texto(datos, "nota"), tasa?.valor ?? null, porEntregar, porEntregar ? entregaPrevista : null);
    if (!porEntregar && foto) await guardarFotoDeLaNota(foto, clienteId, ventaId);
    else if (foto) await olvidarFotoEnEspera(foto.id);
    await aprenderDeLaNota(lectura, cliente);
  } catch (error) {
    // Si la venta ya entró y solo falló la foto, no se vuelve al formulario: se anotaría dos veces.
    if (ventaId) volverConExito(`/admin/ventas/${ventaId}/nota`, `Venta registrada, pero la foto de la nota no se guardó: ${mensajeDe(error)} Súbela desde la ficha del cliente.`);
    volver(mensajeDe(error));
  }
  // A la nota de entrega, para mandarla o imprimirla en el momento.
  volverConExito(
    `/admin/ventas/${ventaId}/nota`,
    porEntregar
      ? "Venta registrada. Queda por entregar: ya está en el despacho y en el resumen."
      : `Venta registrada con la foto de la nota firmada.${comentarioDeLaLectura(lectura, reparos)}`,
  );
}

/**
 * Marca un pedido como entregado, o lo devuelve al despacho si se marcó
 * por error. Se llama desde la ruta de despacho y desde la nota.
 */
export async function cambiarEntrega(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const venta = id ? await buscarVenta(id) : null;
  if (!id || !venta) volverConError("/admin/despacho", "No se encontró la venta.");

  const entregada = texto(datos, "entregada") === "1";
  const destino = volverA(datos, `/admin/ventas/${id}/nota`);
  // Entregar es entregar con la nota firmada: sin su foto no se marca.
  const { foto, mala } = await recogerFotoDeLaNota(datos);
  let lectura: Lectura = { nota: null, intentada: false };
  let reparos: string[] = [];
  if (entregada) {
    if (mala) volverConError(destino, mala);
    if (!foto) volverConError(destino, SIN_FOTO);
    const [productos, variantes] = await Promise.all([listarProductos(true), listarVariantes()]);
    lectura = await leerLaNota(foto, vendiblesDe(productos, variantes));
    const anotadas = venta.lineas.map((l) => ({
      clave: claveDe(l.producto_id, l.variante_id ?? null),
      nombre: l.producto_nombre,
      unidad: l.unidad,
      piezas: l.piezas,
      cantidad: Number(l.cantidad),
      precio: Number(l.precio_unitario_usd),
      importe: Number(l.subtotal_usd),
    }));
    const cliente = await buscarCliente(venta.cliente_id);
    reparos = lectura.nota
      ? compararNota(lectura.nota, { fecha: venta.fecha, total: venta.total_usd, lineas: anotadas, cliente: cliente ? await clienteParaCotejar(cliente) : undefined })
      : [];
    if (reparos.length > 0 && texto(datos, "confirmar_nota") !== "1") {
      // A la nota, que enseña la foto ya guardada y la casilla para confirmar, y sabe adónde volver después.
      volverConError(
        `/admin/ventas/${id}/nota?foto_espera=${foto.id}&confirmar_nota=1&volver_a=${encodeURIComponent(destino)}`,
        avisoDeLaNota(reparos, "vuelve a marcarla entregada"),
      );
    }
  }
  await marcarEntrega(id, entregada);
  if (entregada && foto) await guardarFotoDeLaNota(foto, venta.cliente_id, id);
  else if (foto) await olvidarFotoEnEspera(foto.id);
  if (entregada && lectura.nota?.cliente?.nombre) {
    const cliente = await buscarCliente(venta.cliente_id);
    if (cliente) await aprenderDeLaNota(lectura, cliente);
  }
  volverConExito(
    destino,
    entregada
      ? `Nota ${numeroDeNota(id)} entregada a ${venta.cliente_nombre}, con su foto guardada.${comentarioDeLaLectura(lectura, reparos)}`
      : `La nota ${numeroDeNota(id)} vuelve a estar por entregar.`,
  );
}

/**
 * Borrar es la única forma de corregir una venta mal anotada: no hay
 * edición, se borra y se vuelve a registrar bien. La confirmación está en
 * `/admin/ventas/[id]/eliminar`, que es quien llama a esta acción.
 */
export async function borrarVenta(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const venta = id ? await buscarVenta(id) : null;
  if (!id || !venta) volverConError("/admin/ventas", "No se encontró la venta.");
  // Una factura emitida es un documento fiscal: la venta no se borra mientras la tenga vigente.
  const factura = await facturaVigenteDeVenta(id);
  if (factura) {
    volverConError(`/admin/ventas/${id}/nota`, `Esta venta tiene la factura N.º ${numeroDeFactura(factura.numero)} emitida: anúlala primero desde la factura (sale una nota de crédito) y después borra la venta.`);
  }

  // Los pagos que se cobraron con ella en la caja se van con ella: si no, el cliente quedaría con dinero a favor de una venta que no existe.
  const pagosDeLaCaja = await pagosDeVenta(id);
  for (const p of pagosDeLaCaja) await eliminarPago(p.id);
  await eliminarVenta(id);
  volverConExito(
    `/admin/clientes/${venta.cliente_id}`,
    pagosDeLaCaja.length > 0 ? `Venta eliminada, con ${pagosDeLaCaja.length === 1 ? "el pago que se cobró" : `los ${pagosDeLaCaja.length} pagos que se cobraron`} con ella en la caja.` : "Venta eliminada.",
  );
}

// ---------- Pagos ----------

/**
 * Registra un abono. La captura del pago (obligatoria con pago móvil,
 * transferencia, Zelle y Binance) se guarda con el abono; lo que se lee de
 * ella y lo que se comprueba está en `revisarPago`.
 */
export async function guardarPago(datos: FormData): Promise<void> {
  await exigirSesion();
  const origen = volverA(datos, "/admin/pagos");
  const p = await revisarPago(datos, origen, { campoId: "cliente_id", sinId: "Elige un cliente.", comprobanteObligatorio: true, nombre: "abono", boton: "Registrar abono" });
  const clienteId = p.id;
  // El mismo abono anotado hace un momento es casi siempre el botón pulsado dos veces: se pregunta antes de guardar.
  if (texto(datos, "confirmar_repetido") !== "1") {
    const igual = await pagoRepetidoReciente({ cliente_id: clienteId, fecha: p.fecha, metodo: p.metodo, moneda: p.moneda, monto: p.monto });
    if (igual) {
      p.volver(
        `Hace un momento registraste un abono igual a este (${usd(igual.monto_usd)} el ${fechaCorta(igual.fecha)}): casi siempre es el botón pulsado dos veces, y ya está guardado. Si de verdad son dos abonos, marca «Sí, es otro abono» y guarda otra vez.`,
        "error",
        "confirmar_repetido",
      );
    }
  }

  let pagoId = 0;
  let delBanco = "";
  let acomodo: Acomodo | null = null;
  try {
    ({ id: pagoId, acomodo } = await registrarAbono({
      cliente_id: clienteId,
      fecha: p.fecha,
      metodo: p.metodo,
      moneda: p.moneda,
      monto: p.monto,
      tasa: p.tasa,
      referencia: texto(datos, "referencia"),
      nota: texto(datos, "nota"),
    }));
    if (p.foto) await pasarFotoAAdjuntos(p.foto.id, clienteId, null, `Captura del abono del ${fechaCorta(p.fecha)}`, pagoId);
    // Si este pago ya entró del banco, se unen: no se cuenta dos veces.
    delBanco = await unirPagoConElBanco(pagoId).catch(() => "");
  } catch (error) {
    // Si el abono ya entró y solo falló la captura, no se vuelve al formulario: se anotaría dos veces.
    if (pagoId) volverConExito(`/admin/clientes/${clienteId}`, `Abono registrado, pero la captura no se guardó: ${mensajeDe(error)}`);
    p.volver(mensajeDe(error));
  }
  const centimos = acomodo
    ? ` Pagó ${lasNotasDel(acomodo.fechas)}: vale ${usd(acomodo.usd)} (a la tasa daba ${usd(acomodo.antes)}), sin céntimos colgando.`
    : "";
  volverConExito(`/admin/clientes/${clienteId}`, `Abono registrado${p.foto ? " con su captura" : ""}.${p.notaDeTasa}${centimos}${comentarioDeLaCaptura(p)}${delBanco} Abajo, en Abonos, puedes mandarle el recibo.`);
}

/** Igual que `borrarVenta`: la confirmación está en `/admin/pagos/[id]/eliminar`. */
export async function borrarPago(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const pago = id ? await buscarPago(id) : null;
  if (!id || !pago) volverConError("/admin/pagos", "No se encontró el pago.");

  await eliminarPago(id);
  volverConExito(`/admin/clientes/${pago.cliente_id}`, "Abono eliminado.");
}

// ---------- Reseñas ----------

export async function guardarResena(datos: FormData): Promise<void> {
  await exigirSesion();
  // Se escribe en Reseñas o en la ficha del producto: se vuelve a donde se escribió.
  const vuelta = volverA(datos, "/admin/resenas");
  // De un producto («3») o, si tiene marcas, de una de ellas («1-7»): cada marca tiene sus propias reseñas.
  const [delProducto, deLaMarca] = (texto(datos, "clave") || texto(datos, "producto_id")).split("-");
  const productoId = Number(delProducto) || 0;
  const varianteId = deLaMarca ? Number(deLaMarca) || 0 : null;
  const producto = productoId ? await buscarProducto(productoId) : null;
  const variante = varianteId ? await buscarVariante(varianteId) : null;
  if (!producto || (varianteId !== null && (!variante || variante.producto_id !== producto.id))) {
    volverConError(vuelta, "Elige de qué producto es la reseña.");
  }
  const nombre = nombreDeVenta(producto.nombre, variante?.nombre);

  const lectura = leerResena({ autor: texto(datos, "autor"), detalle: texto(datos, "detalle"), texto: texto(datos, "texto") });
  if (!lectura.valida) volverConError(vuelta, lectura.motivo);

  // La casilla dice que el cliente dio permiso para salir con su nombre.
  // Sin ella la reseña se guarda, pero escondida hasta tener el permiso.
  const conPermiso = texto(datos, "permiso") === "1";
  const id = await crearResena(producto.id, variante?.id ?? null, lectura.datos, conPermiso);
  const foto = archivoDe(datos, "foto");
  if (foto) {
    try {
      await guardarFotoDeResena(id, foto.type, new Uint8Array(await foto.arrayBuffer()));
    } catch (error) {
      // La reseña ya está guardada; solo falta la foto, y se dice.
      volverConError(vuelta, `Reseña guardada, pero sin la foto: ${mensajeDe(error)}`);
    }
  }
  volverConExito(
    vuelta,
    conPermiso
      ? `Reseña de ${lectura.datos.autor} guardada. Ya sale en la página de «${nombre}».`
      : `Reseña de ${lectura.datos.autor} guardada, escondida: falta el permiso del cliente. Cuando te lo dé, pulsa «Ya me dio permiso: publicar».`,
  );
}

/**
 * Publica una reseña o la esconde sin borrarla. Publicar es afirmar que el
 * cliente dio su permiso: el botón lo dice y queda anotado.
 */
export async function alternarResena(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const resena = id ? await buscarResena(id) : null;
  if (!id || !resena) volverConError("/admin/resenas", "No se encontró la reseña.");
  if (resena.de_ejemplo) volverConError(volverA(datos, "/admin/resenas"), "Una reseña de ejemplo no se publica: no la dijo ningún cliente.");

  if (texto(datos, "publicada") === "1") {
    await publicarResena(id);
    volverConExito(volverA(datos, "/admin/resenas"), `Reseña de ${resena.autor} publicada.`);
  }
  await esconderResena(id);
  volverConExito(volverA(datos, "/admin/resenas"), "Reseña escondida. No se borró.");
}

/** Pone o cambia la foto de una reseña que ya existe. */
export async function cambiarFotoDeResena(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const resena = id ? await buscarResena(id) : null;
  if (!id || !resena) volverConError("/admin/resenas", "No se encontró la reseña.");
  const foto = archivoDe(datos, "foto");
  if (!foto) volverConError(volverA(datos, "/admin/resenas"), "Elige una foto.");
  try {
    await guardarFotoDeResena(id, foto.type, new Uint8Array(await foto.arrayBuffer()));
  } catch (error) {
    volverConError(volverA(datos, "/admin/resenas"), mensajeDe(error));
  }
  volverConExito(volverA(datos, "/admin/resenas"), `Foto puesta en la reseña de ${resena.autor}.`);
}

export async function retirarFotoDeResena(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const resena = id ? await buscarResena(id) : null;
  if (!id || !resena) volverConError("/admin/resenas", "No se encontró la reseña.");
  await quitarFotoDeResena(id);
  volverConExito(volverA(datos, "/admin/resenas"), "Foto quitada. La reseña se queda.");
}

/** La confirmación está en `/admin/resenas/[id]/eliminar`. */
export async function borrarResena(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const resena = id ? await buscarResena(id) : null;
  if (!id || !resena) volverConError("/admin/resenas", "No se encontró la reseña.");

  await eliminarResena(id);
  volverConExito("/admin/resenas", "Reseña eliminada.");
}

/** Reseñas de muestra para ver cómo queda la página. Solo las ve el dueño. */
export async function cargarResenasDeEjemplo(): Promise<void> {
  await exigirSesion();
  const puestas = await ponerResenasDeEjemplo();
  volverConExito("/admin/resenas", `Puestas ${puestas} reseñas de ejemplo. Solo las ves tú; tus clientes no.`);
}

export async function retirarResenasDeEjemplo(): Promise<void> {
  await exigirSesion();
  const quitadas = await quitarResenasDeEjemplo();
  volverConExito("/admin/resenas", `Quitadas ${quitadas} reseñas de ejemplo. Las tuyas siguen donde estaban.`);
}

// ---------- Copias ----------

export async function copiarAhora(): Promise<void> {
  await exigirSesion();
  let tamano = 0;
  try {
    tamano = (await guardarCopiaNube()).tamano;
  } catch (error) {
    volverConError("/admin", mensajeDe(error));
  }
  volverConExito("/admin", `Copia guardada en la nube (${Math.round(tamano / 1024)} KB).`);
}

// ---------- Adjuntos (fotos de las notas) ----------

export async function subirAdjunto(datos: FormData): Promise<void> {
  await exigirSesion();
  const clienteId = numero(datos, "cliente_id");
  const cliente = clienteId ? await buscarCliente(clienteId) : null;
  if (!clienteId || !cliente) volverConError("/admin/clientes", "No se encontró el cliente.");
  // Se sube desde la ficha del cliente o desde la nota de una venta: se vuelve a donde se subió.
  const ficha = volverA(datos, `/admin/clientes/${clienteId}`);

  const archivo = datos.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) volverConError(ficha, "Elige una foto de la nota.");

  const ventaId = numero(datos, "venta_id");
  const venta = ventaId ? await buscarVenta(ventaId) : null;
  if (ventaId && (!venta || venta.cliente_id !== clienteId)) {
    volverConError(ficha, "Esa venta no es de este cliente.");
  }

  try {
    await guardarAdjunto({
      cliente_id: clienteId,
      venta_id: venta ? venta.id : null,
      descripcion: texto(datos, "descripcion"),
      tipo: archivo.type,
      contenido: new Uint8Array(await archivo.arrayBuffer()),
    });
  } catch (error) {
    volverConError(ficha, mensajeDe(error));
  }
  volverConExito(ficha, "Foto guardada.");
}

export async function borrarAdjunto(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const adjunto = id ? await buscarAdjunto(id) : null;
  if (!id || !adjunto) volverConError("/admin/clientes", "No se encontró la foto.");

  await eliminarAdjunto(id);
  volverConExito(`/admin/clientes/${adjunto.cliente_id}`, "Foto eliminada.");
}

// ---------- Familias ----------

/** Nombre, descripción, icono, orden y si está activa, del formulario de una familia. */
async function leerFamilia(datos: FormData, volver: (mensaje: string) => never): Promise<DatosFamilia> {
  const nombre = texto(datos, "nombre");
  if (!nombre) volver("La familia necesita un nombre («Burger», «Bebidas»).");
  const orden = numero(datos, "orden");
  if (orden !== null && (!Number.isInteger(orden) || orden < 0 || orden > 999)) volver("El orden es un número entero: 1 sale primero.");
  return {
    nombre,
    descripcion: texto(datos, "descripcion"),
    icono: iconoDe(texto(datos, "icono")),
    orden: orden ?? (await siguienteOrden()),
    activa: texto(datos, "activa") === "1",
    coleccion: texto(datos, "coleccion") === "1",
  };
}

async function ponerPortadaDeFamilia(datos: FormData, id: number): Promise<string> {
  const portada = archivoDe(datos, "portada");
  if (!portada) return "";
  try {
    await guardarFotoDeFamilia(id, portada.type, new Uint8Array(await portada.arrayBuffer()));
    return " Con su portada.";
  } catch (error) {
    return ` La portada no se guardó: ${mensajeDe(error)}`;
  }
}

export async function guardarFamilia(datos: FormData): Promise<void> {
  await exigirSesion();
  const origen = volverA(datos, "/admin/familias");
  const familia = await leerFamilia(datos, (mensaje) => volverConError(origen, mensaje));
  if (await buscarFamiliaPorNombre(familia.nombre)) volverConError(origen, `Ya hay una familia «${familia.nombre}».`);
  const id = await crearFamilia(familia);
  const portada = await ponerPortadaDeFamilia(datos, id);
  volverConExito(origen, `Familia «${familia.nombre}» creada.${portada} Ya se puede elegir al crear o editar un producto.`);
}

export async function editarFamilia(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const actual = id ? await buscarFamilia(id) : null;
  if (!id || !actual) volverConError("/admin/familias", "No se encontró la familia.");
  const familia = await leerFamilia(datos, (mensaje) => volverConError("/admin/familias", mensaje));
  const otra = await buscarFamiliaPorNombre(familia.nombre);
  if (otra && otra.id !== id) volverConError("/admin/familias", `Ya hay otra familia «${familia.nombre}».`);
  await actualizarFamilia(id, familia);
  const portada = await ponerPortadaDeFamilia(datos, id);
  volverConExito("/admin/familias", `Familia «${familia.nombre}» guardada.${portada}`);
}

export async function alternarFamilia(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const familia = id ? await buscarFamilia(id) : null;
  if (!id || !familia) volverConError("/admin/familias", "No se encontró la familia.");
  const activa = texto(datos, "activa") === "1";
  await cambiarActivaFamilia(id, activa);
  volverConExito(
    "/admin/familias",
    activa ? `«${familia.nombre}» vuelve a salir en la web.` : `«${familia.nombre}» escondida: su página y su tarjeta no salen. Sus productos siguen en la web.`,
  );
}

export async function retirarPortadaDeFamilia(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const familia = id ? await buscarFamilia(id) : null;
  if (!id || !familia) volverConError("/admin/familias", "No se encontró la familia.");
  await quitarFotoDeFamilia(id);
  volverConExito(volverA(datos, "/admin/familias"), `Portada quitada de «${familia.nombre}».`);
}

/** Solo la portada de una familia, desde la galería de Fotos: se recorta en 4:3 como todas. */
export async function cambiarPortadaDeFamilia(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const familia = id ? await buscarFamilia(id) : null;
  if (!id || !familia) volverConError("/admin/fotos", "No se encontró la familia.");
  const vuelta = volverA(datos, "/admin/familias");
  const portada = archivoDe(datos, "portada");
  if (!portada) volverConError(vuelta, `Elige la portada de ${familia.nombre}.`);
  try {
    await guardarFotoDeFamilia(id, portada.type, new Uint8Array(await portada.arrayBuffer()));
  } catch (error) {
    volverConError(vuelta, `La portada no se guardó: ${mensajeDe(error)}`);
  }
  volverConExito(vuelta, `Portada de «${familia.nombre}» cambiada.`);
}

/** La confirmación está en `/admin/familias/[id]/eliminar`: si tiene productos, ahí se elige a qué familia pasan. */
export async function borrarFamilia(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const familia = id ? await buscarFamilia(id) : null;
  if (!id || !familia) volverConError("/admin/familias", "No se encontró la familia.");
  const pasarA = numero(datos, "pasar_a");
  const resultado = await eliminarFamilia(id, pasarA);
  if (resultado === "falta_destino") volverConError(`/admin/familias/${id}/eliminar`, "Elige a qué familia pasan sus productos antes de borrarla.");
  const destino = pasarA ? await buscarFamilia(pasarA) : null;
  volverConExito("/admin/familias", `Familia «${familia.nombre}» borrada.${destino ? ` Sus productos pasaron a «${destino.nombre}».` : ""}`);
}

// ---------- Ofertas y combos ----------

/** Una fecha aaaa-mm-dd o nada. */
function fechaDelFormulario(datos: FormData, campo: string, volver: (mensaje: string) => never): string | null {
  const valor = texto(datos, campo);
  if (!valor) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor) || Number.isNaN(new Date(valor + "T00:00:00Z").getTime())) volver("Revisa las fechas de la oferta.");
  return valor;
}

export async function guardarOferta(datos: FormData): Promise<void> {
  await exigirSesion();
  const nombre = texto(datos, "nombre");
  if (!nombre) volverConError("/admin/ofertas", "La oferta necesita un nombre («Pack Burger»).");
  const id = await crearOferta({
    nombre,
    descripcion: texto(datos, "descripcion"),
    precio_usd: null,
    desde: null,
    hasta: null,
    estado: "borrador",
    orden: (await listarOfertas()).length + 1,
  });
  volverConExito(`/admin/ofertas/${id}`, `Oferta «${nombre}» creada en borrador. Elige lo que lleva, ponle precio y fechas, y actívala.`);
}

export async function editarOferta(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const oferta = id ? await buscarOferta(id) : null;
  if (!id || !oferta) volverConError("/admin/ofertas", "No se encontró la oferta.");
  const origen = `/admin/ofertas/${id}`;
  const volver: (mensaje: string) => never = (mensaje) => volverConError(origen, mensaje);
  const nombre = texto(datos, "nombre");
  if (!nombre) volver("La oferta necesita un nombre.");
  const precio = numero(datos, "precio_usd");
  if (precio !== null && precio < 0) volver("El precio no puede ser negativo.");
  const desde = fechaDelFormulario(datos, "desde", volver);
  const hasta = fechaDelFormulario(datos, "hasta", volver);
  if (desde && hasta && hasta < desde) volver("La oferta no puede acabar antes de empezar.");
  const estado = texto(datos, "estado");
  if (!esEstadoDeOferta(estado)) volver("Elige el estado de la oferta.");
  const productos = datos
    .getAll("producto")
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0)
    .map((productoId) => ({ producto_id: productoId, cantidad: texto(datos, `cantidad_${productoId}`).slice(0, 40) }));
  await actualizarOferta(id, { nombre, descripcion: texto(datos, "descripcion"), precio_usd: precio, desde, hasta, estado, orden: numero(datos, "orden") ?? oferta.orden }, productos);
  const aviso =
    estado === "activa" && productos.length === 0
      ? " Ojo: está activa y no lleva ningún producto."
      : estado === "activa" && precio === null
        ? " Está activa sin precio: la web dice «consulta el precio»."
        : "";
  volverConExito(origen, `Oferta «${nombre}» guardada.${aviso}`);
}

/** La confirmación está en `/admin/ofertas/[id]/eliminar`. */
export async function borrarOferta(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const oferta = id ? await buscarOferta(id) : null;
  if (!id || !oferta) volverConError("/admin/ofertas", "No se encontró la oferta.");
  await eliminarOferta(id);
  volverConExito("/admin/ofertas", `Oferta «${oferta.nombre}» borrada.`);
}

// ---------- Avisos y seguimiento de clientes ----------

/** Un aviso de prueba a los teléfonos con los avisos activados, desde la campanita. */
export async function probarAviso(): Promise<void> {
  await exigirSesion();
  const r = await empujarAviso(avisoDePrueba(negocio.nombreCorto));
  if (r.telefonos === 0) volverConError("/admin/avisos", "Ningún teléfono tiene los avisos activados todavía: actívalos arriba, en este teléfono.");
  if (r.enviados === 0) {
    volverConError(
      "/admin/avisos",
      `No se pudo mandar el aviso a ${r.fallidos === 1 ? "este teléfono" : `${r.fallidos} teléfonos`}. Si el teléfono quitó el permiso, desactiva los avisos y vuelve a activarlos.`,
    );
  }
  volverConExito(
    "/admin/avisos",
    `Aviso de prueba mandado a ${r.enviados === 1 ? "1 teléfono" : `${r.enviados} teléfonos`}${r.fallidos ? `; ${r.fallidos} no respondió` : ""}. Tiene que haber llegado como una notificación.`,
  );
}

/** «Lo llamé hoy», «Lo visité»: deja anotado el trato con el cliente, para el estudio de clientes. */
export async function anotarContactoAccion(datos: FormData): Promise<void> {
  await exigirSesion();
  const clienteId = numero(datos, "cliente_id");
  const cliente = clienteId ? await buscarCliente(clienteId) : null;
  if (!clienteId || !cliente) volverConError("/admin/clientes/seguimiento", "No se encontró el cliente.");
  const vuelta = volverA(datos, `/admin/clientes/${clienteId}#seguimiento`);
  const tipo = texto(datos, "tipo") || "llamada";
  if (!esTipoDeContacto(tipo)) volverConError(vuelta, "Elige qué trato fue.");
  const fecha = texto(datos, "fecha") || hoy();
  const malaFecha = revisarFecha(fecha, hoy());
  if (malaFecha) volverConError(vuelta, malaFecha);
  await anotarContacto(clienteId, fecha, tipo, texto(datos, "nota"));
  volverConExito(vuelta, `Anotado: ${TIPOS_DE_CONTACTO[tipo].toLowerCase()} a ${cliente.rotulo} el ${fechaCorta(fecha)}.`);
}

// ---------- La caja (punto de venta), los códigos de barras y los precios especiales ----------

/**
 * La venta desde la caja (Registrar venta): llega entera en un JSON que
 * arma la pantalla (cliente, fecha, líneas, cómo paga, entrega) más la foto
 * de la nota firmada si la hay. Se revisa con las mismas reglas del
 * formulario de siempre (`revisarVenta`: cantidades, precios raros, piezas;
 * la venta repetida; la foto leída y cotejada) y con las de la caja (los
 * pagos y el tope del inventario). Lo que no cuadra vuelve a la caja con el
 * motivo y el carrito intacto; si está bien, sale el ticket (si pagó algo)
 * o la nota (si quedó pendiente).
 */
export async function guardarVentaPos(datos: FormData): Promise<void> {
  await exigirSesion();
  let cruda: Partial<VentaDelPos> = {};
  try {
    cruda = JSON.parse(texto(datos, "venta") || "{}") as Partial<VentaDelPos>;
  } catch {
    volverConError("/admin/ventas", "La venta llegó mal armada: inténtalo otra vez.");
  }
  const venta: VentaDelPos = {
    clave_pos: String(cruda.clave_pos ?? "").slice(0, 60),
    cliente_id: Number(cruda.cliente_id) || 0,
    fecha: String(cruda.fecha ?? "").slice(0, 10),
    cajero: String(cruda.cajero ?? "").slice(0, 60),
    descuento_usd: Number(cruda.descuento_usd) || 0,
    nota: String(cruda.nota ?? "").slice(0, 300),
    modo: cruda.modo === "parte" || cruda.modo === "credito" ? cruda.modo : "ahora",
    entrega: cruda.entrega === "despacho" ? "despacho" : "ahora",
    // (si no se eligió ninguna, se avisa más abajo, antes de guardar)
    entrega_prevista: String(cruda.entrega_prevista ?? "").slice(0, 10),
    dias_credito: cruda.dias_credito === null || cruda.dias_credito === undefined || !Number.isFinite(Number(cruda.dias_credito)) ? null : leerDiasDeCredito(Number(cruda.dias_credito)),
    confirmar: cruda.confirmar === true,
    confirmar_nota: cruda.confirmar_nota === true,
    facturar: cruda.facturar === true,
    comprador: {
      documento: String(cruda.comprador?.documento ?? "").slice(0, 30),
      nombre: limpiarNombreDeComprador(String(cruda.comprador?.nombre ?? "")),
    },
    local: cruda.local === true,
    cliente_de_la_nota: Number(cruda.cliente_de_la_nota) || null,
    pedido_web: Number(cruda.pedido_web) > 0 ? Math.floor(Number(cruda.pedido_web)) : null,
    lineas: (Array.isArray(cruda.lineas) ? cruda.lineas : []).map((l) => ({
      clave: String(l.clave ?? ""),
      producto_id: Number(l.producto_id) || 0,
      variante_id: l.variante_id ? Number(l.variante_id) : null,
      nombre: String(l.nombre ?? "").slice(0, 120),
      unidad: l.unidad === "kg" || l.unidad === "carton" ? l.unidad : "unidad",
      cantidad: Number(l.cantidad),
      precio_usd: Number(l.precio_usd),
      piezas: l.piezas ? Number(l.piezas) : null,
    })),
    pagos: (Array.isArray(cruda.pagos) ? cruda.pagos : []).map((p) => ({ metodo: p.metodo, monto_usd: Number(p.monto_usd), referencia: String(p.referencia ?? "").slice(0, 60) })),
  };

  // Con lo que vuelve en la dirección, la caja conserva el carrito y enseña la casilla que toque.
  const escrito = new URLSearchParams();
  if (venta.clave_pos) escrito.set("clave", venta.clave_pos);
  // La foto de la nota se aparca desde el principio: si la caja vuelve con un aviso, no hay que repetirla.
  const { foto, mala: fotoMala } = await recogerFotoDeLaNota(datos);
  if (foto) escrito.set("foto_espera", String(foto.id));
  const volver: (mensaje: string, casilla?: "confirmar" | "confirmar_nota") => never = (mensaje, casilla) => {
    if (casilla) escrito.set(casilla, "1");
    volverConError(`/admin/ventas?${escrito.toString()}`, mensaje);
  };
  // Si esta misma venta ya entró (el botón dos veces, la página recargada), es esa: a su nota. Pero si con la misma
  // clave llega otro carrito (el navegador volvió atrás a la pantalla ya usada y se cambió lo que había), es una venta nueva.
  const yaEntro = venta.clave_pos ? await buscarVentaPorClavePos(venta.clave_pos) : null;
  if (yaEntro && (await esLaMismaVenta(yaEntro, venta))) {
    if (foto) await olvidarFotoEnEspera(foto.id);
    volverConExito(`/admin/ventas/${yaEntro.id}/nota?vendida=${encodeURIComponent(venta.clave_pos)}`, "Esa venta ya estaba registrada: esta es su nota.");
  }
  if (yaEntro) {
    venta.clave_pos = `${venta.clave_pos}-${Date.now().toString(36)}`.slice(-60);
    escrito.set("clave", venta.clave_pos);
  }
  const vendida = `vendida=${encodeURIComponent(venta.clave_pos)}`;

  for (const p of venta.pagos) if (!esMetodoPago(String(p.metodo))) volver("Elige cómo pagó el cliente.");
  if (!venta.cliente_id) volver("Elige un cliente.");
  const cliente = await buscarCliente(venta.cliente_id);
  if (!cliente) volver("No se encontró el cliente.");
  const malaFecha = revisarFecha(venta.fecha, hoy());
  if (malaFecha) volver(malaFecha);
  // La entrega se elige a mano: si ya se entregó, con la foto de la nota firmada; si no, con el día previsto.
  if (cruda.entrega !== "ahora" && cruda.entrega !== "despacho") volver("Di si ya la entregaste o si queda por entregar.");
  const mostrador = esMostrador(cliente);

  // La nota va con la tasa del día de la nota, aunque se registre días después; sus pagos, con la misma.
  const [catalogo, sinTope, tasa, especiales] = await Promise.all([catalogoDelPos(), permitirStockNegativo(), tasaEnFecha(venta.fecha), listarPreciosEspecialesDe(cliente.id)]);
  const porClave = new Map(catalogo.map((a) => [a.clave, a]));
  const precioEspecial = new Map(especiales.map((p) => [claveDe(p.producto_id, p.variante_id), p.precio_usd]));

  // Las mismas revisiones que el formulario de siempre, línea a línea.
  const escritas: LineaEscrita[] = [];
  const sinExistencia: string[] = [];
  for (const l of venta.lineas) {
    const a = porClave.get(l.clave);
    if (!a || a.producto_id !== l.producto_id || (a.variante_id ?? null) !== (l.variante_id ?? null)) {
      volver(`${l.nombre || "Un producto"} ya no está en el catálogo: quítalo de la venta.`);
    }
    if (!sinTope && a.existencia !== null && l.cantidad > a.existencia) {
      sinExistencia.push(`${a.nombre}: hay ${cantidad(a.existencia, a.unidad)} y la venta lleva ${cantidad(l.cantidad, a.unidad)}.`);
    }
    escritas.push({
      producto: a.nombre,
      unidad: a.unidad,
      cantidad: l.cantidad,
      piezas: l.piezas ?? null,
      precio: l.precio_usd,
      precioDeLista: precioEspecial.get(l.clave) ?? a.precio_usd,
      ultimoPrecio: await ultimoPrecioAlCliente(cliente.id, a.producto_id, a.variante_id),
      // El tope del inventario se mira aquí (se frena, no solo avisa), salvo que se permita vender sin existencia.
      existencia: null,
      pesoTipico: a.pesoTipico,
    });
  }
  const motivos = revisarVentaPos({
    lineas: venta.lineas,
    descuento_usd: venta.descuento_usd,
    pagos: venta.pagos,
    modo: venta.modo,
    esMostrador: mostrador,
    enElLocal: venta.local,
    tasa: tasa?.valor ?? null,
    metodosEnBolivares: METODOS_EN_BOLIVARES,
  });
  if (motivos.length > 0) volver(motivos.join(" "));
  const revision = revisarVenta(escritas);
  if (revision.errores.length > 0) volver(revision.errores.join(" "));
  if (sinExistencia.length > 0) {
    volver(`${sinExistencia.join(" ")} Anota la compra que falta, haz un recuento, o marca «Permitir vender sin existencia» en Inventario.`);
  }
  const lineas: LineaVenta[] = venta.lineas.map((l) => ({ producto_id: l.producto_id, variante_id: l.variante_id, cantidad: l.cantidad, precio_unitario_usd: l.precio_usd, piezas: l.piezas ?? null }));
  // La misma venta anotada hace un momento es casi siempre un error: se pregunta antes de guardar.
  if (!venta.confirmar) {
    const igual = await ventaRepetidaReciente(cliente.id, venta.fecha, lineas);
    if (igual) {
      volver(
        `Hace un momento registraste una venta igual a esta: la nota ${numeroDeNota(igual.id)}, con los mismos productos, cantidades y precios, y ya está guardada. Si de verdad son dos ventas, marca «Lo escrito es correcto» y confirma otra vez.`,
        "confirmar",
      );
    }
  }
  if (revision.avisos.length > 0 && !venta.confirmar) volver(`${revision.avisos.join(" ")} Si es así, marca «Lo escrito es correcto» y confirma otra vez.`, "confirmar");

  // La entrega: ahora (con la foto de la nota firmada si la hay, que se lee y se coteja) o por entregar el día previsto.
  const { total } = totalesDe(venta.lineas, venta.descuento_usd, null);
  let lectura: Lectura = { nota: null, intentada: false };
  let reparos: string[] = [];
  if (venta.entrega === "despacho") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(venta.entrega_prevista) || Number.isNaN(new Date(venta.entrega_prevista + "T00:00:00Z").getTime())) {
      volver("Escribe el día previsto de entrega, para que el resumen te lo recuerde.");
    } else if (venta.entrega_prevista < venta.fecha) {
      volver("El día previsto de entrega no puede ser antes de la fecha de la nota.");
    } else if (venta.entrega_prevista > sumarDias(hoy(), 30) && !venta.confirmar) {
      volver(`El día previsto de entrega (${fechaCorta(venta.entrega_prevista)}) está a más de un mes. Si es así, marca «Lo escrito es correcto» y confirma otra vez.`, "confirmar");
    }
  } else if (fotoMala) {
    volver(fotoMala);
  } else if (!foto) {
    // En el mostrador se paga y se lleva en el momento: no hay nota firmada que fotografiar.
    if (!mostrador) volver(SIN_FOTO);
  } else {
    lectura = await leerLaNota(foto, catalogo);
    const anotadas = venta.lineas.map((l) => ({
      clave: l.clave,
      nombre: l.nombre,
      unidad: l.unidad,
      piezas: l.piezas ?? null,
      cantidad: l.cantidad,
      precio: l.precio_usd,
      importe: redondear(l.cantidad * l.precio_usd),
    }));
    reparos = lectura.nota
      ? compararNota(lectura.nota, { fecha: venta.fecha, total, lineas: anotadas, cliente: await clienteParaCotejar(cliente, venta.cliente_de_la_nota === cliente.id) })
      : [];
    if (reparos.length > 0 && !venta.confirmar_nota) volver(avisoDeLaNota(reparos, "confirma otra vez"), "confirmar_nota");
  }

  // Si se pidió factura, antes de guardar se mira que se pueda: hace falta, como mínimo, la cédula de quien compra.
  // En el mostrador, la que se escribe en la caja con su nombre; a un cliente sin cédula en su ficha, la que se escriba.
  if (venta.facturar) {
    const escrito = venta.comprador?.documento ?? "";
    if (escrito.trim() && !leerDocumento(escrito)) volver(problemaDelDocumento(escrito));
    if (mostrador && (!leerDocumento(escrito) || !venta.comprador?.nombre)) volver(FALTA_EL_COMPRADOR);
    if (!mostrador && !cliente.cedula_rif.trim() && !leerDocumento(escrito)) {
      volver(`Para facturar hace falta la cédula o el RIF de ${rotuloDe(cliente)}: escríbelo junto a «Emitir factura», o quita «Emitir factura».`);
    }
  }
  let resultado: Awaited<ReturnType<typeof guardarVentaDelPos>> | null = null;
  try {
    resultado = await guardarVentaDelPos(venta, tasa?.valor ?? null);
    if (foto && venta.entrega === "ahora") await guardarFotoDeLaNota(foto, cliente.id, resultado.ventaId);
    else if (foto) await olvidarFotoEnEspera(foto.id);
    if (venta.entrega === "ahora") await aprenderDeLaNota(lectura, cliente);
    // Una nota leída en la caja que queda por entregar no se coteja, pero si el dueño dijo de quién era, se aprende igual.
    else if (foto?.lectura && venta.cliente_de_la_nota === cliente.id) await aprenderDeLaNota({ nota: interpretarLectura(foto.lectura), intentada: true }, cliente);
  } catch (error) {
    // Si la venta ya entró y solo falló la foto, no se vuelve a la caja: se anotaría dos veces.
    if (resultado) volverConExito(`/admin/ventas/${resultado.ventaId}/nota?${vendida}`, `Venta registrada, pero la foto de la nota no se guardó: ${mensajeDe(error)} Súbela desde la nota.`);
    volver(mensajeDe(error));
  }
  // Lo cobrado por pago móvil o transferencia que ya entró del banco se une a esta venta: no se cuenta dos veces.
  try {
    await unirVentaConElBanco(resultado.ventaId);
  } catch {
    // La venta ya está guardada; si falla, el pago del banco sigue en su bandeja.
  }
  const partes = [`Venta registrada: nota ${numeroDeNota(resultado.ventaId)}.`];
  // El pedido de la web que se pasó a la caja queda atendido, unido a su venta.
  if (venta.pedido_web) {
    try {
      await atenderPedidoConVenta(venta.pedido_web, resultado.ventaId);
      partes.push("El pedido de la web queda atendido.");
    } catch {
      // La venta ya está guardada; el pedido se marca a mano en Pedidos web.
    }
  }
  if (resultado.pagado > 0) partes.push(`Cobrados ${usd(resultado.pagado)}.`);
  if (!mostrador && resultado.pendiente > 0) {
    partes.push(`Quedan ${usd(resultado.pendiente)} pendientes en la cuenta de ${cliente.nombre}: vence el ${fechaCorta(sumarDias(venta.fecha, venta.dias_credito ?? cliente.dias_credito))}.`);
  }
  if (venta.entrega === "despacho") partes.push("Queda por entregar: ya está en el despacho y en el resumen.");
  else if (foto) partes.push("Con la foto de la nota firmada.");
  else partes.push("Entregada en el mostrador.");
  const comentario = comentarioDeLaLectura(lectura, reparos).trim();
  if (comentario) partes.push(comentario);
  // Si se pidió factura, se emite ya y se va a ella; si no se pudo, la venta queda igual y se factura desde la nota.
  let facturada: Awaited<ReturnType<typeof emitirFacturaDeVenta>> | null = null;
  if (venta.facturar) {
    try {
      facturada = await emitirFacturaDeVenta(resultado.ventaId, venta.comprador);
    } catch (error) {
      partes.push(`La factura no se emitió: ${mensajeDe(error)} Puedes facturarla desde la nota.`);
    }
  }
  if (facturada) {
    partes.push(`Factura N.º ${numeroDeFactura(facturada.numero)} emitida.`);
    if (facturada.aviso) partes.push(facturada.aviso);
    volverConExito(`/admin/facturas/${facturada.id}?${resultado.pagado > 0 ? "formato=ticket&" : ""}${vendida}`, partes.join(" "));
  }
  // Con algo cobrado sale el ticket de caja; si quedó pendiente, la nota de entrega.
  volverConExito(`/admin/ventas/${resultado.ventaId}/nota?${resultado.pagado > 0 ? "formato=ticket&" : ""}${vendida}`, partes.join(" "));
}

/** Si lo que llega es la venta ya guardada con esa clave (mismo cliente, misma fecha, mismas líneas): el botón pulsado dos veces. */
async function esLaMismaVenta(guardada: Venta, nueva: VentaDelPos): Promise<boolean> {
  if (Number(guardada.cliente_id) !== nueva.cliente_id || guardada.fecha !== nueva.fecha) return false;
  const lineas = await lineasDeVenta(guardada.id);
  if (lineas.length !== nueva.lineas.length) return false;
  const firma = (l: { producto_id: number; variante_id: number | null; cantidad: number; precio: number }) => `${l.producto_id}/${l.variante_id ?? 0}/${Number(l.cantidad)}/${Number(l.precio)}`;
  const guardadas = lineas.map((l) => firma({ producto_id: Number(l.producto_id), variante_id: l.variante_id ? Number(l.variante_id) : null, cantidad: l.cantidad, precio: l.precio_unitario_usd })).sort();
  const nuevas = nueva.lineas.map((l) => firma({ producto_id: l.producto_id, variante_id: l.variante_id, cantidad: l.cantidad, precio: l.precio_usd })).sort();
  return guardadas.every((f, i) => f === nuevas[i]);
}

/**
 * Lee la foto de una nota de papel para llenar la caja con ella (el botón «Leer una nota», en Ventas). No guarda
 * ninguna venta: la foto queda aparcada para ser la de la nota firmada cuando el dueño confirme, lo leído se guarda con
 * ella (al confirmar no se vuelve a leer) y vuelve a la caja, que lo enseña y pregunta de quién es.
 */
export async function leerNotaEnLaCaja(datos: FormData): Promise<LecturaParaLaCaja> {
  await exigirSesion();
  if (!lectorDisponible()) {
    return { ok: false, error: "Para leer la nota sola falta la clave del lector (ANTHROPIC_API_KEY en Vercel). Mientras tanto, anota la venta a mano." };
  }
  const { foto, mala } = await recogerFotoDeLaNota(datos);
  if (mala) return { ok: false, error: mala };
  if (!foto) return { ok: false, error: "Toma la foto de la nota, o elígela de tus fotos." };
  try {
    const { nota } = await leerLaNota(foto, await catalogoDelPos());
    if (!nota) {
      return {
        ok: false,
        fotoId: foto.id,
        error: "Esta vez no se pudo leer la nota. Prueba con otra foto (la hoja entera, derecha y con buena luz) o anota la venta a mano: la foto queda guardada como la de la nota firmada.",
      };
    }
    return { ok: true, fotoId: foto.id, nota };
  } catch (error) {
    return { ok: false, fotoId: foto.id, error: `No se pudo leer la nota: ${mensajeDe(error)}` };
  }
}

/** El código de barras y el SKU de un artículo («3-7») o de un tipo («3»), desde la pantalla de códigos o desde la caja. */
export async function asignarCodigo(datos: FormData): Promise<void> {
  await exigirSesion();
  const vuelta = volverA(datos, "/admin/codigos");
  const [productoId, varianteId] = texto(datos, "clave").split("-").map((n) => Number(n) || 0);
  if (!productoId || !(await buscarProducto(productoId))) volverConError(vuelta, "No se encontró el producto.");
  if (varianteId && (await buscarVariante(varianteId))?.producto_id !== productoId) volverConError(vuelta, "No se encontró la marca o presentación.");
  const codigo = limpiarCodigo(texto(datos, "codigo_barras"));
  const sku = limpiarSku(texto(datos, "sku"));
  if (codigo) {
    const dueno = await duenoDelCodigo(codigo);
    const esElMismo = dueno && (varianteId ? dueno.tipo === "variante" && dueno.id === varianteId : dueno.tipo === "producto" && dueno.id === productoId);
    if (dueno && !esElMismo) volverConError(vuelta, `El código ${codigo} ya es de «${dueno.nombre}»: un código no puede estar en dos artículos.`);
  }
  if (varianteId) await ponerCodigoAVariante(varianteId, codigo, sku);
  else await ponerCodigoAProducto(productoId, codigo, sku);
  volverConExito(vuelta, codigo ? `Código ${codigo} guardado${sku ? ` (SKU ${sku})` : ""}.` : sku ? `SKU ${sku} guardado.` : "Código y SKU quitados.");
}

/** El precio especial de un cliente para un artículo, desde su ficha. */
export async function guardarPrecioEspecialAccion(datos: FormData): Promise<void> {
  await exigirSesion();
  const clienteId = numero(datos, "cliente_id");
  if (!clienteId || !(await buscarCliente(clienteId))) volverConError("/admin/clientes", "No se encontró el cliente.");
  const vuelta = `/admin/clientes/${clienteId}#precios`;
  const [productoId, varianteId] = texto(datos, "clave").split("-").map((n) => Number(n) || 0);
  const producto = productoId ? await buscarProducto(productoId) : null;
  if (!producto) volverConError(vuelta, "Elige el producto.");
  const precio = numero(datos, "precio_usd");
  if (precio === null || !(precio >= 0)) volverConError(vuelta, "Escribe el precio especial en dólares.");
  await guardarPrecioEspecial(clienteId, productoId, varianteId || null, precio);
  volverConExito(vuelta, `Precio especial guardado: ${usd(precio)} para ${producto.nombre}.`);
}

export async function quitarPrecioEspecialAccion(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const clienteId = numero(datos, "cliente_id");
  if (!id) volverConError("/admin/clientes", "No se encontró el precio.");
  await quitarPrecioEspecial(id);
  volverConExito(`/admin/clientes/${clienteId}#precios`, "Precio especial quitado: vuelve a cobrársele el precio al mayor.");
}

/** Si la caja puede vender más de lo que hay en inventario. */
export async function ponerStockNegativo(datos: FormData): Promise<void> {
  await exigirSesion();
  const permitir = texto(datos, "permitir") === "1";
  await ponerPermitirStockNegativo(permitir);
  volverConExito("/admin/inventario", permitir ? "La caja puede vender aunque el inventario diga que no hay." : "La caja ya no vende más de lo que hay en inventario.");
}

// ---------- Facturas ----------

/** Dónde volver tras una acción de factura: lo que diga el formulario si es del panel; si no, la factura. */
function vueltaDeFactura(datos: FormData, porDefecto: string): string {
  const pedida = texto(datos, "volver_a");
  return pedida.startsWith("/admin") ? pedida : porDefecto;
}

/**
 * Emite la factura de una venta (desde su nota de entrega). Si al cliente
 * le falta la cédula o el RIF, se va a su ficha con el aviso, para ponerlo
 * y volver.
 */
export async function emitirFactura(datos: FormData): Promise<void> {
  await exigirSesion();
  const ventaId = numero(datos, "venta_id");
  const volverA = vueltaDeFactura(datos, ventaId ? `/admin/ventas/${ventaId}/nota` : "/admin/ventas");
  if (!ventaId) volverConError(volverA, "No se encontró la venta.");
  let factura: Awaited<ReturnType<typeof emitirFacturaDeVenta>>;
  try {
    // En el mostrador (o a un cliente sin cédula en su ficha), la cédula y el nombre de quien compra, escritos en la nota.
    factura = await emitirFacturaDeVenta(ventaId, { documento: texto(datos, "documento").slice(0, 30), nombre: texto(datos, "nombre_comprador") });
  } catch (error) {
    if (error instanceof FaltaElRif) volverConError(`/admin/clientes/${error.clienteId}`, error.message);
    volverConError(volverA, mensajeDe(error));
  }
  const formato = texto(datos, "formato") === "ticket" ? "?formato=ticket" : "";
  volverConExito(`/admin/facturas/${factura.id}${formato}`, `Factura N.º ${numeroDeFactura(factura.numero)} emitida.${factura.aviso ? ` ${factura.aviso}` : ""}`);
}

/** El número de control que asignó la imprenta digital; vacío lo quita. */
export async function ponerControlDeFactura(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const factura = id ? await buscarFactura(id) : null;
  if (!id || !factura) volverConError("/admin/facturas", "No se encontró la factura.");
  const volverA = vueltaDeFactura(datos, `/admin/facturas/${id}`);
  const control = limpiarControl(texto(datos, "numero_control"));
  const otro = await controlYaUsado(control, id);
  if (otro) volverConError(volverA, `El número de control ${control} ya lo tiene la ${NOMBRE_DOCUMENTO[otro.tipo].toLowerCase()} N.º ${numeroDeFactura(otro.numero)}. Revisa cuál es de cuál.`);
  await ponerNumeroDeControl(id, control);
  volverConExito(volverA, control ? `Número de control ${control} guardado.` : "Número de control quitado.");
}

/**
 * Los números de control de varios documentos de una vez (/admin/facturas/control): cada casilla «control_<id>», o
 * todos seguidos desde uno («desde»), en el orden en que se emitieron. Lo que se deja vacío sigue pendiente. Un número
 * repetido (con otro documento o entre los escritos) no se guarda: casi siempre es un error al copiarlo.
 */
export async function ponerControlesDeFacturas(datos: FormData): Promise<void> {
  await exigirSesion();
  const volverA = "/admin/facturas/control";
  const pendientes = await documentosSinControl();
  const escritos = new Map<number, string>();
  const desde = limpiarControl(texto(datos, "desde"));
  if (desde) {
    const seguidos = controlesSeguidos(desde, pendientes.length);
    if (!seguidos) volverConError(volverA, `«${desde}» no termina en cifras: escribe el primer número de control tal como lo dio la imprenta (por ejemplo, 00-000123).`);
    pendientes.forEach((d, i) => escritos.set(d.id, seguidos[i]));
  } else {
    for (const d of pendientes) {
      const control = limpiarControl(texto(datos, `control_${d.id}`));
      if (control) escritos.set(d.id, control);
    }
  }
  if (escritos.size === 0) volverConError(volverA, "No escribiste ningún número de control.");
  const vistos = new Map<string, number>();
  for (const [id, control] of escritos) {
    const clave = control.toLowerCase();
    const documento = pendientes.find((d) => d.id === id);
    const nombre = documento ? `${NOMBRE_DOCUMENTO[documento.tipo].toLowerCase()} N.º ${numeroDeFactura(documento.numero)}` : "otro documento";
    if (vistos.has(clave)) volverConError(volverA, `Escribiste el número de control ${control} dos veces. No se guardó nada: revísalo.`);
    vistos.set(clave, id);
    const otro = await controlYaUsado(control, id);
    if (otro) {
      volverConError(
        volverA,
        `El número de control ${control} (para la ${nombre}) ya lo tiene la ${NOMBRE_DOCUMENTO[otro.tipo].toLowerCase()} N.º ${numeroDeFactura(otro.numero)}. No se guardó nada: revísalo.`,
      );
    }
  }
  for (const [id, control] of escritos) await ponerNumeroDeControl(id, control);
  volverConExito(volverA, escritos.size === 1 ? "Número de control guardado." : `${escritos.size} números de control guardados.`);
}

/** Anula una factura con una nota de crédito; la confirmación está en /admin/facturas/[id]/anular. */
export async function anularFactura(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const factura = id ? await buscarFactura(id) : null;
  if (!id || !factura || factura.tipo !== "factura") volverConError("/admin/facturas", "No se encontró la factura.");
  if (factura.estado === "anulada") volverConError(`/admin/facturas/${id}`, "Esa factura ya estaba anulada.");
  let notaDeCreditoId: number;
  try {
    notaDeCreditoId = await anularConNotaDeCredito(id, texto(datos, "motivo").slice(0, 200));
  } catch (error) {
    volverConError(`/admin/facturas/${id}/anular`, mensajeDe(error));
  }
  const notaDeCredito = await buscarFactura(notaDeCreditoId);
  volverConExito(
    `/admin/facturas/${notaDeCreditoId}`,
    `Factura N.º ${numeroDeFactura(factura.numero)} anulada con la nota de crédito N.º ${numeroDeFactura(notaDeCredito?.numero ?? 0)}. La venta sigue registrada.`,
  );
}

/** La alícuota del IVA y, mientras no haya facturas, desde qué número se numeran. */
export async function guardarAjustesDeFacturacion(datos: FormData): Promise<void> {
  await exigirSesion();
  const pct = numero(datos, "iva_pct");
  if (pct === null || pct < 0 || pct > 100) volverConError("/admin/facturas", "La alícuota del IVA es un porcentaje entre 0 y 100.");
  await ponerAlicuotaIva(Math.round(pct * 100) / 100);
  const desde = numero(datos, "facturas_desde");
  if (desde !== null) {
    if (!Number.isInteger(desde) || desde < 1) volverConError("/admin/facturas", "El número desde el que numerar tiene que ser un entero de 1 en adelante.");
    if ((await contarFacturas()) > 0) volverConError("/admin/facturas", "Ya hay facturas emitidas: la numeración sigue sola y no se cambia.");
    await ponerNumeracionDeFacturasDesde(desde);
  }
  volverConExito("/admin/facturas", "Ajustes guardados.");
}

// ---------- La lista del detal ----------

const RUTA_DETAL = "/admin/detal";

/** Un monto escrito como se escribe aquí («1.378,88», «447,59», «0.70»); vacío es null. */
function monto(datos: FormData, campo: string): number | null {
  const valor = texto(datos, campo);
  return valor === "" ? null : leerMonto(valor);
}

/** Una fecha del formulario que no sea de mañana; vacía o rara, hoy. */
function fechaDeCompra(datos: FormData): string {
  const fecha = texto(datos, "fecha_compra");
  return /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha <= hoy() ? fecha : hoy();
}

/** La tasa escrita, o la del BCV de ese día si se dejó vacía. */
async function tasaDeLaCompra(datos: FormData, fecha: string, volver: (mensaje: string) => never): Promise<number | null> {
  const escrita = monto(datos, "tasa_compra");
  if (texto(datos, "tasa_compra") !== "" && (escrita === null || !(escrita > 0))) volver("La tasa no es un número: escríbela como 896,12.");
  if (escrita !== null) return escrita;
  return (await tasaEnFecha(fecha))?.valor ?? null;
}

async function leerArticuloDetal(datos: FormData, volver: (mensaje: string) => never): Promise<DatosArticuloDetal> {
  const nombre = texto(datos, "nombre").replace(/\s+/g, " ").slice(0, 120);
  if (!nombre) volver("Falta el nombre del producto.");
  const categoria = texto(datos, "categoria");
  const unidad = texto(datos, "unidad");
  const iva = texto(datos, "iva");
  const numeros: Record<string, number | null> = {};
  for (const campo of ["costo_bs", "costo_usd", "margen_pct", "precio_usd", "precio_mayor_usd"]) {
    const n = monto(datos, campo);
    if (texto(datos, campo) !== "" && (n === null || n < 0)) volver("Revisa los números: uno no se entiende.");
    numeros[campo] = n;
  }
  if (numeros.margen_pct !== null && numeros.margen_pct > 300) volver("Un margen de más del 300 % no tiene sentido: revísalo.");
  const fecha = fechaDeCompra(datos);
  const costoBs = numeros.costo_bs && numeros.costo_bs > 0 ? numeros.costo_bs : null;
  const costoUsd = numeros.costo_usd && numeros.costo_usd > 0 ? numeros.costo_usd : null;
  if (costoBs !== null && costoUsd !== null) volver("Pon el costo en dólares o el de la factura en bolívares, no los dos: deja vacío el otro.");
  if ((costoBs !== null || costoUsd !== null) && iva !== "general" && iva !== "exento") volver("Elige en «IVA» si a ese costo se le suma o no.");
  const tasa = costoBs !== null ? await tasaDeLaCompra(datos, fecha, volver) : null;
  const precio = numeros.precio_usd && numeros.precio_usd > 0 ? numeros.precio_usd : null;
  if (precio === null && costoUsd === null && (costoBs === null || tasa === null)) {
    volver(costoBs !== null ? "No hay tasa del BCV guardada para ese día: escríbela." : "Pon lo que costó (en dólares, o en bolívares de la factura) o el precio al detal en dólares.");
  }
  return {
    nombre,
    categoria: esCategoriaDetal(categoria) ? categoria : "viveres",
    unidad: esUnidadDetal(unidad) ? unidad : "unidad",
    costo_bs: costoBs,
    costo_usd: costoUsd,
    iva: iva === "general" ? "general" : "exento",
    tasa_compra: tasa,
    margen_pct: numeros.margen_pct,
    precio_usd: precio,
    precio_mayor_usd: numeros.precio_mayor_usd && numeros.precio_mayor_usd > 0 ? numeros.precio_mayor_usd : null,
    proveedor: texto(datos, "proveedor").slice(0, 80),
    fecha_compra: costoBs !== null || costoUsd !== null ? fecha : null,
  };
}

/**
 * Las reglas: el margen de los víveres al detal y al mayor (vacío: no hay
 * precio al mayor), la charcutería (el costo entre 0,80 al detal y más un
 * 10 % al mayor) y de cuánto en cuánto se suben los bolívares. Lo que el
 * formulario no trae se queda como estaba.
 */
export async function guardarReglasDelDetal(datos: FormData): Promise<void> {
  await exigirSesion();
  const ruta = `${RUTA_DETAL}#reglas`;
  const actuales = await reglasDelDetal();
  const margen = monto(datos, "margen_pct");
  if (margen === null || margen < 0 || margen > 300) volverConError(ruta, "El margen de los víveres es un porcentaje entre 0 y 300.");
  const mayorTexto = texto(datos, "margen_mayor_pct");
  const mayor = mayorTexto === "" ? null : leerMonto(mayorTexto);
  if (mayorTexto !== "" && (mayor === null || mayor < 0 || mayor > 300)) volverConError(ruta, "El margen al mayor de los víveres es un porcentaje entre 0 y 300, o vacío.");
  let divisor = actuales.charcuteria_divisor;
  if (datos.has("charcuteria_divisor")) {
    const leido = leerDivisor(texto(datos, "charcuteria_divisor"));
    if (leido === null) volverConError(ruta, "La charcutería al detal es el costo entre un número de 0,50 a 1: por ejemplo, 0,80.");
    divisor = leido;
  }
  let mayorCharcuteria = actuales.charcuteria_mayor_pct;
  if (datos.has("charcuteria_mayor_pct")) {
    const escrito = texto(datos, "charcuteria_mayor_pct");
    const leido = escrito === "" ? null : leerMonto(escrito);
    if (escrito !== "" && (leido === null || leido < 0 || leido > 300)) volverConError(ruta, "El margen al mayor de la charcutería es un porcentaje entre 0 y 300, o vacío.");
    mayorCharcuteria = leido;
  }
  const redondeo = monto(datos, "redondeo_bs");
  if (redondeo === null || !(redondeo >= 1 && redondeo <= 1000)) volverConError(ruta, "El redondeo es de cuántos en cuántos bolívares se sube: 5, 10…");
  await ponerReglasDelDetal({ margen_pct: margen, margen_mayor_pct: mayor, charcuteria_divisor: divisor, charcuteria_mayor_pct: mayorCharcuteria, redondeo_bs: redondeo });
  volverConExito(ruta, "Reglas guardadas: los precios de la lista ya las usan.");
}

/** Lo que dejó una carga, dicho en una frase: lo nuevo, lo puesto al día, lo de referencia y lo que no se entendió. */
function resumenDeCarga({ nuevos, actualizados, anteriores, sinCambio }: ResultadoDeCarga, sinEntender: string[]): string {
  const partes = [nuevos === 1 ? "1 producto nuevo" : `${nuevos} productos nuevos`, actualizados === 1 ? "1 con el costo al día" : `${actualizados} con el costo al día`];
  if (anteriores > 0) partes.push(anteriores === 1 ? "1 ya tenía una compra más nueva (este costo queda de referencia)" : `${anteriores} ya tenían una compra más nueva (este costo queda de referencia)`);
  if (sinCambio > 0) partes.push(sinCambio === 1 ? "1 sin cambio, por ser de una compra más vieja" : `${sinCambio} sin cambio, por ser de una compra más vieja`);
  const noEntendidas =
    sinEntender.length === 0
      ? ""
      : ` No entendí ${sinEntender.length === 1 ? "esta línea" : `estas ${sinEntender.length} líneas`}: ${sinEntender
          .slice(0, 5)
          .map((l) => `«${l.slice(0, 60)}»`)
          .join(", ")}${sinEntender.length > 5 ? "…" : ""}. Agrégalas a mano.`;
  const resumen = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}` : partes[0];
  return `${resumen}.${noEntendidas}`;
}

/** Un producto nuevo en la lista: con lo que costó en la factura o con su precio en dólares. */
export async function agregarArticuloDetal(datos: FormData): Promise<void> {
  await exigirSesion();
  const volver = (mensaje: string): never => volverConError(`${RUTA_DETAL}#agregar`, mensaje);
  const articulo = await leerArticuloDetal(datos, volver);
  const yaEsta = await buscarArticuloDetalPorNombre(articulo.nombre);
  if (yaEsta) volverConError(`${RUTA_DETAL}/${yaEsta.id}`, `«${yaEsta.nombre}» ya está en la lista: cámbialo aquí.`);
  await crearArticuloDetal(articulo);
  volverConExito(RUTA_DETAL, `«${articulo.nombre}» agregado a la lista.`);
}

export async function guardarArticuloDetal(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const actual = id ? await buscarArticuloDetal(id) : null;
  if (!id || !actual) volverConError(RUTA_DETAL, "No se encontró ese producto.");
  const ruta = `${RUTA_DETAL}/${id}`;
  const articulo = await leerArticuloDetal(datos, (mensaje) => volverConError(ruta, mensaje));
  const otro = await buscarArticuloDetalPorNombre(articulo.nombre);
  if (otro && otro.id !== id) volverConError(ruta, `Ya hay otro producto que se llama «${otro.nombre}».`);
  await actualizarArticuloDetal(id, articulo);
  const enElMayor = await igualarCostosDelMayor([id]);
  volverConExito(ruta, `Guardado: el precio de la lista ya es el nuevo.${dichoDelMayor(enElMayor)}`);
}

/** Lo que cambió en Villa Real al igualar los costos, para añadirlo al aviso («En Villa Real: Mozzarella: 7,60 $»). */
function dichoDelMayor(cambiados: string[]): string {
  return cambiados.length > 0 ? ` En Villa Real, el mismo costo: ${cambiados.join("; ")}.` : "";
}

/**
 * Une un producto de la lista del detal con su artículo de Villa Real (o lo desune): desde ese momento tienen el mismo
 * costo, y cada vez que cambie en la lista, cambia allí y se rehace su precio al mayor.
 */
export async function unirArticuloDetalAlMayor(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const actual = id ? await buscarArticuloDetal(id) : null;
  if (!id || !actual) volverConError(RUTA_DETAL, "No se encontró ese producto.");
  const ruta = `${RUTA_DETAL}/${id}`;
  const clave = texto(datos, "articulo");
  let unido: Awaited<ReturnType<typeof unirAlMayor>>;
  try {
    unido = await unirAlMayor(id, clave);
  } catch (error) {
    volverConError(ruta, mensajeDe(error));
  }
  if (!unido.articulo) volverConExito(ruta, `«${actual.nombre}» ya no está unido a Villa Real: cada uno lleva su costo.`);
  volverConExito(
    ruta,
    `«${actual.nombre}» unido a «${unido.articulo.nombre}» de Villa Real: tienen el mismo costo.${unido.cambiados.length > 0 ? dichoDelMayor(unido.cambiados) : " Ya lo tenían igual."}`,
  );
}

/** Esconde un producto de la lista que ve la familia, o lo vuelve a enseñar, sin perder su costo. */
export async function esconderArticuloDetal(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const actual = id ? await buscarArticuloDetal(id) : null;
  if (!id || !actual) volverConError(RUTA_DETAL, "No se encontró ese producto.");
  const mostrar = texto(datos, "mostrar") === "1";
  await cambiarActivoDetal(id, mostrar);
  volverConExito(`${RUTA_DETAL}/${id}`, mostrar ? "Vuelve a salir en la lista." : "Escondido: ya no sale en la lista. Su costo se guarda.");
}

/** Quita un producto de la lista; hay que marcar la casilla de confirmar. */
export async function quitarArticuloDetalAccion(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const actual = id ? await buscarArticuloDetal(id) : null;
  if (!id || !actual) volverConError(RUTA_DETAL, "No se encontró ese producto.");
  if (texto(datos, "confirmar") !== "si") volverConError(`${RUTA_DETAL}/${id}#quitar`, "Marca la casilla para confirmar que lo quitas de la lista.");
  await quitarArticuloDetal(id);
  volverConExito(RUTA_DETAL, `«${actual.nombre}» quitado de la lista.`);
}

/**
 * Carga las líneas de una factura de compra en la lista: lo nuevo entra,
 * lo que ya estaba toma el costo nuevo. Sin tasa escrita, la del BCV del
 * día de la compra. Lo que no se entiende no se carga y se dice cuál es.
 */
export async function cargarFacturaDelDetal(datos: FormData): Promise<void> {
  await exigirSesion();
  const ruta = `${RUTA_DETAL}#cargar`;
  const { lineas, sinEntender } = leerLineasDeFactura(texto(datos, "lineas"));
  if (lineas.length === 0) {
    volverConError(
      ruta,
      sinEntender.length > 0
        ? `No entendí ninguna línea. Cada una así: «12 x 447,59 Jugo Natulac Pera 200 ml (G)». La primera que no entendí: «${sinEntender[0].slice(0, 80)}».`
        : "Pega las líneas de la factura, una por producto.",
    );
  }
  const fecha = fechaDeCompra(datos);
  const tasa = await tasaDeLaCompra(datos, fecha, (mensaje) => volverConError(ruta, mensaje));
  if (tasa === null) volverConError(ruta, "No hay tasa del BCV guardada para ese día: escríbela.");
  const categoria = texto(datos, "categoria");
  const ivaPct = (await reglasDelDetal()).iva_pct;
  const proveedor = texto(datos, "proveedor").slice(0, 80);
  const resultado = await cargarCompraDetal({
    lineas: lineasDeFactura(lineas),
    categoria: esCategoriaDetal(categoria) ? categoria : "viveres",
    unidad: "unidad",
    tasa,
    proveedor,
    fecha,
    iva_pct: ivaPct,
  });
  const enElMayor = await igualarCostosDelMayor();
  // Con su número, la factura entra también en el libro de compras: lo exento, la base y el IVA salen de sus líneas.
  const numeroFactura = texto(datos, "numero_factura").replace(/\s+/g, " ").slice(0, 40);
  let enElLibro = "";
  if (numeroFactura && proveedor.trim()) {
    const totales = totalesDeLineas(lineas, ivaPct);
    const rifEscrito = texto(datos, "rif_proveedor").slice(0, 20);
    const { nueva } = await guardarFacturaDeCompra({
      fecha: fecha ?? hoy(),
      proveedor,
      rif: leerDocumento(rifEscrito)?.texto ?? rifEscrito,
      numero: numeroFactura,
      numero_control: texto(datos, "numero_control").slice(0, 40),
      ...totales,
      iva_pct: ivaPct,
      tasa,
      origen: "detal",
      nota: "",
    });
    enElLibro = ` ${nueva ? "Entra" : "Corregida"} en el libro de compras: factura N.º ${numeroFactura}, total ${bs(totales.total_bs)} (base ${bs(totales.base_bs)}, IVA ${bs(totales.iva_bs)}, exento ${bs(totales.exento_bs)}).`;
  } else if (numeroFactura) {
    enElLibro = " No entró en el libro de compras: falta el proveedor.";
  }
  volverConExito(RUTA_DETAL, `Factura cargada a la tasa ${tasa.toLocaleString("es-VE")}: ${resumenDeCarga(resultado, sinEntender)}${dichoDelMayor(enElMayor)}${enElLibro}`);
}

/** Anota a mano una factura de compra en el libro de compras (o la corrige, si ya estaba con ese número). */
export async function anotarFacturaDeCompra(datos: FormData): Promise<void> {
  await exigirSesion();
  const ruta = "/admin/facturas/compras";
  const monto = (campo: string) => (texto(datos, campo).trim() ? (leerMonto(texto(datos, campo)) ?? Number.NaN) : 0);
  const rifEscrito = texto(datos, "rif").slice(0, 20);
  const tasaEscrita = texto(datos, "tasa").trim();
  const d = {
    fecha: texto(datos, "fecha").slice(0, 10),
    proveedor: texto(datos, "proveedor").replace(/\s+/g, " ").trim().slice(0, 80),
    rif: leerDocumento(rifEscrito)?.texto ?? rifEscrito.trim(),
    numero: texto(datos, "numero").replace(/\s+/g, " ").trim().slice(0, 40),
    numero_control: texto(datos, "numero_control").trim().slice(0, 40),
    exento_bs: monto("exento_bs"),
    base_bs: monto("base_bs"),
    iva_pct: (await reglasDelDetal()).iva_pct,
    iva_bs: monto("iva_bs"),
    total_bs: monto("total_bs"),
    tasa: tasaEscrita ? (leerMonto(tasaEscrita) ?? null) : null,
    origen: "a_mano" as const,
    nota: texto(datos, "nota").trim().slice(0, 200),
  };
  const motivos = revisarFacturaDeCompra(d, hoy());
  if (motivos.length > 0) volverConError(`${ruta}#anotar`, motivos.join(" "));
  // Sin tasa escrita, la del día de la factura (si se guardó), para ver lo mismo en dólares.
  if (d.tasa === null) d.tasa = (await tasaEnFecha(d.fecha))?.valor ?? null;
  const { nueva } = await guardarFacturaDeCompra(d);
  volverConExito(`${ruta}?mes=${d.fecha.slice(0, 7)}`, `${nueva ? "Anotada" : "Corregida"}: la factura N.º ${d.numero} de ${d.proveedor}, total ${bs(d.total_bs)}.`);
}

/** Quita una factura de compra del libro (anotada por error). */
export async function quitarFacturaDeCompra(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  if (id) await borrarFacturaDeCompra(id);
  volverConExito(vueltaDeFactura(datos, "/admin/facturas/compras"), "Factura de compra quitada del libro.");
}

/**
 * Carga una lista de costos en dólares (la charcutería): el nombre y lo que
 * cobra el proveedor, una línea por producto. Lo nuevo entra en la
 * categoría y la unidad elegidas (la charcutería, por kilo); lo que ya
 * estaba toma el costo nuevo y guarda el anterior. Lo que no se entiende no
 * se carga y se dice cuál es.
 */
export async function cargarCostosDelDetal(datos: FormData): Promise<void> {
  await exigirSesion();
  const ruta = `${RUTA_DETAL}#costos`;
  const { lineas, sinEntender } = leerLineasDeCostos(texto(datos, "lineas"));
  if (lineas.length === 0) {
    volverConError(
      ruta,
      sinEntender.length > 0
        ? `No entendí ninguna línea. Cada una así: «Jamón de espalda 5,20». La primera que no entendí: «${sinEntender[0].slice(0, 80)}».`
        : "Pega los costos, uno por línea: el nombre y lo que cuesta en dólares.",
    );
  }
  const categoria = texto(datos, "categoria");
  const unidad = texto(datos, "unidad");
  const resultado = await cargarCompraDetal({
    lineas: lineasDeCostos(lineas),
    categoria: esCategoriaDetal(categoria) ? categoria : "charcuteria",
    unidad: esUnidadDetal(unidad) ? unidad : "kg",
    tasa: null,
    proveedor: texto(datos, "proveedor").slice(0, 80),
    fecha: fechaDeCompra(datos),
    iva_pct: (await reglasDelDetal()).iva_pct,
  });
  const enElMayor = await igualarCostosDelMayor();
  volverConExito(RUTA_DETAL, `Costos cargados: ${resumenDeCarga(resultado, sinEntender)}${dichoDelMayor(enElMayor)}`);
}

/** Crea (o renueva) el enlace con el que la familia ve la lista sin clave. */
export async function crearEnlaceDeLaLista(datos: FormData): Promise<void> {
  await exigirSesion();
  const renovar = texto(datos, "renovar") === "1";
  await ponerEnlaceDeLaLista(nuevoEnlace());
  volverConExito(
    `${RUTA_DETAL}#enlace`,
    renovar ? "Enlace renovado: el anterior ya no funciona. Manda el nuevo." : "Enlace creado. Mándaselo por WhatsApp: con él ve la lista al día, sin clave.",
  );
}

/** Crea (o renueva) el enlace de «Mis precios», la lista personal del dueño con costos y precios. */
export async function crearEnlaceDeMisPrecios(datos: FormData): Promise<void> {
  await exigirSesion();
  const renovar = texto(datos, "renovar") === "1";
  await ponerEnlaceDeMisPrecios(nuevoEnlace());
  volverConExito(
    "/admin/productos#mis-precios",
    renovar ? "Enlace de «Mis precios» renovado: el anterior ya no funciona." : "Enlace de «Mis precios» creado: ábrelo en tu teléfono y ponlo en la pantalla de inicio.",
  );
}

// ---------- El delivery de la web ----------

/**
 * Las tarifas del delivery (`/admin/delivery`): cada fila, hasta cuántos kilómetros y cuántos dólares; y desde qué compra
 * es gratis. Sin ninguna, la web dice «por confirmar».
 */
export async function guardarTarifasDelDelivery(datos: FormData): Promise<void> {
  await exigirSesion();
  const filas = Array.from({ length: TARIFAS_MAXIMAS }, (_, i) => ({ hasta_km: texto(datos, `hasta_km_${i}`), precio_usd: texto(datos, `precio_usd_${i}`) }));
  const resultado = ajustesDelFormulario(filas, texto(datos, "gratis_desde_usd"));
  if ("error" in resultado) volverConError("/admin/delivery", resultado.error);
  await ponerAjustesDelDelivery(resultado.ajustes);
  const cuantas = resultado.ajustes.tarifas.length;
  volverConExito("/admin/delivery", cuantas === 0 ? "Sin tarifas: la web dice que el delivery se confirma por WhatsApp." : `Tarifas guardadas (${cuantas}). La web ya calcula el delivery con ellas.`);
}

// ---------- Reparto del mes ----------

const REPARTO = "/admin/reparto";

/** El mes del formulario («2026-11»), o null si no viene o no tiene esa forma. */
function mesDelFormulario(datos: FormData): string | null {
  const mes = texto(datos, "mes");
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(mes) ? mes : null;
}

/** Las partes del reparto con sus puntos (el fondo, la cuota, los socios): valen para todos los meses. */
export async function guardarPartesDelReparto(datos: FormData): Promise<void> {
  await exigirSesion();
  const mes = mesDelFormulario(datos);
  const vuelta = `${mes ? `${REPARTO}?mes=${mes}` : REPARTO}#partes`;
  const resultado = partesDelFormulario(Array.from({ length: PARTES_MAXIMAS }, (_, i) => ({ nombre: texto(datos, `nombre_${i}`), puntos: texto(datos, `puntos_${i}`) })));
  if ("error" in resultado) volverConError(vuelta, resultado.error);
  await ponerPartesDelReparto(resultado.partes);
  const total = puntosEnTexto(puntosDe(resultado.partes));
  volverConExito(vuelta, `Partes guardadas: ${resultado.partes.map((p) => `${p.nombre}, ${puntosEnTexto(p.puntos)} de ${total}`).join("; ")}.`);
}

/** Las vendedoras y su comisión (un % del costo de lo que venden, de lo cobrado): valen para todos los meses. */
export async function guardarVendedoras(datos: FormData): Promise<void> {
  await exigirSesion();
  const mes = mesDelFormulario(datos);
  const vuelta = `${mes ? `${REPARTO}?mes=${mes}` : REPARTO}#vendedoras`;
  const resultado = vendedorasDelFormulario(
    Array.from({ length: VENDEDORAS_MAXIMAS }, (_, i) => ({ nombre: texto(datos, `vendedora_${i}`), comision: texto(datos, `comision_${i}`) })),
  );
  if ("error" in resultado) volverConError(vuelta, resultado.error);
  await ponerVendedoras(resultado.vendedoras);
  revalidatePath("/admin", "layout");
  volverConExito(
    vuelta,
    resultado.vendedoras.length === 0
      ? "Sin vendedoras: no se resta ninguna comisión."
      : `Vendedoras guardadas: ${resultado.vendedoras.map((v) => `${v.nombre}, el ${puntosEnTexto(v.comision_pct)} % del costo`).join("; ")}.`,
  );
}

/** Lo que se paga de la ganancia de un mes antes de repartirla: la comisión de la vendedora, por ejemplo. */
export async function anotarDescuentoDelReparto(datos: FormData): Promise<void> {
  await exigirSesion();
  const mes = mesDelFormulario(datos);
  if (!mes) volverConError(REPARTO, "Falta el mes: elígelo arriba y vuelve a anotarlo.");
  const vuelta = `${REPARTO}?mes=${mes}#antes`;
  const concepto = texto(datos, "concepto").replace(/\s+/g, " ").slice(0, 80);
  const monto = numero(datos, "monto_usd");
  if (!concepto) volverConError(vuelta, "Escribe qué es: «Comisión de Marisol».");
  if (monto === null || !(monto > 0)) volverConError(vuelta, "Escribe el monto en dólares, mayor que cero.");
  if (monto > 100000) volverConError(vuelta, "Ese monto es demasiado: revísalo.");
  await anotarDescuentoDelMes(mes, concepto, redondear(monto));
  volverConExito(vuelta, `Anotado: ${concepto}, ${usd(redondear(monto))}. Se resta antes de repartir.`);
}

export async function quitarDescuentoDelReparto(datos: FormData): Promise<void> {
  await exigirSesion();
  const mes = mesDelFormulario(datos);
  const vuelta = mes ? `${REPARTO}?mes=${mes}#antes` : REPARTO;
  const id = numero(datos, "id");
  if (!id || !(await quitarDescuentoDelMes(id))) volverConError(vuelta, "Eso ya no estaba anotado.");
  volverConExito(vuelta, "Quitado: ya no se resta antes de repartir.");
}

// ---------- La lista de compra ----------

const COMPRA = "/admin/compra";

/**
 * La vuelta a la lista como estaba (por tipo o por proveedor, todo o lo que falta, quitando o no) y a la altura de lo
 * que se tocó. Se arma con valores conocidos, nunca con una dirección que traiga el formulario. Sin rehacer la web:
 * la lista es solo del panel.
 */
function vueltaALaCompra(datos: FormData, ancla = ""): string {
  const q = new URLSearchParams();
  if (texto(datos, "ver") === "proveedor") q.set("ver", "proveedor");
  if (texto(datos, "solo") === "faltan") q.set("solo", "faltan");
  if (texto(datos, "editar") === "1") q.set("editar", "1");
  const s = q.toString();
  return `${COMPRA}${s ? `?${s}` : ""}${/^[a-z0-9-]{1,60}$/.test(ancla) ? `#${ancla}` : ""}`;
}

function idDeCompra(datos: FormData): number | null {
  const id = Number(texto(datos, "id"));
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Tachar lo que ya se compró, o destacharlo. Vuelve a la altura del producto, o de su grupo si ya no se ve. */
export async function alternarArticuloDeCompra(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = idDeCompra(datos);
  if (id === null) volverConError(vueltaALaCompra(datos), "No sé qué producto tocaste: vuelve a intentarlo.");
  const tachado = await alternarEnCompra(id);
  if (tachado === null) volverConError(vueltaALaCompra(datos), "Ese producto ya no está en la lista.");
  const seEsconde = tachado && texto(datos, "solo") === "faltan";
  redirect(vueltaALaCompra(datos, seEsconde ? texto(datos, "grupo") : `c${id}`));
}

export async function agregarArticuloDeCompra(datos: FormData): Promise<void> {
  await exigirSesion();
  const vuelta = vueltaALaCompra(datos, "agregar");
  const nombre = texto(datos, "nombre").replace(/\s+/g, " ").slice(0, 80);
  const categoria = texto(datos, "categoria");
  const precio = numero(datos, "precio_usd");
  if (!nombre) volverConError(vuelta, "Escribe qué hay que comprar: «Servilletas».");
  if (!esTipoDeCompra(categoria)) volverConError(vuelta, "Elige de qué tipo es.");
  if (texto(datos, "precio_usd") && (precio === null || !(precio > 0) || precio > 100000)) {
    volverConError(vuelta, "El precio va en dólares y mayor que cero («2,50»), o vacío si no lo sabes.");
  }
  const id = await agregarACompra({
    nombre,
    categoria,
    donde: texto(datos, "donde").replace(/\s+/g, " ").slice(0, 40),
    precio_usd: precio === null ? null : redondear(precio),
    nota: texto(datos, "nota").replace(/\s+/g, " ").slice(0, 120),
  });
  redirect(conAviso(vueltaALaCompra(datos, `c${id}`), "ok", `Agregado a la lista: ${nombre}.`));
}

/** Quitar algo que ya no se va a comprar (después de «¿Quitar…?» en la pantalla). */
export async function quitarArticuloDeCompra(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = idDeCompra(datos);
  const vuelta = vueltaALaCompra(datos);
  if (id === null || !(await quitarDeCompra(id))) volverConError(vuelta, "Ese producto ya no estaba en la lista.");
  redirect(conAviso(vuelta, "ok", `Quitado de la lista: ${texto(datos, "nombre").slice(0, 80) || "el producto"}.`));
}

/** Destachar todo, para la próxima compra (después de confirmarlo en la pantalla). */
export async function destacharListaDeCompra(datos: FormData): Promise<void> {
  await exigirSesion();
  const cuantos = await destacharCompra();
  redirect(conAviso(vueltaALaCompra(datos), "ok", cuantos ? `La lista queda como nueva: ${cuantos} destachados.` : "No había nada tachado."));
}

// ---------- Pago móvil: lo que entra al banco ----------

const BANDEJA_DEL_BANCO = "/admin/banco";

/**
 * Plan B, si el teléfono no manda los avisos: el dueño pega aquí el aviso del
 * banco (la notificación o el SMS, uno o varios seguidos) y se trata igual
 * que si hubiera llegado solo.
 */
export async function pegarAvisoDelBanco(datos: FormData): Promise<void> {
  await exigirSesion();
  const pegado = texto(datos, "texto").slice(0, 20000);
  // Varios avisos pegados seguidos: cada uno empieza por «Recibiste».
  const avisos = separarAvisos(pegado, hoy());
  const trozos = avisos.length > 0 ? avisos : pegado.trim() ? [{ aviso: pegado.trim(), encabezado: null }] : [];
  if (trozos.length === 0) volverConError(BANDEJA_DEL_BANCO, "Pega el aviso del banco: «Recibiste un PagomovilBDV por Bs. …».");
  const cuenta = { abonados: 0, esperan: 0, repetidos: 0, sin_leer: 0 };
  let motivo = "";
  for (const { aviso, encabezado } of trozos.slice(0, 50)) {
    const r = await recibirDelBanco(aviso, "a_mano", encabezado);
    if (r.tipo === "no_es_pago") {
      cuenta.sin_leer++;
      motivo = r.motivo;
    } else if (r.tipo === "repetido") cuenta.repetidos++;
    else if (r.movimiento.estado === "aplicado") cuenta.abonados++;
    else cuenta.esperan++;
  }
  const partes: string[] = [];
  if (cuenta.abonados) partes.push(cuenta.abonados === 1 ? "Un pago abonado solo a su cliente." : `${cuenta.abonados} pagos abonados solos a sus clientes.`);
  if (cuenta.esperan) partes.push(cuenta.esperan === 1 ? "Un pago espera abajo a que digas de quién es." : `${cuenta.esperan} pagos esperan abajo a que digas de quién son.`);
  if (cuenta.repetidos) partes.push(cuenta.repetidos === 1 ? "Uno ya estaba (la misma referencia): no se repite." : `${cuenta.repetidos} ya estaban: no se repiten.`);
  if (cuenta.sin_leer) {
    const mensaje = `${cuenta.sin_leer === 1 ? "Un aviso no se pudo leer" : `${cuenta.sin_leer} avisos no se pudieron leer`}: ${motivo}`;
    if (partes.length === 0) volverConError(BANDEJA_DEL_BANCO, mensaje);
    partes.push(mensaje);
  }
  volverConExito(BANDEJA_DEL_BANCO, partes.join(" "));
}

/** El dueño dice de quién es un pago que entró y nadie reconoció. */
export async function abonarPagoDelBanco(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const clienteId = numero(datos, "cliente_id");
  if (!id) volverConError(BANDEJA_DEL_BANCO, "No se encontró ese pago del banco.");
  if (!clienteId) volverConError(`${BANDEJA_DEL_BANCO}#pago-${id}`, "Elige de quién es el pago.");
  let mov: Awaited<ReturnType<typeof abonarMovimientoA>>;
  try {
    mov = await abonarMovimientoA(id, clienteId);
  } catch (error) {
    volverConError(BANDEJA_DEL_BANCO, mensajeDe(error));
  }
  const desde = mov.telefono ? `desde el ${mov.telefono}` : mov.titular ? `a nombre de ${mov.titular}` : "";
  volverConExito(
    BANDEJA_DEL_BANCO,
    `Abonado a ${mov.cliente_nombre}: ${bs(mov.monto_bs)}${mov.monto_usd !== null ? ` (${usd(Number(mov.monto_usd))})` : ""}.${desde ? ` La próxima vez que pague ${desde}, entra solo.` : ""}`,
  );
}

/** Deshace un abono que hizo el banco: el pago vuelve a la bandeja. */
export async function deshacerPagoDelBanco(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  if (!id) volverConError(BANDEJA_DEL_BANCO, "No se encontró ese pago del banco.");
  let mov: Awaited<ReturnType<typeof deshacerMovimiento>>;
  try {
    mov = await deshacerMovimiento(id);
  } catch (error) {
    volverConError(BANDEJA_DEL_BANCO, mensajeDe(error));
  }
  volverConExito(`${BANDEJA_DEL_BANCO}#pago-${id}`, `Deshecho: el pago de ${bs(mov.monto_bs)} vuelve a esperar arriba a que digas de quién es.`);
}

/** «No es un abono», «Descartar» o «Volver a la bandeja». */
export async function marcarPagoDelBanco(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  const estado = texto(datos, "estado");
  if (!id || !["no_es_abono", "descartado", "por_conciliar"].includes(estado)) volverConError(BANDEJA_DEL_BANCO, "No se encontró ese pago del banco.");
  try {
    await cambiarEstadoDelMovimiento(id, estado as "no_es_abono" | "descartado" | "por_conciliar");
  } catch (error) {
    volverConError(BANDEJA_DEL_BANCO, mensajeDe(error));
  }
  volverConExito(
    BANDEJA_DEL_BANCO,
    estado === "por_conciliar"
      ? "Ese pago vuelve a esperar arriba."
      : estado === "no_es_abono"
        ? "Anotado: ese dinero no es de un cliente. Está abajo, en «No eran abonos»."
        : "Descartado. Está abajo, por si te equivocaste.",
  );
}

/** «Es de la casa»: ese pago es de la familia del dueño; los siguientes de quien lo hizo se apartan solos. */
export async function marcarPagoDeLaCasa(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id") ?? 0;
  let apartados = 0;
  try {
    apartados = await marcarDeLaCasa(id);
  } catch (error) {
    volverConError(BANDEJA_DEL_BANCO, mensajeDe(error));
  }
  volverConExito(
    BANDEJA_DEL_BANCO,
    `Anotado: es de la casa${apartados > 1 ? ` (y ${apartados - 1} más de quien lo hizo)` : ""}. Sus pagos siguientes se apartan solos; está abajo, en «No eran abonos».`,
  );
}

/** Deja de tener a alguien por de la casa. */
export async function olvidarPagadorDeLaCasa(datos: FormData): Promise<void> {
  await exigirSesion();
  const clave = texto(datos, "clave").slice(0, 120);
  if (clave) await olvidarDeLaCasa(clave);
  volverConExito(BANDEJA_DEL_BANCO, "Ya no es de la casa: sus pagos siguientes esperarán arriba a que digas de quién son.");
}

/** Quita un teléfono de los que reciben avisos (y el enlace de «He olvidado la clave»). */
export async function quitarTelefonoDelPanel(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id") ?? 0;
  const quitado = id ? await quitarTelefonoPorId(id) : false;
  volverConExito("/admin/avisos#telefono", quitado ? "Quitado: ese teléfono ya no recibe avisos ni el enlace de la clave." : "Ese teléfono ya no estaba.");
}

/** «Cerrar la sesión en todos los teléfonos»: las sesiones abiertas dejan de valer; este teléfono sigue dentro. */
export async function cerrarSesionesEnTodosLados(): Promise<void> {
  await exigirSesion();
  await cerrarTodasLasSesiones();
  volverConExito("/admin/avisos#seguridad", "Listo: en los demás teléfonos hay que volver a escribir la clave. Este sigue dentro.");
}

/** «Atendido», «Descartar» o «Volver a nuevo» en un pedido de la web. */
export async function marcarPedido(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id") ?? 0;
  const estado = texto(datos, "estado");
  if (!id || !esEstadoDePedido(estado)) volverConError("/admin/pedidos", "No se encontró ese pedido.");
  await cambiarEstadoDelPedido(id, estado);
  volverConExito(`/admin/pedidos`, estado === "atendido" ? "Marcado como atendido." : estado === "descartado" ? "Descartado." : "Vuelve a estar entre los nuevos.");
}

/** Crea o cambia la clave con que el teléfono manda los avisos del banco. */
export async function crearClaveDelTelefonoDelBanco(): Promise<void> {
  await exigirSesion();
  await crearClaveDelBanco();
  volverConExito(`${BANDEJA_DEL_BANCO}#telefono`, "Clave nueva creada. Copia la dirección de abajo en MacroDroid: la anterior ya no vale.");
}

/** Quita un «ya pagué» de un cliente que no va a llegar (se equivocó al escribirlo). */
export async function quitarAvisoDePagoDelCliente(datos: FormData): Promise<void> {
  await exigirSesion();
  const id = numero(datos, "id");
  if (id) await quitarAvisoDePago(id);
  volverConExito(BANDEJA_DEL_BANCO, "Aviso quitado.");
}
