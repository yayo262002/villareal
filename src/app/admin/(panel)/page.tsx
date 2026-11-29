import Link from "next/link";
import { listarClientes, resumenDeudas, seLeCobra } from "@/lib/clientes";
import { clientesConVencimiento, proveedoresConVencimiento } from "@/lib/vencimientos";
import { describirUrgencia, describirVencimiento, porUrgencia } from "@/lib/credito";
import { cierreDelDia } from "@/lib/caja";
import { listarPagos, totalCobradoUsd } from "@/lib/pagos";
import { conLineas, contarVentasPorEntregar, listarVentas, listarVentasPorEntregar, totalVendidoUsd, vendidoDesde } from "@/lib/ventas";
import { numeroDeNota, resumenDeLineas } from "@/lib/entregas";
import { diasEntre } from "@/lib/credito";
import { METODOS_PAGO, cantidad, fechaCorta, formatearMonto, hoy, mesLegible, redondear, usd } from "@/lib/dinero";
import { listarCopiasNube } from "@/lib/copias-nube";
import { enlaceWhatsappA, mensajeOfrecer } from "@/lib/whatsapp";
import { ultimosRecordatorios } from "@/lib/recordatorios";
import { existencias } from "@/lib/inventario";
import { anotarContactoAccion, copiarAhora } from "@/lib/acciones";
import { estudioDeClientes } from "@/lib/estudio-de-clientes";
import { describirTrato } from "@/lib/seguimiento";
import { generarAvisosSiFaltan } from "@/lib/avisos";
import { resumenDelBanco } from "@/lib/banco";
import { contarPedidosNuevos } from "@/lib/pedidos-web";
import { negocio } from "@/config/negocio";
import { Avisos, type ParametrosAviso } from "@/components/avisos";
import estilos from "./panel.module.css";
import { exigirPanel } from "@/lib/panel";

export const metadata = { title: "Resumen" };

export default async function PaginaResumen({ searchParams }: { searchParams: Promise<ParametrosAviso> }) {
  await exigirPanel();
  const parametros = await searchParams;
  const mes = hoy().slice(0, 7);
  // Los avisos del día en la campanita, por si la tarea de la mañana no corrió todavía (solo escribe si faltan).
  await generarAvisosSiFaltan();
  // Los clientes, todas las ventas (con sus líneas), los abonos y los recordatorios se leen una sola vez y sirven para
  // las deudas, los vencimientos y el estudio de clientes: antes cada uno los volvía a leer.
  const [clientes, todasLasVentas, todosLosPagos, ultimasVentas, ultimosPagos, vendido, cobrado, copiasNube, porEntregar, vendidoEsteMes, proveedores, recordados, inventario] =
    await Promise.all([
      listarClientes(),
      listarVentas(100000).then(conLineas),
      listarPagos(100000),
      listarVentas(5),
      listarPagos(5),
      totalVendidoUsd(),
      totalCobradoUsd(),
      listarCopiasNube(),
      contarVentasPorEntregar(),
      vendidoDesde(`${mes}-01`),
      proveedoresConVencimiento(),
      ultimosRecordatorios(),
      existencias(),
    ]);
  const [deudas, conVencimiento, estudio] = await Promise.all([
    resumenDeudas(clientes),
    clientesConVencimiento(hoy(), { clientes, ventas: todasLasVentas }),
    estudioDeClientes(hoy(), true, { clientes, ventas: todasLasVentas, pagos: todosLosPagos, recordados }),
  ]);
  const [hoyCierre, entregas, banco, pedidosNuevos] = await Promise.all([cierreDelDia(hoy()), listarVentasPorEntregar().then(conLineas), resumenDelBanco(), contarPedidosNuevos()]);
  const fecha = hoy();
  const atrasoDe = (e: (typeof entregas)[number]) => (e.entrega_prevista ? diasEntre(e.entrega_prevista, fecha) : null);
  const atrasadas = entregas.filter((e) => (atrasoDe(e) ?? -1) > 0).length;
  const paraHoy = entregas.filter((e) => atrasoDe(e) === 0).length;
  // Quien debe, por lo que vence antes: el más atrasado arriba, después el que vence hoy, mañana…
  // Lo que deben los de la casa (la familia del dueño) no se cobra.
  const deudores = conVencimiento.filter((c) => c.saldo_usd > 0 && seLeCobra(c)).sort(porUrgencia);
  const vencido = redondear(deudores.reduce((s, c) => s + c.vencido_usd, 0));
  const acreedores = proveedores.filter((p) => p.saldo_usd > 0).sort(porUrgencia);
  const debo = redondear(acreedores.reduce((s, p) => s + p.saldo_usd, 0));
  // «Recordar» va por /admin/recordar/[id], que arma el mensaje con las notas y deja anotado el día. Solo con teléfono.
  const puedeRecordar = (c: (typeof deudores)[number]) => enlaceWhatsappA(c.telefono, "") !== null;
  const recordadoEl = (id: number) => recordados.get(id) ?? null;
  // Para recordar hoy: pasó su plazo y no se le ha escrito en la última semana.
  const porRecordar = deudores.filter((c) => c.vencido_usd > 0 && puedeRecordar(c) && (!recordadoEl(c.id) || diasEntre(recordadoEl(c.id)!, fecha) >= 7));
  // El inventario que anda bajo, para avisarlo arriba.
  const inventarioBajo = inventario.filter((e) => e.seguido && (e.estado === "sin" || e.estado === "poco"));
  // El estudio de clientes: a quién toca llamar porque lleva una semana o más sin trato.
  const porLlamar = estudio.filter((e) => e.trato.porLlamar);
  const ofrecer = (e: (typeof estudio)[number]) =>
    enlaceWhatsappA(e.cliente.telefono, mensajeOfrecer({ negocio: negocio.nombre, cliente: e.cliente.nombre, productos: e.trato.loQueCompra, web: negocio.web }));

  return (
    <>
      <h1 className={estilos.titulo}>Resumen</h1>
      <Avisos parametros={parametros} />

      <nav aria-label="Lo que más se hace" className={estilos.atajos}>
        <Link href="/admin/clientes?alta=1#nuevo" className="boton">
          Cliente nuevo
        </Link>
        <Link href="/admin/ventas" className="boton">
          Anotar venta
        </Link>
        <Link href="/admin/pagos" className="boton">
          Registrar abono
        </Link>
        <Link href="/admin/despacho" className="boton boton--acento">
          Ruta de despacho
        </Link>
      </nav>

      <section className={`tarjeta ${estilos.hoy}`}>
        <div className={estilos.encabezado}>
          <h2 className={estilos.subtitulo} style={{ marginBottom: 0 }}>
            Hoy, {fechaCorta(hoy())}
          </h2>
          <Link href="/admin/caja">Cierre del día</Link>
        </div>
        <dl className={estilos.hoyCifras}>
          <div>
            <dt>Vendido</dt>
            <dd>{usd(hoyCierre.ventas.total_usd)}</dd>
          </div>
          <div>
            <dt>Entró</dt>
            <dd>{usd(hoyCierre.cobrado.total_usd)}</dd>
          </div>
          <div>
            <dt>Salió</dt>
            <dd>{usd(hoyCierre.pagado_a_proveedores.total_usd)}</dd>
          </div>
        </dl>
      </section>

      {pedidosNuevos > 0 && (
        <section className={`tarjeta ${estilos.tarjetaAviso}`}>
          <div className={estilos.encabezado}>
            <h2 className={estilos.subtitulo} style={{ marginBottom: 0 }}>
              {pedidosNuevos === 1 ? "1 pedido nuevo desde la web" : `${pedidosNuevos} pedidos nuevos desde la web`}
            </h2>
            <Link href="/admin/pedidos" className="boton">
              Verlos
            </Link>
          </div>
          <p className="ayuda" style={{ marginBottom: 0 }}>
            Te llegaron también por WhatsApp. Al contestarlos, márcalos «Atendido».
          </p>
        </section>
      )}

      {banco.por_identificar > 0 && (
        <section className={`tarjeta ${estilos.tarjetaAviso}`}>
          <div className={estilos.encabezado}>
            <h2 className={estilos.subtitulo} style={{ marginBottom: 0 }}>
              {banco.por_identificar === 1 ? "1 pago móvil por identificar" : `${banco.por_identificar} pagos móviles por identificar`}
            </h2>
            <Link href="/admin/banco" className="boton">
              Decir de quién son
            </Link>
          </div>
          <p className="ayuda" style={{ marginBottom: 0 }}>
            Entraron al banco y no se sabe de quién son: hasta que lo digas, no están abonados a nadie.
          </p>
        </section>
      )}

      {entregas.length > 0 && (
        <section className={`tarjeta ${atrasadas > 0 ? estilos.tarjetaAviso : ""}`}>
          <div className={estilos.encabezado} style={{ marginBottom: "var(--espacio-3)" }}>
            <h2 className={estilos.subtitulo} style={{ marginBottom: 0 }}>
              Entregas pendientes ({entregas.length})
              {paraHoy > 0 ? ` · ${paraHoy} para hoy` : ""}
              {atrasadas > 0 ? ` · ${atrasadas} ${atrasadas === 1 ? "atrasada" : "atrasadas"}` : ""}
            </h2>
            <Link href="/admin/despacho" className="boton boton--acento">
              Hacer la ruta
            </Link>
          </div>
          <ul className={estilos.pedidos}>
            {entregas.slice(0, 8).map((e) => {
              const atraso = atrasoDe(e);
              const plazo =
                atraso === null ? "" : atraso > 0 ? `atrasada: era para el ${fechaCorta(e.entrega_prevista!)}` : atraso === 0 ? "para hoy" : atraso === -1 ? "para mañana" : `para el ${fechaCorta(e.entrega_prevista!)}`;
              return (
                <li key={e.id}>
                  <p>
                    <Link href={`/admin/clientes/${e.cliente_id}`}>
                      <strong>{e.cliente_nombre}</strong>
                    </Link>
                    {" · "}
                    {resumenDeLineas(e.lineas)}
                    {" · "}
                    <Link href={`/admin/ventas/${e.id}/nota`}>nota {numeroDeNota(e.id)}</Link>
                    {plazo && <span className={atraso !== null && atraso > 0 ? estilos.vencida : "ayuda"}> · {plazo}</span>}
                  </p>
                </li>
              );
            })}
          </ul>
          {entregas.length > 8 && (
            <p className={estilos.ayuda} style={{ marginTop: "var(--espacio-3)", marginBottom: 0 }}>
              <Link href="/admin/despacho">Ver las {entregas.length} en el despacho</Link>
            </p>
          )}
        </section>
      )}

      {porRecordar.length > 0 && (
        <section className={`tarjeta ${estilos.tarjetaAviso}`}>
          <div className={estilos.encabezado} style={{ marginBottom: "var(--espacio-3)" }}>
            <h2 className={estilos.subtitulo} style={{ marginBottom: 0 }}>
              Cobros para recordar ({porRecordar.length})
            </h2>
            <Link href="/admin/cuentas">Lo que te deben</Link>
          </div>
          <ul className={estilos.pedidos}>
            {porRecordar.slice(0, 8).map((c) => (
              <li key={c.id} data-recordar={c.id}>
                <p>
                  <Link href={`/admin/clientes/${c.id}`}>
                    <strong>{c.rotulo}</strong>
                  </Link>
                  {" · "}
                  <span className={estilos.vencida}>
                    debe {usd(c.saldo_usd)}, {describirVencimiento(c.mayor_atraso).toLowerCase()}
                  </span>
                  {" · "}
                  <span className="ayuda">{recordadoEl(c.id) ? `recordado el ${fechaCorta(recordadoEl(c.id)!)}` : "sin recordar"}</span>
                  {" · "}
                  <a href={`/admin/recordar/${c.id}`} target="_blank" rel="noopener" className={estilos.whatsapp}>
                    Recordar
                  </a>
                </p>
              </li>
            ))}
          </ul>
          <p className={estilos.ayuda} style={{ marginTop: "var(--espacio-3)", marginBottom: 0 }}>
            Pasaron su plazo y no se les ha escrito en la última semana. «Recordar» abre WhatsApp con el mensaje y deja anotado el día.
          </p>
        </section>
      )}

      {porLlamar.length > 0 && (
        <section className="tarjeta">
          <div className={estilos.encabezado} style={{ marginBottom: "var(--espacio-3)" }}>
            <h2 className={estilos.subtitulo} style={{ marginBottom: 0 }}>
              Clientes por llamar ({porLlamar.length})
            </h2>
            <Link href="/admin/clientes/seguimiento">Estudio de clientes</Link>
          </div>
          <ul className={estilos.pedidos}>
            {porLlamar.slice(0, 6).map((e) => {
              const whatsapp = ofrecer(e);
              return (
                <li key={e.cliente.id}>
                  <div style={{ margin: "0 0 var(--espacio-2)" }}>
                    <Link href={`/admin/clientes/${e.cliente.id}`}>
                      <strong>{e.cliente.rotulo}</strong>
                    </Link>
                    {" · "}
                    <span className="ayuda">{describirTrato(e.trato).toLowerCase()}</span>
                    {e.trato.loQueCompra.length > 0 ? <span className="ayuda"> · suele comprar {e.trato.loQueCompra.join(", ")}</span> : null}
                    {" · "}
                    {whatsapp && (
                      <>
                        <a href={whatsapp} target="_blank" rel="noopener" className={estilos.whatsapp}>
                          Ofrecer
                        </a>
                        {" · "}
                      </>
                    )}
                    <form action={anotarContactoAccion} style={{ display: "inline" }}>
                      <input type="hidden" name="cliente_id" value={e.cliente.id} />
                      <input type="hidden" name="tipo" value="llamada" />
                      <input type="hidden" name="volver_a" value="/admin" />
                      <button type="submit" className={`${estilos.botonEnlace} ${estilos.enLinea}`}>
                        Lo llamé hoy
                      </button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className={estilos.ayuda} style={{ marginTop: "var(--espacio-3)", marginBottom: 0 }}>
            Llevan una semana o más sin compra, abono, recordatorio ni llamada anotada: para ofrecerles mercancía y ver cómo va todo.
          </p>
        </section>
      )}

      {inventarioBajo.length > 0 && (
        <p className="aviso aviso--aviso">
          Inventario:{" "}
          {inventarioBajo
            .map((e) => (e.estado === "sin" ? `${e.nombre} sin existencia` : `${e.nombre} queda poco (${cantidad(e.existencia, e.unidad)}, para unos ${e.diasQueDura} días)`))
            .join("; ")}
          . <Link href="/admin/inventario">Ver inventario</Link>
        </p>
      )}

      <dl className={`${estilos.cifras} ${estilos["cifras--seis"]}`}>
        <div className={estilos.cifra}>
          <dt>Clientes</dt>
          <dd>
            <Link href="/admin/clientes">{clientes.length}</Link>
          </dd>
        </div>
        <div className={`${estilos.cifra} ${porEntregar > 0 ? estilos["cifra--alerta"] : ""}`}>
          <dt>Pedidos por entregar</dt>
          <dd>
            <Link href="/admin/despacho">{porEntregar}</Link>
          </dd>
        </div>
        <div className={estilos.cifra}>
          <dt>Vendido en {mesLegible(mes).toLowerCase()}</dt>
          <dd>{usd(vendidoEsteMes)}</dd>
        </div>
        <div className={estilos.cifra}>
          <dt>Vendido en total</dt>
          <dd>{usd(vendido)}</dd>
        </div>
        <div className={estilos.cifra}>
          <dt>Cobrado</dt>
          <dd>{usd(cobrado)}</dd>
        </div>
        <div className={`${estilos.cifra} ${deudas.total_por_cobrar_usd > 0 ? estilos["cifra--alerta"] : ""}`}>
          <dt>Me deben</dt>
          <dd>{usd(deudas.total_por_cobrar_usd)}</dd>
        </div>
        <div className={`${estilos.cifra} ${vencido > 0 ? estilos["cifra--alerta"] : ""}`}>
          <dt>Con el plazo vencido</dt>
          <dd>{usd(vencido)}</dd>
        </div>
        <div className={`${estilos.cifra} ${debo > 0 ? estilos["cifra--alerta"] : ""}`}>
          <dt>Debo a proveedores</dt>
          <dd>
            <Link href="/admin/proveedores">{usd(debo)}</Link>
          </dd>
        </div>
      </dl>

      <div className={estilos.dosColumnas}>
        <section className="tarjeta">
          <h2 className={estilos.subtitulo}>Quién debe</h2>
          {deudores.length === 0 ? (
            <p className="vacio">Nadie debe nada.</p>
          ) : (
            <div className="tabla-envoltorio">
              <table className="tabla tabla--fichas">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th className="numero">Debe</th>
                    <th>Plazo</th>
                    <th>
                      <span className="visualmente-oculto">Recordar</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {deudores.slice(0, 8).map((c) => (
                    <tr key={c.id}>
                      <td data-label="Cliente">
                        <Link href={`/admin/clientes/${c.id}`}>{c.rotulo}</Link>
                      </td>
                      <td data-label="Debe" className={`numero ${c.vencido_usd > 0 ? estilos.vencida : estilos.deuda}`}>{usd(c.saldo_usd)}</td>
                      <td data-label="Plazo">
                        <span className={c.vencido_usd > 0 ? estilos.vencida : "ayuda"}>{describirUrgencia(c.urgencia)}</span>
                      </td>
                      <td>
                        {puedeRecordar(c) && (
                          <a href={`/admin/recordar/${c.id}`} target="_blank" rel="noopener" className={estilos.whatsapp}>
                            Recordar
                          </a>
                        )}
                        {recordadoEl(c.id) && <span className="ayuda"> Recordado el {fechaCorta(recordadoEl(c.id)!)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {deudores.length > 8 && (
                <p className={estilos.ayuda}>
                  <Link href="/admin/cuentas">Ver todo lo que te deben</Link>
                </p>
              )}
            </div>
          )}
        </section>

        <section className="tarjeta">
          <h2 className={estilos.subtitulo}>A quién le debo</h2>
          {acreedores.length === 0 ? (
            <p className="vacio">
              No debes nada a ningún proveedor. <Link href="/admin/proveedores">Ver proveedores</Link>.
            </p>
          ) : (
            <div className="tabla-envoltorio">
              <table className="tabla tabla--fichas">
                <thead>
                  <tr>
                    <th>Proveedor</th>
                    <th className="numero">Le debo</th>
                    <th>Plazo</th>
                  </tr>
                </thead>
                <tbody>
                  {acreedores.slice(0, 8).map((p) => (
                    <tr key={p.id}>
                      <td data-label="Proveedor">
                        <Link href={`/admin/proveedores/${p.id}`}>{p.nombre}</Link>
                      </td>
                      <td data-label="Le debo" className={`numero ${p.vencido_usd > 0 ? estilos.vencida : estilos.deuda}`}>{usd(p.saldo_usd)}</td>
                      <td data-label="Plazo">
                        {p.vencido_usd > 0 ? (
                          <span className={estilos.vencida}>{describirUrgencia(p.urgencia)}</span>
                        ) : p.proximo_vencimiento ? (
                          <span className="ayuda">{describirUrgencia(p.urgencia)}</span>
                        ) : (
                          ""
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="tarjeta">
          <h2 className={estilos.subtitulo}>Últimos abonos</h2>
          {ultimosPagos.length === 0 ? (
            <p className="vacio">
              Todavía no hay abonos. <Link href="/admin/pagos">Registrar el primero</Link>.
            </p>
          ) : (
            <div className="tabla-envoltorio">
              <table className="tabla tabla--fichas">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Cliente</th>
                    <th>Método</th>
                    <th className="numero">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {ultimosPagos.map((p) => (
                    <tr key={p.id}>
                      <td data-label="Fecha">{fechaCorta(p.fecha)}</td>
                      <td data-label="Cliente">
                        <Link href={`/admin/clientes/${p.cliente_id}`}>{p.cliente_nombre}</Link>
                      </td>
                      <td data-label="Método">{METODOS_PAGO[p.metodo]}</td>
                      <td data-label="Monto" className="numero">{formatearMonto(p.monto, p.moneda)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="tarjeta">
        <h2 className={estilos.subtitulo}>Últimas ventas</h2>
        {ultimasVentas.length === 0 ? (
          <p className="vacio">
            Todavía no hay ventas. <Link href="/admin/ventas">Registrar la primera</Link>.
          </p>
        ) : (
          <div className="tabla-envoltorio">
            <table className="tabla tabla--fichas">
              <thead>
                <tr>
                  <th>Nota</th>
                  <th>Fecha</th>
                  <th>Cliente</th>
                  <th className="numero">Total</th>
                </tr>
              </thead>
              <tbody>
                {ultimasVentas.map((v) => (
                  <tr key={v.id}>
                    <td data-label="Nota">
                      <Link href={`/admin/ventas/${v.id}/nota`}>{numeroDeNota(v.id)}</Link>
                    </td>
                    <td data-label="Fecha">{fechaCorta(v.fecha)}</td>
                    <td data-label="Cliente">
                      <Link href={`/admin/clientes/${v.cliente_id}`}>{v.cliente_nombre}</Link>
                    </td>
                    <td data-label="Total" className="numero">{usd(v.total_usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="tarjeta">
        <h2 className={estilos.subtitulo}>El panel como app</h2>
        <p className={estilos.ayuda} style={{ marginBottom: 0 }}>
          Ponlo en la pantalla de inicio del teléfono: abre de un toque, a pantalla completa y con el león de icono.{" "}
          <Link href="/admin/app">Cómo hacerlo</Link>. Y en la campanita de arriba, <Link href="/admin/avisos">los avisos</Link>: actívalos en el
          teléfono y cada mañana llega el resumen del día. Si algo no se entiende, <Link href="/admin/ayuda">cómo se usa el panel</Link>. Y para responder a los clientes,{" "}
          <Link href="/admin/stickers">stickers de Villa Real</Link>.
        </p>
      </section>

      <section className="tarjeta">
        <h2 className={estilos.subtitulo}>Copias de seguridad</h2>
        <p className={estilos.ayuda}>
          Todo lo que registras, fotos incluidas, cabe en un solo archivo. Cada noche se guarda una
          copia en la nube (se conservan las últimas 14). Descarga una de vez en cuando y guárdala en
          Drive o en otro teléfono: con ese archivo se recupera todo.
        </p>
        <div className={estilos.accionesApiladas}>
          <a href="/admin/copia" download className="boton boton--secundario">
            Descargar copia de ahora
          </a>
          <form action={copiarAhora}>
            <button type="submit" className="boton boton--secundario">
              Guardar copia en la nube
            </button>
          </form>
        </div>
        {copiasNube.length > 0 && (
          <ul className={estilos.copias}>
            {copiasNube.map((c) => (
              <li key={c.id}>
                <span>
                  {fechaCorta(c.creado_en)} {c.creado_en.slice(11, 16)} · {Math.round(c.tamano / 1024)} KB
                </span>
                <a href={`/admin/copias/${c.id}`} download>
                  Descargar
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
