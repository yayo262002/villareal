// Prueba de extremo a extremo: usa la web como la usaría el dueño, por los
// formularios HTML, y comprueba que las cuentas cuadran.
//
//   npm run prueba:local   arranca `next start` con una base temporal (hace
//                          falta `npm run build` antes). Prueba también los
//                          precios, porque la base es de usar y tirar.
//   npm run prueba:web     contra la web publicada, SOLO MIRANDO. Allí están
//                          los datos de verdad del negocio: no crea, no
//                          cambia ni borra nada. Abre cada pantalla, baja
//                          las descargas y comprueba la copia de seguridad.
//
// La clave sale de `.env.local`; aquí no hay secretos.

import { spawn } from "node:child_process";
import { createHmac, generateKeyPairSync, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";

const raiz = process.cwd();
const urlWeb = process.argv.find((a) => a.startsWith("--url="))?.slice(6) ?? null;
const enProduccion = urlWeb !== null;

const env = Object.fromEntries(
  fs
    .readFileSync(path.join(raiz, ".env.local"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);

// Otro puerto con PUERTO_PRUEBA, para correr dos pruebas a la vez (dos copias del proyecto).
const puerto = Number(process.env.PUERTO_PRUEBA) || 3112;
const base = urlWeb ?? `http://localhost:${puerto}`;
const carpetaTemporal = fs.mkdtempSync(path.join(os.tmpdir(), "villareal-prueba-"));
const rutaDb = path.join(carpetaTemporal, "prueba.db");
const usd = (n) => "USD " + n;

// Un PNG de 1×1 válido, para subirlo como «foto de la nota».
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** La foto de la nota firmada que exige cada entrega. */
const fotoFirmada = () => new File([png], "nota-firmada.png", { type: "image/png" });
/** La foto de un producto como las de catálogo: alto y blanco, con el paquete (rojo) pequeño en el medio. */
async function fotoDeProducto() {
  const png = await sharp({ create: { width: 300, height: 600, channels: 3, background: "#ffffff" } })
    .composite([{ input: await sharp({ create: { width: 100, height: 100, channels: 3, background: "#d02020" } }).png().toBuffer(), left: 100, top: 250 }])
    .png()
    .toBuffer();
  return new File([png], "paquete.png", { type: "image/png" });
}

/** Una «foto» con la lectura escrita dentro: el lector de las pruebas la saca de ahí en vez de mirar la imagen. */
const fotoLeida = (lectura) => new File([png, JSON.stringify(lectura)], "nota-firmada.png", { type: "image/png" });

/** La marca de pecorino que se crea en la prueba de precios y se vende después. */
let varianteSortilegio = 0;

let fallos = 0;
function comprobar(nombre, condicion, detalle = "") {
  console.log(`${condicion ? "ok   " : "FALLO"} ${nombre}${condicion ? "" : " → " + detalle}`);
  if (!condicion) fallos++;
}

// ---------- La base temporal de la prueba local, para comprobar ----------

/** Lee el archivo temporal. Solo en local: la base de verdad no se toca desde aquí. */
async function consultar(sql, args = []) {
  const db = new DatabaseSync(rutaDb, { readOnly: true });
  try {
    return db.prepare(sql).all(...args).map((f) => ({ ...f }));
  } finally {
    db.close();
  }
}

/** Escribe en el archivo temporal. Solo en local, para casos que el panel no deja crear (las tasas de otros días). */
function escribirEnLocal(sql, args = []) {
  const db = new DatabaseSync(rutaDb);
  try {
    db.prepare(sql).run(...args);
  } finally {
    db.close();
  }
}

async function cuentasDe(clienteId) {
  const [f] = await consultar(
    `select
       coalesce((select sum(total_usd) from ventas where cliente_id = ?), 0) as ventas,
       coalesce((select sum(monto_usd) from pagos where cliente_id = ?), 0) as pagos,
       (select count(*) from adjuntos where cliente_id = ?) as fotos`,
    [clienteId, clienteId, clienteId],
  );
  return { ventas: Number(f.ventas), pagos: Number(f.pagos), fotos: Number(f.fotos) };
}

const cerca = (a, b) => Math.abs(a - b) < 0.005;

/** React parte los textos con comentarios vacíos; sin ellos se lee como lo ve la gente. */
const legible = (html) => html.replaceAll("<!-- -->", "");
const numeroDeNota = (id) => `N.º ${String(id).padStart(6, "0")}`;

// ---------- La web ----------

let cookie = `villareal_sesion=${createHmac("sha256", env.ADMIN_CLAVE).update("panel-villareal-v1").digest("hex")}`;

async function pagina(ruta, conCookie = cookie, aunqueNoSeaHtml = false) {
  const t = Date.now();
  const r = await fetch(base + ruta, { headers: { cookie: conCookie }, redirect: "manual" });
  return {
    status: r.status,
    cabeceras: r.headers,
    html: r.status === 200 || aunqueNoSeaHtml ? await r.text() : "",
    destino: decodeURIComponent(r.headers.get("location") ?? ""),
    ms: Date.now() - t,
  };
}

/**
 * La portada se guarda hecha y se rehace al cambiar un precio o la tasa.
 * Rehacerla tarda un instante: quien la pida en ese mismo momento recibe
 * la anterior. Aquí se espera a que enseñe lo nuevo, como mucho 5 segundos.
 */
async function portadaCon(texto) {
  let ultima = await pagina("/", "");
  for (let i = 0; i < 20 && !ultima.html.includes(texto); i++) {
    await new Promise((r) => setTimeout(r, 250));
    ultima = await pagina("/", "");
  }
  return ultima;
}

/** Como `portadaCon`, para cualquier página que se guarda hecha (Ofertas). */
async function paginaCon(ruta, texto) {
  let ultima = await pagina(ruta, "");
  for (let i = 0; i < 20 && !ultima.html.includes(texto); i++) {
    await new Promise((r) => setTimeout(r, 250));
    ultima = await pagina(ruta, "");
  }
  return ultima;
}

/** El identificador de la acción del formulario que contiene `marca`. */
function accionDe(html, marca, segundaMarca = "") {
  const formulario = (html.match(/<form[\s\S]*?<\/form>/g) ?? []).find((f) => f.includes(marca) && f.includes(segundaMarca));
  if (!formulario) throw new Error(`No hay formulario con ${marca}`);
  const accion = formulario.match(/name="(\$ACTION_ID_[a-f0-9]+)"/);
  if (!accion) throw new Error(`El formulario de ${marca} no lleva acción`);
  return accion[1];
}

/** Envía un formulario como lo haría el navegador sin JavaScript. */
async function enviar(ruta, marca, campos, conCookie = cookie, cabeceras = {}, segundaMarca = "") {
  const { html, status } = await pagina(ruta, conCookie);
  if (status !== 200) throw new Error(`GET ${ruta} → ${status}`);
  const datos = new FormData();
  datos.set(accionDe(html, marca, segundaMarca), "");
  for (const [k, v] of Object.entries(campos)) {
    if (Array.isArray(v)) for (const uno of v) datos.append(k, uno);
    else datos.set(k, v);
  }
  const t = Date.now();
  const r = await fetch(base + ruta, { method: "POST", headers: { cookie: conCookie, ...cabeceras }, body: datos, redirect: "manual" });
  return {
    status: r.status,
    destino: decodeURIComponent(r.headers.get("location") ?? ""),
    galleta: r.headers.get("set-cookie") ?? "",
    ms: Date.now() - t,
  };
}

/** El mismo formulario mandado dos veces a la vez (dos toques, dos teléfonos): la página se pide una vez y los dos envíos salen juntos. */
async function enviarDosVeces(ruta, marca, campos, segundaMarca = "") {
  const { html, status } = await pagina(ruta, cookie);
  if (status !== 200) throw new Error(`GET ${ruta} → ${status}`);
  const accion = accionDe(html, marca, segundaMarca);
  const uno = async () => {
    const datos = new FormData();
    datos.set(accion, "");
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    const r = await fetch(base + ruta, { method: "POST", headers: { cookie }, body: datos, redirect: "manual" });
    return { status: r.status, destino: decodeURIComponent(r.headers.get("location") ?? "") };
  };
  return Promise.all([uno(), uno()]);
}

// ---------- Arranque del servidor local ----------

let servidor = null;
let salidaServidor = "";

async function arrancarServidor() {
  // Next lee `.env.local` por su cuenta: con las variables de Turso vacías
  // pero definidas no las pisa, y la prueba nunca toca la nube.
  servidor = spawn(process.execPath, [path.join(raiz, "node_modules/next/dist/bin/next"), "start", "-p", String(puerto)], {
    cwd: raiz,
    env: { ...process.env, ...env, TURSO_DATABASE_URL: "", TURSO_AUTH_TOKEN: "", RUTA_BASE_DATOS: rutaDb, MAPA_APAGADO: "1", LECTOR_DE_NOTAS_FALSO: "1", RECUPERACION_A_LA_CONSOLA: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  servidor.stdout.on("data", (d) => (salidaServidor += d));
  servidor.stderr.on("data", (d) => (salidaServidor += d));
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(base + "/admin/entrar");
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("El servidor no arrancó:\n" + salidaServidor);
}

// ---------- Las pruebas ----------

async function probarEntrada() {
  const sinSesion = await pagina("/admin", "");
  comprobar("el panel sin sesión manda a entrar", sinSesion.status === 307 && sinSesion.destino.includes("/admin/entrar"));

  // Una clave mala deja anotado el fallo: en la web publicada no se prueba.
  if (!enProduccion) {
    const mala = await enviar("/admin/entrar", 'name="clave"', { clave: "incorrecta" }, "");
    comprobar("una clave incorrecta no entra", mala.destino.includes("no es correcta"));
  }

  const buena = await enviar("/admin/entrar", 'name="clave"', { clave: env.ADMIN_CLAVE }, "");
  const valor = buena.galleta.match(/villareal_sesion=([^;]+)/)?.[1];
  comprobar(`entrar con la clave (${buena.ms} ms)`, buena.status === 303 && Boolean(valor), `${buena.status} ${buena.destino}`);
  if (valor) cookie = `villareal_sesion=${valor}`;
}

/** Lo que ven los buscadores y quien recibe un enlace. Solo lee: vale en local y en la web. */
async function probarPresentacion(portada) {
  const html = portada.html;
  comprobar("la portada dice qué se vende y dónde", html.includes('lang="es-VE"') && /<meta name="description" content="[^"]*Barquisimeto/.test(html));
  comprobar("vista previa para WhatsApp: título, descripción e imagen", /property="og:title"/.test(html) && /property="og:description"/.test(html) && /property="og:image" content="[^"]*opengraph-image/.test(html));
  comprobar("datos de la tienda para los buscadores", /"@type":"Store"/.test(html) && html.includes('"addressLocality":"Barquisimeto"') && html.includes('"telephone":"+584246343236"'));
  comprobar(
    "llamada a quien monta su negocio y cómo llegar",
    legible(html).includes("¿Estás montando tu negocio?") && html.includes("Contactar por WhatsApp") && html.includes("google.com/maps/search") && html.includes("Saltar al contenido") && html.includes('id="contacto"'),
  );

  let r = await fetch(base + "/opengraph-image");
  comprobar("imagen de vista previa de la portada", r.status === 200 && r.headers.get("content-type") === "image/png" && (await r.arrayBuffer()).byteLength > 20000);

  const ruta = html.match(/href="(\/producto\/\d+[a-z0-9-]*)"/)?.[1];
  const ficha = await pagina(ruta, "");
  comprobar("página de producto: dirección propia, compartir y datos para buscadores", ficha.html.includes(`rel="canonical" href="`) && ficha.html.includes(ruta) && ficha.html.includes("Compartir este producto por WhatsApp") && /"@type":"Product"/.test(ficha.html));
  r = await fetch(base + ruta + "/opengraph-image");
  comprobar("imagen de vista previa del producto", r.status === 200 && r.headers.get("content-type") === "image/png" && (await r.arrayBuffer()).byteLength > 20000);

  r = await fetch(base + "/robots.txt");
  const robots = await r.text();
  comprobar("los buscadores no entran al panel", robots.includes("Disallow: /admin") && robots.includes("sitemap.xml"));
  r = await fetch(base + "/sitemap.xml");
  const mapa = await r.text();
  comprobar("mapa del sitio con los productos, Productos, Ofertas y cada categoría", r.status === 200 && mapa.includes("/producto/") && mapa.includes("/productos<") && mapa.includes("/ofertas<") && mapa.includes("/categoria/"));
  r = await fetch(base + "/manifest.webmanifest");
  const manifiesto = await r.json().catch(() => ({}));
  comprobar("se puede poner en la pantalla de inicio del teléfono", manifiesto.short_name === "Villa Real" && manifiesto.icons?.length >= 2);
  r = await fetch(base + "/admin/manifest.webmanifest", { redirect: "manual" });
  const manifiestoPanel = r.status === 200 ? await r.json().catch(() => ({})) : {};
  comprobar(
    "el panel tiene su propia app: manifiesto sin sesión, que abre en el panel",
    r.status === 200 && manifiestoPanel.short_name === "Panel" && manifiestoPanel.start_url === "/admin" && manifiestoPanel.display === "standalone" && manifiestoPanel.shortcuts?.length === 4,
    String(r.status),
  );
  const entrada = await pagina("/admin/entrar", "");
  comprobar(
    "la entrada enlaza el manifiesto del panel y se abre a pantalla completa en iPhone",
    entrada.html.includes('href="/admin/manifest.webmanifest"') && entrada.html.includes('name="apple-mobile-web-app-title" content="Panel"'),
  );
  for (const icono of ["/marca/icono-192.png", "/marca/icono-512.png", "/apple-icon.png"]) {
    r = await fetch(base + icono);
    comprobar(`icono ${icono}`, r.status === 200 && r.headers.get("content-type") === "image/png");
  }

  comprobar("cabeceras de seguridad", portada.cabeceras.get("x-frame-options") === "DENY" && portada.cabeceras.get("x-content-type-options") === "nosniff");
  r = await fetch(base + "/admin/entrar");
  comprobar("el panel no sale en los buscadores", (r.headers.get("x-robots-tag") ?? "").includes("noindex"));

  const perdida = await pagina("/esta-pagina-no-existe", "");
  r = await fetch(base + "/esta-pagina-no-existe");
  comprobar("página no encontrada, en castellano", r.status === 404 && (await r.text()).includes("No encontramos esa página"), String(perdida.status));
}

/** Solo en local: cinco claves malas desde una dirección la dejan fuera, a ella sola. */
async function probarFreno() {
  const intruso = { "x-forwarded-for": "203.0.113.7" };
  let ultimo;
  for (let i = 0; i < 5; i++) ultimo = await enviar("/admin/entrar", 'name="clave"', { clave: `mala-${i}` }, "", intruso);
  comprobar("las cinco primeras claves malas se rechazan una a una", ultimo.destino.includes("no es correcta"), ultimo.destino);
  const bloqueado = await enviar("/admin/entrar", 'name="clave"', { clave: env.ADMIN_CLAVE }, "", intruso);
  comprobar("a la sexta, ni la clave buena entra desde esa dirección", bloqueado.destino.includes("Demasiados intentos") && !bloqueado.galleta.includes("villareal_sesion"), bloqueado.destino);
  const otro = await enviar("/admin/entrar", 'name="clave"', { clave: env.ADMIN_CLAVE }, "", { "x-forwarded-for": "198.51.100.4" });
  comprobar("desde otra dirección se sigue pudiendo entrar", otro.status === 303 && otro.galleta.includes("villareal_sesion"), otro.destino);
}

/** Solo en local: la tarea de cada mañana. La tasa de prueba es 36,50, muy lejos de la real. */
async function probarTareaDiaria() {
  let r = await fetch(base + "/api/tarea-diaria");
  comprobar("la tarea diaria sin clave se niega", r.status === 401);
  r = await fetch(base + "/api/tarea-diaria", { headers: { authorization: "Bearer " + env.CRON_SECRET } });
  const resultado = await r.json().catch(() => ({}));
  comprobar("la tarea diaria guarda la copia", resultado.copia?.estado === "guardada", JSON.stringify(resultado));
  comprobar("la tarea diaria exporta el día anterior (o dice que no hubo movimientos)", ["guardada", "sin_movimientos"].includes(resultado.exportacion?.estado), JSON.stringify(resultado.exportacion));
  comprobar(
    "una tasa que salta demasiado no entra sola",
    ["rechazada", "sin_respuesta", "se_queda"].includes(resultado.tasa?.estado),
    JSON.stringify(resultado.tasa),
  );
  const panel = (await pagina("/admin/productos")).html;
  // Un lunes temprano la tasa del fin de semana (la del lunes) se queda sin aviso: la fuente aún da la del viernes.
  comprobar("la tasa sigue siendo la que había y el panel lo avisa", panel.includes('value="36.5"') && (resultado.tasa?.estado === "se_queda" || /No se (cambió|pudo traer) la tasa/.test(panel)));

  let cambio = await enviar("/admin/productos", 'name="encender"', { encender: "0" });
  comprobar("la actualización automática se puede apagar", cambio.destino.includes("ya no se actualiza sola"));
  r = await fetch(base + "/api/tarea-diaria", { headers: { authorization: "Bearer " + env.CRON_SECRET } });
  comprobar("apagada, la tarea diaria no toca la tasa", (await r.json()).tasa?.estado === "apagada");
  cambio = await enviar("/admin/productos", 'name="encender"', { encender: "1" });
  comprobar("y volver a encender", cambio.destino.includes("cada mañana"));
}

/** Solo en local: tasa, costo con dos márgenes, y lo que enseña la web. */
async function probarPrecios() {
  let r = await enviar("/admin/productos", 'name="tasa"', { tasa: "36.5" });
  comprobar("guardar la tasa del día", r.destino.includes("Tasa del día guardada"));

  r = await enviar("/admin/productos/1", 'id="precio-1"', {
    id: "1", nombre: "Queso amarillo", unidad: "kg", costo_usd: "6.8",
    margen_pct: "25", precio_usd: "",
  });
  comprobar("costo 6,80 con 25 %", r.destino.includes("guardado"), r.destino);

  const panel = (await pagina("/admin/productos")).html;
  const fichaDelAmarillo = (await pagina("/admin/productos/1")).html;
  comprobar(
    "panel: precio al mayor USD 8,50 = Bs 310,25, y nada de detal",
    fichaDelAmarillo.includes('value="8.5"') && panel.includes("Bs 310,25") && panel.includes("Precio al mayor") && !panel.includes("Al detal"),
  );

  r = await enviar("/admin/productos/2", 'id="precio-2"', {
    id: "2", nombre: "Mozzarella", unidad: "kg", costo_usd: "",
    margen_pct: "20", precio_usd: "",
  });
  comprobar("un margen sin costo se rechaza", r.destino.includes("hace falta el costo"), r.destino);

  r = await enviar("/admin/productos/2", 'id="precio-2"', {
    id: "2", nombre: "Mozzarella", unidad: "kg", costo_usd: "",
    margen_pct: "", precio_usd: "7",
  });
  comprobar("un precio escrito a mano se acepta", r.destino.includes("guardado"), r.destino);

  // Bs 255,50 es el último cambio: la mozzarella a USD 7 con la tasa a 36,50.
  const web = (await portadaCon("Bs 255,50")).html;
  comprobar("web: el precio al mayor del queso amarillo en bolívares, y nada de detal", web.includes("Precio al mayor") && web.includes("Bs 310,25") && !web.includes("al detal") && !web.includes("Al detal"));
  comprobar("web: dólares y tasa", web.includes(usd("8,50")) && web.includes("36,50"));
  comprobar("web: la mozzarella a 7 (Bs 255,50)", web.includes("Bs 255,50"));
  comprobar("portada: sin reseñas; van dentro de cada producto", !web.includes("«"));
  comprobar(
    "portada: cada producto con su foto (de referencia mientras no tenga la suya) y su enlace a los detalles, sin ningún dibujo",
    (web.match(/href="\/producto\/\d+-[a-z-]+"/g) ?? []).length >= 8 && web.includes('src="/productos/huevos.webp"') && web.includes('src="/productos/queso-amarillo.webp"') &&
      !web.includes("Dibujo de") && !web.includes("<svg viewBox=\"0 0 120 120\""),
  );
  comprobar("portada: los detalles ya no están en la portada", !web.includes("no se desborona"));
  const ficha = await pagina("/producto/2-mozzarella", "");
  comprobar("página de la mozzarella: ventajas, precio y pedir", ficha.status === 200 && ficha.html.includes("Perfecta para rallar") && ficha.html.includes("no se desborona") && ficha.html.includes("Bs 255,50") && ficha.html.includes("quiero%20pedir%20mozzarella"));
  const fichaAmarillo = await pagina("/producto/1-cualquier-nombre", "");
  comprobar(
    "página del queso amarillo: el precio al mayor, sus detalles, «Agregar al carrito» y otros de su familia",
    fichaAmarillo.html.includes("Bs 310,25") && legible(fichaAmarillo.html).includes("Al mayor, por kilo") && fichaAmarillo.html.includes("Por qué elegirlo") &&
      fichaAmarillo.html.includes(">Agregar al carrito<") && fichaAmarillo.html.includes("De la misma familia") && fichaAmarillo.html.includes('href="/categoria/quesos"'),
  );
  comprobar("todos los productos tienen detalles", (await Promise.all([3, 4].map((id) => pagina(`/producto/${id}`, "")))).every((p) => p.status === 200 && p.html.includes("Por qué elegirlo")));
  comprobar("un producto que no existe da 404", (await pagina("/producto/999-nada", "")).status === 404 && (await pagina("/producto/queso", "")).status === 404);
  comprobar("web: huevos y pecorino rallado, sin precio inventado", web.includes("Huevos") && web.includes("Pecorino") && web.includes("Consulta el precio del día"));
  comprobar("web: cada tarjeta con su «Agregar» y sus detalles; en la página, el pedido directo por WhatsApp", web.includes(">Agregar<") && web.includes(">Ver detalles<") && fichaAmarillo.html.includes("quiero%20pedir%20queso%20amarillo"));

  // Tipo → marca → presentación: el pecorino rallado de dos marcas, en bolsa de 500 g. Una marca nueva se crea sola al escribirla.
  r = await enviar("/admin/productos/4", 'id="variante-nueva-4-marca"', {
    producto_id: "4", marca: "Sortilegio", presentacion: "", contenido: "500 g", descripcion: "Rallado, semigraso, madurado", costo_usd: "", precio_usd: "4", foto: fotoFirmada(),
  });
  comprobar(
    "añadir una marca nueva con foto a un tipo de producto: la marca se crea sola y el aviso vuelve a su sección",
    r.destino.includes("?ok=«Pecorino Sortilegio 500 g» añadido") && r.destino.includes("Marca «Sortilegio» creada") && r.destino.includes("Con su foto") && r.destino.endsWith("#marcas"),
    r.destino,
  );
  varianteSortilegio = Number((await consultar("select max(id) as id from variantes"))[0].id);
  r = await enviar("/admin/productos/4", 'id="variante-nueva-4-marca"', { producto_id: "4", marca: "Guaralac", presentacion: "", contenido: "500 g", descripcion: "", costo_usd: "", precio_usd: "3.5" });
  comprobar("añadir otra sin foto", r.destino.includes("«Pecorino Guaralac 500 g» añadido"), r.destino);
  const guaralacId = Number((await consultar("select max(id) as id from variantes"))[0].id);
  // La misma marca escrita con otras mayúsculas no se repite; la presentación va en el nombre del artículo.
  r = await enviar("/admin/productos/4", 'id="variante-nueva-4-marca"', { producto_id: "4", marca: "SORTILEGIO", presentacion: "Bolsa", contenido: "1 kg", descripcion: "", costo_usd: "", precio_usd: "" });
  const [bolsaGrande] = await consultar("select v.id, v.nombre, m.nombre as marca from variantes v join marcas m on m.id = v.marca_id where v.id = (select max(id) from variantes)");
  const [{ n: sortilegios }] = await consultar("select count(*) as n from marcas where nombre like 'sortilegio'");
  comprobar(
    "la misma marca escrita de otra forma no se repite, y el artículo se nombra con su presentación",
    r.destino.includes("añadido") && !r.destino.includes("creada") && bolsaGrande?.marca === "Sortilegio" && bolsaGrande?.nombre === "Sortilegio bolsa de 1 kg" && Number(sortilegios) === 1,
    JSON.stringify([r.destino, bolsaGrande, sortilegios]),
  );
  await enviar("/admin/productos/4", `name="variante_id" value="${bolsaGrande.id}"`, { variante_id: String(bolsaGrande.id) }, cookie, {}, "Sí, eliminar");
  const portadaMarcas = (await portadaCon("Bs 127,75")).html;
  comprobar(
    "portada: el pecorino dice «desde» con la más barata (3,50) y cuántas marcas hay, sin nombrar ninguna, y lleva la foto de la primera marca (mercancía de verdad, no la de referencia)",
    /Al mayor, desde<\/p><p[^>]*>Bs 127,75/.test(portadaMarcas) && portadaMarcas.includes("2 marcas para elegir") && !portadaMarcas.includes("Sortilegio") &&
      portadaMarcas.includes(`/foto-variante/${varianteSortilegio}?v=`) && !portadaMarcas.includes("/productos/queso-rallado.webp") &&
      portadaMarcas.includes('href="/producto/4-pecorino#marcas"') && portadaMarcas.includes(">Ver opciones<") && portadaMarcas.includes("Ver opciones de Pecorino (2)"),
    portadaMarcas.slice(Math.max(0, portadaMarcas.indexOf("pecorino rallado</a>") - 100), portadaMarcas.indexOf("pecorino rallado</a>") + 900).replace(/\s+/g, " "),
  );
  const fichaPecorino = await pagina("/producto/4-pecorino", "");
  const textoPecorino = legible(fichaPecorino.html);
  comprobar(
    "página del pecorino: el tipo primero y dentro sus marcas, cada una con su foto, su presentación, su precio y su botón de pedir",
    textoPecorino.includes("Elige la marca de pecorino") && /<h3[^>]*><a[^>]*>Sortilegio<\/a><\/h3><p[^>]*>500 g<\/p>/.test(textoPecorino) &&
      /<h3[^>]*><a[^>]*>Guaralac<\/a><\/h3>/.test(textoPecorino) && fichaPecorino.html.includes(`/foto-variante/${varianteSortilegio}?v=`) &&
      fichaPecorino.html.includes("Rallado, semigraso, madurado") && fichaPecorino.html.includes("Bs 146,00") &&
      fichaPecorino.html.includes("quiero%20pedir%20pecorino%20sortilegio%20500%20g") &&
      // Con dos marcas se ven las dos de un vistazo: el filtro sale desde tres.
      !textoPecorino.includes("Filtrar por marca"),
  );
  // Las marcas van en su sección; debajo, otros productos de la familia con su propio «Agregar».
  const inicioMarcas = fichaPecorino.html.indexOf('id="marcas"');
  const seccionDeMarcas = fichaPecorino.html.slice(inicioMarcas, fichaPecorino.html.indexOf("</section>", inicioMarcas));
  comprobar(
    "con marcas, se pide desde la marca elegida: el botón de arriba lleva a las marcas y cada una tiene el suyo",
    fichaPecorino.html.includes('href="#marcas"') && fichaPecorino.html.includes('id="marcas"') && fichaPecorino.html.includes('aria-label="Pedir por WhatsApp: Sortilegio 500 g"') &&
      !fichaPecorino.html.includes('quiero%20pedir%20pecorino."') && (seccionDeMarcas.match(/>Agregar</g) ?? []).length === 2,
  );
  const fotoVariante = await fetch(base + `/foto-variante/${varianteSortilegio}`);
  comprobar("la foto de la marca se sirve a la web", fotoVariante.status === 200 && fotoVariante.headers.get("content-type") === "image/png");
  comprobar("la vista previa del pecorino dice «desde»", (await fetch(base + "/producto/4-pecorino/opengraph-image")).status === 200);
  const sortilegio = { variante_id: String(varianteSortilegio), marca: "Sortilegio", presentacion: "", contenido: "500 g", costo_usd: "" };
  r = await enviar("/admin/productos/4", `id="variante-${varianteSortilegio}-marca"`, { ...sortilegio, descripcion: "Rallado, semigraso, madurado", precio_usd: "4.2" });
  comprobar("cambiar el precio de una marca", r.destino.includes("guardado") && (await pagina("/admin/productos/4")).html.includes('value="4.2"'), r.destino);
  r = await enviar("/admin/productos/4", `id="variante-${varianteSortilegio}-marca"`, { ...sortilegio, descripcion: "Rallado, semigraso, madurado", precio_usd: "4.2", foto: await fotoDeProducto() });
  const fotoGuardada = await fetch(base + `/foto-variante/${varianteSortilegio}`);
  const fotoBuffer = Buffer.from(await fotoGuardada.arrayBuffer());
  const fotoMeta = await sharp(fotoBuffer).metadata();
  const pixeles = await sharp(fotoBuffer).raw().toBuffer();
  const pixel = (x, y) => [pixeles[(y * 800 + x) * 3], pixeles[(y * 800 + x) * 3 + 1], pixeles[(y * 800 + x) * 3 + 2]];
  const esRojo = ([r2, g, b]) => r2 > 150 && g < 90 && b < 90;
  comprobar(
    "la foto de una marca se guarda cuadrada (800 × 800, JPEG) y sin el fondo que sobra: el paquete llena la foto",
    r.destino.includes("Con su foto") && fotoGuardada.headers.get("content-type") === "image/jpeg" && fotoMeta.width === 800 && fotoMeta.height === 800 &&
      esRojo(pixel(400, 400)) && esRojo(pixel(45, 45)) && esRojo(pixel(755, 755)) && !esRojo(pixel(10, 10)),
    `${r.destino} ${fotoGuardada.headers.get("content-type")} ${fotoMeta.width}x${fotoMeta.height} centro=${pixel(400, 400)} esquina=${pixel(45, 45)}`,
  );
  r = await enviar("/admin/productos/4", `name="variante_id" value="${guaralacId}"`, { variante_id: String(guaralacId), activo: "0" }, cookie, {}, 'name="activo"');
  const portadaUna = (await portadaCon("Bs 153,30")).html;
  comprobar(
    "escondida una, queda el precio de la otra sin «desde» (4,20 = Bs 153,30) y la página ya no la enseña",
    r.destino.includes("escondida") && !/Al mayor, desde<\/p><p[^>]*>Bs 153,30/.test(portadaUna) && portadaUna.includes("Bs 153,30") && !(await pagina("/producto/4", "")).html.includes("Guaralac"),
    r.destino,
  );
  await enviar("/admin/productos/4", `name="variante_id" value="${guaralacId}"`, { variante_id: String(guaralacId), activo: "1" }, cookie, {}, 'name="activo"');
  r = await enviar("/admin/productos/4", `name="variante_id" value="${varianteSortilegio}"`, { variante_id: String(varianteSortilegio), activo: "0" }, cookie, {}, 'name="activo"');
  comprobar(
    "la foto de una marca escondida no se sirve al público, solo al dueño",
    (await fetch(base + `/foto-variante/${varianteSortilegio}`)).status === 404 && (await fetch(base + `/foto-variante/${varianteSortilegio}`, { headers: { cookie } })).status === 200,
  );
  await enviar("/admin/productos/4", `name="variante_id" value="${varianteSortilegio}"`, { variante_id: String(varianteSortilegio), activo: "1" }, cookie, {}, 'name="activo"');
  await portadaCon("Bs 127,75");

  // Cada marca tiene su página: se llega pinchándola, con su foto, su precio, su descripción entera y su botón de pedir.
  const rutaSortilegio = `/producto/4-pecorino/${varianteSortilegio}-sortilegio-500-g`;
  r = await enviar("/admin/productos/4", `id="variante-${varianteSortilegio}-marca"`, {
    ...sortilegio, descripcion: "Rallado, semigraso, madurado\nBolsa de 500 g\nPara pastas y pizzas", precio_usd: "4.2",
  });
  comprobar("la descripción de una marca puede tener varias líneas", r.destino.includes("guardado"), r.destino);
  const conEnlace = (await pagina("/producto/4-pecorino", "")).html;
  comprobar(
    "en la página del producto cada marca lleva a la suya, y de su descripción se ve la primera línea",
    conEnlace.includes(`href="${rutaSortilegio}"`) && conEnlace.includes(">Ver detalles<") && conEnlace.includes("Rallado, semigraso, madurado") && !conEnlace.includes("Para pastas y pizzas"),
  );
  const paginaMarca = await pagina(rutaSortilegio, "");
  const textoMarca = legible(paginaMarca.html);
  comprobar(
    "la página de la marca: el tipo de título, su marca y su presentación, su foto, su precio, toda su descripción, su botón de pedir y las otras",
    paginaMarca.status === 200 && /<h1[^>]*>Pecorino<\/h1>/.test(textoMarca) && textoMarca.includes(">Marca Sortilegio<") && textoMarca.includes("500 g · Al mayor") &&
      paginaMarca.html.includes(`/foto-variante/${varianteSortilegio}?v=`) && textoMarca.includes("Bs 153,30") && textoMarca.includes("<li>Para pastas y pizzas</li>") &&
      paginaMarca.html.includes(">Pedir por WhatsApp<") && paginaMarca.html.includes("quiero%20pedir%20pecorino%20sortilegio%20500%20g") &&
      textoMarca.includes("Más de pecorino") && textoMarca.includes("Guaralac") && paginaMarca.html.includes('rel="canonical"') &&
      paginaMarca.html.includes('href="/categoria/quesos"') && paginaMarca.html.includes('"brand":{"@type":"Brand","name":"Sortilegio"}'),
    String(paginaMarca.status),
  );
  const rutaGuaralac = `/producto/4-pecorino/${guaralacId}-guaralac-500-g`;
  await enviar("/admin/productos/4", `name="variante_id" value="${guaralacId}"`, { variante_id: String(guaralacId), activo: "0" }, cookie, {}, 'name="activo"');
  const escondida = (await pagina(rutaGuaralac, "")).status;
  await enviar("/admin/productos/4", `name="variante_id" value="${guaralacId}"`, { variante_id: String(guaralacId), activo: "1" }, cookie, {}, 'name="activo"');
  comprobar(
    "una marca escondida, una de otro producto o un número que no existe dan 404; con otro nombre detrás, llega igual",
    escondida === 404 && (await pagina(`/producto/1-queso-amarillo/${varianteSortilegio}-sortilegio`, "")).status === 404 &&
      (await pagina("/producto/4-pecorino/999999-nada", "")).status === 404 && (await pagina(`/producto/4/${varianteSortilegio}`, "")).status === 200,
    String(escondida),
  );
  comprobar("la vista previa de la marca al compartirla", (await fetch(base + `${rutaSortilegio}/opengraph-image`)).status === 200);

  // Las marcas en su página del panel: cuántos artículos tiene cada una, renombrar, unir dos que son la misma y borrar la que no tiene nada.
  const panelMarcas = legible((await pagina("/admin/marcas")).html);
  comprobar("el panel de marcas las enseña con sus artículos y sus tipos", panelMarcas.includes("Sortilegio") && panelMarcas.includes("Guaralac") && panelMarcas.includes("En: Pecorino"));
  const [{ id: marcaGuaralac }] = await consultar("select id from marcas where nombre = 'Guaralac'");
  r = await enviar("/admin/marcas", `id="marca-${marcaGuaralac}-nombre"`, { id: String(marcaGuaralac), nombre: "Guaralac Rallado" });
  const [renombrada] = await consultar("select nombre from variantes where id = ?", [guaralacId]);
  comprobar("renombrar una marca cambia el nombre de sus artículos", r.destino.includes("ahora se llama «Guaralac Rallado»") && renombrada.nombre === "Guaralac Rallado 500 g", JSON.stringify([r.destino, renombrada]));
  await enviar("/admin/marcas", `id="marca-${marcaGuaralac}-nombre"`, { id: String(marcaGuaralac), nombre: "Guaralac" });
  // Una errata: «Sortilejio» es «Sortilegio». Al unirlas, el artículo pasa a la buena y la mala desaparece.
  await enviar("/admin/productos/4", 'id="variante-nueva-4-marca"', { producto_id: "4", marca: "Sortilejio", presentacion: "", contenido: "250 g", descripcion: "", costo_usd: "", precio_usd: "" });
  const [errata] = await consultar("select v.id, m.id as marca_id from variantes v join marcas m on m.id = v.marca_id where m.nombre = 'Sortilejio'");
  const [{ id: marcaSortilegio }] = await consultar("select id from marcas where nombre = 'Sortilegio'");
  r = await enviar("/admin/marcas", `id="marca-${errata.marca_id}-destino"`, { id: String(errata.marca_id), destino: String(marcaSortilegio) });
  const [unida] = await consultar("select v.nombre, m.nombre as marca from variantes v join marcas m on m.id = v.marca_id where v.id = ?", [errata.id]);
  comprobar(
    "unir dos marcas que son la misma: sus artículos pasan a la buena y la otra desaparece",
    r.destino.includes("«Sortilejio» unida a «Sortilegio»") && unida?.marca === "Sortilegio" && unida?.nombre === "Sortilegio 250 g" &&
      Number((await consultar("select count(*) as n from marcas where nombre = 'Sortilejio'"))[0].n) === 0,
    JSON.stringify([r.destino, unida]),
  );
  await enviar("/admin/productos/4", `name="variante_id" value="${errata.id}"`, { variante_id: String(errata.id) }, cookie, {}, "Sí, eliminar");
  // Una marca con artículos no se borra; sin ninguno, sí.
  await enviar("/admin/productos/4", 'id="variante-nueva-4-marca"', { producto_id: "4", marca: "Marca de paso (prueba)", presentacion: "", contenido: "", descripcion: "", costo_usd: "", precio_usd: "" });
  const [dePaso] = await consultar("select v.id, m.id as marca_id from variantes v join marcas m on m.id = v.marca_id where m.nombre = 'Marca de paso (prueba)'");
  // Con tres marcas, la página del tipo ya se filtra por marca.
  const conTres = legible((await pagina("/producto/4-pecorino?marca=sortilegio", "")).html);
  const partesConTres = [
    conTres.includes("Filtrar por marca"),
    conTres.includes('aria-label="Pedir por WhatsApp: Sortilegio 500 g"'),
    !conTres.includes('aria-label="Pedir por WhatsApp: Guaralac 500 g"'),
    (conTres.match(/<input type="checkbox" name="marca"[^>]*>/g) ?? []).some((casilla) => casilla.includes('value="sortilegio"') && casilla.includes('checked=""')),
    conTres.includes("Ver todas las marcas"),
  ];
  comprobar(
    "con tres marcas, la página del tipo se filtra: solo la elegida, con su casilla marcada",
    partesConTres.every(Boolean),
    `${partesConTres.join()} ${conTres.match(/<input type="checkbox" name="marca"[^>]*>/g)?.join(" ") ?? ""}`,
  );
  await enviar("/admin/productos/4", `name="variante_id" value="${dePaso.id}"`, { variante_id: String(dePaso.id) }, cookie, {}, "Sí, eliminar");
  const borrarDePaso = `name="id" value="${dePaso.marca_id}"`;
  r = await enviar("/admin/marcas", borrarDePaso, { id: String(marcaSortilegio) }, cookie, {}, "Borrar «");
  comprobar("una marca con artículos no se borra", r.destino.includes("todavía tiene artículos") && Number((await consultar("select count(*) as n from marcas where id = ?", [marcaSortilegio]))[0].n) === 1, r.destino);
  r = await enviar("/admin/marcas", borrarDePaso, { id: String(dePaso.marca_id) }, cookie, {}, "Borrar «");
  comprobar("una sin artículos, sí", r.destino.includes("Marca «Marca de paso (prueba)» borrada"), r.destino);
}

/** Alta de cliente, ventas, pago, cuentas, foto, descargas y borrados. */
async function probarNegocio() {
  const nombre = "Bodega Prueba";
  let r = await enviar("/admin/clientes", 'name="cedula_rif"', {
    nombre, telefono: "0412-0000000", direccion: "Carrera 19 con calle 25", razon_social: "Bodega Prueba, C.A.",
  });
  const clienteId = Number(r.destino.match(/nuevo=(\d+)/)?.[1]);
  comprobar(`alta de cliente (${r.ms} ms)`, r.destino.includes("Cliente guardado") && clienteId > 0, r.destino);
  if (!clienteId) throw new Error("Sin cliente no se puede seguir");

  // La nota como la de papel: 2 piezas, 2 kilos de queso amarillo a USD 5, del 1 de septiembre, por entregar.
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', {
    cliente_id: String(clienteId), fecha: "2026-09-01", piezas_1: "2", cantidad_1: "2", precio_1: "5", nota: "primera",
    entrega: "despacho", entrega_prevista: "2026-09-02",
  });
  comprobar(`venta con piezas, kilos y precio (${r.ms} ms)`, r.destino.includes("Venta registrada") && cerca((await cuentasDe(clienteId)).ventas, 10), r.destino);
  const pedidoId = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  comprobar("la venta que se lleva al cliente queda por entregar", r.destino.includes("Queda por entregar") && pedidoId > 0, r.destino);
  const [conPiezas] = await consultar("select piezas, cantidad, precio_unitario_usd from venta_lineas where venta_id = ?", [pedidoId]);
  comprobar("las piezas quedan anotadas y el importe sale de los kilos", conPiezas.piezas == 2 && conPiezas.cantidad == 2 && conPiezas.precio_unitario_usd == 5, JSON.stringify(conPiezas));

  // El precio se escribe cada vez: sin él no se guarda, y el formulario vuelve con lo escrito.
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: "2026-09-15", cantidad_1: "2" });
  comprobar(
    "sin precio no se guarda y se vuelve con lo escrito",
    r.destino.includes("escribe el precio en dólares") && r.destino.includes("cantidad_1=2") && r.destino.includes(`cliente_id=${clienteId}`),
    r.destino,
  );
  // La entrega se elige a mano; si ya se entregó, va con la foto de la nota firmada; si no, con el día previsto.
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: "2026-09-15", cantidad_1: "2", precio_1: "7.48" });
  comprobar("sin decir si se entregó, no se guarda", r.destino.includes("Elige si ya la entregaste"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: "2026-09-15", cantidad_1: "2", precio_1: "7.48", entrega: "local" });
  comprobar("entregada sin la foto de la nota firmada, no se guarda", r.destino.includes("adjunta la foto de la nota firmada"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: "2026-09-15", cantidad_1: "2", precio_1: "7.48", entrega: "despacho" });
  comprobar("por entregar sin el día previsto, no se guarda", r.destino.includes("día previsto de entrega"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: "2026-09-15", cantidad_1: "2", precio_1: "7.48", entrega: "despacho", entrega_prevista: "2026-09-10" });
  comprobar("el día previsto no puede ser antes de la fecha de la nota", r.destino.includes("no puede ser antes de la fecha de la nota"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: "2026-09-15", cantidad_1: "2", precio_1: "7.48", entrega: "local", entrega_prevista: "2026-10-27", foto: fotoFirmada() });
  comprobar("«ya la entregué» con un día previsto de entrega no se guarda", r.destino.includes("Marcaste «Sí, ya la entregué» y a la vez pusiste un día previsto de entrega (27/10/2026)"), r.destino);
  const dentroDeDosMeses = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: "2026-09-15", cantidad_1: "2", precio_1: "7.48", entrega: "despacho", entrega_prevista: dentroDeDosMeses });
  comprobar("un día previsto a más de un mes pide confirmar", r.destino.includes("está a más de un mes") && r.destino.includes("confirmar=1"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: "2026-09-15", cantidad_1: "2", precio_1: "7.48", entrega: "local", foto: fotoFirmada() });
  comprobar("entregada con la foto: se guarda y la foto queda con la venta", r.destino.includes("con la foto de la nota firmada") && (await cuentasDe(clienteId)).fotos === 1, `${r.destino} ${JSON.stringify(await cuentasDe(clienteId))}`);
  let esperado = 10 + 14.96;
  comprobar("venta a 7,48 el kilo (2 × 7,48)", cerca((await cuentasDe(clienteId)).ventas, esperado), JSON.stringify(await cuentasDe(clienteId)));

  r = await enviar("/admin/clientes", 'name="cedula_rif"', { nombre: "Cliente Detal", telefono: "" });
  const detalId = Number(r.destino.match(/nuevo=(\d+)/)?.[1]);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(detalId), fecha: "2026-09-15", cantidad_1: "2", precio_1: "8.5", entrega: "local", foto: fotoFirmada() });
  comprobar("otra venta (2 × 8,50)", cerca((await cuentasDe(detalId)).ventas, 17), JSON.stringify(await cuentasDe(detalId)));

  // Un precio que se sale de lo normal avisa y no guarda hasta confirmar.
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(detalId), fecha: "2026-09-16", cantidad_1: "1", precio_1: "85", entrega: "local", foto: fotoFirmada() });
  comprobar(
    "un precio diez veces el de la lista avisa y pide confirmar",
    r.destino.includes("se sale de lo normal") && r.destino.includes("en la lista está a") && r.destino.includes("la última vez le cobraste") &&
      r.destino.includes("confirmar=1") && cerca((await cuentasDe(detalId)).ventas, 17),
    r.destino,
  );
  // La foto que se puso no se pierde: queda aparcada y el formulario vuelve con su número.
  const fotoAparcada = Number(r.destino.match(/foto_espera=(\d+)/)?.[1]);
  const relleno = (await pagina(r.destino)).html;
  comprobar(
    "el formulario vuelve con lo escrito, la casilla de confirmar y la foto ya guardada",
    relleno.includes('value="85"') && relleno.includes('name="confirmar"') && fotoAparcada > 0 && relleno.includes(`name="foto_espera" value="${fotoAparcada}"`) && relleno.includes("ya está guardada"),
    r.destino,
  );
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(detalId), fecha: "2026-09-16", cantidad_1: "1", precio_1: "85", confirmar: "1", entrega: "local", foto_espera: String(fotoAparcada) });
  comprobar(
    "confirmado, se guarda con esa misma foto, sin repetirla",
    r.destino.includes("Venta registrada") && cerca((await cuentasDe(detalId)).ventas, 17 + 85) && (await cuentasDe(detalId)).fotos === 2 &&
      Number((await consultar("select count(*) as n from fotos_en_espera where id = ?", [fotoAparcada]))[0].n) === 0,
    `${r.destino} ${JSON.stringify(await cuentasDe(detalId))}`,
  );
  const caraId = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  await enviar(`/admin/ventas/${caraId}/eliminar`, 'name="id"', { id: String(caraId) });

  // Lo que no puede ser: una fecha de mañana, 5000 kilos, sin ningún producto.
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(detalId), fecha: "2031-01-01", cantidad_1: "1", precio_1: "8.5" });
  comprobar("una fecha de despacho de mañana en adelante no vale", r.destino.includes("no puede ser de mañana"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(detalId), fecha: "2026-09-16", cantidad_1: "5000", precio_1: "8.5" });
  comprobar("5000 kilos no puede ser", r.destino.includes("kilos no puede ser"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(detalId), fecha: "2026-09-16" });
  comprobar("una nota sin productos no se guarda", r.destino.includes("al menos un producto"), r.destino);

  // Dos productos en la misma nota: 1 kilo de amarillo a 8,50 y medio kilo de mozzarella a 7.
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', {
    cliente_id: String(detalId), fecha: "2026-09-16", cantidad_1: "1", precio_1: "8.5", cantidad_2: "0.5", precio_2: "7",
    entrega: "local", foto: fotoFirmada(),
  });
  comprobar("una nota con dos productos (8,50 + medio kilo a 7)", cerca((await cuentasDe(detalId)).ventas, 17 + 8.5 + 3.5), JSON.stringify(await cuentasDe(detalId)));

  // Una marca concreta: la fila de la venta es la de esa marca, y la nota y el despacho la nombran.
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', {
    cliente_id: String(detalId), fecha: "2026-09-16", [`cantidad_4-${varianteSortilegio}`]: "2", [`precio_4-${varianteSortilegio}`]: "4.2",
    entrega: "despacho", entrega_prevista: "2026-09-17",
  });
  const ventaMarca = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  const [lineaMarca] = ventaMarca ? await consultar("select variante_id, subtotal_usd from venta_lineas where venta_id = ?", [ventaMarca]) : [{}];
  comprobar(
    "vender una marca concreta: la línea la guarda y la nota la nombra",
    r.destino.includes("Venta registrada") && Number(lineaMarca.variante_id) === varianteSortilegio && cerca(Number(lineaMarca.subtotal_usd), 8.4) &&
      (await pagina(`/admin/ventas/${ventaMarca}/nota`)).html.includes("Pecorino Sortilegio 500 g"),
    r.destino,
  );
  comprobar("el despacho dice qué cargar, con la marca", legible((await pagina(`/admin/despacho?solo=entregas`)).html).includes("Pecorino Sortilegio 500 g"));
  r = await enviar("/admin/productos/4", `name="variante_id" value="${varianteSortilegio}"`, { variante_id: String(varianteSortilegio) }, cookie, {}, "Sí, eliminar");
  comprobar("una marca ya vendida no se borra: se esconde", r.destino.includes("no se puede borrar"), r.destino);
  await enviar(`/admin/ventas/${ventaMarca}/eliminar`, 'name="id"', { id: String(ventaMarca) });
  comprobar("borrada la venta, la cuenta vuelve a como estaba", cerca((await cuentasDe(detalId)).ventas, 17 + 8.5 + 3.5), JSON.stringify(await cuentasDe(detalId)));

  // La foto de la nota se lee: si no es una nota, o su fecha o su suma no cuadran, avisa y pide revisar.
  const cuadra = { es_nota: true, fecha: "2026-09-16", lineas: [{ descripcion: "Mozzarella", clave: "2", cantidad: 0.5, precio: 7, importe: 3.5 }], total: 3.5, firmada: true };
  // Con «confirmar», porque aquí se registra la misma venta varias veces seguidas a propósito (y lo repetido, si no, se frena).
  const mediaMozzarella = { cliente_id: String(detalId), fecha: "2026-09-16", cantidad_2: "0.5", precio_2: "7", entrega: "local", confirmar: "1" };
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoLeida(cuadra) });
  comprobar("la foto se lee y, si cuadra, se guarda diciéndolo", r.destino.includes("se leyó y cuadra con lo anotado"), r.destino);
  const leidaId = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoLeida({ ...cuadra, es_nota: false }) });
  comprobar("una foto que no es la nota avisa y no guarda", r.destino.includes("no parece una nota de entrega") && r.destino.includes("confirmar_nota=1") && r.destino.includes("foto_espera="), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoLeida({ ...cuadra, fecha: "2026-09-12" }) });
  comprobar("otra fecha en la nota avisa con las dos fechas", r.destino.includes("La nota dice 12/09/2026 y anotaste 16/09/2026 como fecha de la nota"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoLeida({ ...cuadra, total: 5, firmada: false }) });
  comprobar(
    "una suma que no cuadra avisa: dentro de la nota, contra lo anotado, y la firma que falta",
    r.destino.includes("revisa la suma") && r.destino.includes("lo anotado suma") && r.destino.includes("No se ve la firma"),
    r.destino,
  );
  const fotoLeidaId = Number(r.destino.match(/foto_espera=(\d+)/)?.[1]);
  const conReparos = (await pagina(r.destino)).html;
  comprobar("el formulario vuelve con la foto guardada y la casilla de «ya revisé la foto»", conReparos.includes(`name="foto_espera" value="${fotoLeidaId}"`) && conReparos.includes('name="confirmar_nota"'), r.destino);
  const fotosAntes = (await cuentasDe(detalId)).fotos;
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto_espera: String(fotoLeidaId), confirmar_nota: "1" });
  comprobar(
    "revisada y confirmada, se guarda con esa foto y sin leerla otra vez",
    r.destino.includes("Venta registrada") && r.destino.includes("con los avisos que revisaste") && (await cuentasDe(detalId)).fotos === fotosAntes + 1,
    `${r.destino} ${JSON.stringify(await cuentasDe(detalId))}`,
  );
  const confirmadaId = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  comprobar("una foto que el lector no entiende no frena la venta, y se dice", (await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoFirmada() })).destino.includes("no se pudo leer esta vez"));
  const sinLeerId = Number((await consultar("select max(id) as id from ventas"))[0].id);
  // De quién es: «Nelson» en una nota de Cliente Detal avisa; revisada y guardada, se aprende y la siguiente ya no avisa.
  const deNelson = { ...cuadra, cliente: { nombre: "Nelson", rif: null, direccion: null } };
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoLeida(deNelson) });
  comprobar("la nota dice otro nombre que el del cliente: lo avisa antes que nada", r.destino.includes("La nota dice «Nelson» y la venta es de Cliente Detal") && r.destino.includes("confirmar_nota=1"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto_espera: r.destino.match(/foto_espera=(\d+)/)?.[1] ?? "", confirmar_nota: "1" });
  const deNelsonId = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  const aprendido = await consultar("select nombre, veces from nombres_en_notas where cliente_id = ?", [detalId]);
  comprobar("revisada y guardada, «Nelson» queda aprendido como Cliente Detal", deNelsonId > 0 && aprendido.length === 1 && aprendido[0].nombre === "nelson", `${r.destino} ${JSON.stringify(aprendido)}`);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoLeida(deNelson) });
  comprobar("la siguiente nota de «Nelson» ya sabe que es suya: cuadra", r.destino.includes("se leyó y cuadra con lo anotado"), r.destino);
  const deNelsonOtraId = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoLeida({ ...cuadra, cliente: { nombre: "Cliente Detal", rif: null, direccion: null } }) });
  comprobar("con su propio nombre en la nota, cuadra sin más", r.destino.includes("se leyó y cuadra con lo anotado"), r.destino);
  const conSuNombreId = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  for (const id of [leidaId, confirmadaId, sinLeerId, deNelsonId, deNelsonOtraId, conSuNombreId]) await enviar(`/admin/ventas/${id}/eliminar`, 'name="id"', { id: String(id) });
  comprobar("las ventas de la prueba de lectura se borran y la cuenta vuelve a como estaba", cerca((await cuentasDe(detalId)).ventas, 17 + 8.5 + 3.5), JSON.stringify(await cuentasDe(detalId)));

  // La captura del pago se lee sola: sin monto, rellena el abono; con monto, lo comprueba; y queda guardada con el abono.
  // Línea a línea: otros kilos, un producto que no se anotó, uno anotado que la nota no trae.
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoLeida({ ...cuadra, lineas: [{ descripcion: "Mozzarella", clave: "2", cantidad: 1, precio: 7, importe: 7 }], total: 7 }) });
  comprobar(
    "la nota dice otros kilos: lo dice con el nombre del producto, y no repite el total",
    r.destino.includes("En la nota Mozzarella son 1 kg y anotaste 0,5 kg") && r.destino.includes(`importa ${usd("7,00")} y lo anotado da ${usd("3,50")}`) && !r.destino.includes("lo anotado suma"),
    r.destino,
  );
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', {
    ...mediaMozzarella,
    foto: fotoLeida({ ...cuadra, lineas: [...cuadra.lineas, { descripcion: "queso amarillo", clave: null, cantidad: 2, precio: 8.5, importe: 17 }], total: 20.5 }),
  });
  comprobar("la nota trae un producto que no se anotó", r.destino.includes(`En la nota hay «queso amarillo» por ${usd("17,00")} que no anotaste`), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, cantidad_3: "1", precio_3: "3.4", foto: fotoLeida(cuadra) });
  comprobar("se anotó un producto que la nota no trae", r.destino.includes("Anotaste 1 cartón de Huevos y en la nota no aparece"), r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...mediaMozzarella, foto: fotoLeida({ ...cuadra, lineas: [{ descripcion: "mozarela cuadrada", clave: null, cantidad: 0.5, precio: 7, importe: 3.5 }] }) });
  comprobar("sin clave del lector, la línea se reconoce por el nombre y cuadra", r.destino.includes("se leyó y cuadra con lo anotado"), r.destino);
  await enviar(`/admin/ventas/${Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1])}/eliminar`, 'name="id"', { id: String(Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1])) });
  const capturaBs = { es_comprobante: true, metodo: "pago_movil", moneda: "VES", monto: 3650, fecha: "2026-09-21", referencia: "004512", banco: "Banesco" };
  const fichaDetal = `/admin/clientes/${detalId}`;
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-16", metodo: "pago_movil", monto: "", tasa: "36.5", volver_a: fichaDetal, foto: fotoLeida(capturaBs) });
  comprobar(
    "sin monto, la captura se lee: monto, método, fecha y referencia, y el equivalente en dólares a la tasa del día",
    r.destino.includes("Leí la captura") && r.destino.includes("monto=3650") && r.destino.includes("metodo=pago_movil") && r.destino.includes("fecha=2026-09-21") &&
      r.destino.includes("referencia=004512") && r.destino.includes("foto_espera=") && r.destino.includes("100,00"),
    r.destino,
  );
  const capturaEspera = Number(r.destino.match(/foto_espera=(\d+)/)?.[1]);
  const abonoLeido = (await pagina(r.destino)).html;
  comprobar(
    "el formulario del abono vuelve relleno con lo leído y con la captura ya guardada",
    abonoLeido.includes('value="3650"') && abonoLeido.includes('value="004512"') && abonoLeido.includes(`name="foto_espera" value="${capturaEspera}"`),
  );
  r = await enviar(fichaDetal, 'name="monto"', {
    cliente_id: String(detalId), fecha: "2026-09-21", metodo: "pago_movil", monto: "3650", tasa: "36.5", referencia: "004512", volver_a: fichaDetal, foto_espera: String(capturaEspera),
  });
  const [captura] = await consultar("select a.id, a.pago_id, p.monto_usd from adjuntos a join pagos p on p.id = a.pago_id where a.cliente_id = ?", [detalId]);
  comprobar(
    "al guardar, el abono entra en dólares (3650 / 36,5 = 100) y la captura queda unida a él, con su enlace en la ficha",
    r.destino.includes("Abono registrado con su captura") && Boolean(captura) && cerca(Number(captura?.monto_usd), 100) && (await pagina(fichaDetal)).html.includes(`/admin/adjuntos/${captura?.id}`),
    `${r.destino} ${JSON.stringify(captura)}`,
  );
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "pago_movil", monto: "3000", tasa: "36.5", volver_a: fichaDetal, foto: fotoLeida(capturaBs) });
  comprobar("con un monto que no es el de la captura, avisa y pide revisar", r.destino.includes("La captura dice Bs 3.650,00 y escribiste Bs 3.000,00") && r.destino.includes("confirmar_captura=1"), r.destino);
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "pago_movil", monto: "3000", tasa: "36.5", volver_a: fichaDetal, foto: fotoLeida({ ...capturaBs, es_comprobante: false }) });
  comprobar("una foto que no es un comprobante avisa", r.destino.includes("no parece el comprobante"), r.destino);
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "transferencia", monto: "3650", tasa: "36.5", volver_a: fichaDetal, foto: fotoLeida(capturaBs) });
  comprobar("la captura es de un pago móvil y se eligió transferencia: avisa", r.destino.includes("La captura parece un pago por pago móvil y elegiste Transferencia"), r.destino);
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "pago_movil", monto: "100", tasa: "36.5", volver_a: fichaDetal });
  comprobar("un pago móvil sin comprobante no se registra", r.destino.includes("Falta adjuntar el comprobante de pago") && r.destino.includes("Pago móvil"), r.destino);
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "zelle", monto: "10", tasa: "", volver_a: fichaDetal });
  comprobar("un Zelle sin comprobante tampoco", r.destino.includes("Falta adjuntar el comprobante de pago"), r.destino);
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "efectivo_usd", monto: "1", tasa: "", volver_a: fichaDetal });
  const [efectivo] = await consultar("select max(id) as id from pagos where cliente_id = ?", [detalId]);
  comprobar("en efectivo no hace falta comprobante", r.destino.includes("Abono registrado") && Boolean(efectivo?.id), r.destino);
  await enviar(`/admin/pagos/${efectivo.id}/eliminar`, 'name="id"', { id: String(efectivo.id) });
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "", monto: "1", tasa: "", volver_a: fichaDetal });
  comprobar("sin decir cómo pagó, no se registra", r.destino.includes("Elige cómo pagó"), r.destino);

  // La tasa de cada día: la de un abono de ese día, o la vigente si no hay nada de ese día.
  const tasaDel21 = await (await fetch(base + "/admin/tasas/2026-09-21", { headers: { cookie } })).json();
  const tasaDel10 = await (await fetch(base + "/admin/tasas/2026-09-10", { headers: { cookie } })).json();
  comprobar(
    "la tasa de un día: la del abono de ese día, y si no la vigente, diciendo de dónde sale",
    tasaDel21?.valor === 36.5 && tasaDel21.fuente === "abono" && tasaDel10?.valor === 36.5 && tasaDel10.fuente === "actual" && typeof tasaDel10.descripcion === "string",
    JSON.stringify([tasaDel21, tasaDel10]),
  );
  comprobar("la tasa de un día no se consulta sin sesión", (await fetch(base + "/admin/tasas/2026-09-21", { redirect: "manual" })).status !== 200);

  // Los fines de semana vale la tasa del lunes, como en los comercios (aquí, con tasas de 2031 puestas a mano en la base temporal).
  escribirEnLocal("insert or replace into tasas (fecha, valor, origen) values ('2031-03-07', 40, 'bcv'), ('2031-03-10', 41, 'bcv')");
  const [viernes, sabado, domingo] = await Promise.all(
    ["2031-03-07", "2031-03-08", "2031-03-09"].map(async (f) => (await fetch(base + `/admin/tasas/${f}`, { headers: { cookie } })).json()),
  );
  comprobar(
    "el sábado y el domingo valen con la tasa del lunes; el viernes, con la suya",
    viernes?.valor === 40 && viernes.fuente === "bcv" && sabado?.valor === 41 && sabado.fuente === "lunes" && sabado.desde === "2031-03-10" &&
      domingo?.valor === 41 && String(sabado.descripcion).includes("lunes 10/03/2031"),
    JSON.stringify([viernes, sabado, domingo]),
  );
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "pago_movil", monto: "365", tasa: "", volver_a: fichaDetal, foto: fotoFirmada() });
  const [sinTasa] = await consultar("select id, tasa, monto_usd from pagos where cliente_id = ? order by id desc limit 1", [detalId]);
  comprobar(
    "un abono en bolívares sin tasa escrita toma la que había ese día (365 / 36,5 = 10) y lo dice",
    r.destino.includes("Abono registrado") && r.destino.includes("Tasa del 21/09/2026") && cerca(Number(sinTasa.tasa), 36.5) && cerca(Number(sinTasa.monto_usd), 10),
    `${r.destino} ${JSON.stringify(sinTasa)}`,
  );
  await enviar(`/admin/pagos/${sinTasa.id}/eliminar`, 'name="id"', { id: String(sinTasa.id) });
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "pago_movil", monto: "20", tasa: "36.5", volver_a: fichaDetal, foto: fotoFirmada() });
  comprobar("Bs 20 a 36,50 no llegan a un dólar: pregunta si de verdad fue en bolívares", r.destino.includes("¿Seguro que el abono fue en bolívares?") && r.destino.includes("confirmar_monto=1"), r.destino);
  r = await enviar(fichaDetal, 'name="monto"', { cliente_id: String(detalId), fecha: "2026-09-21", metodo: "pago_movil", monto: "20", tasa: "36.5", confirmar_monto: "1", volver_a: fichaDetal, foto: fotoFirmada() });
  const [confirmado] = await consultar("select id, monto_usd from pagos where cliente_id = ? order by id desc limit 1", [detalId]);
  comprobar("confirmado, se guarda igual (USD 0,55)", r.destino.includes("Abono registrado") && cerca(Number(confirmado.monto_usd), 0.55), r.destino);
  await enviar(`/admin/pagos/${confirmado.id}/eliminar`, 'name="id"', { id: String(confirmado.id) });
  const abonoConFecha = (await pagina(`/admin/clientes/${detalId}`)).html;
  comprobar("el formulario del abono pide la fecha del pago, cómo pagó, y el monto con la tasa de ese día", abonoConFecha.includes("Fecha del pago") && abonoConFecha.includes("Elige cómo pagó") && abonoConFecha.includes("Tasa de ese día") && abonoConFecha.includes('id="pago-captura-ayuda"'));

  r = await enviar(`/admin/clientes/${clienteId}`, 'name="monto"', {
    cliente_id: String(clienteId), fecha: "2026-09-20", metodo: "pago_movil", monto: "146", tasa: "36.5",
    volver_a: `/admin/clientes/${clienteId}`, foto: fotoFirmada(),
  });
  comprobar(`pago en bolívares con tasa: Bs 146 = USD 4 (${r.ms} ms)`, r.destino.includes("Abono registrado") && cerca((await cuentasDe(clienteId)).pagos, 4));

  r = await enviar(`/admin/clientes/${clienteId}`, 'name="monto"', {
    cliente_id: String(clienteId), fecha: "2026-09-20", metodo: "pago_movil", monto: "0.1", tasa: "36.5",
    volver_a: `/admin/clientes/${clienteId}`, foto: fotoFirmada(),
  });
  comprobar("un abono que no llega a un centavo de dólar se rechaza", r.destino.includes("no llega a un centavo") && cerca((await cuentasDe(clienteId)).pagos, 4), r.destino);

  // Se mira solo la lista: el formulario de arriba nombra a todos los clientes.
  const paginaBuscada = legible((await pagina(`/admin/ventas?q=${encodeURIComponent("bodega")}`)).html);
  const desdeLaLista = paginaBuscada.slice(paginaBuscada.indexOf('id="lista"'));
  const buscada = desdeLaLista.slice(0, desdeLaLista.indexOf("</section>"));
  const porNumero = legible((await pagina(`/admin/ventas?q=${pedidoId}`)).html);
  comprobar(
    "las ventas se buscan por cliente y por número de nota",
    buscada.includes("con «bodega»") && buscada.includes(nombre) && !buscada.includes("Cliente Detal") &&
      porNumero.includes(`1 venta con «${pedidoId}»`) && legible((await pagina("/admin/ventas?q=nadie-se-llama-asi")).html).includes("Ninguna venta coincide"),
    buscada.slice(0, 200),
  );

  const ficha = (await pagina(`/admin/clientes/${clienteId}`)).html;
  comprobar("ficha: la primera nota queda abonada con USD 6 pendientes", ficha.includes(">Abonada<") && ficha.includes(usd("6,00")));
  comprobar("ficha: recordar deuda y enviar nota por WhatsApp", ficha.includes("Recordar deuda por WhatsApp") && ficha.includes(">Enviar nota<") && ficha.includes("wa.me/584120000000"));
  comprobar("ficha: la dirección entra en la ruta y tiene mapa", ficha.includes("Entra en la ruta de despacho") && ficha.includes("google.com/maps/search"));
  comprobar(
    "ficha: la nota del 1 de septiembre pasó sus 7 días de crédito y sale vencida",
    /Vencida hace \d+ días/.test(ficha) && legible(ficha).includes("Con el plazo vencido") && ficha.includes(usd("6,00")) && ficha.includes('name="dias_credito"'),
  );
  const resumen = legible((await pagina("/admin")).html);
  comprobar("resumen: quien debe sale con su plazo vencido y lo que se debe a proveedores", /Vencida hace \d+ días/.test(resumen) && resumen.includes("Debo a proveedores") && resumen.includes("A quién le debo"));
  comprobar("resumen: recuerda la entrega pendiente y dice que va atrasada", resumen.includes("Entregas pendientes (1)") && resumen.includes("1 atrasada") && resumen.includes("atrasada: era para el 02/09/2026") && resumen.includes("Hacer la ruta"));
  comprobar("la lista de ventas dice para cuándo era", legible((await pagina("/admin/ventas")).html).includes("Por entregar el 02/09/2026"));
  // «Recordar» va por /admin/recordar/[id], que manda a wa.me con el mensaje armado (y deja anotado el día).
  const recordatorio = (await pagina(`/admin/recordar/${clienteId}`)).destino;
  comprobar("el recordatorio por WhatsApp dice desde cuándo venció cada nota", recordatorio.includes("wa.me/584120000000") && /vencida hace \d+ días/.test(recordatorio), recordatorio);
  const caja = legible((await pagina("/admin/caja?fecha=2026-09-20")).html);
  comprobar(
    "el cierre del día 20 de septiembre cuadra el abono en bolívares por método",
    caja.includes("Cierre del 20/09/2026") && caja.includes("Pago móvil") && caja.includes("Bs 146,00") && caja.includes(usd("4,00")) && caja.includes("1 movimiento"),
  );
  comprobar("el cierre de hoy abre sin fecha", (await pagina("/admin/caja")).html.includes("Cierre del día"));
  const cuentasVencidas = legible((await pagina("/admin/cuentas")).html);
  comprobar("cuentas: columna «Vence» y total con el plazo vencido", cuentasVencidas.includes(">Vence<") && /Vencida hace \d+ días/.test(cuentasVencidas) && cuentasVencidas.includes("Con el plazo vencido"));
  comprobar(
    "cuentas: empieza por quién te debe, con lo que debe, lo vencido y su plazo más cercano",
    cuentasVencidas.indexOf("Quién te debe") < cuentasVencidas.indexOf("Notas que te deben") && cuentasVencidas.includes(">Plazo más cercano<") && cuentasVencidas.includes("Bodega Prueba, C.A."),
  );
  comprobar("la cartera ordena a los que deben por lo que vence antes", legible((await pagina("/admin/clientes?orden=deuda")).html).includes("Los que deben, por lo que vence antes"));

  // La nota de entrega de la primera venta.
  const notaId = Math.min(...[...ficha.matchAll(/\/admin\/ventas\/(\d+)\/nota/g)].map((m) => Number(m[1])));
  const nota = await pagina(`/admin/ventas/${notaId}/nota`);
  comprobar(
    `nota de entrega (${nota.ms} ms)`,
    nota.status === 200 && nota.html.includes("Nota de entrega") && legible(nota.html).includes(`N.º ${String(notaId).padStart(6, "0")}`) &&
      nota.html.includes(nombre) && nota.html.includes("0412-0000000") && nota.html.includes("Carrera 19 con calle 25") &&
      nota.html.includes(usd("10,00")) && nota.html.includes("No es una factura"),
  );
  comprobar("la nota dice las piezas junto a los kilos", legible(nota.html).includes("2 kg (2 pzas)"));
  comprobar(
    "la nota va a nombre de la razón social, a la atención del cliente",
    legible(nota.html).includes("Señor(es)") && nota.html.includes("Bodega Prueba, C.A.") && legible(nota.html).includes("Atención") &&
      (await pagina("/admin/clientes/exportar", cookie, true)).html.includes(`${nombre};Bodega Prueba, C.A.;0412-0000000`),
  );
  comprobar("la ficha entiende la dirección y dice la carrera primero", legible(ficha).includes("carrera 19 con calle 25"));
  comprobar("la nota dice lo abonado y lo que queda", nota.html.includes(usd("4,00")) && nota.html.includes(usd("6,00")) && nota.html.includes("Abonada"));
  const notaPorWhatsapp = decodeURIComponent(nota.html.match(/wa\.me\/584120000000\?text=([^"]+)"/)?.[1] ?? "");
  comprobar(
    "la nota tiene fecha límite de pago (7 días) y va con su número por WhatsApp",
    legible(nota.html).includes("Fecha límite de pago") && legible(nota.html).includes("08/09/2026") &&
      notaPorWhatsapp.includes(`Nota N.º ${String(notaId).padStart(6, "0")} del 01/09/2026`) && notaPorWhatsapp.includes("Fecha límite de pago de esta nota: 08/09/2026"),
    notaPorWhatsapp,
  );
  comprobar("una nota que no existe da 404", (await pagina("/admin/ventas/999999/nota")).status === 404);

  // La ruta de despacho.
  const despacho = await pagina("/admin/despacho");
  comprobar(
    `ruta de despacho (${despacho.ms} ms)`,
    despacho.status === 200 && despacho.html.includes(nombre) && despacho.html.includes("Vuelta a la tienda") &&
      despacho.html.includes("google.com/maps/dir/") && despacho.html.includes("Hacer la ruta"),
  );
  const soloEste = await pagina(`/admin/despacho?c=${clienteId}`);
  comprobar("ruta con un solo cliente elegido: 1 parada, 49 cuadras de ida y vuelta", /: <!-- -->1<!-- --> <!-- -->parada/.test(soloEste.html) && soloEste.html.includes("49 cuadras"), soloEste.html.match(/Los clientes elegidos[^<]*(<!-- -->[^<]*)*/)?.[0]);

  // Los pedidos por entregar: salen en el despacho con lo que hay que cargar.
  const numeroDelPedido = String(pedidoId).padStart(6, "0");
  const entregas = await pagina("/admin/despacho?solo=entregas");
  const textoEntregas = legible(entregas.html);
  comprobar(
    `el despacho enseña el pedido por entregar (${entregas.ms} ms)`,
    textoEntregas.includes("Pedidos por entregar") && textoEntregas.includes(nombre) &&
      textoEntregas.includes(`Nota ${numeroDelPedido}`) && textoEntregas.includes(">Entregado<"),
  );
  // Lo que hay que cargar se mira con el cliente solo: en la web puede haber pedidos de verdad.
  comprobar(
    "y lo que hay que cargar para llevárselo",
    legible(soloEste.html).includes("Para cargar") && /<strong>2 (kg|cartón|unidad)<\/strong>/.test(legible(soloEste.html)) &&
      legible(soloEste.html).includes("1 pedido por entregar"),
  );
  comprobar("el aviso de «vamos en camino» lleva el pedido", decodeURIComponent(entregas.html.match(/wa\.me\/584120000000\?text=([^"]+)"/)?.[1] ?? "").includes("Vamos en camino con su pedido:"));
  comprobar("la cartera dice quién tiene un pedido esperando", (await pagina("/admin/clientes")).html.includes("1 pedido por entregar"));
  comprobar("el resumen cuenta los pedidos por entregar", legible((await pagina("/admin")).html).includes("Pedidos por entregar"));

  const marca = `name="id" value="${pedidoId}"`;
  r = await enviar("/admin/despacho?solo=entregas", marca, { id: String(pedidoId), entregada: "1", volver_a: "/admin/despacho?solo=entregas" });
  comprobar("entregar sin la foto de la nota firmada no marca nada", r.destino.includes("adjunta la foto de la nota firmada") && Number((await consultar("select por_entregar from ventas where id = ?", [pedidoId]))[0].por_entregar) === 1, r.destino);
  // La foto con otra fecha y sin firma no marca nada: vuelve a la nota con la foto guardada, y desde ahí se confirma y se vuelve al despacho.
  r = await enviar("/admin/despacho?solo=entregas", marca, {
    id: String(pedidoId), entregada: "1", volver_a: "/admin/despacho?solo=entregas",
    foto: fotoLeida({ es_nota: true, fecha: "2026-01-01", lineas: [], total: 10, firmada: false }),
  });
  comprobar(
    "una nota con otra fecha y sin firma no se marca: vuelve a la nota con la foto guardada",
    r.destino.startsWith(`/admin/ventas/${pedidoId}/nota?foto_espera=`) && r.destino.includes("La nota dice 01/01/2026") && r.destino.includes("No se ve la firma") &&
      r.destino.includes("volver_a=/admin/despacho?solo=entregas") && Number((await consultar("select por_entregar from ventas where id = ?", [pedidoId]))[0].por_entregar) === 1,
    r.destino,
  );
  const fotoPedido = Number(r.destino.match(/foto_espera=(\d+)/)?.[1]);
  const notaConReparos = (await pagina(r.destino)).html;
  comprobar("la nota enseña la foto guardada, la casilla de revisada y vuelve al despacho", notaConReparos.includes(`name="foto_espera" value="${fotoPedido}"`) && notaConReparos.includes('name="confirmar_nota"') && notaConReparos.includes('name="volver_a" value="/admin/despacho?solo=entregas"'));
  r = await enviar(`/admin/ventas/${pedidoId}/nota`, marca, { id: String(pedidoId), entregada: "1", volver_a: "/admin/despacho?solo=entregas", foto_espera: String(fotoPedido), confirmar_nota: "1" });
  let [entrega] = await consultar("select por_entregar, entregada_en from ventas where id = ?", [pedidoId]);
  comprobar(
    `marcar el pedido como entregado (${r.ms} ms)`,
    r.destino.startsWith("/admin/despacho?solo=entregas&ok=") && r.destino.includes(`Nota ${numeroDelPedido} entregada`) && r.destino.includes("con su foto guardada") &&
      Number(entrega.por_entregar) === 0 && Boolean(entrega.entregada_en),
    r.destino,
  );
  const notaEntregada = await pagina(`/admin/ventas/${pedidoId}/nota`);
  comprobar("la nota dice que ya se entregó", notaEntregada.html.includes(">Entregada<") && notaEntregada.html.includes("Mandar al despacho"));
  // La foto de la nota firmada se ve donde se busca: en la nota, en el despacho (entregadas hoy), en Ventas y en la ficha del cliente.
  const [fotoDelPedido] = await consultar("select id, descripcion from adjuntos where venta_id = ? order by id desc", [pedidoId]);
  comprobar(
    "la nota enseña la foto de la nota firmada, con su enlace para verla entera",
    Boolean(fotoDelPedido) && fotoDelPedido.descripcion === `Nota N.º ${numeroDelPedido} firmada` &&
      notaEntregada.html.includes(`src="/admin/adjuntos/${fotoDelPedido?.id}"`) && notaEntregada.html.includes("Foto de la nota firmada"),
    JSON.stringify(fotoDelPedido ?? null),
  );
  const respuestaDespacho = await pagina("/admin/despacho?solo=entregas");
  const despachoConEntrega = legible(respuestaDespacho.html);
  comprobar(
    "el despacho enseña las entregadas hoy, cada una con la foto de su nota",
    /Entregadas hoy \(\d+\)/.test(despachoConEntrega) && despachoConEntrega.includes(`Nota ${numeroDelPedido}`) && despachoConEntrega.includes(`src="/admin/adjuntos/${fotoDelPedido?.id}"`),
    `estado ${respuestaDespacho.status}; ${despachoConEntrega.includes("Entregadas hoy") ? "con la sección" : "sin la sección"}`,
  );
  comprobar(
    "en Ventas y en la ficha del cliente, la fila de la nota entregada enlaza su foto",
    (await pagina("/admin/ventas")).html.includes(`href="/admin/adjuntos/${fotoDelPedido?.id}/ver`) && (await pagina(`/admin/clientes/${clienteId}`)).html.includes(`href="/admin/adjuntos/${fotoDelPedido?.id}/ver`),
  );
  r = await enviar(`/admin/ventas/${pedidoId}/nota`, marca, { id: String(pedidoId), entregada: "0", volver_a: "https://example.com/admin" });
  [entrega] = await consultar("select por_entregar, entregada_en from ventas where id = ?", [pedidoId]);
  comprobar(
    "devolverla al despacho, y un destino de fuera del panel no se acepta",
    r.destino.startsWith(`/admin/ventas/${pedidoId}/nota?ok=`) && Number(entrega.por_entregar) === 1 && entrega.entregada_en === null,
    r.destino,
  );
  await enviar(`/admin/ventas/${pedidoId}/nota`, marca, { id: String(pedidoId), entregada: "1", volver_a: "", foto: fotoFirmada() });

  // El estado de cuenta y el recibo del abono.
  const estado = await pagina(`/admin/clientes/${clienteId}/estado`);
  const textoEstado = legible(estado.html);
  comprobar(
    `estado de cuenta (${estado.ms} ms)`,
    estado.status === 200 && textoEstado.includes("Estado de cuenta") && textoEstado.includes(`Nota ${numeroDelPedido}`) &&
      textoEstado.includes("Abono · Pago móvil") && textoEstado.includes("Saldo por pagar") && textoEstado.includes(usd("4,00")),
  );
  comprobar("el estado de cuenta de un cliente que no existe da 404", (await pagina("/admin/clientes/999999/estado")).status === 404);

  // El enlace personal del cliente: con él ve su cuenta sin clave; sin él, nada.
  let fichaEnlace = (await pagina(`/admin/clientes/${clienteId}`)).html;
  comprobar("sin enlace, la ficha ofrece crearlo", fichaEnlace.includes("Crear su enlace de cuenta") && !fichaEnlace.includes("/cuenta/"));
  r = await enviar(`/admin/clientes/${clienteId}`, 'name="enlace_de_cuenta" value="crear"', { id: String(clienteId), enlace_de_cuenta: "crear" });
  const [{ enlace }] = await consultar("select enlace from clientes where id = ?", [clienteId]);
  comprobar("crear el enlace de cuenta", r.destino.includes("Enlace creado") && /^[a-hj-km-np-z2-9]{14}$/.test(String(enlace)), `${r.destino} ${enlace}`);
  const cuenta = await pagina(`/cuenta/${enlace}`, "");
  const textoCuenta = legible(cuenta.html);
  // Con el enlace creado, la nota y el recibo que se mandan por WhatsApp lo llevan, para que el cliente vea su cuenta al día.
  const mensajesDeLaFicha = [...(await pagina(`/admin/clientes/${clienteId}`)).html.matchAll(/wa\.me\/584120000000\?text=([^"]+)"/g)].map((m) => decodeURIComponent(m[1].replaceAll("+", " ")));
  const llevaElEnlace = (m) => m.includes("Puede ver su cuenta al día aquí: ") && m.includes(`/cuenta/${enlace}`);
  const mensajeDeLaNota = decodeURIComponent(((await pagina(`/admin/ventas/${pedidoId}/nota`)).html.match(/wa\.me\/584120000000\?text=([^"]+)"/)?.[1] ?? "").replaceAll("+", " "));
  comprobar(
    "la nota y el recibo por WhatsApp llevan el enlace de la cuenta del cliente",
    mensajesDeLaFicha.some((m) => m.includes("Nota N.º") && llevaElEnlace(m)) && mensajesDeLaFicha.some((m) => m.includes("Recibimos su abono") && llevaElEnlace(m)) && llevaElEnlace(mensajeDeLaNota),
    `${mensajesDeLaFicha.length} mensajes`,
  );
  comprobar(
    "el cliente abre su cuenta con el enlace, sin clave: su nombre, lo pendiente, sus notas por pagar y su último abono, y nada de otros",
    cuenta.status === 200 && textoCuenta.includes(nombre) && textoCuenta.includes("Tienes pendiente") && textoCuenta.includes(usd("20,96")) &&
      textoCuenta.includes("2 notas por pagar") && textoCuenta.includes(`Nota ${numeroDelPedido}`) && textoCuenta.includes("Pago móvil") &&
      !textoCuenta.includes("Cliente Detal") && textoCuenta.includes("días pendiente") && textoCuenta.includes("Queso amarillo ×") &&
      cuenta.html.includes(`href="/cuenta/${enlace}/notas"`) && cuenta.html.includes(`href="/cuenta/${enlace}/abonos"`),
    `${cuenta.status} ${textoCuenta.slice(0, 400)}`,
  );
  const notasDelCliente = await pagina(`/cuenta/${enlace}/notas`, "");
  comprobar(
    "sus notas: por pagar y pagadas, cada una con su estado y su enlace",
    notasDelCliente.status === 200 && legible(notasDelCliente.html).includes("Abonada") && legible(notasDelCliente.html).includes("Por pagar") &&
      notasDelCliente.html.includes(`href="/cuenta/${enlace}/nota/${pedidoId}"`),
    String(notasDelCliente.status),
  );
  const notaDelCliente = legible((await pagina(`/cuenta/${enlace}/nota/${pedidoId}`, "")).html);
  comprobar(
    "la nota entera para el cliente: lo que llevaba, el total, lo abonado, lo que queda y pedir lo mismo",
    notaDelCliente.includes(`Nota ${numeroDelPedido}`) && notaDelCliente.includes("Queso amarillo") && notaDelCliente.includes(usd("10,00")) &&
      notaDelCliente.includes(usd("4,00")) && notaDelCliente.includes(usd("6,00")) && notaDelCliente.includes("Pedir lo mismo otra vez") &&
      notaDelCliente.includes("Fecha límite de pago"),
    notaDelCliente.slice(0, 600),
  );
  const [abonoDelCliente] = await consultar("select id from pagos where cliente_id = ? order by id desc limit 1", [clienteId]);
  const abonosDelCliente = await pagina(`/cuenta/${enlace}/abonos`, "");
  comprobar(
    "sus abonos, con el método, los bolívares con su tasa, el comprobante y el enlace al recibo",
    abonosDelCliente.status === 200 && legible(abonosDelCliente.html).includes("Pago móvil") && legible(abonosDelCliente.html).includes("Bs 146,00") &&
      legible(abonosDelCliente.html).includes("con comprobante") && abonosDelCliente.html.includes(`href="/cuenta/${enlace}/abono/${abonoDelCliente.id}"`),
    String(abonosDelCliente.status),
  );
  const reciboDelCliente = await pagina(`/cuenta/${enlace}/abono/${abonoDelCliente.id}`, "");
  const comprobanteDelCliente = reciboDelCliente.html.match(new RegExp(`/cuenta/${enlace}/comprobante/(\\d+)`))?.[1];
  comprobar(
    "el recibo de un abono: monto, tasa, método y el comprobante que mandó, que se sirve solo con su enlace",
    reciboDelCliente.status === 200 && legible(reciboDelCliente.html).includes("Recibo de abono") && legible(reciboDelCliente.html).includes(usd("4,00")) &&
      Boolean(comprobanteDelCliente) && (await fetch(base + `/cuenta/${enlace}/comprobante/${comprobanteDelCliente}`)).status === 200 &&
      (await fetch(base + `/cuenta/abcdefghjkmnpq/comprobante/${comprobanteDelCliente}`)).status === 404,
    `${reciboDelCliente.status} ${comprobanteDelCliente}`,
  );
  const [ventaAjena] = await consultar("select id from ventas where cliente_id <> ? order by id limit 1", [clienteId]);
  comprobar(
    "la nota o el abono de otro cliente, o uno que no existe, dan 404",
    (await pagina(`/cuenta/${enlace}/nota/${ventaAjena.id}`, "")).status === 404 && (await pagina(`/cuenta/${enlace}/nota/999999`, "")).status === 404 &&
      (await pagina(`/cuenta/${enlace}/abono/999999`, "")).status === 404,
  );
  const movimientosDelCliente = legible((await pagina(`/cuenta/${enlace}/movimientos`, "")).html);
  comprobar("sus movimientos, con el saldo después de cada uno", movimientosDelCliente.includes("Todos los movimientos") && movimientosDelCliente.includes("Saldo") && movimientosDelCliente.includes("Pago móvil"));
  comprobar(
    "la cuenta no se indexa ni sale a los buscadores",
    cuenta.html.includes('name="robots"') && cuenta.html.includes("noindex") && (await (await fetch(base + "/robots.txt")).text()).includes("/cuenta"),
  );
  comprobar("un enlace que no existe o mal escrito da 404", (await pagina("/cuenta/abcdefghjkmnpq", "")).status === 404 && (await pagina("/cuenta/x", "")).status === 404);
  fichaEnlace = (await pagina(`/admin/clientes/${clienteId}`)).html;
  comprobar(
    "la ficha enseña el enlace, lo manda por WhatsApp y el recordatorio de deuda lo lleva",
    fichaEnlace.includes(`/cuenta/${enlace}`) && fichaEnlace.includes("Mandárselo por WhatsApp") &&
      (await pagina(`/admin/recordar/${clienteId}`)).destino.includes(`/cuenta/${enlace}`),
  );
  r = await enviar(`/admin/clientes/${clienteId}`, 'name="enlace_de_cuenta" value="renovar"', { id: String(clienteId), enlace_de_cuenta: "renovar" });
  const [{ enlace: enlaceNuevo }] = await consultar("select enlace from clientes where id = ?", [clienteId]);
  comprobar(
    "renovar el enlace: el viejo deja de funcionar y el nuevo abre",
    r.destino.includes("renovado") && enlaceNuevo !== enlace && (await pagina(`/cuenta/${enlace}`, "")).status === 404 && (await pagina(`/cuenta/${enlaceNuevo}`, "")).status === 200,
    r.destino,
  );
  const recibo = decodeURIComponent(ficha.match(/href="https:\/\/wa\.me\/584120000000\?text=([^"]*Recibimos[^"]*)"/)?.[1] ?? "");
  comprobar(
    "ficha: estado de cuenta y recibo del abono por WhatsApp",
    ficha.includes(`/admin/clientes/${clienteId}/estado`) && ficha.includes(">Enviar recibo<") &&
      recibo.includes("Recibimos su abono del 20/09/2026.") && recibo.includes("Método: Pago móvil") && recibo.includes("Saldo pendiente a hoy"),
    recibo,
  );

  const cuentas = await pagina("/admin/cuentas");
  comprobar(`lo que te deben (${cuentas.ms} ms)`, cuentas.html.includes(nombre) && cuentas.html.includes(">Recordar</a>"));
  const informe = await pagina("/admin/estadisticas?periodo=todo");
  const textoInforme = legible(informe.html);
  comprobar(
    `estadísticas: por producto, por cliente, cómo pagaron, por día de la semana, todos los movimientos, y nada de detal (${informe.ms} ms)`,
    textoInforme.includes("Por producto") && textoInforme.includes(nombre) && textoInforme.includes("Cómo pagaron") && textoInforme.includes("Pago móvil") &&
      textoInforme.includes("Por día de la semana") && textoInforme.includes("Todos los movimientos") && textoInforme.includes("Exportaciones diarias") && !textoInforme.includes("Al detal"),
  );
  const estadisticasDelMes = legible((await pagina("/admin/estadisticas?desde=2026-09-01&hasta=2026-09-30")).html);
  comprobar("estadísticas de un período a medida: septiembre, con la venta de prueba", estadisticasDelMes.includes("Período del 01/09/2026 al 30/09/2026") && estadisticasDelMes.includes(nombre));
  comprobar("el enlace viejo del informe lleva a estadísticas", (await pagina("/admin/informe")).destino.includes("/admin/estadisticas"));
  // La tarea diaria rehace las exportaciones de un rango: aquí, septiembre, mientras sus movimientos existen.
  const respuestaTarea = await fetch(base + "/api/tarea-diaria?desde=2026-09-01&hasta=2026-09-30", { headers: { authorization: "Bearer " + env.CRON_SECRET } });
  const rehecha = await respuestaTarea.json().catch(() => ({}));
  const excelDelDia = await fetch(base + "/admin/exportaciones/2026-09-20", { headers: { cookie } });
  const textoExcel = Buffer.from(await excelDelDia.arrayBuffer()).toString("utf8");
  comprobar(
    "las exportaciones de septiembre se guardan día a día y el Excel del 20 se baja desde el panel",
    rehecha.exportacion?.estado === "guardada" && rehecha.exportacion.dias >= 3 && excelDelDia.status === 200 && (excelDelDia.headers.get("content-disposition") ?? "").includes("movimientos-2026-09-20.csv") &&
      textoExcel.includes("20/09/2026;Abono;;Bodega Prueba, C.A.;;Pago móvil;146,00;Bs;36,5000;;4,00;"),
    `${JSON.stringify(rehecha.exportacion)} ${excelDelDia.status} ${textoExcel.slice(0, 200)}`,
  );
  comprobar("un día sin movimientos no tiene Excel, y sin sesión no se baja ninguno", (await fetch(base + "/admin/exportaciones/2026-09-02", { headers: { cookie } })).status === 404 && (await fetch(base + "/admin/exportaciones/2026-09-20", { redirect: "manual" })).status !== 200);
  comprobar("las estadísticas listan la exportación del 20 de septiembre", (await pagina("/admin/estadisticas")).html.includes('href="/admin/exportaciones/2026-09-20"'));
  const busca = await pagina(`/admin/clientes?q=${encodeURIComponent(nombre.slice(0, 6).toUpperCase())}`);
  comprobar("buscador de clientes sin distinguir mayúsculas", busca.html.includes(nombre) && busca.html.includes("Ver todos"));
  const productos = await pagina("/admin/productos");
  comprobar("panel de productos con el precio al mayor", productos.html.includes("Precio al mayor") && !productos.html.includes("Al detal") && productos.html.includes("Tasa del día"));

  // Foto de la nota.
  const datos = new FormData();
  datos.set(accionDe(ficha, 'name="archivo"'), "");
  datos.set("cliente_id", String(clienteId));
  datos.set("descripcion", "Nota 45");
  datos.set("archivo", new File([png], "nota.png", { type: "image/png" }));
  let respuesta = await fetch(base + `/admin/clientes/${clienteId}`, { method: "POST", headers: { cookie }, body: datos, redirect: "manual" });
  // Ya había tres: la de la venta entregada y las dos de marcar el pedido entregado.
  comprobar("subir la foto de la nota", respuesta.status === 303 && (await cuentasDe(clienteId)).fotos === 5, `${respuesta.status} ${JSON.stringify(await cuentasDe(clienteId))}`);
  const conFoto = (await pagina(`/admin/clientes/${clienteId}`)).html;
  const adjuntoId = Number(conFoto.match(/\/admin\/adjuntos\/(\d+)"/)?.[1]);
  respuesta = await fetch(base + `/admin/adjuntos/${adjuntoId}`, { headers: { cookie } });
  comprobar("la foto se sirve tal cual", respuesta.status === 200 && Buffer.from(await respuesta.arrayBuffer()).equals(png));
  respuesta = await fetch(base + `/admin/adjuntos/${adjuntoId}`, { redirect: "manual" });
  comprobar("la foto no se sirve sin sesión", respuesta.status === 307);

  const malo = new FormData();
  malo.set(accionDe(ficha, 'name="archivo"'), "");
  malo.set("cliente_id", String(clienteId));
  malo.set("archivo", new File(["hola"], "nota.txt", { type: "text/plain" }));
  respuesta = await fetch(base + `/admin/clientes/${clienteId}`, { method: "POST", headers: { cookie }, body: malo, redirect: "manual" });
  comprobar("un archivo que no es foto se rechaza", decodeURIComponent(respuesta.headers.get("location") ?? "").includes("Solo se aceptan"));

  // Descargas.
  respuesta = await fetch(base + "/admin/clientes/exportar", { headers: { cookie } });
  const csv = Buffer.from(await respuesta.arrayBuffer());
  comprobar("lista de clientes para Excel", respuesta.status === 200 && csv[0] === 0xef && csv.toString("utf8").includes(`${nombre};Bodega Prueba, C.A.;0412-0000000`));

  // Los movimientos para Excel: la venta del día 1 y el abono del día 20.
  respuesta = await fetch(base + "/admin/caja/exportar?desde=2026-09-30&hasta=2026-09-01", { headers: { cookie } });
  const movimientos = Buffer.from(await respuesta.arrayBuffer());
  const textoMovimientos = movimientos.toString("utf8");
  comprobar(
    "movimientos para Excel: una fila por venta y por abono, con coma decimal y su tasa",
    respuesta.status === 200 && movimientos[0] === 0xef && (respuesta.headers.get("content-disposition") ?? "").includes("movimientos-2026-09-01-a-2026-09-30.csv") &&
      textoMovimientos.includes("Fecha;Tipo;Nota n.º;Cliente o proveedor;") &&
      textoMovimientos.includes(`01/09/2026;Venta;${String(notaId).padStart(6, "0")};Bodega Prueba, C.A.;`) && textoMovimientos.includes(";10,00;") &&
      textoMovimientos.includes(`20/09/2026;Abono;;Bodega Prueba, C.A.;;Pago móvil;146,00;Bs;36,5000;;4,00;`),
    textoMovimientos.slice(0, 600),
  );
  respuesta = await fetch(base + "/admin/caja/exportar?forma=dias&desde=2026-09-20&hasta=2026-09-20", { headers: { cookie } });
  const porDia = Buffer.from(await respuesta.arrayBuffer()).toString("utf8");
  comprobar(
    "resumen por día para Excel: lo que entró, en bolívares y en dólares aparte",
    respuesta.status === 200 && (respuesta.headers.get("content-disposition") ?? "").includes("resumen-por-dia-2026-09-20.csv") &&
      porDia.includes("Fecha;Notas;Vendido USD;Abonos;Entró USD;Entró en bolívares;Entró en dólares;") &&
      porDia.includes("\r\n20/09/2026;0;0,00;1;4,00;146,00;0,00;0;0,00;0;0,00;4,00\r\n"),
    porDia,
  );
  respuesta = await fetch(base + "/admin/caja/exportar", { redirect: "manual" });
  comprobar("los movimientos no se descargan sin sesión", respuesta.status === 307 || respuesta.status === 401, String(respuesta.status));
  comprobar("el cierre del día ofrece la descarga para Excel", (await pagina("/admin/caja")).html.includes("Descargar para Excel"));

  respuesta = await fetch(base + "/api/copia-automatica");
  comprobar("la copia automática sin clave se niega", respuesta.status === 401);
  respuesta = await fetch(base + "/api/copia-automatica", { headers: { authorization: "Bearer " + env.CRON_SECRET } });
  const copiaNube = await respuesta.json().catch(() => ({}));
  comprobar("la copia automática con la clave del cron", respuesta.status === 200 && copiaNube.ok === true, JSON.stringify(copiaNube));

  respuesta = await fetch(base + "/admin/copia", { headers: { cookie } });
  const archivoCopia = path.join(carpetaTemporal, "copia.db");
  fs.writeFileSync(archivoCopia, Buffer.from(await respuesta.arrayBuffer()));
  const copia = new DatabaseSync(archivoCopia, { readOnly: true });
  const enCopia = copia.prepare("select (select count(*) from ventas) v, (select count(*) from adjuntos) a, (select count(*) from productos) p").get();
  copia.close();
  comprobar("la copia de seguridad lleva ventas, fotos y productos", respuesta.status === 200 && enCopia.v >= 1 && enCopia.a >= 1 && enCopia.p >= 4, JSON.stringify({ ...enCopia }));

  // Borrados, con su pantalla de confirmación.
  r = await enviar(`/admin/adjuntos/${adjuntoId}/eliminar`, 'name="id"', { id: String(adjuntoId) });
  comprobar("borrar la foto", r.destino.includes("Foto eliminada"));
  const ventaId = Number(ficha.match(/\/admin\/ventas\/(\d+)\/eliminar/)?.[1]);
  r = await enviar(`/admin/ventas/${ventaId}/eliminar`, 'name="id"', { id: String(ventaId) });
  comprobar("borrar una venta", r.destino.includes("Venta eliminada"));
  const pagoId = Number(ficha.match(/\/admin\/pagos\/(\d+)\/eliminar/)?.[1]);
  r = await enviar(`/admin/pagos/${pagoId}/eliminar`, 'name="id"', { id: String(pagoId) });
  comprobar("borrar un pago", r.destino.includes("Abono eliminado") && cerca((await cuentasDe(clienteId)).pagos, 0));
  comprobar("una venta ya borrada da 404", (await pagina(`/admin/ventas/${ventaId}/eliminar`)).status === 404);

  // Borrar un cliente entero pide la clave del panel. Se borra el cliente
  // al detal, porque la cartera de después cuenta con el mayorista.
  const aBorrar = detalId;
  const confirmacion = await pagina(`/admin/clientes/${aBorrar}/eliminar`);
  comprobar("la pantalla de borrar un cliente dice qué se lleva y pide la clave", confirmacion.html.includes("Se borran con el cliente") && confirmacion.html.includes('name="clave"'));
  r = await enviar(`/admin/clientes/${aBorrar}/eliminar`, 'name="clave"', { id: String(aBorrar), clave: "no-es-la-clave" });
  comprobar("con una clave mala no se borra nada", r.destino.includes("La clave no es correcta") && (await consultar("select count(*) as n from clientes where id = ?", [aBorrar]))[0].n == 1, r.destino);
  r = await enviar(`/admin/clientes/${aBorrar}/eliminar`, 'name="clave"', { id: String(aBorrar), clave: env.ADMIN_CLAVE });
  const [rastro] = await consultar(
    "select (select count(*) from clientes where id = ?) c, (select count(*) from ventas where cliente_id = ?) v, (select count(*) from pagos where cliente_id = ?) p",
    [aBorrar, aBorrar, aBorrar],
  );
  comprobar(`con la clave buena se borra el cliente con todo lo suyo (${r.ms} ms)`, r.destino.includes("eliminado con todo lo suyo") && rastro.c == 0 && rastro.v == 0 && rastro.p == 0, `${r.destino} ${JSON.stringify(rastro)}`);
  comprobar("un cliente ya borrado da 404", (await pagina(`/admin/clientes/${aBorrar}`)).status === 404);
}

/** Solo en local: el alta rápida, los repetidos y el orden de la ruta. */
async function probarCartera() {
  const alta = (campos) => enviar("/admin/clientes", 'name="cedula_rif"', { nombre: "", telefono: "", direccion: "", ...campos });

  let r = await alta({ telefono: "0414 555 0101", direccion: "Calle 38 con carrera 28" });
  const cercaId = Number(r.destino.match(/nuevo=(\d+)/)?.[1]);
  comprobar("alta rápida: solo teléfono y dirección, con su aviso de que falta el nombre", r.destino.includes("Cliente guardado: 0414-5550101. Sin nombre, por ahora.") && !r.destino.includes("Ojo") && cercaId > 0, r.destino);
  comprobar("la cartera y la ficha lo dicen bajito", (await pagina("/admin/clientes")).html.includes("· sin nombre") && legible((await pagina(`/admin/clientes/${cercaId}`)).html).includes("Sin nombre: "));
  comprobar("sin nombre, el nombre queda vacío en la base (no el teléfono) y la lista lo enseña por el teléfono", (await consultar("select nombre from clientes where id = ?", [cercaId]))[0].nombre === "" && (await pagina("/admin/clientes")).html.includes("0414-5550101"));

  r = await alta({ telefono: "04245550102", direccion: "Carrera 22 entre calles 30 y 31", nombre: "Pizzería La Esquina" });
  comprobar("alta con nombre", r.destino.includes("Cliente guardado: Pizzería La Esquina."), r.destino);
  comprobar("buscar con una letra cambiada o de menos encuentra igual", legible((await pagina("/admin/clientes?q=piseria")).html).includes("Pizzería La Esquina") && legible((await pagina("/admin/clientes?q=bodega+pruena")).html).includes("Bodega Prueba") && legible((await pagina("/admin/clientes?q=zzzz")).html).includes("Ningún cliente coincide"));

  // Desde la primera letra, y la «c» de «carrera» en la dirección no trae a quien no se llama con «c».
  const conUnaLetra = legible((await pagina("/admin/clientes?q=p")).html);
  comprobar(
    "con una sola letra ya salen los que empiezan por ella; la dirección cuenta desde tres letras",
    conUnaLetra.includes("Pizzería La Esquina") &&
      !legible((await pagina("/admin/clientes?q=c")).html).includes("Pizzería La Esquina") &&
      legible((await pagina("/admin/clientes?q=carrera+22")).html).includes("Pizzería La Esquina"),
  );

  r = await alta({ telefono: "0416-5550103", direccion: "Urb. Del Este, casa 4" });
  comprobar("una dirección fuera de la cuadrícula se guarda, con aviso", r.destino.includes("Cliente guardado") && r.destino.includes("Ojo: queda fuera de la ruta de despacho. La dirección parece una urbanización"), r.destino);
  const conAviso = legible((await pagina(r.destino)).html);
  comprobar(
    "la cartera avisa en amarillo de que esa dirección no se pudo comprobar, con el mapa y la ficha a mano",
    conAviso.includes("aviso--aviso") && conAviso.includes("no se pudo comprobar") && conAviso.includes("Urb. Del Este, casa 4") && conAviso.includes("google.com/maps/search") && conAviso.includes("Corregir la dirección"),
  );

  r = await alta({ telefono: "0426-5550109", direccion: "Av. Libertador con calle 30", nombre: "En la avenida" });
  const enLaAvenidaId = Number(r.destino.match(/nuevo=(\d+)/)?.[1]);
  comprobar("una avenida con nombre queda fuera de la ruta si el mapa no está (la prueba lo apaga)", r.destino.includes("Ojo: queda fuera de la ruta de despacho. A la dirección le falta la carrera"), r.destino);
  const fichaAvenida = legible((await pagina(`/admin/clientes/${enLaAvenidaId}`)).html);
  comprobar("la ficha ofrece buscarla en el mapa", fichaAvenida.includes("Buscar la dirección en el mapa") && fichaAvenida.includes("Tampoco") === false);
  r = await enviar(`/admin/clientes/${enLaAvenidaId}`, ">Buscar la dirección en el mapa<", { id: String(enLaAvenidaId) });
  comprobar("con el mapa apagado, buscar no la encuentra y lo dice", r.destino.includes("El mapa no encuentra esa dirección"), r.destino);

  const carteraConFaltas = legible((await pagina("/admin/clientes")).html);
  comprobar("la cartera ofrece buscar en el mapa a los que faltan", carteraConFaltas.includes("que el mapa todavía no ha buscado") && carteraConFaltas.includes("Buscar en el mapa a los que faltan"));
  r = await enviar("/admin/clientes", ">Buscar en el mapa a los que faltan<", {});
  comprobar("con el mapa apagado, a nadie sitúa y lo dice", r.destino.includes("El mapa situó a 0 de 2"), r.destino);

  r = await alta({ telefono: "+58 414 5550101", direccion: "Otra dirección" });
  comprobar("el mismo teléfono escrito de otra forma no se registra dos veces", r.destino.includes(`/admin/clientes/${cercaId}?error=`) && r.destino.includes("ya es de este cliente"), r.destino);

  r = await alta({ direccion: "Calle 30 con carrera 20" });
  comprobar("sin teléfono ni nombre no se registra", r.destino.includes("Escribe al menos el teléfono o el nombre"), r.destino);

  const guardados = await consultar("select nombre, telefono from clientes where telefono like '04%5550%' order by telefono");
  comprobar(
    "los teléfonos se guardan escritos igual",
    JSON.stringify(guardados) === JSON.stringify([
      { nombre: "", telefono: "0414-5550101" },
      { nombre: "", telefono: "0416-5550103" },
      { nombre: "Pizzería La Esquina", telefono: "0424-5550102" },
      { nombre: "En la avenida", telefono: "0426-5550109" },
    ]),
    JSON.stringify(guardados),
  );

  // La cartera ordenada por la ruta: del más cercano a la tienda al más lejano, y al final los que no se ubican.
  const cartera = (await pagina("/admin/clientes?orden=ruta")).html;
  const lista = cartera.slice(cartera.indexOf("Por ruta desde la tienda"));
  const posicion = (texto) => lista.indexOf(texto);
  const orden = ["0414-5550101", "Pizzería La Esquina", "Bodega Prueba", "0416-5550103"].map(posicion);
  comprobar(
    "cartera ordenada por la ruta desde la tienda",
    orden.every((p) => p > 0) && orden.join() === [...orden].sort((a, b) => a - b).join(),
    orden.join(),
  );
  comprobar("la cartera dice quién queda fuera de la ruta y por qué", legible(cartera).includes("Fuera de la ruta. La dirección parece una urbanización"));

  const busca = await pagina("/admin/clientes?q=esquina");
  comprobar("la cartera se busca por nombre", busca.html.includes("Pizzería La Esquina") && busca.html.includes("1 de "));

  const sinPedidos = legible((await pagina("/admin/despacho?solo=entregas")).html);
  comprobar("sin pedidos por entregar, el despacho lo dice", sinPedidos.includes("Por entregar (0)") && sinPedidos.includes("No hay pedidos por entregar"));

  const despacho = (await pagina("/admin/despacho")).html;
  comprobar(
    "despacho de todos: tres paradas en orden y los demás aparte",
    /: <!-- -->3<!-- --> <!-- -->paradas/.test(despacho) && despacho.includes("Fuera de la ruta") && despacho.includes("49 cuadras"),
  );
  const mapa = decodeURIComponent(despacho.match(/href="(https:\/\/www\.google\.com\/maps\/dir\/[^"]+)"/)?.[1].replace(/&amp;/g, "&").replace(/\+/g, " ") ?? "");
  comprobar(
    "el enlace de Google Maps lleva las paradas en el orden de la ruta",
    mapa.includes("origin=Calle 38 con Carrera 30, Barquisimeto") &&
      mapa.includes("waypoints=Calle 38 con Carrera 28, Barquisimeto, Lara, Venezuela|Calle 30 con Carrera 22, Barquisimeto, Lara, Venezuela|Calle 25 con Carrera 19, Barquisimeto, Lara, Venezuela"),
    mapa,
  );
  const deudores = (await pagina("/admin/despacho?solo=deben")).html;
  comprobar("despacho solo de los que deben", deudores.includes("Los clientes que deben"));
}

const AUTOR_DE_PRUEBA = "Prueba automática (borrar)";

/**
 * Las reseñas: el permiso, publicar, esconder, la foto, los ejemplos y
 * quién los ve.
 */
async function probarResenas() {
  const [producto] = await consultar("select id, nombre from productos where activo = 1 order by id limit 1");
  const paginaDelProducto = `/producto/${producto.id}`;
  const comentario = "Llega siempre a tiempo y el queso sale parejo.";
  const idDeLaPrueba = async () => Number((await consultar("select id from resenas where autor = ? order by id desc", [AUTOR_DE_PRUEBA]))[0]?.id ?? 0);

  const panel = await pagina("/admin/resenas");
  comprobar(`panel de reseñas (${panel.ms} ms)`, panel.status === 200 && panel.html.includes("Reseña nueva") && panel.html.includes("Reseñas de ejemplo"));
  const pedir = decodeURIComponent(panel.html.match(/href="https:\/\/wa\.me\/\?text=([^"]*opini[^"]*)"/)?.[1] ?? "");
  comprobar(
    "mensaje para pedir la reseña y el permiso, a quien se elija en WhatsApp",
    panel.html.includes("Pedir reseña por WhatsApp") && pedir.includes("Nos gustaría conocer su opinión sobre este producto") &&
      pedir.includes("Con su permiso") && pedir.includes("/producto/"),
    pedir,
  );

  let r = await enviar("/admin/resenas", 'name="autor"', { producto_id: String(producto.id), autor: AUTOR_DE_PRUEBA, detalle: "", texto: "" });
  comprobar("una reseña sin comentario no se guarda", r.destino.includes("Escribe el comentario del cliente"), r.destino);

  // Sin la casilla del permiso: se guarda, pero escondida.
  r = await enviar("/admin/resenas", 'name="autor"', {
    producto_id: String(producto.id), autor: `  ${AUTOR_DE_PRUEBA} `, detalle: "Pizzería · Centro", texto: ` "${comentario}" `,
  });
  const id = await idDeLaPrueba();
  const [guardada] = await consultar("select autor, texto, publicada, con_permiso, de_ejemplo from resenas where id = ?", [id]);
  comprobar(
    `sin permiso se guarda escondida, sin espacios ni comillas de más (${r.ms} ms)`,
    r.destino.includes("falta el permiso del cliente") && guardada?.autor === AUTOR_DE_PRUEBA && guardada?.texto === comentario &&
      Number(guardada?.publicada) === 0 && Number(guardada?.con_permiso) === 0 && Number(guardada?.de_ejemplo) === 0,
    `${r.destino} ${JSON.stringify(guardada)}`,
  );
  const conLaNueva = legible((await pagina("/admin/resenas")).html);
  comprobar(
    "el panel dice que le falta el permiso y cómo publicarla",
    conLaNueva.includes(`«${comentario}»`) && conLaNueva.includes(">Falta el permiso<") && conLaNueva.includes("Ya me dio permiso: publicar") &&
      conLaNueva.includes("Esperan el permiso"),
  );
  comprobar(
    "una reseña sin permiso no sale en la web, ni para el dueño",
    !(await pagina(paginaDelProducto, "")).html.includes(comentario) && !(await pagina(paginaDelProducto)).html.includes(comentario),
  );

  const marca = `name="id" value="${id}"`;
  r = await enviar("/admin/resenas", marca, { id: String(id), publicada: "1" });
  const [conPermiso] = await consultar("select publicada, con_permiso from resenas where id = ?", [id]);
  comprobar(
    "«Ya me dio permiso: publicar» anota el permiso y la publica",
    r.destino.includes("publicada") && Number(conPermiso.publicada) === 1 && Number(conPermiso.con_permiso) === 1,
    `${r.destino} ${JSON.stringify(conPermiso)}`,
  );
  const publica = legible((await pagina(paginaDelProducto, "")).html);
  comprobar(
    "publicada, sale en «Por qué elegirlo» con su autor y sus iniciales",
    publica.includes(`«${comentario}»`) && publica.includes(`<strong>${AUTOR_DE_PRUEBA}</strong>`) &&
      publica.includes("Pizzería · Centro") && publica.includes(">PA<") && publica.indexOf(comentario) > publica.indexOf("Por qué elegirlo"),
  );
  // Las ventajas salen también en la descripción para los buscadores: aquí se mira la lista.
  const ventaja = publica.indexOf("<li>Funde bien al calentar</li>");
  comprobar("las reseñas van delante de las ventajas", ventaja > 0 && publica.indexOf(`«${comentario}»`) < ventaja, String(ventaja));

  // Las de ejemplo: las ve el dueño, el público no.
  r = await enviar("/admin/resenas", 'value="poner"', { ejemplo: "poner" });
  const puestas = Number((await consultar("select count(*) as n from resenas where de_ejemplo = 1"))[0].n);
  comprobar("poner las reseñas de ejemplo de todos los productos", r.destino.includes(`Puestas ${puestas} reseñas de ejemplo`) && puestas >= 8, r.destino);
  await enviar("/admin/resenas", 'value="poner"', { ejemplo: "poner" });
  comprobar("pulsar dos veces no las duplica", Number((await consultar("select count(*) as n from resenas where de_ejemplo = 1"))[0].n) === puestas);

  const mozzarella = "/producto/2-mozzarella";
  const loQueVeElPublico = legible((await pagina(mozzarella, "")).html);
  const loQueVeElDueno = legible((await pagina(mozzarella)).html);
  comprobar(
    "el público no ve ninguna reseña de ejemplo",
    !loQueVeElPublico.includes("de ejemplo") && !loQueVeElPublico.includes(">Ejemplo<") && !loQueVeElPublico.includes("solo las ves tú") &&
      loQueVeElPublico.includes("Perfecta para rallar"),
  );
  comprobar(
    "el dueño las ve, marcadas como ejemplo y con el aviso",
    loQueVeElDueno.includes("Pizzería de ejemplo") && loQueVeElDueno.includes(">Ejemplo<") && loQueVeElDueno.includes("solo las ves tú") &&
      loQueVeElDueno.includes("Gratina parejo y no se quema"),
  );
  const delPrimero = legible((await pagina(paginaDelProducto)).html);
  comprobar("en un producto con reseña propia, la propia va antes que las de ejemplo", delPrimero.indexOf(comentario) > 0 && delPrimero.indexOf(comentario) < delPrimero.indexOf("de ejemplo</strong>"));

  // Con el permiso marcado al guardarla, sale en la web en el momento.
  r = await enviar("/admin/resenas", 'name="autor"', {
    producto_id: "2", autor: "Pizzería 33 de la prueba", detalle: "", texto: "Al rallarla no se apelmaza.", permiso: "1",
  });
  comprobar(
    "con el permiso marcado se publica al guardarla",
    r.destino.includes("Ya sale en la página") && legible((await pagina(mozzarella, "")).html).includes("«Al rallarla no se apelmaza.»"),
    r.destino,
  );
  // Las reseñas van dentro de la página del producto: la portada no enseña ninguna.
  const portadaSinCitas = legible((await pagina("/", "")).html);
  comprobar(
    "la portada no enseña reseñas: están dentro de cada producto",
    !portadaSinCitas.includes("Al rallarla no se apelmaza") && !portadaSinCitas.includes("Pizzería 33 de la prueba") && !portadaSinCitas.includes("de ejemplo"),
  );
  const [ejemplo] = await consultar("select id from resenas where de_ejemplo = 1 limit 1");
  // Una de ejemplo no tiene botón de publicar: se intenta con el formulario de otra.
  r = await enviar("/admin/resenas", marca, { id: String(ejemplo.id), publicada: "1" });
  comprobar(
    "una reseña de ejemplo no se puede publicar ni a la fuerza",
    r.destino.includes("no se publica") && !legible((await pagina(mozzarella, "")).html).includes("de ejemplo"),
    r.destino,
  );
  const otra = Number((await consultar("select id from resenas where autor = 'Pizzería 33 de la prueba'"))[0].id);

  // La foto de la reseña: se ve en la web mientras la reseña se vea.
  const panelConOtra = (await pagina("/admin/resenas")).html;
  const conFoto = new FormData();
  conFoto.set(accionDe(panelConOtra, `id="foto-${otra}"`), "");
  conFoto.set("id", String(otra));
  conFoto.set("foto", new File([png], "local.png", { type: "image/png" }));
  let respuestaFoto = await fetch(base + "/admin/resenas", { method: "POST", headers: { cookie }, body: conFoto, redirect: "manual" });
  const publicaConFoto = legible((await pagina(mozzarella, "")).html);
  const direccionFoto = publicaConFoto.match(/src="(\/foto-resena\/\d+\?v=\d+)"/)?.[1];
  comprobar("ponerle una foto a una reseña: sale redonda junto al nombre", respuestaFoto.status === 303 && decodeURIComponent(respuestaFoto.headers.get("location") ?? "").includes("Foto puesta") && Boolean(direccionFoto), String(direccionFoto));
  respuestaFoto = await fetch(base + direccionFoto);
  comprobar("la foto de la reseña se sirve al público tal cual", respuestaFoto.status === 200 && Buffer.from(await respuestaFoto.arrayBuffer()).equals(png) && (respuestaFoto.headers.get("cache-control") ?? "").includes("public"));
  const conFotoMala = new FormData();
  conFotoMala.set(accionDe(panelConOtra, `id="foto-${otra}"`), "");
  conFotoMala.set("id", String(otra));
  conFotoMala.set("foto", new File(["hola"], "nota.txt", { type: "text/plain" }));
  respuestaFoto = await fetch(base + "/admin/resenas", { method: "POST", headers: { cookie }, body: conFotoMala, redirect: "manual" });
  comprobar("un archivo que no es foto se rechaza en la reseña", decodeURIComponent(respuestaFoto.headers.get("location") ?? "").includes("JPG, PNG o WebP"));
  await enviar("/admin/resenas", `name="id" value="${otra}"`, { id: String(otra), publicada: "0" });
  comprobar("escondida la reseña, su foto deja de servirse al público pero no al dueño", (await fetch(base + direccionFoto)).status === 404 && (await fetch(base + direccionFoto, { headers: { cookie } })).status === 200);
  r = await enviar("/admin/resenas", ">Quitar foto<", { id: String(otra) });
  comprobar("quitar la foto deja la reseña", r.destino.includes("Foto quitada") && (await fetch(base + direccionFoto, { headers: { cookie } })).status === 404 && (await consultar("select count(*) as n from resenas where id = ?", [otra]))[0].n == 1, r.destino);

  await enviar(`/admin/resenas/${otra}/eliminar`, 'name="id"', { id: String(otra) });

  r = await enviar("/admin/resenas", marca, { id: String(id), publicada: "0" });
  const [escondida] = await consultar("select publicada, con_permiso from resenas where id = ?", [id]);
  comprobar(
    "esconderla la quita de la web sin borrarla ni perder el permiso",
    r.destino.includes("Reseña escondida") && !(await pagina(paginaDelProducto, "")).html.includes(comentario) &&
      Number(escondida.publicada) === 0 && Number(escondida.con_permiso) === 1,
  );

  const respuesta = await fetch(base + "/admin/copia", { headers: { cookie } });
  const archivo = path.join(carpetaTemporal, "copia-resenas.db");
  fs.writeFileSync(archivo, Buffer.from(await respuesta.arrayBuffer()));
  const copia = new DatabaseSync(archivo, { readOnly: true });
  const enCopia = copia.prepare("select count(*) as n from resenas").get();
  copia.close();
  comprobar("la copia de seguridad lleva las reseñas", Number(enCopia.n) === puestas + 1, JSON.stringify({ ...enCopia }));

  r = await enviar("/admin/resenas", 'value="quitar"', { ejemplo: "quitar" });
  const quedan = await consultar("select autor, de_ejemplo from resenas");
  comprobar("quitar las de ejemplo deja las del dueño", r.destino.includes(`Quitadas ${puestas}`) && quedan.length === 1 && quedan[0].autor === AUTOR_DE_PRUEBA, JSON.stringify(quedan));

  r = await enviar(`/admin/resenas/${id}/eliminar`, 'name="id"', { id: String(id) });
  comprobar("borrar la reseña, con su confirmación", r.destino.includes("Reseña eliminada") && (await idDeLaPrueba()) === 0, r.destino);
  comprobar("una reseña ya borrada da 404", (await pagina(`/admin/resenas/${id}/eliminar`)).status === 404);
  // La reseña de una marca sale en la página de esa marca, no en la del producto ni en la de la otra marca.
  const rutaSortilegio = `/producto/4-pecorino/${varianteSortilegio}-sortilegio-500-g`;
  const deLaMarca = "Rinde más en las pastas y no se apelmaza.";
  const panelConMarcas = (await pagina("/admin/resenas")).html;
  comprobar(
    "en el panel la reseña se escribe en su marca, y cada marca tiene su botón para pedirla",
    panelConMarcas.includes(`value="4-${varianteSortilegio}"`) && panelConMarcas.includes("Pecorino Sortilegio 500 g") && !panelConMarcas.includes('<option value="4">'),
  );
  r = await enviar("/admin/resenas", 'name="autor"', { clave: `4-${varianteSortilegio}`, autor: "Restaurante de la marca (prueba)", detalle: "", texto: deLaMarca, permiso: "1" });
  comprobar("guardar la reseña de una marca", r.destino.includes("Ya sale en la página de «Pecorino Sortilegio 500 g»"), r.destino);
  const marcaConResena = legible((await pagina(rutaSortilegio, "")).html);
  const productoSinElla = legible((await pagina("/producto/4-pecorino", "")).html);
  comprobar(
    "sale en la página de la marca y también en los detalles del producto, diciendo de qué marca habla",
    marcaConResena.includes(`«${deLaMarca}»`) && marcaConResena.indexOf(deLaMarca) > marcaConResena.indexOf("Por qué elegirlo") &&
      productoSinElla.includes(`«${deLaMarca}»`) && productoSinElla.includes(">Sobre Sortilegio<") && productoSinElla.includes("1 reseña"),
  );
  r = await enviar("/admin/resenas", 'name="autor"', { clave: `1-${varianteSortilegio}`, autor: "Nadie", detalle: "", texto: "No vale", permiso: "1" });
  comprobar("una marca que no es de ese producto no se acepta", r.destino.includes("Elige de qué producto"), r.destino);
  // En la ficha del producto del panel están sus reseñas, con la marca de cada una, y la siguiente se escribe ahí mismo.
  const fichaConResenas = legible((await pagina("/admin/productos/4")).html);
  comprobar(
    "la ficha del producto enseña sus reseñas, dice de qué marca es cada una y tiene el formulario para escribir otra",
    fichaConResenas.includes(`«${deLaMarca}»`) && fichaConResenas.includes("sobre Sortilegio") && fichaConResenas.includes('value="/admin/productos/4#resenas"') &&
      fichaConResenas.includes(`value="4-${varianteSortilegio}"`) && fichaConResenas.includes("Pedir reseña por WhatsApp"),
  );
  const desdeLaFicha = "Escrita desde la ficha del producto, de prueba.";
  r = await enviar("/admin/productos/4", 'name="autor"', {
    clave: `4-${varianteSortilegio}`,
    autor: "Pizzería de la ficha (prueba)",
    detalle: "",
    texto: desdeLaFicha,
    permiso: "1",
    volver_a: "/admin/productos/4#resenas",
  });
  const fichaDespues = legible((await pagina("/admin/productos/4")).html);
  const productoDespues = legible((await pagina("/producto/4-pecorino", "")).html);
  comprobar(
    "una reseña escrita desde la ficha vuelve a la ficha y sale en los detalles del producto en la web",
    r.destino.startsWith("/admin/productos/4?") && r.destino.includes("Ya sale en la página") && fichaDespues.includes(`«${desdeLaFicha}»`) &&
      productoDespues.includes(`«${desdeLaFicha}»`) && productoDespues.includes("2 reseñas"),
    r.destino,
  );
  const [escritaEnLaFicha] = await consultar("select id from resenas where texto = ?", [desdeLaFicha]);
  r = await enviar("/admin/productos/4", `name="id" value="${escritaEnLaFicha.id}"`, { id: String(escritaEnLaFicha.id), publicada: "0", volver_a: "/admin/productos/4#resenas" });
  comprobar("esconderla desde la ficha vuelve a la ficha", r.destino.startsWith("/admin/productos/4?") && r.destino.includes("Reseña escondida"), r.destino);
  await enviar(`/admin/resenas/${escritaEnLaFicha.id}/eliminar`, 'name="id"', { id: String(escritaEnLaFicha.id) });
}

const PROVEEDOR_DE_PRUEBA = "Quesos de prueba (borrar)";

/** Proveedores: a quién se le debe, con sus días de crédito, compras y pagos. Borrar pide la clave. */
async function probarProveedores() {
  let r = await enviar("/admin/proveedores", 'name="dias_credito"', { nombre: PROVEEDOR_DE_PRUEBA, telefono: "0414-0000001", dias_credito: "7", cedula_rif: "", direccion: "", nota: "" });
  const id = Number(r.destino.match(/\/admin\/proveedores\/(\d+)/)?.[1]);
  comprobar(`alta de proveedor (${r.ms} ms)`, r.destino.includes("Proveedor guardado") && id > 0, r.destino);
  if (!id) throw new Error("Sin proveedor no se puede seguir");

  r = await enviar(`/admin/proveedores/${id}`, 'name="otros_usd"', { proveedor_id: String(id), fecha: "2026-09-01", cantidad_2: "20", precio_2: "5", otros_usd: "", descripcion: "20 kg de mozzarella", nota: "" });
  comprobar("una compra de USD 100 el 1 de septiembre", r.destino.includes("Compra registrada"), r.destino);
  r = await enviar(`/admin/proveedores/${id}`, 'name="monto"', { proveedor_id: String(id), fecha: "2026-09-10", metodo: "efectivo_usd", monto: "40", tasa: "", volver_a: `/admin/proveedores/${id}` });
  comprobar("un pago de USD 40 al proveedor", r.destino.includes("Pago al proveedor registrado"), r.destino);

  const ficha = legible((await pagina(`/admin/proveedores/${id}`)).html);
  comprobar(
    "la ficha del proveedor: le debo USD 60 y la compra está vencida (y el informe suma compras y pagos)",
    ficha.includes(`Le debo ${usd("60,00")}`) && ficha.includes("20 kg de mozzarella") && ficha.includes(">Abonada<") && /Vencida hace \d+ días/.test(ficha),
  );
  const informe = legible((await pagina("/admin/estadisticas")).html);
  comprobar("las estadísticas suman por mes lo comprado y lo pagado a proveedores", informe.includes("Pagado a proveedores") && informe.includes("Entró neto") && informe.includes(usd("100,00")));
  const lista = legible((await pagina("/admin/proveedores")).html);
  comprobar("la lista de proveedores dice cuánto se le debe y desde cuándo", lista.includes(PROVEEDOR_DE_PRUEBA) && lista.includes(`Le debo ${usd("60,00")}`) && /Vencida hace \d+ días/.test(lista));
  const resumen = legible((await pagina("/admin")).html);
  comprobar("el resumen lo enseña en «A quién le debo»", resumen.indexOf(PROVEEDOR_DE_PRUEBA) > resumen.indexOf("A quién le debo"));

  // La captura del pago al proveedor: se lee sola, el pago va con la tasa de ese día y la captura queda unida a él.
  const fichaRuta = `/admin/proveedores/${id}`;
  const capturaProv = { es_comprobante: true, metodo: "pago_movil", moneda: "VES", monto: 3650, fecha: "2026-09-21", referencia: "778899", banco: "Banesco" };
  r = await enviar(fichaRuta, 'name="monto"', { proveedor_id: String(id), fecha: "2026-09-16", metodo: "pago_movil", monto: "", tasa: "36.5", volver_a: fichaRuta, foto: fotoLeida(capturaProv) });
  comprobar(
    "sin monto, la captura del pago al proveedor se lee y el formulario vuelve relleno",
    r.destino.includes("Leí la captura") && r.destino.includes("monto=3650") && r.destino.includes("fecha=2026-09-21") && r.destino.includes("foto_espera="),
    r.destino,
  );
  const capturaEsperaProv = Number(r.destino.match(/foto_espera=(\d+)/)?.[1]);
  r = await enviar(fichaRuta, 'name="monto"', {
    proveedor_id: String(id), fecha: "2026-09-21", metodo: "pago_movil", monto: "3650", tasa: "", referencia: "778899", volver_a: fichaRuta, foto_espera: String(capturaEsperaProv),
  });
  const [capturaProveedor] = await consultar(
    "select a.id, a.pago_proveedor_id, p.monto_usd, p.tasa from adjuntos_proveedores a join pagos_proveedores p on p.id = a.pago_proveedor_id where a.proveedor_id = ?",
    [id],
  );
  comprobar(
    "el pago entra con la tasa de ese día (sin escribirla) y la captura queda unida a él",
    r.destino.includes("Pago al proveedor registrado con su captura") && r.destino.includes("Tasa del 21/09/2026") && Boolean(capturaProveedor) &&
      capturaProveedor.tasa > 0 && cerca(Number(capturaProveedor.monto_usd), 3650 / Number(capturaProveedor.tasa)),
    `${r.destino} ${JSON.stringify(capturaProveedor)}`,
  );
  const fichaConCaptura = (await pagina(fichaRuta)).html;
  comprobar("la ficha enlaza la captura del pago y el formulario pide cómo pagaste", fichaConCaptura.includes(`/admin/adjuntos-proveedor/${capturaProveedor.id}`) && fichaConCaptura.includes("Cómo pagaste"));
  const archivo = await pagina(`/admin/adjuntos-proveedor/${capturaProveedor.id}`, cookie, true);
  comprobar(
    "la captura se abre con sesión y no sin ella",
    archivo.status === 200 && archivo.cabeceras.get("content-type") === "image/png" && (await pagina(`/admin/adjuntos-proveedor/${capturaProveedor.id}`, "")).status !== 200,
    String(archivo.status),
  );

  // El enlace del proveedor: con él ve nuestra cuenta con él, sin clave.
  r = await enviar(fichaRuta, 'name="enlace_de_cuenta" value="crear"', { id: String(id), enlace_de_cuenta: "crear" });
  const [{ enlace: enlaceProv }] = await consultar("select enlace from proveedores where id = ?", [id]);
  comprobar("crear el enlace del proveedor", r.destino.includes("Enlace creado") && typeof enlaceProv === "string" && enlaceProv.length === 14, r.destino);
  const cuentaProv = await pagina(`/proveedor/${enlaceProv}`, "");
  const textoProv = legible(cuentaProv.html);
  comprobar(
    "el proveedor ve, sin clave, lo que le debemos, la compra y los pagos con su comprobante",
    cuentaProv.status === 200 && textoProv.includes(PROVEEDOR_DE_PRUEBA) && textoProv.includes("20 kg de mozzarella") && textoProv.includes("Pago móvil") &&
      textoProv.includes(`/proveedor/${enlaceProv}/comprobante/${capturaProveedor.id}`) && cuentaProv.html.includes("noindex"),
    String(cuentaProv.status),
  );
  comprobar(
    "su comprobante se abre con su enlace; otro, o un enlace inventado, dan 404",
    (await pagina(`/proveedor/${enlaceProv}/comprobante/${capturaProveedor.id}`, "", true)).status === 200 &&
      (await pagina(`/proveedor/${enlaceProv}/comprobante/999999`, "")).status === 404 && (await pagina("/proveedor/abcdefghjkmnpq", "")).status === 404,
  );
  const fichaConEnlace = (await pagina(fichaRuta)).html;
  comprobar(
    "la ficha del proveedor enseña el enlace, lo manda por WhatsApp y los buscadores no entran",
    fichaConEnlace.includes(`/proveedor/${enlaceProv}`) && fichaConEnlace.includes("Mandárselo por WhatsApp") && (await (await fetch(base + "/robots.txt")).text()).includes("/proveedor"),
  );
  r = await enviar(fichaRuta, 'name="enlace_de_cuenta" value="renovar"', { id: String(id), enlace_de_cuenta: "renovar" });
  comprobar("renovar el enlace: el viejo deja de funcionar", r.destino.includes("Enlace renovado") && (await pagina(`/proveedor/${enlaceProv}`, "")).status === 404, r.destino);


  const [compra] = await consultar("select id from compras where proveedor_id = ?", [id]);
  // El último pago es el de la captura: al borrarlo, la captura se va con él.
  const [pago] = await consultar("select id from pagos_proveedores where proveedor_id = ? order by id desc limit 1", [id]);
  r = await enviar(`/admin/compras/${compra.id}/eliminar`, 'name="id"', { id: String(compra.id) });
  comprobar("borrar una compra", r.destino.includes("Compra eliminada"), r.destino);
  r = await enviar(`/admin/pagos-proveedor/${pago.id}/eliminar`, 'name="id"', { id: String(pago.id) });
  comprobar("borrar un pago al proveedor se lleva su captura", r.destino.includes("Pago eliminado") && (await consultar("select count(*) as n from adjuntos_proveedores where pago_proveedor_id = ?", [pago.id]))[0].n == 0, r.destino);

  r = await enviar(`/admin/proveedores/${id}/eliminar`, 'name="clave"', { id: String(id), clave: "no-es-la-clave" });
  comprobar("borrar un proveedor con una clave mala no borra", r.destino.includes("La clave no es correcta"), r.destino);
  r = await enviar(`/admin/proveedores/${id}/eliminar`, 'name="clave"', { id: String(id), clave: env.ADMIN_CLAVE });
  comprobar(
    "con la clave buena se borra el proveedor, con sus capturas",
    r.destino.includes("eliminado con sus compras") && (await consultar("select count(*) as n from proveedores where id = ?", [id]))[0].n == 0 &&
      (await consultar("select count(*) as n from adjuntos_proveedores where proveedor_id = ?", [id]))[0].n == 0,
    r.destino,
  );
}

/**
 * La web publicada tiene los datos de verdad del negocio, así que aquí solo
 * se mira: ninguna de estas peticiones crea, cambia ni borra nada, ni gasta
 * números de nota, ni guarda copias en la nube. Todo lo que escribe se
 * prueba en local, con una base de usar y tirar.
 */
const PROVEEDOR_DE_INVENTARIO = "Lácteos de prueba (borrar)";

/**
 * El inventario entra con las compras (sus líneas de producto) y sale con
 * cada venta; el peso por pieza se aprende de las notas; recordar una
 * deuda deja anotado el día; y los nombres nuevos: «Fecha de la nota»,
 * «Lo que te deben», «Inventario».
 */
async function probarInventario() {
  const hoyIso = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
  const hoyCorta = `${hoyIso.slice(8, 10)}/${hoyIso.slice(5, 7)}/${hoyIso.slice(0, 4)}`;
  const kg = (n) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(n);

  // Un cliente propio con tres notas de mozzarella con piezas y kilos; la primera, del 1 de septiembre, ya venció.
  let r = await enviar("/admin/clientes", 'name="cedula_rif"', { nombre: "Charcutería Inventario", telefono: "0412-0000009", direccion: "Carrera 20 con calle 30", razon_social: "" });
  const clienteId = Number(r.destino.match(/nuevo=(\d+)/)?.[1]);
  comprobar("alta del cliente del inventario", r.destino.includes("Cliente guardado") && clienteId > 0, r.destino);
  if (!clienteId) throw new Error("Sin cliente no se puede seguir");
  for (const [fecha, piezas, kilos] of [["2026-09-01", "2", "5"], [hoyIso, "2", "5.2"], [hoyIso, "4", "9.8"]]) {
    r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha, piezas_2: piezas, cantidad_2: kilos, precio_2: "7.7", entrega: "local", foto: fotoFirmada() });
    comprobar(`venta de ${piezas} piezas y ${kilos} kg de mozzarella`, r.destino.includes("Venta registrada"), r.destino);
  }
  const ventas = legible((await pagina("/admin/ventas/clasica")).html);
  comprobar(
    "la fecha se llama como en el papel, «Fecha de la nota», y el formulario ya sabe lo que pesa una pieza",
    ventas.includes("Fecha de la nota") && !ventas.includes("Fecha de despacho") && ventas.includes("Suele pesar 2,5 kg por pieza"),
  );
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: hoyIso, piezas_2: "2", cantidad_2: "8", precio_2: "7.7", entrega: "local", foto: fotoFirmada() });
  comprobar(
    "2 piezas y 8 kg no casan con 2,5 kg por pieza: avisa y pide confirmar",
    r.destino.includes("cada pieza suele pesar 2,5 kg (en tus últimas 3 notas)") && r.destino.includes("4 kg por pieza") && r.destino.includes("confirmar=1"),
    r.destino,
  );
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: hoyIso, piezas_2: "2", cantidad_2: "5.3", precio_2: "7.7" });
  comprobar("2 piezas y 5,3 kg sí casan: pasa sin aviso (y se para después, en la entrega)", r.destino.includes("Elige si ya la entregaste") && !r.destino.includes("suele pesar"), r.destino);

  // El proveedor y la compra como la nota: una fila por producto con sus kilos y su costo.
  r = await enviar("/admin/proveedores", 'name="dias_credito"', { nombre: PROVEEDOR_DE_INVENTARIO, telefono: "0414-0000002", dias_credito: "7", cedula_rif: "", direccion: "", nota: "" });
  const proveedorId = Number(r.destino.match(/\/admin\/proveedores\/(\d+)/)?.[1]);
  if (!proveedorId) throw new Error("Sin proveedor no se puede seguir");
  const fichaProveedor = (await pagina(`/admin/proveedores/${proveedorId}`)).html;
  comprobar(
    "la compra se anota como la nota: una fila por producto con piezas, kilos y costo, y «otras cosas»",
    fichaProveedor.includes('name="piezas_2"') && fichaProveedor.includes('name="cantidad_3"') && fichaProveedor.includes('name="precio_3"') && fichaProveedor.includes('name="otros_usd"'),
  );
  const compraBase = { proveedor_id: String(proveedorId), descripcion: "", nota: "", otros_usd: "" };
  r = await enviar(`/admin/proveedores/${proveedorId}`, 'name="otros_usd"', { ...compraBase, fecha: "2026-09-20" });
  comprobar("una compra sin productos ni otras cosas no se guarda", r.destino.includes("Escribe los kilos y el costo de al menos un producto"), r.destino);
  r = await enviar(`/admin/proveedores/${proveedorId}`, 'name="otros_usd"', { ...compraBase, fecha: "2026-09-20", cantidad_2: "20" });
  comprobar("kilos sin costo no se guardan, y el formulario vuelve con lo escrito", r.destino.includes("escribe el costo") && r.destino.includes("cantidad_2=20"), r.destino);
  r = await enviar(`/admin/proveedores/${proveedorId}`, 'name="otros_usd"', { ...compraBase, fecha: "2026-09-20", cantidad_2: "1", precio_2: "50" });
  comprobar("un costo por encima del precio de venta pide confirmar", r.destino.includes("lo vendes a") && r.destino.includes("confirmar=1"), r.destino);
  r = await enviar(`/admin/proveedores/${proveedorId}`, 'name="otros_usd"', { ...compraBase, fecha: "2031-01-01", cantidad_2: "1", precio_2: "5" });
  comprobar("una compra de mañana en adelante no vale", r.destino.includes("no puede ser de mañana"), r.destino);
  r = await enviar(`/admin/proveedores/${proveedorId}`, 'name="otros_usd"', { ...compraBase, fecha: "2026-09-20", piezas_2: "8", cantidad_2: "20", precio_2: "5", cantidad_3: "10", precio_3: "2", otros_usd: "4" });
  comprobar(`compra con líneas: 20 kg de mozzarella, 10 cartones de huevos y 4 dólares de flete (${r.ms} ms)`, r.destino.includes("Compra registrada") && r.destino.includes("inventario"), r.destino);
  const [compra] = await consultar("select id, total_usd, descripcion from compras where proveedor_id = ? order by id desc limit 1", [proveedorId]);
  comprobar(
    "el total sale de las líneas más lo otro, y la descripción se escribe sola",
    compra && cerca(compra.total_usd, 124) && compra.descripcion.includes("20 kg de Mozzarella") && compra.descripcion.includes("Huevos") && compra.descripcion.includes("otras cosas"),
    JSON.stringify(compra),
  );
  const lineasDeCompra = await consultar("select * from compra_lineas where compra_id = ? order by id", [compra.id]);
  comprobar(
    "las líneas quedan guardadas con sus piezas y su subtotal",
    lineasDeCompra.length === 2 && lineasDeCompra[0].piezas == 8 && cerca(lineasDeCompra[0].subtotal_usd, 100) && cerca(lineasDeCompra[1].subtotal_usd, 20),
    JSON.stringify(lineasDeCompra),
  );
  comprobar("la ficha del proveedor enseña la compra con sus productos", legible((await pagina(`/admin/proveedores/${proveedorId}`)).html).includes("20 kg de Mozzarella"));

  // El inventario: lo comprado menos todo lo vendido de mozzarella en estas pruebas.
  const [{ vendido }] = await consultar("select coalesce(sum(cantidad), 0) as vendido from venta_lineas where producto_id = 2 and variante_id is null");
  let existencia = Math.round((20 - vendido) * 1000) / 1000;
  let inventario = legible((await pagina("/admin/inventario")).html);
  comprobar(
    `inventario: hay ${kg(existencia)} kg de mozzarella (20 comprados menos ${kg(vendido)} vendidos), con su peso por pieza, y los huevos comprados`,
    inventario.includes(`${kg(existencia)} kg`) && inventario.includes("2,5 kg por pieza") && inventario.includes("Huevos") && inventario.includes("10 cart"),
  );
  r = await enviar("/admin/inventario", 'name="motivo"', { clave: "2", tipo: "recuento", cantidad: "15", motivo: "Recuento de prueba" });
  comprobar("un recuento corrige la existencia a lo contado", r.destino.includes(`pasa de ${kg(existencia)} kg a 15 kg`), r.destino);
  const [ajuste] = await consultar("select cantidad, motivo from inventario_ajustes order by id desc limit 1");
  comprobar("el ajuste guardado es lo contado menos lo que había", ajuste && cerca(ajuste.cantidad, 15 - existencia) && ajuste.motivo === "Recuento de prueba", JSON.stringify(ajuste));
  r = await enviar("/admin/inventario", 'name="motivo"', { clave: "2", tipo: "merma", cantidad: "1", motivo: "" });
  comprobar("una merma resta", r.destino.includes("quedan 14 kg"), r.destino);
  existencia = 14;
  inventario = legible((await pagina("/admin/inventario")).html);
  comprobar("la existencia y los últimos recuentos y mermas salen en Inventario", inventario.includes("14 kg") && inventario.includes("Recuento de prueba") && inventario.includes("Merma"));
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { cliente_id: String(clienteId), fecha: hoyIso, cantidad_2: "30", precio_2: "7.7", entrega: "local", foto: fotoFirmada() });
  comprobar("vender más de lo que hay en inventario avisa y pide confirmar", r.destino.includes("anotaste 30 kilos y en el inventario hay 14") && r.destino.includes("confirmar=1"), r.destino);
  comprobar("el formulario de venta dice lo que hay", legible((await pagina("/admin/ventas/clasica")).html).includes("Hay 14 kg"));

  // «Contar todo»: el recuento general de una vez (solo las casillas rellenas), y lo que ve la vendedora con su enlace.
  const contar = legible((await pagina("/admin/inventario/contar")).html);
  comprobar("«Contar todo» enseña cada artículo con lo que dice el sistema", contar.includes("Contar todo") && contar.includes("El sistema dice") && contar.includes("14 kg"));
  r = await enviar("/admin/inventario/contar", 'name="contado_2"', { contado_2: "15,5", motivo: "Recuento general de prueba" });
  comprobar("el recuento general guarda lo contado y no toca lo vacío", r.destino.includes("Recuento guardado: 1 artículo contado, 1 corregido"), r.destino);
  const [general] = await consultar("select cantidad, motivo from inventario_ajustes order by id desc limit 1");
  comprobar("su ajuste es lo contado menos lo que había", general && cerca(general.cantidad, 1.5) && general.motivo === "Recuento general de prueba", JSON.stringify(general));
  r = await enviar("/admin/inventario/contar", 'name="contado_2"', { contado_2: "doce" });
  comprobar("lo que no es un número no se guarda y se dice", r.destino.includes("No entendí lo escrito en") && r.destino.includes("doce"), r.destino);
  existencia = 15.5;
  r = await enviar("/admin/inventario", "Crea el enlace y mándaselo a la vendedora", {});
  comprobar("se crea el enlace de la vendedora", r.destino.includes("Enlace creado"), r.destino);
  const [{ valor: enlaceVendedora }] = await consultar("select valor from ajustes where clave = 'enlace_existencias'");
  const loQueHay = await pagina(`/existencias/${enlaceVendedora}`, "");
  const textoQueHay = legible(loQueHay.html);
  comprobar(
    "la vendedora ve lo que hay, sin clave y sin costos",
    loQueHay.status === 200 && textoQueHay.includes("Lo que hay") && textoQueHay.includes("15,5 kg") && !textoQueHay.includes("Costo"),
    String(loQueHay.status),
  );
  comprobar("con otro enlace no se ve nada", (await pagina("/existencias/abcdefghjkmnpq", "")).status === 404);
  const manifiestoVendedora = await pagina(`/existencias/${enlaceVendedora}/manifest.webmanifest`, "", true);
  comprobar("«Lo que hay» se pone en el teléfono como app", manifiestoVendedora.status === 200 && manifiestoVendedora.html.includes('"short_name":"Lo que hay"'));

  // Recordatorios de cobro: la nota del 1 de septiembre ya pasó su semana.
  let resumen = legible((await pagina("/admin")).html);
  comprobar(
    "el resumen pide recordar a quien pasó su plazo y aún no se le ha recordado",
    resumen.includes("Cobros para recordar") && resumen.includes(`data-recordar="${clienteId}"`) && resumen.includes(`href="/admin/recordar/${clienteId}"`),
  );
  const sinSesion = await pagina(`/admin/recordar/${clienteId}`, "");
  comprobar("recordar sin sesión no abre nada", sinSesion.status !== 200 && !sinSesion.destino.startsWith("https://wa.me/"), String(sinSesion.status));
  const recordar = await pagina(`/admin/recordar/${clienteId}`);
  comprobar(
    "recordar abre WhatsApp con la deuda y deja anotado el día",
    recordar.status === 302 && recordar.destino.includes("wa.me/584120000009") && recordar.destino.includes("Hola Charcutería Inventario"),
    recordar.destino.slice(0, 160),
  );
  const [recordado] = await consultar("select fecha, saldo_usd from recordatorios where cliente_id = ?", [clienteId]);
  comprobar("queda anotado hoy con el saldo", recordado && recordado.fecha === hoyIso && recordado.saldo_usd > 0, JSON.stringify(recordado));
  resumen = legible((await pagina("/admin")).html);
  comprobar(
    "el resumen ya no lo pide, y la ficha dice cuándo se le recordó",
    !resumen.includes(`data-recordar="${clienteId}"`) && legible((await pagina(`/admin/clientes/${clienteId}`)).html).includes(`Recordado el ${hoyCorta}`),
  );

  // El menú en grupos, en el orden del día; debajo, solo las pantallas del grupo abierto, con la abierta marcada.
  const conMenu = legible((await pagina("/admin/clientes/seguimiento")).html);
  comprobar(
    "el menú va por grupos (Inicio, Vender, Cobrar, Clientes, Mercancía, Facturas, La web) y enseña las pantallas del grupo abierto",
    ["Inicio", "Vender", "Cobrar", "Clientes", "Mercancía", "Facturas", "La web"].every((g) => conMenu.includes(`<span>${g}</span>`)) &&
      /aria-current="page"[^>]*>Por llamar</.test(conMenu) && conMenu.includes(">Cartera<") && conMenu.includes(">Reseñas<") && !conMenu.includes(">Lista del detal<"),
  );
  const facturasMenu = legible((await pagina("/admin/facturas/compras")).html);
  comprobar("en Facturas, el menú enseña sus pantallas y marca el libro de compras", /aria-current="page"[^>]*>Libro de compras</.test(facturasMenu) && facturasMenu.includes(">Números de control<"));

  // Los nombres: «Lo que te deben» en vez de «Cuentas por pagar», también en el menú y en la cartera.
  const cuentas = legible((await pagina("/admin/cuentas")).html);
  comprobar(
    "«Cuentas por pagar» ahora es «Lo que te deben», también en el menú y en la cartera",
    cuentas.includes("Lo que te deben") && cuentas.includes("Notas que te deben") && !cuentas.includes("Cuentas por pagar") && /aria-current="page"[^>]*>Lo que te deben</.test(cuentas) &&
      legible((await pagina("/admin/clientes")).html).includes("<dt>Te deben</dt>"),
  );
}

const FAMILIA_DE_PRUEBA = "Panadería de prueba";

/**
 * El catálogo por familias: las familias iniciales y los productos de antes
 * en la suya, crear una familia (también desde el formulario de producto),
 * el formulario completo con sus otras categorías, los borradores, cambiar
 * solo el precio, borrar con cuidado, preparar el catálogo inicial y las
 * ofertas.
 */
async function probarCatalogo() {
  const familias = await consultar("select id, slug, nombre from familias order by orden");
  const idDe = Object.fromEntries(familias.map((f) => [f.slug, Number(f.id)]));
  comprobar(
    "las once familias iniciales, en su orden, con Embutidos detrás de Quesos",
    familias.length >= 11 && familias[0].slug === "burger" && familias[1].slug === "pizzeria" && familias[2].slug === "quesos" && familias[3].slug === "embutidos",
    JSON.stringify(familias.map((f) => f.slug)),
  );
  const [amarillo] = await consultar("select familia_id from productos where id = 1");
  const otrasDelAmarillo = (await consultar("select familia_id from producto_categorias where producto_id = 1")).map((f) => Number(f.familia_id));
  comprobar(
    "el queso amarillo de antes quedó en Quesos y sale también en Burger",
    Number(amarillo.familia_id) === idDe.quesos && otrasDelAmarillo.includes(idDe.burger),
    JSON.stringify([amarillo, otrasDelAmarillo]),
  );
  const panelFamilias = legible((await pagina("/admin/familias")).html);
  comprobar("el panel de familias las enseña con sus productos", panelFamilias.includes("Familias y categorías") && panelFamilias.includes("Embutidos") && panelFamilias.includes("productos suyos"));
  const colecciones = (await consultar("select slug from familias where coleccion = 1 order by orden")).map((f) => f.slug);
  comprobar(
    "Burger y Pizzería son colecciones por negocio, no familias de productos, y el panel lo dice",
    colecciones.join() === "burger,pizzeria" && panelFamilias.includes("colección por negocio") && panelFamilias.includes('name="coleccion"'),
    colecciones.join(),
  );

  // Una familia nueva desde su panel.
  let r = await enviar("/admin/familias", 'id="familia-nueva-nombre"', { nombre: FAMILIA_DE_PRUEBA, descripcion: "Pan y harinas", icono: "otros", orden: "", activa: "1" });
  comprobar("crear una familia", r.destino.includes(`Familia «${FAMILIA_DE_PRUEBA}» creada`), r.destino);
  r = await enviar("/admin/familias", 'id="familia-nueva-nombre"', { nombre: "panaderia DE prueba", descripcion: "", icono: "otros", orden: "", activa: "1" });
  comprobar("otra con el mismo nombre (sin mirar tildes ni mayúsculas) no se crea", r.destino.includes("Ya hay una familia"), r.destino);
  const [panaderia] = await consultar("select id, slug, orden from familias where nombre = ?", [FAMILIA_DE_PRUEBA]);
  comprobar("la familia nueva va detrás de las otras, con su slug", panaderia && panaderia.slug === "panaderia-de-prueba" && Number(panaderia.orden) >= 12, JSON.stringify(panaderia));

  // «Agregar producto»: primero el tipo; uno nuevo, con el formulario completo, su familia y sus otras categorías.
  const paso1 = legible((await pagina("/admin/productos/nuevo")).html);
  comprobar(
    "«Agregar producto» empieza por el tipo de producto, agrupado por familias, o uno nuevo",
    paso1.includes("¿Qué vas a agregar?") && paso1.includes('<optgroup label="Quesos">') && paso1.includes(">Mozzarella</option>") && paso1.includes("＋ Un tipo nuevo"),
  );
  const formulario = legible((await pagina("/admin/productos/nuevo?tipo=nuevo")).html);
  comprobar(
    "el formulario de un tipo nuevo pregunta la familia, las otras categorías y sus secciones, y deja crear una familia",
    formulario.includes("¿A qué familia pertenece este producto?") && formulario.includes("¿En qué otras categorías quieres mostrarlo?") &&
      formulario.includes("Secciones dentro de cada categoría") && formulario.includes("＋ Crear nueva familia") && formulario.includes(FAMILIA_DE_PRUEBA),
  );
  const nuevo = {
    formulario: "completo", nombre: "Tocineta ahumada (prueba)", descripcion: "Ahumada\nEn lonjas", familia_id: String(idDe.embutidos), unidad: "kg", marca: "",
    presentacion: "Paquete", contenido: "1 kg", costo_usd: "", margen_pct: "", precio_usd: "12", precio_detal_usd: "", estado: "activo", destacado: "1", existencia: "",
  };
  r = await enviar("/admin/productos/nuevo?tipo=nuevo", 'name="formulario"', { ...nuevo, categoria: [String(idDe.burger), String(idDe.pizzeria), String(idDe.embutidos)] });
  const idTocineta = Number(r.destino.match(/\/admin\/productos\/(\d+)/)?.[1]);
  comprobar("crear un producto con su familia, otras categorías y destacado", r.destino.includes("creado y publicado") && idTocineta > 0, r.destino);
  const [tocineta] = await consultar("select familia_id, activo, borrador, destacado, presentacion, precio_usd from productos where id = ?", [idTocineta]);
  const susOtras = (await consultar("select familia_id from producto_categorias where producto_id = ?", [idTocineta])).map((f) => Number(f.familia_id));
  comprobar(
    "queda en Embutidos y sale en Burger y en Pizzería, sin repetir la suya, en la web y destacado",
    Number(tocineta.familia_id) === idDe.embutidos && susOtras.length === 2 && susOtras.includes(idDe.burger) && susOtras.includes(idDe.pizzeria) &&
      Number(tocineta.activo) === 1 && Number(tocineta.borrador) === 0 && Number(tocineta.destacado) === 1 && tocineta.presentacion === "Paquete" && cerca(Number(tocineta.precio_usd), 12),
    JSON.stringify([tocineta, susOtras]),
  );
  r = await enviar("/admin/productos/nuevo?tipo=nuevo", 'name="formulario"', { ...nuevo, nombre: "Sin familia", familia_id: "" });
  comprobar("sin familia no se guarda, y el formulario vuelve con lo escrito", r.destino.includes("Elige a qué familia pertenece") && r.destino.includes("nombre=Sin+familia") && r.destino.includes("relleno=1"), r.destino);

  // «Crear la familia y elegirla» sin salir del formulario: vuelve con lo escrito y la familia nueva elegida.
  r = await enviar("/admin/productos/nuevo?tipo=nuevo", 'name="formulario"', {
    ...nuevo, nombre: "Pan de prueba", familia_id: "", crear_familia: "1", nueva_familia_nombre: "Congelados de prueba", nueva_familia_icono: "papas", nueva_familia_orden: "", nueva_familia_activa: "1",
  });
  const [congelados] = await consultar("select id, icono from familias where nombre = ?", ["Congelados de prueba"]);
  comprobar(
    "crear una familia desde el formulario de producto la deja elegida, con lo escrito",
    Boolean(congelados) && congelados.icono === "papas" && r.destino.includes(`familia_id=${congelados?.id}`) && r.destino.includes("nombre=Pan+de+prueba") && r.destino.includes("creada y elegida"),
    r.destino,
  );
  const vuelta = (await pagina(r.destino)).html;
  comprobar(
    "el formulario vuelve relleno y con la familia nueva elegida",
    vuelta.includes('value="Pan de prueba"') && new RegExp(`<option value="${congelados?.id}" selected=""`).test(vuelta),
  );

  // Un borrador no sale en la web ni en las ventas.
  r = await enviar("/admin/productos/nuevo?tipo=nuevo", 'name="formulario"', {
    ...nuevo, nombre: "Salsa secreta (prueba)", familia_id: String(idDe["salsas-y-aderezos"]), unidad: "unidad", precio_usd: "", estado: "borrador", destacado: "",
  });
  const idBorrador = Number(r.destino.match(/\/admin\/productos\/(\d+)/)?.[1]);
  comprobar(
    "un borrador se guarda sin precio y no sale en la web ni en las ventas",
    r.destino.includes("en borrador") && (await pagina(`/producto/${idBorrador}`, "")).status === 404 && !(await pagina("/admin/ventas")).html.includes(`cantidad_${idBorrador}"`),
    r.destino,
  );

  // Un tipo que se vendía de una sola marca: al añadirle otra desde «Agregar producto», lo que ya vendía pasa a la lista
  // como un artículo más, con su precio y lo que había en inventario, y el tipo se queda sin precio propio.
  r = await enviar("/admin/productos/nuevo?tipo=nuevo", 'name="formulario"', {
    ...nuevo, nombre: "Queso de prueba (marcas)", descripcion: "", familia_id: String(idDe.quesos), marca: "Marca Uno (prueba)", presentacion: "Bloque", contenido: "2,5 kg",
    precio_usd: "9", destacado: "", existencia: "5",
  });
  const idQueso = Number(r.destino.match(/\/admin\/productos\/(\d+)/)?.[1]);
  comprobar("un tipo de una sola marca: la marca nueva se crea al guardarlo", r.destino.includes("creado y publicado") && r.destino.includes("Marca «Marca Uno (prueba)» creada") && idQueso > 0, r.destino);
  const paso2 = legible((await pagina(`/admin/productos/nuevo?tipo=${idQueso}`)).html);
  comprobar("elegido el tipo, se le añade la marca, y avisa de que lo de antes pasa a la lista", paso2.includes("Agregar a Queso de prueba (marcas)") && paso2.includes("se vende sin separar marcas"));
  r = await enviar(`/admin/productos/nuevo?tipo=${idQueso}`, `id="articulo-${idQueso}-marca"`, {
    producto_id: String(idQueso), volver_a: `/admin/productos/nuevo?tipo=${idQueso}`, categorias_del_tipo: "1", marca: "Marca Dos (prueba)", presentacion: "Bloque", contenido: "1 kg",
    descripcion: "", costo_usd: "", precio_usd: "4", categoria: [String(idDe.burger)],
  });
  const articulos = await consultar("select id, nombre, precio_usd from variantes where producto_id = ? order by id", [idQueso]);
  const [tipoSinPrecio] = await consultar("select precio_usd, marca_id, presentacion from productos where id = ?", [idQueso]);
  const existencias = await consultar("select variante_id, sum(cantidad) as n from inventario_ajustes where producto_id = ? group by variante_id order by variante_id", [idQueso]);
  const otrasDelQueso = (await consultar("select familia_id from producto_categorias where producto_id = ?", [idQueso])).map((f) => Number(f.familia_id));
  comprobar(
    "al añadir la segunda marca, la primera pasa a la lista con su precio y su existencia; las categorías son del tipo",
    r.destino.includes("pasó a la lista como un artículo más") && r.destino.includes("Marca «Marca Dos (prueba)» creada") && articulos.length === 2 &&
      articulos[0].nombre === "Marca Uno (prueba) bloque de 2,5 kg" && cerca(Number(articulos[0].precio_usd), 9) &&
      articulos[1].nombre === "Marca Dos (prueba) bloque de 1 kg" && cerca(Number(articulos[1].precio_usd), 4) &&
      tipoSinPrecio.precio_usd === null && tipoSinPrecio.marca_id === null && tipoSinPrecio.presentacion === "" &&
      existencias.some((e) => e.variante_id === null && cerca(Number(e.n), 0)) && existencias.some((e) => Number(e.variante_id) === Number(articulos[0].id) && cerca(Number(e.n), 5)) &&
      otrasDelQueso.join() === String(idDe.burger),
    JSON.stringify([r.destino, articulos, tipoSinPrecio, existencias, otrasDelQueso]),
  );

  // Cambiar solo el precio deja lo demás como estaba; con el formulario entero, una casilla sin marcar es un «no».
  r = await enviar(`/admin/productos/${idTocineta}`, `id="precio-${idTocineta}"`, { id: String(idTocineta), precio_usd: "13" });
  const [tras] = await consultar("select precio_usd, destacado from productos where id = ?", [idTocineta]);
  const [{ n: otrasTras }] = await consultar("select count(*) as n from producto_categorias where producto_id = ?", [idTocineta]);
  comprobar("cambiar solo el precio deja las categorías y el destacado", cerca(Number(tras.precio_usd), 13) && Number(tras.destacado) === 1 && Number(otrasTras) === 2, JSON.stringify([tras, otrasTras]));
  r = await enviar(`/admin/productos/${idTocineta}`, `id="precio-${idTocineta}"`, {
    ...nuevo, id: String(idTocineta), precio_usd: "13", destacado: "", categoria: [String(idDe.burger)], [`seccion_${idDe.burger}`]: "Proteínas", existencia: "8",
  });
  const [despues] = await consultar("select destacado from productos where id = ?", [idTocineta]);
  const otrasDespues = await consultar("select familia_id, seccion from producto_categorias where producto_id = ?", [idTocineta]);
  const [recuento] = await consultar("select cantidad from inventario_ajustes where producto_id = ? order by id desc limit 1", [idTocineta]);
  comprobar(
    "con el formulario entero, desmarcar es quitar, y la sección de cada categoría se guarda; la existencia escrita queda como recuento",
    r.destino.includes("guardado") && Number(despues.destacado) === 0 && otrasDespues.length === 1 && Number(otrasDespues[0].familia_id) === idDe.burger &&
      otrasDespues[0].seccion === "Proteínas" && Boolean(recuento) && cerca(Number(recuento.cantidad), 8),
    JSON.stringify([r.destino, despues, otrasDespues, recuento]),
  );
  r = await enviar(`/admin/productos/${idTocineta}`, `id="precio-${idTocineta}"`, { id: String(idTocineta), foto: await fotoDeProducto() });
  const fotoTocineta = await fetch(base + `/foto-producto/${idTocineta}`);
  comprobar("la foto del producto se guarda y se sirve", r.destino.includes("Con su foto") && fotoTocineta.status === 200 && fotoTocineta.headers.get("content-type") === "image/jpeg", r.destino);
  const fichaTocineta = (await pagina(`/producto/${idTocineta}`, "")).html;
  comprobar(
    "la foto subida sustituye a la de referencia: la página enseña la suya y ya no dice «Foto referencial»",
    fichaTocineta.includes(`/foto-producto/${idTocineta}?v=`) && !fichaTocineta.includes("/productos/tocineta.webp") && !legible(fichaTocineta).includes("Foto referencial"),
  );

  // La galería de Fotos: todas las fotos de la web, para cambiar las que no gusten. Una sin fondo (PNG transparente) queda sobre blanco.
  const galeria = legible((await pagina("/admin/fotos")).html);
  comprobar(
    "la galería de fotos enseña cada tipo con de dónde sale su foto, sus marcas y las portadas",
    galeria.includes("Tipos de producto y sus marcas") && galeria.includes("Foto de referencia: no es tu mercancía") && galeria.includes("Tu foto") &&
      galeria.includes("Sortilegio 500 g") && galeria.includes("Portadas de las familias") && galeria.includes('id="producto-3"'),
  );
  const cuadradoRojo = await sharp({ create: { width: 150, height: 150, channels: 4, background: { r: 220, g: 30, b: 30, alpha: 1 } } }).png().toBuffer();
  const sinFondo = await sharp({ create: { width: 300, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: cuadradoRojo, left: 75, top: 75 }])
    .png()
    .toBuffer();
  r = await enviar("/admin/fotos", 'name="id" value="3"', { id: "3", volver_a: "/admin/fotos#producto-3", foto: new File([sinFondo], "huevos.png", { type: "image/png" }) }, cookie, {}, 'name="foto"');
  const fotoHuevos = await fetch(base + "/foto-producto/3");
  const bufferHuevos = Buffer.from(await fotoHuevos.arrayBuffer());
  const metaHuevos = await sharp(bufferHuevos).metadata();
  const pixelesHuevos = await sharp(bufferHuevos).raw().toBuffer();
  const pixelHuevos = (x, y) => [pixelesHuevos[(y * 800 + x) * 3], pixelesHuevos[(y * 800 + x) * 3 + 1], pixelesHuevos[(y * 800 + x) * 3 + 2]];
  comprobar(
    "desde la galería se cambia la foto de un producto; una sin fondo queda sobre blanco, centrada y de 800 × 800",
    r.destino.includes("ok=Foto de «Huevos» cambiada") && r.destino.endsWith("#producto-3") && metaHuevos.width === 800 && metaHuevos.height === 800 &&
      pixelHuevos(12, 12).every((c) => c > 240) && pixelHuevos(400, 400)[0] > 180 && pixelHuevos(400, 400)[1] < 80,
    `${r.destino} ${metaHuevos.width}x${metaHuevos.height} esquina=${pixelHuevos(12, 12)} centro=${pixelHuevos(400, 400)}`,
  );
  r = await enviar("/admin/fotos", 'name="id" value="3"', { id: "3", volver_a: "/admin/fotos#producto-3" }, cookie, {}, "Quitar la foto");
  comprobar("y se quita, para volver a la de referencia", r.destino.includes("Foto quitada de «Huevos»") && (await pagina("/producto/3", "")).html.includes("/productos/huevos.webp"), r.destino);

  // Borrar: uno sin ventas se borra con lo suyo; uno vendido, no.
  const confirmar = legible((await pagina(`/admin/productos/${idBorrador}/eliminar`)).html);
  comprobar("antes de borrar un producto, se confirma", confirmar.includes("No tiene vuelta atrás") && confirmar.includes("Sí, eliminar"));
  r = await enviar(`/admin/productos/${idBorrador}/eliminar`, 'name="id"', { id: "1" }, cookie, {}, "Sí, eliminar");
  comprobar("uno ya vendido no se borra ni a la fuerza", r.destino.includes("no se puede borrar") && (await consultar("select count(*) as n from productos where id = 1"))[0].n == 1, r.destino);
  const vendido = legible((await pagina("/admin/productos/1/eliminar")).html);
  comprobar("su pantalla de borrar lo explica y ofrece esconderlo", vendido.includes("No se puede borrar") && vendido.includes("Ocultarlo de la web"));
  comprobar("uno con un recuento de inventario tampoco se borra", legible((await pagina(`/admin/productos/${idTocineta}/eliminar`)).html).includes("1 recuento de inventario"));
  r = await enviar(`/admin/productos/${idBorrador}/eliminar`, 'name="id"', { id: String(idBorrador) }, cookie, {}, "Sí, eliminar");
  comprobar("un producto sin ventas se borra", r.destino.includes("borrado") && (await consultar("select count(*) as n from productos where id = ?", [idBorrador]))[0].n == 0, r.destino);

  // Borrar una familia con productos pide antes a cuál pasan.
  await enviar(`/admin/productos/${idTocineta}`, `id="precio-${idTocineta}"`, { id: String(idTocineta), familia_id: String(panaderia.id) });
  r = await enviar(`/admin/familias/${panaderia.id}/eliminar`, 'name="pasar_a"', { id: String(panaderia.id), pasar_a: "" });
  comprobar("una familia con productos no se borra sin decir a cuál pasan", r.destino.includes("Elige a qué familia pasan"), r.destino);
  r = await enviar(`/admin/familias/${panaderia.id}/eliminar`, 'name="pasar_a"', { id: String(panaderia.id), pasar_a: String(idDe.embutidos) });
  const [movida] = await consultar("select familia_id from productos where id = ?", [idTocineta]);
  comprobar(
    "con la familia elegida, sus productos pasan a ella y la familia se borra",
    r.destino.includes("borrada") && r.destino.includes("pasaron a «Embutidos»") && Number(movida.familia_id) === idDe.embutidos &&
      (await consultar("select count(*) as n from familias where id = ?", [panaderia.id]))[0].n == 0,
    r.destino,
  );

  // El catálogo inicial: en borrador, sin precio y sin publicar; los combos también.
  r = await enviar("/admin/productos", "Preparar el catálogo inicial", {});
  const borradores = await consultar("select nombre, activo, precio_usd from productos where borrador = 1");
  comprobar(
    "preparar el catálogo crea los productos en borrador, sin precio y sin publicar, y los combos",
    r.destino.includes("Preparados") && r.destino.includes("3 combos") && borradores.length >= 36 && borradores.every((b) => Number(b.activo) === 0 && b.precio_usd === null),
    `${r.destino} ${borradores.length}`,
  );
  const [crema] = await consultar("select f.slug from productos p join familias f on f.id = p.familia_id where p.nombre = 'Crema de leche'");
  const [{ n: repetidos }] = await consultar("select count(*) as n from productos where nombre in ('Queso cheddar', 'Mozzarella rallada', 'Huevos por caja', 'Papas ralladas', 'Refrescos familiares')");
  comprobar(
    "la crema de leche, en Lácteos; lo que es otra presentación de un tipo (la mozzarella rallada, el cheddar) no se crea aparte",
    crema?.slug === "lacteos" && Number(repetidos) === 0,
    JSON.stringify([crema, repetidos]),
  );
  const [{ n: noDuplica }] = await consultar("select count(*) as n from productos where nombre in ('Tocineta', 'Queso amarillo', 'Huevos', 'Mozzarella')");
  comprobar("no duplica lo que ya había, y el botón ya no sale", Number(noDuplica) === 4 && !(await pagina("/admin/productos")).html.includes("Preparar el catálogo inicial"), String(noDuplica));
  comprobar("los borradores no salen en la portada ni en las ventas", !(await pagina("/", "")).html.includes("Ketchup") && !(await pagina("/admin/ventas")).html.includes("Ketchup"));
  const [tocinetaDelCatalogo] = await consultar("select p.id, f.slug from productos p join familias f on f.id = p.familia_id where p.nombre = 'Tocineta'");
  const susCategorias = (await consultar("select f.slug, c.seccion from producto_categorias c join familias f on f.id = c.familia_id where c.producto_id = ? order by f.slug", [tocinetaDelCatalogo.id])).map(
    (f) => `${f.slug}:${f.seccion}`,
  );
  comprobar(
    "la tocineta del catálogo: en Embutidos y también en Burger (en «Proteínas») y en Pizzería",
    tocinetaDelCatalogo.slug === "embutidos" && susCategorias.join() === "burger:Embutidos / Proteínas,pizzeria:",
    JSON.stringify([tocinetaDelCatalogo, susCategorias]),
  );
  comprobar("la lista de productos filtra los borradores", legible((await pagina("/admin/productos?estado=borrador")).html).includes("Ketchup"));

  // Las ofertas: nacen en borrador, se les pone precio, fechas y lo que llevan.
  const ofertas = await consultar("select id, nombre, estado, precio_usd from ofertas order by orden");
  const packBurger = ofertas.find((o) => o.nombre === "Pack Burger");
  const lleva = (await consultar("select p.id, p.nombre from oferta_productos op join productos p on p.id = op.producto_id where op.oferta_id = ?", [packBurger?.id]));
  comprobar(
    "los tres combos en borrador y sin precio, con lo que llevan",
    ofertas.length === 3 && ofertas.every((o) => o.estado === "borrador" && o.precio_usd === null) && lleva.some((p) => p.nombre === "Tocineta") && lleva.some((p) => p.nombre === "Ketchup"),
    JSON.stringify([ofertas, lleva]),
  );
  r = await enviar(`/admin/ofertas/${packBurger.id}`, 'name="precio_usd"', {
    id: String(packBurger.id), nombre: "Pack Burger", descripcion: "Queso, tocineta, papas y salsas", precio_usd: "45", desde: "2026-01-01", hasta: "2030-12-31",
    estado: "activa", orden: "1", producto: lleva.map((p) => String(p.id)), [`cantidad_${tocinetaDelCatalogo.id}`]: "2 kg",
  });
  const [guardada] = await consultar("select estado, precio_usd, hasta from ofertas where id = ?", [packBurger.id]);
  const [cuantoTocineta] = await consultar("select cantidad from oferta_productos where oferta_id = ? and producto_id = ?", [packBurger.id, tocinetaDelCatalogo.id]);
  comprobar(
    "editar una oferta: precio, fechas, estado y cuánto lleva de cada uno",
    r.destino.includes("guardada") && guardada.estado === "activa" && cerca(Number(guardada.precio_usd), 45) && guardada.hasta === "2030-12-31" && cuantoTocineta?.cantidad === "2 kg",
    JSON.stringify([r.destino, guardada, cuantoTocineta]),
  );
  r = await enviar(`/admin/ofertas/${packBurger.id}`, 'name="precio_usd"', { id: String(packBurger.id), nombre: "Pack Burger", descripcion: "", precio_usd: "", desde: "2026-02-01", hasta: "2026-01-01", estado: "activa", orden: "1" });
  comprobar("una oferta que acaba antes de empezar no se guarda", r.destino.includes("no puede acabar antes de empezar"), r.destino);
  comprobar("el panel de ofertas la enseña en la web, con su precio", legible((await pagina("/admin/ofertas")).html).includes("Pack Burger") && legible((await pagina("/admin/ofertas")).html).includes(usd("45,00")));
}

/**
 * La vitrina con el catálogo ya preparado: buscar, cada familia (también
 * una vacía y una escondida), la oferta activa, y el carrito con un
 * producto, una marca y un combo, sin lo que no se puede pedir.
 */
async function probarVitrina() {
  const [tocineta] = await consultar("select id from productos where nombre = 'Tocineta ahumada (prueba)'");
  const [ketchup] = await consultar("select id from productos where nombre = 'Ketchup'");
  const [sortilegio] = await consultar("select id from variantes where nombre = 'Sortilegio 500 g'");
  const [packBurger] = await consultar("select id from ofertas where nombre = 'Pack Burger'");
  const [packPizzeria] = await consultar("select id from ofertas where nombre = 'Pack Pizzería'");

  const todos = legible((await pagina("/productos", "")).html);
  comprobar("todos los productos: los publicados sí, los borradores no", todos.includes("Tocineta ahumada (prueba)") && todos.includes("Mozzarella") && !todos.includes("Ketchup"));
  const fichaHuevos = legible((await pagina("/producto/3", "")).html);
  comprobar(
    "un producto sin foto propia enseña la de referencia y lo dice; su vista previa sale con foto",
    fichaHuevos.includes("/productos/huevos.webp") && fichaHuevos.includes("Foto referencial") && (await fetch(base + "/productos/huevos.webp")).status === 200 &&
      (await fetch(base + "/producto/3/opengraph-image")).status === 200,
  );
  const carritoFotos = await (await fetch(base + `/api/carrito?claves=3,o${packBurger.id}`)).json();
  comprobar(
    "el carrito enseña fotos, no dibujos: la de referencia del producto y la del combo",
    carritoFotos.productos.find((p) => p.clave === "3")?.foto === "/productos/huevos.webp" && carritoFotos.productos.find((p) => p.clave === `o${packBurger.id}`)?.foto === "/familias/burger.webp",
    JSON.stringify(carritoFotos).slice(0, 300),
  );
  const buscada = legible((await pagina("/productos?q=TOCINETA", "")).html);
  comprobar(
    "buscar sin mirar mayúsculas encuentra la tocineta, y solo lo que coincide",
    buscada.includes("Tocineta ahumada (prueba)") && !buscada.includes("Mozzarella") && buscada.includes("1 producto encontrado"),
  );
  comprobar("buscar por una familia encuentra lo que sale en ella", legible((await pagina("/productos?q=pizzeria", "")).html).includes("Mozzarella"));
  const nada = legible((await pagina("/productos?q=ketchup", "")).html);
  comprobar(
    "un borrador no se encuentra, y se ofrece preguntarlo por WhatsApp",
    nada.includes("Ningún producto encontrado") && nada.includes("No encontramos «ketchup»") && nada.includes("wa.me/584246343236?text=Hola%2C%20%C2%BFtienen%20ketchup%3F"),
  );

  const embutidos = await pagina("/categoria/embutidos", "");
  comprobar(
    "la categoría Embutidos enseña la tocineta, con su foto y su «Agregar»",
    embutidos.status === 200 && legible(embutidos.html).includes("Tocineta ahumada (prueba)") && embutidos.html.includes(`/foto-producto/${tocineta.id}?v=`) && embutidos.html.includes(">Agregar<"),
  );
  const burger = legible((await pagina("/categoria/burger", "")).html);
  comprobar(
    "Burger enseña lo suyo y lo que también sale en ella, sin repetir",
    burger.includes("Queso amarillo") && (burger.match(/>Tocineta ahumada \(prueba\)</g) ?? []).length === 1 && burger.includes('aria-current="page"'),
  );
  // Por secciones: cada tipo en la de su familia («Quesos») o en la que se le puso para Burger (la tocineta, en «Proteínas»).
  const enQuesos = burger.search(/>Quesos<span>\d+ productos?<\/span><\/h2>/);
  const enProteinas = burger.search(/>Proteínas<span>1 producto<\/span><\/h2>/);
  comprobar(
    "Burger va por secciones: los quesos en «Quesos» y la tocineta en «Proteínas», en el orden de las familias",
    enQuesos > 0 && enProteinas > enQuesos && burger.indexOf(">Queso amarillo<") > enQuesos && burger.indexOf(">Queso amarillo<") < enProteinas &&
      burger.indexOf(">Tocineta ahumada (prueba)<") > enProteinas,
    `${enQuesos} ${enProteinas}`,
  );
  // Filtrar por marca: primero el tipo, después la marca.
  const quesos = legible((await pagina("/categoria/quesos", "")).html);
  comprobar(
    "en Quesos se filtra por las marcas de sus tipos",
    quesos.includes("Filtrar por marca") && ["guaralac", "sortilegio", "marca-uno-prueba", "marca-dos-prueba"].every((m) => quesos.includes(`name="marca" value="${m}"`)),
  );
  const conGuaralac = legible((await pagina("/categoria/quesos?marca=guaralac", "")).html);
  comprobar(
    "con una marca elegida, solo los tipos que se venden de ella, y cada uno solo con esa marca",
    conGuaralac.includes(">Pecorino<") && conGuaralac.includes("Marca Guaralac · 500 g") && !conGuaralac.includes(">Mozzarella<") &&
      !conGuaralac.includes(">Queso de prueba (marcas)<") && conGuaralac.includes(usd("3,50")) && conGuaralac.includes("Ver todas las marcas"),
  );
  const sinNada = legible((await pagina("/categoria/quesos?marca=no-existe", "")).html);
  comprobar("una marca que no tiene nada lo dice", sinNada.includes("Ninguno de estos productos se vende de esas marcas"));
  // Los filtros de Productos: por familia y por negocio, además de la búsqueda y la marca.
  const porFamilia = legible((await pagina("/productos?familia=quesos", "")).html);
  comprobar(
    "Productos se filtra por familia: Quesos trae la mozzarella y no la tocineta",
    porFamilia.includes(">Mozzarella<") && !porFamilia.includes(">Tocineta ahumada (prueba)<") && porFamilia.includes("en Quesos") && porFamilia.includes('<option value="quesos" selected=""'),
  );
  const porNegocio = legible((await pagina("/productos?negocio=burger", "")).html);
  comprobar(
    "y por negocio: Burger trae lo que sale en Burger, de cualquier familia",
    porNegocio.includes(">Tocineta ahumada (prueba)<") && porNegocio.includes(">Queso amarillo<") && !porNegocio.includes(">Huevos</a>") && porNegocio.includes("en Burger"),
  );
  const portadaOrdenada = legible((await portadaCon("Comprar por categoría")).html);
  comprobar(
    "la portada vende la idea: primero los negocios (Burger, Pizzería), después las familias, y como mucho cuatro destacados",
    portadaOrdenada.indexOf("¿Qué necesitas para tu negocio?") < portadaOrdenada.indexOf("Comprar por categoría") &&
      portadaOrdenada.indexOf("Comprar por categoría") < portadaOrdenada.indexOf("Productos destacados") &&
      portadaOrdenada.includes('href="/categoria/burger"') && portadaOrdenada.includes('href="/categoria/quesos"') &&
      (portadaOrdenada.slice(portadaOrdenada.indexOf("Productos destacados")).match(/>Ver detalles</g) ?? []).length <= 4,
  );
  const buscadaConMarca = legible((await pagina("/productos?q=queso&marca=marca-dos-prueba", "")).html);
  comprobar(
    "en Productos, la búsqueda y el filtro de marca van juntos",
    buscadaConMarca.includes(">Queso de prueba (marcas)<") && !buscadaConMarca.includes(">Pecorino<") && buscadaConMarca.includes('<input type="hidden" name="q" value="queso"/>'),
  );
  const vacia = await pagina("/categoria/congelados-de-prueba", "");
  comprobar("una familia sin nada publicado lo dice y ofrece preguntar", vacia.status === 200 && legible(vacia.html).includes("Todavía no hay productos de congelados de prueba publicados"));
  const [congelados] = await consultar("select id from familias where slug = 'congelados-de-prueba'");
  let r = await enviar("/admin/familias", `name="id" value="${congelados.id}"`, { id: String(congelados.id), activa: "0" }, cookie, {}, 'name="activa"');
  comprobar("una familia escondida no tiene página", r.destino.includes("escondida") && (await pagina("/categoria/congelados-de-prueba", "")).status === 404, r.destino);
  await enviar("/admin/familias", `name="id" value="${congelados.id}"`, { id: String(congelados.id), activa: "1" }, cookie, {}, 'name="activa"');
  comprobar("el panel enlaza la página de cada familia en la web", (await pagina("/admin/familias")).html.includes('href="/categoria/burger"'));

  const ofertas = await paginaCon("/ofertas", "Pack Burger");
  const textoOfertas = legible(ofertas.html);
  comprobar(
    "la oferta activa sale en Ofertas con su precio, lo que lleva, su «Agregar» y su pedido por WhatsApp; la de borrador, no",
    ofertas.status === 200 && textoOfertas.includes(usd("45,00")) && textoOfertas.includes("Ketchup") && ofertas.html.includes(`id="oferta-${packBurger.id}"`) &&
      ofertas.html.includes(">Agregar<") && ofertas.html.includes("quiero%20el%20combo%20Pack%20Burger") && !textoOfertas.includes("Pack Pizzería"),
  );
  comprobar("la portada enseña la oferta activa", legible((await portadaCon("Pack Burger")).html).includes("Ofertas y combos"));

  const claves = [String(tocineta.id), `4-${sortilegio.id}`, "4", String(ketchup.id), `o${packBurger.id}`, `o${packPizzeria.id}`];
  const api = await (await fetch(base + `/api/carrito?claves=${encodeURIComponent(claves.join(","))}`)).json();
  const de = Object.fromEntries(api.productos.map((p) => [p.clave, p]));
  comprobar(
    "el carrito: el producto y la marca con su precio de hoy, el combo activo como combo; lo que tiene marcas suelto, un borrador y un combo sin publicar, no",
    cerca(de[String(tocineta.id)]?.precio_usd, 13) && de[String(tocineta.id)]?.porQue === "kilo" && de[`4-${sortilegio.id}`]?.nombre === "Pecorino Sortilegio 500 g" &&
      cerca(de[`4-${sortilegio.id}`]?.precio_usd, 4.2) && de[`o${packBurger.id}`]?.porQue === "combo" && cerca(de[`o${packBurger.id}`]?.precio_usd, 45) &&
      !de["4"] && !de[String(ketchup.id)] && !de[`o${packPizzeria.id}`] && api.productos.length === 3,
    JSON.stringify(api).slice(0, 700),
  );
}

/**
 * El delivery de la web: el carrito pregunta a /api/delivery por el GPS o por la dirección, y el panel pone las tarifas.
 * Una dirección por calle y carrera se sitúa en el plano sin preguntar al mapa (en local el mapa está apagado).
 */
/** Los pedidos del carrito: una copia queda en «Pedidos de la web» del panel, sin repetirse, y se marcan atendidos. */
async function probarPedidosWeb() {
  const pedido = {
    lineas: [{ clave: "2", cantidad: 5 }, { clave: "no-vale", cantidad: 1 }],
    nombre: "Luis",
    negocio: "Pizzería de prueba",
    nota: "Para el viernes",
    mensaje: "Hola Villa Real, quiero hacer este pedido:\n- Mozzarella: 5 kg\nA nombre de Luis (Pizzería de prueba).",
    total_usd: 41.8,
  };
  const mandar = (cuerpo) => fetch(base + "/api/pedido", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });
  let r = await mandar(pedido);
  comprobar("pedido de la web: la copia del carrito se guarda", r.status === 200 && (await r.json()).ok === true);
  r = await mandar(pedido);
  const guardados = await consultar("select * from pedidos_web where negocio = 'Pizzería de prueba'");
  comprobar("pedido de la web: el mismo pedido dos veces es uno, y solo con lo que se puede pedir", (await r.json()).repetido === true && guardados.length === 1 && guardados[0].productos === 1, JSON.stringify(guardados));
  comprobar("pedido de la web: sin productos no se guarda", (await mandar({ ...pedido, lineas: [] })).status === 400);
  comprobar("pedido de la web: lo que no es un pedido no se guarda", (await fetch(base + "/api/pedido", { method: "POST", body: "hola" })).status === 400);
  const pantalla = legible((await pagina("/admin/pedidos")).html);
  comprobar("pedido de la web: sale en el panel, con lo que pidió", pantalla.includes("Luis · Pizzería de prueba") && pantalla.includes("Mozzarella: 5 kg") && pantalla.includes("Nuevos (1)"));
  comprobar("pedido de la web: el Resumen lo avisa", legible((await pagina("/admin")).html).includes("1 pedido nuevo desde la web"));
  comprobar("pedido de la web: la pantalla no se ve sin sesión", (await pagina("/admin/pedidos", "")).status !== 200);
  r = await enviar("/admin/pedidos", 'name="estado" value="atendido"', { id: String(guardados[0].id), estado: "atendido" });
  comprobar("pedido de la web: «Atendido» lo saca de los nuevos", r.destino.includes("atendido") && (await consultar("select estado from pedidos_web where id = ?", [guardados[0].id]))[0].estado === "atendido", r.destino);

  // «Pasar a la caja»: la caja se abre con el pedido, y al guardar la venta el pedido queda atendido y unido a ella.
  r = await mandar({ ...pedido, lineas: [{ clave: "2", cantidad: 3 }, { clave: "o1", cantidad: 1 }], mensaje: "Pedido-de-prueba-2: Mozzarella 3 kg y un combo", negocio: "Pizzería de prueba 2" });
  const [segundo] = await consultar("select id from pedidos_web where negocio = 'Pizzería de prueba 2'");
  comprobar("pedido de la web: la lista lleva «Pasar a la caja»", Boolean(segundo) && (await pagina("/admin/pedidos")).html.includes(`/admin/ventas?pedido=${segundo?.id}`));
  const caja = await pagina(`/admin/ventas?pedido=${segundo?.id}`);
  comprobar("pedido de la web: la caja se abre con él (lo que lleva y lo que no está en la caja)", caja.status === 200 && caja.html.includes("Pedido-de-prueba-2") && caja.html.includes("noEstan"), String(caja.status));
  const [cliente] = await consultar("select id from clientes where telefono <> '' order by id limit 1");
  const hoyVet = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
  const venta = {
    clave_pos: `pedido-web-${Date.now()}`,
    cliente_id: cliente.id,
    fecha: hoyVet,
    cajero: "",
    descuento_usd: 0,
    nota: `Pedido de la web N.º ${segundo?.id}`,
    modo: "credito",
    entrega: "despacho",
    entrega_prevista: hoyVet,
    dias_credito: null,
    confirmar: true,
    confirmar_nota: false,
    facturar: false,
    local: false,
    pedido_web: segundo?.id,
    lineas: [{ clave: "2", producto_id: 2, variante_id: null, nombre: "Mozzarella", unidad: "kg", cantidad: 3, precio_usd: 7.7, piezas: null }],
    pagos: [],
  };
  r = await enviar("/admin/ventas", 'name="venta"', { venta: JSON.stringify(venta) });
  const ventaDelPedido = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  const [atendido] = await consultar("select estado, venta_id from pedidos_web where id = ?", [segundo?.id]);
  comprobar(
    "pedido de la web: al guardar la venta queda atendido y unido a ella",
    Boolean(ventaDelPedido) && r.destino.includes("El pedido de la web queda atendido") && atendido?.estado === "atendido" && Number(atendido?.venta_id) === ventaDelPedido,
    `${r.destino} ${JSON.stringify(atendido)}`,
  );
  comprobar("pedido de la web: la lista enlaza su venta", legible((await pagina("/admin/pedidos")).html).includes(`Su venta: nota ${String(ventaDelPedido).padStart(6, "0")}`));
  comprobar("pedido de la web: abrirlo otra vez en la caja dice que ya se anotó", legible((await pagina(`/admin/ventas?pedido=${segundo?.id}`)).html).includes("ya se anotó"));
  if (ventaDelPedido) await enviar(`/admin/ventas/${ventaDelPedido}/eliminar`, 'name="id"', { id: String(ventaDelPedido) });
  comprobar("pedido de la web: borrar la venta suelta el pedido", (await consultar("select venta_id from pedidos_web where id = ?", [segundo?.id]))[0]?.venta_id === null);
}

async function probarDelivery() {
  const cerca30 = "Calle 30 entre carreras 20 y 21";
  let d = await (await fetch(base + `/api/delivery?direccion=${encodeURIComponent(cerca30)}`)).json();
  comprobar(
    "delivery: una dirección por calle y carrera, a unos 1,4 km de la tienda, en la zona y, sin tarifas, por confirmar",
    d.ok === true && d.km >= 1.2 && d.km <= 1.6 && d.en_zona === true && d.precio_usd === null && d.lugar.includes("calle 30") && Number.isFinite(d.punto?.lat),
    JSON.stringify(d),
  );
  const lejos = await (await fetch(base + "/api/delivery?lat=10.48&lon=-66.9")).json();
  comprobar("delivery: desde Caracas (GPS), fuera de Barquisimeto y Cabudare, sin precio", lejos.ok === true && lejos.en_zona === false && lejos.precio_usd === null && lejos.km > 200, JSON.stringify(lejos));
  comprobar("delivery: una ubicación que no se entiende da 400", (await fetch(base + "/api/delivery?lat=abc&lon=1")).status === 400);
  const nada = await (await fetch(base + "/api/delivery?direccion=" + encodeURIComponent("la casa azul de la esquina"))).json();
  comprobar("delivery: una dirección que no se encuentra lo dice y ofrece la ubicación", nada.ok === false && nada.motivo.includes("Usar mi ubicación"), JSON.stringify(nada));

  const panel = await pagina("/admin/delivery");
  comprobar("panel: la pantalla del delivery, con las tarifas y probar una dirección", panel.status === 200 && panel.html.includes('name="hasta_km_0"') && panel.html.includes('name="probar"'));
  let r = await enviar("/admin/delivery", 'name="hasta_km_0"', { hasta_km_0: "3", precio_usd_0: "" });
  comprobar("panel: una tarifa a medias no se guarda y dice qué falta", r.destino.includes("falta el precio"), r.destino);
  r = await enviar("/admin/delivery", 'name="hasta_km_0"', { hasta_km_0: "6", precio_usd_0: "2,5", hasta_km_1: "3", precio_usd_1: "1,50", gratis_desde_usd: "50" });
  comprobar("panel: las tarifas se guardan", r.destino.includes("Tarifas guardadas (2)"), r.destino);
  d = await (await fetch(base + `/api/delivery?direccion=${encodeURIComponent(cerca30)}`)).json();
  comprobar("delivery: con tarifas, el precio del primer tramo que llega (1,4 km → 1,50 $) y el monto del gratis", cerca(d.precio_usd, 1.5) && cerca(d.gratis_desde_usd, 50), JSON.stringify(d));
  const prueba = await pagina(`/admin/delivery?probar=${encodeURIComponent(cerca30)}`);
  comprobar("panel: probar una dirección dice la distancia y lo que cobra la web", legible(prueba.html).includes("km de la tienda") && legible(prueba.html).includes(usd("1,50")));

  const carrito = await fetch(base + "/carrito");
  comprobar("el carrito puede pedir la ubicación del teléfono (solo la propia web)", (carrito.headers.get("permissions-policy") ?? "").includes("geolocation=(self)"));
  comprobar("la portada dice que hay delivery", legible((await portadaCon("Delivery a Barquisimeto y Cabudare")).html).includes("Delivery a Barquisimeto y Cabudare"));
}

/** El pago móvil del BDV: el teléfono manda el aviso, la web lo abona solo o lo deja en la bandeja. Solo en local. */
async function probarBanco() {
  const hoyVe = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
  const [anio, mes, dia] = hoyVe.split("-");
  const conTelefono = (monto, telefono, ref) => `Recibiste un PagomovilBDV por Bs.${monto} del ${telefono} Ref: ${ref} en fecha ${dia}-${mes}-${anio.slice(2)} hora: 08:30.`;
  const conNombre = (titular, monto, ref) => `Recibiste un PagomovilBDV de ${titular} por Bs.${monto} bajo el numero de operacion ${ref}`;
  const movimiento = async (ref) => (await consultar("select * from movimientos_banco where referencia = ?", [ref]))[0];

  let panel = await pagina("/admin/banco");
  comprobar("pago móvil: la pantalla, sin el teléfono conectado todavía", panel.status === 200 && legible(panel.html).includes("todavía no está conectado") && panel.html.includes("Crear la dirección del teléfono"));
  comprobar("pago móvil: sin clave creada, la web no acepta nada", (await fetch(base + "/api/banco", { method: "POST", body: conTelefono("1,00", "0424-5550199", "1") })).status === 401);
  let r = await enviar("/admin/banco", ">Crear la dirección del teléfono<", {});
  comprobar("pago móvil: se crea la dirección del teléfono con su clave", r.destino.includes("Clave nueva creada"), r.destino);
  const clave = (await consultar("select valor from ajustes where clave = 'banco_clave'"))[0]?.valor ?? "";
  panel = await pagina("/admin/banco");
  comprobar("pago móvil: la pantalla enseña la dirección con la clave para MacroDroid", clave.length >= 20 && panel.html.includes(`/api/banco?clave=${clave}`));
  const avisar = async (cuerpo, cabeceras = {}, conClave = true) =>
    (await fetch(base + "/api/banco" + (conClave ? `?clave=${clave}` : ""), { method: "POST", headers: cabeceras, body: cuerpo })).json();
  comprobar("pago móvil: con la clave, el GET dice que la dirección está bien", (await (await fetch(base + `/api/banco?clave=${clave}`)).json()).ok === true);

  r = await enviar("/admin/clientes", 'name="cedula_rif"', { nombre: "Cliente del banco", telefono: "0424-5550199", direccion: "Calle 30 con carrera 20" });
  const clienteId = Number(r.destino.match(/nuevo=(\d+)/)?.[1]);
  comprobar("pago móvil: un cliente con el teléfono del que paga", clienteId > 0, r.destino);

  // 1. El aviso con el teléfono de un cliente: entra solo.
  let a = await avisar(conTelefono("57.158,84", "0424-5550199", "012345678094"));
  let m = await movimiento("012345678094");
  const [pago] = m ? await consultar("select * from pagos where id = ?", [m.pago_id]) : [];
  comprobar(
    "pago móvil: el aviso con el teléfono de un cliente se le abona solo, en bolívares, con la tasa del día",
    a.estado === "aplicado" && m?.como === "telefono" && m.cliente_id === clienteId && pago?.cliente_id === clienteId && pago.metodo === "pago_movil" && pago.moneda === "VES" && cerca(pago.monto, 57158.84) && pago.tasa > 0 && pago.fecha === hoyVe,
    JSON.stringify({ a, m, pago }),
  );
  a = await avisar(conTelefono("57.158,84", "0424-5550199", "012345678094"));
  comprobar(
    "pago móvil: el mismo aviso dos veces es uno solo",
    a.estado === "repetido" && (await consultar("select count(*) as n from pagos where referencia = '012345678094'"))[0].n === 1,
    JSON.stringify(a),
  );
  comprobar("pago móvil: cada pago avisa en la campanita", (await consultar("select count(*) as n from avisos where clave = ?", [`banco-${m.id}`]))[0].n === 1);

  // 2. Lo que no es un pago recibido no se guarda, pero dice que el teléfono está conectado.
  const antes = (await consultar("select count(*) as n from movimientos_banco"))[0].n;
  a = await avisar("Tu clave de operaciones especiales es 482913. No la compartas.");
  comprobar(
    "pago móvil: una clave del banco (no es un pago) no se guarda",
    a.leido === false && (await consultar("select count(*) as n from movimientos_banco"))[0].n === antes && !JSON.stringify(await consultar("select * from movimientos_banco")).includes("482913"),
    JSON.stringify(a),
  );
  comprobar("pago móvil: la pantalla dice que el teléfono mandó algo hace un momento", legible((await pagina("/admin/banco")).html).includes("hace un momento"));

  // 3. Con el nombre de quien pagó, que nadie conoce: espera en la bandeja, en JSON como lo manda MacroDroid.
  a = await avisar(JSON.stringify({ titulo: "BDVapp", texto: conNombre("PEDRO ANTONIO GOMEZ RIVAS", "2.500,00", "008000123554") }), { "content-type": "application/json", "x-clave": clave }, false);
  m = await movimiento("008000123554");
  comprobar("pago móvil: un pago de alguien que no se conoce espera en la bandeja (clave en la cabecera, cuerpo JSON)", a.estado === "por_conciliar" && m?.estado === "por_conciliar" && m.titular === "PEDRO ANTONIO GOMEZ RIVAS" && m.pago_id === null, JSON.stringify(a));
  comprobar("pago móvil: el Resumen avisa de que hay un pago por identificar", legible((await pagina("/admin")).html).includes("1 pago móvil por identificar"));
  panel = await pagina("/admin/banco");
  comprobar("pago móvil: la bandeja lo enseña con quién lo mandó, para elegir el cliente", legible(panel.html).includes("1 pago por identificar") && panel.html.includes("PEDRO ANTONIO GOMEZ RIVAS") && panel.html.includes("Bs 2.500,00"));
  r = await enviar("/admin/banco", ">Abonar<", { id: String(m.id), cliente_id: String(clienteId) }, cookie, {}, `value="${m.id}"`);
  m = await movimiento("008000123554");
  comprobar(
    "pago móvil: el dueño dice de quién es y se le abona; se recuerda su nombre",
    r.destino.includes("Abonado a Cliente del banco") && r.destino.includes("entra solo") && m.estado === "aplicado" && m.como === "a_mano" && m.cliente_id === clienteId &&
      (await consultar("select cliente_id from pagadores where clave = 'nombre:pedro antonio gomez rivas'"))[0]?.cliente_id === clienteId,
    r.destino,
  );
  a = await avisar(conNombre("PEDRO ANTONIO GOMEZ RIVAS", "1.000,00", "008000123999"));
  m = await movimiento("008000123999");
  comprobar("pago móvil: el siguiente pago con ese nombre entra solo", a.estado === "aplicado" && m.como === "conocido" && m.cliente_id === clienteId, JSON.stringify(a));

  // 4. Deshacer: el abono se borra y el pago vuelve a la bandeja; después, «no es de un cliente».
  r = await enviar("/admin/banco", ">Deshacer<", { id: String(m.id) }, cookie, {}, `value="${m.id}"`);
  const deshecho = await movimiento("008000123999");
  comprobar(
    "pago móvil: deshacer borra el abono y el pago vuelve a esperar",
    r.destino.includes("Deshecho") && deshecho.estado === "por_conciliar" && deshecho.pago_id === null && (await consultar("select count(*) as n from pagos where id = ?", [m.pago_id]))[0].n === 0,
    r.destino,
  );
  r = await enviar("/admin/banco", ">No es de un cliente<", { id: String(m.id), estado: "no_es_abono" }, cookie, {}, `value="${m.id}"`);
  comprobar("pago móvil: «no es de un cliente» lo aparta", r.destino.includes("no es de un cliente") && (await movimiento("008000123999")).estado === "no_es_abono", r.destino);

  // 5. Anotado a mano después de entrar solo: queda uno, el anotado (con su captura).
  const ficha = `/admin/clientes/${clienteId}`;
  await avisar(conTelefono("1.234,56", "0424-5550199", "111122223333"));
  const solo = await movimiento("111122223333");
  r = await enviar(ficha, 'name="monto"', { cliente_id: String(clienteId), fecha: hoyVe, metodo: "pago_movil", monto: "1234,56", tasa: "", referencia: "3333", volver_a: ficha, foto: fotoFirmada() });
  const unido = await movimiento("111122223333");
  comprobar(
    "pago móvil: anotar a mano un pago que ya entró solo no lo cuenta dos veces",
    solo?.como === "telefono" && r.destino.includes("ya había entrado solo del banco") && unido.como === "anotado" && unido.pago_id !== solo.pago_id &&
      (await consultar("select count(*) as n from pagos where cliente_id = ? and abs(monto - 1234.56) < 0.005", [clienteId]))[0].n === 1,
    r.destino,
  );

  // 6. Anotado a mano un pago que esperaba en la bandeja: se unen.
  await avisar(conNombre("MARIA PEREZ GOMEZ", "500,00", "777788889999"));
  r = await enviar(ficha, 'name="monto"', { cliente_id: String(clienteId), fecha: hoyVe, metodo: "pago_movil", monto: "500", tasa: "", referencia: "889999", volver_a: ficha, foto: fotoFirmada() });
  m = await movimiento("777788889999");
  comprobar("pago móvil: anotar a mano el pago que esperaba en la bandeja lo une", r.destino.includes("esperaba en la bandeja del banco") && m.estado === "aplicado" && m.como === "anotado" && m.cliente_id === clienteId, r.destino);

  // 7. «Ya pagué» desde el enlace del cliente.
  escribirEnLocal("update clientes set enlace = 'bancprueabcdef' where id = ?", [clienteId]);
  const cuenta = await pagina("/cuenta/bancprueabcdef", "");
  comprobar("pago móvil: la cuenta del cliente ofrece «Ya pagué»", cuenta.status === 200 && cuenta.html.includes("/cuenta/bancprueabcdef/ya-pague") && legible(cuenta.html).includes("¿Ya pagaste por pago móvil o transferencia?"));
  const yaPague = async (campos) => {
    const datos = new FormData();
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    const res = await fetch(base + "/cuenta/bancprueabcdef/ya-pague", { method: "POST", body: datos, redirect: "manual" });
    return decodeURIComponent(res.headers.get("location") ?? "");
  };
  await avisar(conNombre("JOSE RAMIREZ", "800,00", "555566667777"));
  // Con cuatro cifras de la referencia ya no basta: quien vio la captura de otro podía quedarse con su pago.
  let destino = await yaPague({ referencia: "7777", monto: "800,00" });
  comprobar("pago móvil: «Ya pagué» con solo cuatro cifras de la referencia pide más", destino.includes("pago=sin_referencia"), destino);
  destino = await yaPague({ referencia: "667777", monto: "800,00" });
  m = await movimiento("555566667777");
  comprobar("pago móvil: el cliente avisa un pago que ya entró y se le abona en el momento", destino.includes("pago=abonado") && m.estado === "aplicado" && m.como === "aviso" && m.cliente_id === clienteId, destino);
  destino = await yaPague({ referencia: "009999", monto: "Bs. 100,00" });
  comprobar("pago móvil: un pago avisado que aún no llega queda esperando", destino.includes("pago=esperando") && (await consultar("select count(*) as n from avisos_de_pago where cliente_id = ? and estado = 'pendiente'", [clienteId]))[0].n === 1, destino);
  a = await avisar(conTelefono("100,00", "0414-0000001", "123400009999"));
  m = await movimiento("123400009999");
  comprobar("pago móvil: cuando llega, se le abona solo por su aviso", a.estado === "aplicado" && m.como === "aviso" && m.cliente_id === clienteId, JSON.stringify(a));
  destino = await yaPague({ referencia: "12", monto: "100" });
  comprobar("pago móvil: sin referencia que sirva, se le pide", destino.includes("pago=sin_referencia"), destino);
  comprobar("pago móvil: un enlace que no existe no acepta avisos", (await fetch(base + "/cuenta/zzzzzzzzzzzzzz/ya-pague", { method: "POST", body: new FormData(), redirect: "manual" })).status === 404);
  const final = legible((await pagina("/admin/banco")).html);
  comprobar("pago móvil: lo abonado sale en la pantalla, con cómo se supo", final.includes("lo avisó el cliente") && final.includes("ya estaba anotado") && final.includes("por su teléfono"));

  // 8. El texto leído de una captura de la pantalla (los dos toques del iPhone): varios avisos y otras cosas alrededor.
  a = await avisar(
    `BDVapp ahora
${conTelefono("300,00", "0414-0000002", "998877665544")}
WhatsApp Juan: hola
${conNombre("ANA MARIA SOTO", "450,00", "008000777001")}
14:05`,
  );
  comprobar(
    "pago móvil: de una captura con dos avisos entran los dos, y lo demás no",
    a.leido === true && a.estados?.length === 2 && Boolean(await movimiento("998877665544")) && Boolean(await movimiento("008000777001")),
    JSON.stringify(a),
  );
  a = await avisar(conTelefono("300,00", "0414-0000002", "99887766"));
  comprobar(
    "pago móvil: el mismo aviso con la referencia cortada (la captura no lo enseñaba entero) no se cuenta dos veces",
    a.estado === "repetido" && (await consultar("select count(*) as n from movimientos_banco where abs(monto_bs - 300) < 0.005"))[0].n === 1,
    JSON.stringify(a),
  );

  // 9. Una transferencia (sin «en fecha») capturada días después: vale el día que dice el encabezado de su notificación.
  const hace3 = new Date(Date.now() - 4 * 3600e3 - 3 * 86400e3);
  const diaCorto = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"][hace3.getUTCDay()];
  a = await avisar(`Transferencia BDV recibida ${diaCorto}, 20:45 "Recibiste una transferencia BDV de LUIS ALBERTO TORRES por Bs.4.321,00 bajo el numero de operacion 008000555123"`);
  m = await movimiento("008000555123");
  comprobar("pago móvil: la transferencia capturada días después toma el día de su notificación", m?.fecha === hace3.toISOString().slice(0, 10) && m?.hora === "20:45", JSON.stringify(m));

  // 10. De la casa: un pago de la familia del dueño se marca una vez y los siguientes de esa persona se apartan solos.
  m = await movimiento("008000555123");
  r = await enviar("/admin/banco", ">Es de la casa (siempre)<", { id: String(m.id) }, cookie, {}, `value="${m.id}"`);
  comprobar("pago móvil: «Es de la casa» lo aparta y recuerda a quien pagó", r.destino.includes("es de la casa") && (await movimiento("008000555123")).como === "de_la_casa", r.destino);
  a = await avisar(conNombre("LUIS ALBERTO TORRES", "900,00", "008000555124"));
  m = await movimiento("008000555124");
  comprobar("pago móvil: el siguiente pago de alguien de la casa se aparta solo, sin abonar a nadie", m?.estado === "no_es_abono" && m.como === "de_la_casa" && m.pago_id === null && a.mensaje.includes("de la casa"), JSON.stringify(a));
  const conCasa = legible((await pagina("/admin/banco")).html);
  comprobar("pago móvil: la pantalla dice quiénes pagan de la casa", conCasa.includes("Pagan de la casa") && conCasa.includes("Luis Alberto Torres"));
  r = await enviar("/admin/banco", 'name="clave" value="nombre:luis alberto torres"', { clave: "nombre:luis alberto torres" });
  a = await avisar(conNombre("LUIS ALBERTO TORRES", "901,00", "008000555125"));
  comprobar("pago móvil: quitado de la casa, su pago vuelve a esperar en la bandeja", (await movimiento("008000555125"))?.estado === "por_conciliar", JSON.stringify(a));

  // 10b. Un WhatsApp que imita el aviso del BDV en una captura no se abona solo, aunque traiga el teléfono de un cliente.
  a = await avisar(`19:30 WhatsApp Juan: ${conTelefono("6.543,21", "0424-5550199", "445566778899")}`);
  m = await movimiento("445566778899");
  comprobar("pago móvil: un aviso en una captura sin el encabezado del BDV (un WhatsApp que lo imite) espera en la bandeja", m?.estado === "por_conciliar" && m.pago_id === null, JSON.stringify(a));
  a = await avisar(`19:31 PagomóvilBDV recibido 19:31 ${conTelefono("6.543,22", "0424-5550199", "445566778800")}`);
  comprobar("pago móvil: con el encabezado del BDV en la captura, se abona solo", (await movimiento("445566778800"))?.estado === "aplicado", JSON.stringify(a));

  // 11. Los céntimos de la tasa: un abono en bolívares que paga su nota con unos céntimos de menos vale justo la nota.
  escribirEnLocal("insert into clientes (nombre, telefono) values ('Cliente de los céntimos', '0414-0000321')");
  const idCentimos = Number((await consultar("select id from clientes where telefono = '0414-0000321'"))[0].id);
  escribirEnLocal("insert into ventas (cliente_id, fecha, total_usd, tasa, por_entregar) values (?, ?, 100, 36.5, 0)", [idCentimos, hoyVe]);
  const fichaCentimos = `/admin/clientes/${idCentimos}`;
  // 3.648,91 Bs a 36,5 son 99,97 $: tres céntimos menos que la nota.
  r = await enviar(fichaCentimos, 'name="monto"', { cliente_id: String(idCentimos), fecha: hoyVe, metodo: "efectivo_bs", monto: "3648,91", tasa: "36.5", referencia: "", volver_a: fichaCentimos });
  const [abonoCentimos] = await consultar("select monto_usd, tasa, nota from pagos where cliente_id = ?", [idCentimos]);
  comprobar(
    "céntimos: el abono en bolívares que paga su nota con 3 céntimos de menos vale justo la nota, y lo dice",
    r.destino.includes("sin céntimos colgando") && Number(abonoCentimos?.monto_usd) === 100 && String(abonoCentimos?.nota).includes("céntimos de la tasa"),
    `${r.destino} ${JSON.stringify(abonoCentimos)}`,
  );

  // 12. Los de la casa: lo que deben no se cobra (no sale en «Lo que te deben» ni en «Quién debe» del Resumen).
  escribirEnLocal("insert into clientes (nombre, telefono, de_la_casa) values ('Mamá de prueba', '0414-0000322', 1)");
  const idCasa = Number((await consultar("select id from clientes where telefono = '0414-0000322'"))[0].id);
  escribirEnLocal("insert into ventas (cliente_id, fecha, total_usd, tasa, por_entregar) values (?, '2026-01-02', 61.25, 36.5, 0)", [idCasa]);
  const cuentasCasa = legible((await pagina("/admin/cuentas")).html);
  const resumenCasa = legible((await pagina("/admin")).html);
  const fichaCasa = (await pagina(`/admin/clientes/${idCasa}`)).html;
  comprobar(
    "de la casa: su deuda no sale en lo que se cobra, y la ficha lo dice",
    !cuentasCasa.includes("Mamá de prueba") && !resumenCasa.includes("Mamá de prueba") && /name="de_la_casa"[^>]*checked/.test(fichaCasa),
  );
}

async function probarSinEscribir() {
  // El delivery solo lee: una dirección por calle y carrera no pregunta al mapa.
  const delivery = await (await fetch(base + `/api/delivery?direccion=${encodeURIComponent("Calle 30 entre carreras 20 y 21")}`)).json();
  comprobar("delivery: la web calcula la distancia de una dirección por calle y carrera", delivery.ok === true && delivery.km > 1 && delivery.km < 2 && delivery.en_zona === true, JSON.stringify(delivery));
  // El aviso del banco con una clave equivocada no se lee ni se guarda: solo se comprueba que la puerta está cerrada.
  const sinClave = await fetch(base + "/api/banco?clave=equivocada", { method: "POST", body: "Recibiste un PagomovilBDV por Bs.1,00" });
  comprobar("pago móvil: sin la clave buena, la web no acepta avisos del banco (401)", sinClave.status === 401, String(sinClave.status));
  const pantallas = [
    ["/admin", "Resumen", "Hoy,"],
    ["/admin/clientes", "Clientes", "Cliente nuevo"],
    ["/admin/ventas", "Ventas", "Agregar producto"],
    ["/admin/pagos", "Abonos", "Registrar abono"],
    ["/admin/despacho", "Despacho", "Ruta de despacho"],
    ["/admin/delivery", "Delivery", "Tarifas por distancia"],
    ["/admin/banco", "Pago móvil", "El teléfono del banco"],
    ["/admin/cuentas", "Lo que te deben", "Notas que te deben"],
    ["/admin/inventario", "Inventario", "Recuento o merma"],
    ["/admin/estadisticas", "Estadísticas", "Por mes"],
    ["/admin/reparto", "Reparto del mes", "Lo que le toca a cada uno"],
    ["/admin/compra", "Lista de compra", "Agregar algo que falta"],
    ["/admin/productos", "Productos", "Tasa del día"],
    ["/admin/productos/nuevo", "Agregar producto", "¿Qué vas a agregar?"],
    ["/admin/productos/nuevo?tipo=nuevo", "Un tipo de producto nuevo", "¿A qué familia pertenece este producto?"],
    ["/admin/marcas", "Marcas", "La marca es de cada artículo"],
    ["/admin/fotos", "Fotos", "Tipos de producto y sus marcas"],
    ["/admin/familias", "Familias", "Familias y categorías"],
    ["/admin/ofertas", "Ofertas", "Ofertas y combos"],
    ["/admin/resenas", "Reseñas", "Reseña nueva"],
    ["/admin/clientes/seguimiento", "Estudio de clientes", "Por llamar"],
    ["/admin/ayuda", "Cómo se usa el panel", "Al empezar el día"],
    ["/admin/ventas/clasica", "formulario clásico", "Fecha de la nota"],
    ["/admin/codigos", "Códigos de barras y SKU", "Escanea aquí"],
    ["/admin/stickers", "Stickers para WhatsApp", "Cuando pagan"],
    ["/admin/proveedores", "Proveedores", "Proveedor nuevo"],
    ["/admin/facturas", "Facturas", "Libro de ventas"],
    ["/admin/detal", "Lista del detal", "Cargar una factura de compra"],
    ["/admin/caja", "Cierre del día", "Descargar para Excel"],
    ["/admin/app", "Cómo ponerlo como app", "Añadir a pantalla de inicio"],
  ];
  const vistas = {};
  for (const [ruta, nombre, texto] of pantallas) {
    const p = await pagina(ruta);
    vistas[ruta] = p.html;
    comprobar(`panel: ${nombre} (${p.ms} ms)`, p.status === 200 && legible(p.html).includes(texto), String(p.status));
  }

  // Lo que cuelga de cada lista, si ya hay algo cargado: una ficha, una nota, un proveedor.
  const cliente = vistas["/admin/clientes"].match(/href="\/admin\/clientes\/(\d+)"/)?.[1];
  if (cliente) {
    const ficha = await pagina(`/admin/clientes/${cliente}`);
    comprobar(`la ficha de un cliente (${ficha.ms} ms)`, ficha.status === 200 && ficha.html.includes("Registrar abono") && ficha.html.includes('name="dias_credito"'));
    comprobar("su estado de cuenta", (await pagina(`/admin/clientes/${cliente}/estado`)).html.includes("Estado de cuenta"));
    comprobar("la pantalla de borrarlo pide la clave (no se envía)", (await pagina(`/admin/clientes/${cliente}/eliminar`)).html.includes('name="clave"'));
  }
  const nota = vistas["/admin/ventas"].match(/href="(\/admin\/ventas\/\d+\/nota)"/)?.[1];
  if (nota) comprobar("una nota de entrega", (await pagina(nota)).html.includes("No es una factura"));
  const proveedor = vistas["/admin/proveedores"].match(/href="(\/admin\/proveedores\/\d+)"/)?.[1];
  if (proveedor) comprobar("la ficha de un proveedor", (await pagina(proveedor)).html.includes("Registrar compra"));
  const factura = vistas["/admin/facturas"].match(/href="(\/admin\/facturas\/\d+)"/)?.[1];
  if (factura) comprobar("una factura, con su IVA desglosado", (await pagina(factura)).html.includes("Base imponible"));
  const fichaDeProducto = vistas["/admin/productos"].match(/href="(\/admin\/productos\/\d+)"/)?.[1];
  if (fichaDeProducto) comprobar("la ficha de un producto, con su formulario entero", (await pagina(fichaDeProducto)).html.includes("Datos del tipo de producto"));
  console.log(`      (con datos: ${cliente ? "cliente" : "sin clientes"}, ${nota ? "nota" : "sin notas"}, ${proveedor ? "proveedor" : "sin proveedores"})`);

  // Las descargas.
  let respuesta = await fetch(base + "/admin/clientes/exportar", { headers: { cookie } });
  let archivo = Buffer.from(await respuesta.arrayBuffer());
  comprobar("la lista de clientes para Excel", respuesta.status === 200 && archivo[0] === 0xef && archivo.toString("utf8").includes("Nombre;Razón social;Teléfono;"));
  respuesta = await fetch(base + "/admin/caja/exportar", { headers: { cookie } });
  archivo = Buffer.from(await respuesta.arrayBuffer());
  comprobar("los movimientos para Excel", respuesta.status === 200 && archivo[0] === 0xef && archivo.toString("utf8").includes("Fecha;Tipo;Nota n.º;"));
  respuesta = await fetch(base + "/admin/caja/exportar?forma=dias", { headers: { cookie } });
  comprobar("el resumen por día para Excel", respuesta.status === 200 && Buffer.from(await respuesta.arrayBuffer()).toString("utf8").includes("Fecha;Notas;Vendido USD;"));
  respuesta = await fetch(base + "/admin/facturas/libro", { headers: { cookie } });
  comprobar("el libro de ventas del mes para Excel", respuesta.status === 200 && Buffer.from(await respuesta.arrayBuffer()).toString("utf8").includes("Fecha;Tipo;N.º;N.º de control;"));

  // La copia de seguridad: se baja, se abre y se cuenta lo que lleva. Es leer, no guardar.
  respuesta = await fetch(base + "/admin/copia", { headers: { cookie } });
  const rutaCopia = path.join(carpetaTemporal, "copia-de-la-web.db");
  fs.writeFileSync(rutaCopia, Buffer.from(await respuesta.arrayBuffer()));
  let enCopia = null;
  try {
    const copia = new DatabaseSync(rutaCopia, { readOnly: true });
    enCopia = { ...copia.prepare("select (select count(*) from clientes) clientes, (select count(*) from ventas) ventas, (select count(*) from pagos) abonos, (select count(*) from productos) productos, (select count(*) from resenas) resenas, (select count(*) from proveedores) proveedores").get() };
    copia.close();
  } catch (error) {
    enCopia = { error: String(error) };
  }
  comprobar("la copia de seguridad se descarga y se abre", respuesta.status === 200 && enCopia.productos >= 1, JSON.stringify(enCopia));
  console.log("      en la web hay:", JSON.stringify(enCopia));

  // Lo que no debe verse sin sesión.
  for (const ruta of ["/admin/clientes/exportar", "/admin/caja/exportar", "/admin/copia"]) {
    respuesta = await fetch(base + ruta, { redirect: "manual" });
    comprobar(`sin sesión no se descarga ${ruta}`, respuesta.status === 307 || respuesta.status === 401, String(respuesta.status));
  }
  for (const ruta of ["/api/tarea-diaria", "/api/copia-automatica"]) {
    respuesta = await fetch(base + ruta);
    comprobar(`sin su clave no corre ${ruta}`, respuesta.status === 401, String(respuesta.status));
  }
  comprobar("la foto de una reseña que no existe da 404", (await fetch(base + "/foto-resena/99999999")).status === 404);
  const sticker = await fetch(base + "/stickers/pago-recibido.png");
  comprobar("los stickers para WhatsApp se sirven como PNG", sticker.status === 200 && (sticker.headers.get("content-type") ?? "").includes("image/png"));
  const zipDeStickers = await fetch(base + "/stickers/stickers-villa-real.zip");
  comprobar("y el ZIP con todos", zipDeStickers.status === 200 && Buffer.from(await zipDeStickers.arrayBuffer()).subarray(0, 2).toString() === "PK");

  // El público no ve las reseñas de ejemplo en ningún producto ni en la portada.
  const portada = (await pagina("/", "")).html;
  const productos = [...new Set([...portada.matchAll(/href="(\/producto\/\d+-[a-z0-9-]+)"/g)].map((m) => m[1]))];
  const conEjemplo = [];
  for (const ruta of productos) if (legible((await pagina(ruta, "")).html).includes("de ejemplo")) conEjemplo.push(ruta);
  comprobar(`ninguna reseña de ejemplo a la vista del público (${productos.length} productos)`, productos.length > 0 && conEjemplo.length === 0 && !legible(portada).includes("de ejemplo"), conEjemplo.join(", "));
}


/**
 * La campanita y los avisos al teléfono, el aviso de cada mañana, los
 * abonos y ventas repetidos, el visor de fotos y el estudio de clientes.
 */
async function probarAvisos() {
  // El avisador y la clave de los avisos.
  const sw = await fetch(base + "/admin/sw.js");
  comprobar("el avisador del panel se sirve sin sesión", sw.status === 200 && (sw.headers.get("content-type") ?? "").includes("javascript") && (await sw.text()).includes("showNotification"));
  comprobar("sin sesión no se da la clave de los avisos", (await fetch(base + "/admin/telefonos", { redirect: "manual" })).status !== 200);
  const clave = await (await fetch(base + "/admin/telefonos", { headers: { cookie } })).json();
  const claveOtraVez = await (await fetch(base + "/admin/telefonos", { headers: { cookie } })).json();
  comprobar("la clave pública de los avisos existe y es siempre la misma", typeof clave.clavePublica === "string" && clave.clavePublica.length >= 80 && claveOtraVez.clavePublica === clave.clavePublica);

  // La campanita ya tiene los avisos del día (los creó el Resumen) y la cabecera los cuenta.
  comprobar("la cabecera del panel cuenta los avisos sin leer", /Avisos: \d+ sin leer/.test((await pagina("/admin")).html));
  const campanita = legible((await pagina("/admin/avisos")).html);
  comprobar(
    "la campanita enseña el aviso de la mañana como nuevo y ofrece activar el teléfono",
    campanita.includes("Buenos días") && campanita.includes("nuevo") && campanita.includes("Ningún teléfono tiene los avisos activados") && campanita.includes("Mandar un aviso de prueba"),
  );
  comprobar("abrir la campanita los da por leídos", !/Avisos: \d+ sin leer/.test((await pagina("/admin")).html));
  comprobar("sin ningún teléfono, el aviso de prueba lo dice", (await enviar("/admin/avisos", "Mandar un aviso de prueba", {})).destino.includes("Ningún teléfono tiene los avisos activados"));

  // Un teléfono de mentira: claves de verdad (P-256) y un destino que no responde.
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url");
  const suscripcion = { endpoint: "https://127.0.0.1:9/aviso-de-prueba", keys: { p256dh, auth: randomBytes(16).toString("base64url") } };
  const telefonoJson = (metodo, cuerpo) => fetch(base + "/admin/telefonos", { method: metodo, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(cuerpo) });
  let respuesta = await telefonoJson("POST", { suscripcion, aparato: "teléfono de prueba" });
  const telefonos = async () => (await consultar("select count(*) as n, coalesce(max(fallos), 0) as fallos from avisos_telefonos"))[0];
  comprobar("activar los avisos en un teléfono guarda su suscripción", respuesta.status === 200 && (await telefonos()).n == 1);
  comprobar("activarlo otra vez no lo duplica", (await telefonoJson("POST", { suscripcion })).status === 200 && (await telefonos()).n == 1);
  comprobar("una suscripción incompleta se rechaza", (await telefonoJson("POST", { suscripcion: { endpoint: "http://x" } })).status === 400);
  comprobar("la campanita dice que hay un teléfono", (await pagina("/admin/avisos")).html.includes("1 teléfono con los avisos activados"));
  let r = await enviar("/admin/avisos", "Mandar un aviso de prueba", {});
  comprobar("el aviso de prueba a un teléfono que no responde lo dice, y el teléfono se queda", r.destino.includes("No se pudo mandar") && (await telefonos()).n == 1 && (await telefonos()).fallos == 1, r.destino);

  // El aviso de cada mañana.
  comprobar("el aviso diario sin clave se niega", (await fetch(base + "/api/aviso-diario")).status === 401);
  const diario = await (await fetch(base + "/api/aviso-diario", { headers: { cookie } })).json();
  comprobar(
    "el aviso diario arma el resumen de la mañana y lo manda a los teléfonos",
    diario.ok === true && String(diario.aviso.titulo).startsWith("Buenos días") && diario.envio.telefonos === 1 && diario.envio.fallidos === 1 && diario.envio.enviados === 0,
    JSON.stringify(diario),
  );
  comprobar("pedirlo otra vez no repite los avisos de la campanita", (await (await fetch(base + "/api/aviso-diario", { headers: { cookie } })).json()).nuevos === 0);
  respuesta = await telefonoJson("DELETE", { endpoint: suscripcion.endpoint });
  comprobar("desactivar los avisos quita el teléfono", (await respuesta.json()).ok === true && (await telefonos()).n == 0 && (await pagina("/admin/avisos")).html.includes("Ningún teléfono"));

  // Un abono repetido (el botón pulsado dos veces) se frena; confirmado, se guarda.
  const [cliente] = await consultar("select id, nombre from clientes where telefono <> '' order by id limit 1");
  const ficha = `/admin/clientes/${cliente.id}`;
  const hoyIso = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
  const abono = { cliente_id: String(cliente.id), fecha: hoyIso, metodo: "efectivo_usd", monto: "7", tasa: "", volver_a: ficha };
  const abonosDe7 = async () => Number((await consultar("select count(*) as n from pagos where cliente_id = ? and monto = 7", [cliente.id]))[0].n);
  r = await enviar(ficha, 'name="monto"', abono);
  comprobar("un abono en efectivo se registra", r.destino.includes("Abono registrado") && (await abonosDe7()) === 1, r.destino);
  r = await enviar(ficha, 'name="monto"', abono);
  comprobar("el mismo abono un momento después no se guarda: se pregunta", r.destino.includes("registraste un abono igual") && r.destino.includes("confirmar_repetido=1") && (await abonosDe7()) === 1, r.destino);
  comprobar("la ficha vuelve con la casilla «Sí, es otro abono»", (await pagina(r.destino)).html.includes('name="confirmar_repetido"'));
  r = await enviar(ficha, 'name="monto"', { ...abono, confirmar_repetido: "1" });
  comprobar("confirmado que es otro abono, se guarda", r.destino.includes("Abono registrado") && (await abonosDe7()) === 2, r.destino);
  // La ficha numera los abonos y dice lo que debía y lo que quedó; la captura lleva el mismo número.
  const fichaConAbonos = legible((await pagina(ficha)).html);
  comprobar("la ficha numera los abonos y dice el saldo de ese momento", /Abono<\/span> N\.º \d/.test(fichaConAbonos) && fichaConAbonos.includes("Debía") && fichaConAbonos.includes("quedó"));
  for (const p of await consultar("select id from pagos where cliente_id = ? and monto = 7", [cliente.id])) await enviar(`/admin/pagos/${p.id}/eliminar`, 'name="id"', { id: String(p.id) });
  comprobar("los dos abonos de la prueba se borran", (await abonosDe7()) === 0);

  // Una venta repetida, igual.
  const venta = { cliente_id: String(cliente.id), fecha: hoyIso, cantidad_3: "1", precio_3: "6.25", entrega: "local" };
  const ventasDeHoy = async () => Number((await consultar("select count(*) as n from ventas where cliente_id = ? and fecha = ? and total_usd = 6.25", [cliente.id, hoyIso]))[0].n);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...venta, foto: fotoFirmada() });
  if (r.destino.includes("confirmar=1") && !r.destino.includes("venta igual")) r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...venta, confirmar: "1", foto: fotoFirmada() });
  comprobar("una venta de un cartón de huevos se registra", r.destino.includes("Venta registrada") && (await ventasDeHoy()) === 1, r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...venta, foto: fotoFirmada() });
  comprobar("la misma venta un momento después no se guarda: se pregunta", r.destino.includes("registraste una venta igual") && r.destino.includes("confirmar=1") && (await ventasDeHoy()) === 1, r.destino);
  r = await enviar("/admin/ventas/clasica", 'name="cantidad_1"', { ...venta, confirmar: "1", foto: fotoFirmada() });
  comprobar("confirmado que es otra venta, se guarda", r.destino.includes("Venta registrada") && (await ventasDeHoy()) === 2, r.destino);
  for (const v of await consultar("select id from ventas where cliente_id = ? and fecha = ? and total_usd = 6.25", [cliente.id, hoyIso])) await enviar(`/admin/ventas/${v.id}/eliminar`, 'name="id"', { id: String(v.id) });

  // El visor de fotos: la foto entera con su fecha y la vuelta.
  const [foto] = await consultar("select id, cliente_id from adjuntos where venta_id is not null order by id desc limit 1");
  const visor = foto ? await pagina(`/admin/adjuntos/${foto.id}/ver?volver_a=/admin/ventas`) : null;
  comprobar(
    "la foto de una nota se abre entera, con su fecha, su nota y la vuelta a donde se estaba",
    Boolean(visor) && visor.status === 200 && visor.html.includes(`src="/admin/adjuntos/${foto.id}"`) && legible(visor.html).includes("guardada el") && visor.html.includes('href="/admin/ventas"') && visor.html.includes("nota N.º"),
    String(foto?.id),
  );
  comprobar("una foto que no existe da 404 en el visor", (await pagina("/admin/adjuntos/999999/ver")).status === 404);

  // El estudio de clientes: quién lleva una semana sin trato, y anotar una llamada.
  const estudio = legible((await pagina("/admin/clientes/seguimiento")).html);
  comprobar("el estudio de clientes abre, con los clientes y lo que suele comprar cada uno", estudio.includes("Estudio de clientes") && estudio.includes("Por llamar") && estudio.includes(cliente.nombre) && estudio.includes("Suele comprar"));
  r = await enviar("/admin/clientes/seguimiento", `name="cliente_id" value="${cliente.id}"`, { cliente_id: String(cliente.id), tipo: "llamada", volver_a: "/admin/clientes/seguimiento" });
  comprobar("«Lo llamé hoy» deja anotado el trato", r.destino.includes("Anotado: lo llamé") && (await consultar("select count(*) as n from contactos where cliente_id = ?", [cliente.id]))[0].n == 1, r.destino);
  const fichaConTrato = legible((await pagina(ficha)).html);
  comprobar("la ficha dice que hoy hubo trato y lista la llamada", fichaConTrato.includes("Hoy hubo trato") && fichaConTrato.includes("Lo llamé"));
  r = await enviar(ficha, 'id="contacto-nota"', { cliente_id: String(cliente.id), tipo: "visita", fecha: "2030-01-01", nota: "", volver_a: `${ficha}#seguimiento` });
  comprobar("un trato con fecha de mañana no se guarda", !r.destino.includes("Anotado") && (await consultar("select count(*) as n from contactos where cliente_id = ?", [cliente.id]))[0].n == 1, r.destino);
}


/**
 * Registrar venta como en una caja: el cliente con su saldo, los códigos de
 * barras y SKU, el precio especial, el cobro (todo, una parte o pendiente),
 * el ticket, la entrega, el tope del inventario, la venta repetida, el
 * precio raro y borrar una venta de la caja con sus pagos.
 */
async function probarCaja() {
  const caja = await pagina("/admin/ventas");
  comprobar(
    `Registrar venta es la caja: buscador de cliente, escáner, catálogo y la forma de guardar (${caja.ms} ms)`,
    caja.status === 200 && caja.html.includes('id="pos-cliente-buscar"') && caja.html.includes('id="pos-buscar"') && caja.html.includes("Mozzarella") && caja.html.includes('name="venta"') && caja.html.includes("saldo_usd"),
  );
  comprobar("la caja ofrece «Contado en el local» (costo + 10 %)", caja.html.includes("Contado en el local") && caja.html.includes("precio_contado"));
  const [mostrador] = await consultar("select id from clientes where nombre = 'Mostrador' and telefono = ''");
  comprobar("la caja crea el cliente de mostrador para las ventas sin cliente", Boolean(mostrador));
  const viejo = await pagina("/admin/pos");
  comprobar("el enlace viejo de la caja lleva a Ventas", viejo.status === 308 && viejo.destino.endsWith("/admin/ventas"), `${viejo.status} ${viejo.destino}`);
  const clasico = await pagina("/admin/ventas/clasica");
  comprobar("el formulario clásico sigue, de respaldo, con sus filas de producto", clasico.status === 200 && clasico.html.includes("formulario clásico") && clasico.html.includes('name="cantidad_2"'));

  // Los códigos: se asignan con el lector en su pantalla; un código no puede estar en dos artículos.
  const codigos = await pagina("/admin/codigos");
  comprobar("la pantalla de códigos lista lo que se vende con su casilla para escanear", codigos.status === 200 && codigos.html.includes("Códigos de barras y SKU") && codigos.html.includes('name="clave" value="2"'));
  let r = await enviar("/admin/codigos", 'name="clave" value="2"', { clave: "2", codigo_barras: "7591234567890", sku: "", volver_a: "/admin/codigos" });
  comprobar("asignar un código a la mozzarella", r.destino.includes("Código 7591234567890 guardado") && (await consultar("select codigo_barras from productos where id = 2"))[0].codigo_barras === "7591234567890", r.destino);
  r = await enviar("/admin/codigos", 'name="clave" value="3"', { clave: "3", codigo_barras: "7591234567890", sku: "", volver_a: "/admin/codigos" });
  comprobar("el mismo código en otro artículo se rechaza", r.destino.includes("ya es de «Mozzarella»") && (await consultar("select codigo_barras from productos where id = 3"))[0].codigo_barras === "", r.destino);
  r = await enviar("/admin/codigos", 'name="clave" value="2"', { clave: "2", codigo_barras: "7591234567890", sku: "moz 25kg", volver_a: "/admin/codigos" });
  comprobar("el SKU se guarda limpio, en mayúsculas y con guiones", r.destino.includes("SKU MOZ-25KG") && (await consultar("select sku from productos where id = 2"))[0].sku === "MOZ-25KG", r.destino);
  comprobar("la ficha del producto enseña su código y su SKU", (await pagina("/admin/productos/2")).html.includes('value="7591234567890"'));
  comprobar("la caja lleva el código en su catálogo", (await pagina("/admin/ventas")).html.includes("7591234567890"));

  // El precio especial de un cliente.
  const [cliente] = await consultar("select id, nombre from clientes where telefono <> '' order by id limit 1");
  const ficha = `/admin/clientes/${cliente.id}`;
  r = await enviar(ficha, 'name="precio_usd"', { cliente_id: String(cliente.id), clave: "2", precio_usd: "7" });
  comprobar("un precio especial se guarda en la ficha del cliente", r.destino.includes("Precio especial guardado") && legible((await pagina(ficha)).html).includes("Mozzarella</strong> · " + usd("7,00")), r.destino);

  // El saldo del cliente, como lo calcula Clientes: lo comprado menos lo abonado.
  const saldoDe = async (id) =>
    Number((await consultar("select round(coalesce((select sum(total_usd) from ventas where cliente_id = ?), 0) - coalesce((select sum(monto_usd) from pagos where cliente_id = ?), 0), 2) as saldo", [id, id]))[0].saldo);
  const saldoInicial = await saldoDe(cliente.id);
  const [{ valor: tasa }] = await consultar("select valor from ajustes where clave = 'tasa_bs'");
  const hoyVet = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
  const manana = new Date(Date.now() + 20 * 3600 * 1000).toISOString().slice(0, 10);
  const clave = `prueba-${Date.now()}`;
  const mozzarella = (cantidad, precio = 7.7, piezas = null) => ({ clave: "2", producto_id: 2, variante_id: null, nombre: "Mozzarella", unidad: "kg", cantidad, precio_usd: precio, piezas });
  const huevos = { clave: "3", producto_id: 3, variante_id: null, nombre: "Huevos", unidad: "carton", cantidad: 1, precio_usd: 6.25, piezas: null };
  const ventaDeCaja = (cambios) =>
    JSON.stringify({
      clave_pos: clave,
      cliente_id: cliente.id,
      fecha: hoyVet,
      cajero: "Carlos (prueba)",
      descuento_usd: 1.65,
      nota: "",
      modo: "ahora",
      entrega: "ahora",
      entrega_prevista: "",
      confirmar: false,
      confirmar_nota: false,
      lineas: [mozzarella(2), huevos],
      pagos: [
        { metodo: "efectivo_usd", monto_usd: 10 },
        { metodo: "pago_movil", monto_usd: 10, referencia: "1234" },
      ],
      ...cambios,
    });
  // Una venta entregada va siempre con la foto de la nota firmada.
  const mandar = (cambios, conFoto = (cambios.entrega ?? "ahora") === "ahora") => enviar("/admin/ventas", 'name="venta"', { venta: ventaDeCaja(cambios), ...(conFoto ? { foto: fotoFirmada() } : {}) });
  const idDe = (destino) => Number(destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);

  // Lo que no se guarda, con su motivo; el carrito se conserva (vuelve con su clave).
  r = await mandar({ pagos: [{ metodo: "efectivo_usd", monto_usd: 5 }] });
  comprobar("si los pagos no cubren el total, no se guarda y lo dice", r.destino.startsWith("/admin/ventas?clave=") && r.destino.includes("no cubren el total"), r.destino);
  r = await mandar({ fecha: manana });
  comprobar("la fecha de la nota no puede ser de mañana", r.destino.includes("de mañana"), r.destino);
  r = await mandar({ entrega: "" });
  comprobar("sin decir si se entregó, no se guarda", r.destino.includes("ya la entregaste"), r.destino);
  r = await mandar({}, false);
  comprobar("entregada sin la foto de la nota firmada, no se guarda", r.destino.includes("adjunta la foto de la nota firmada"), r.destino);
  r = await mandar({ cliente_id: mostrador.id, modo: "credito", pagos: [] });
  comprobar("el mostrador no deja nada pendiente: hay que elegir al cliente", r.destino.includes("mostrador"), r.destino);
  r = await mandar({ lineas: [mozzarella(2, 7.7, 2), huevos] });
  comprobar("unas piezas que no casan con su peso piden confirmar, como en el formulario de siempre", r.destino.includes("suele pesar") && r.destino.includes("confirmar=1"), r.destino);
  r = await mandar({ lineas: [mozzarella(1, 1), huevos], pagos: [{ metodo: "efectivo_usd", monto_usd: 5.6 }] });
  comprobar("un precio fuera de lo normal pide confirmar", r.destino.includes("se sale de lo normal") && r.destino.includes("confirmar=1"), r.destino);

  // El cobro: dos artículos, descuento, pago mixto (efectivo y pago móvil a la tasa del día).
  r = await mandar({});
  const ventaId = idDe(r.destino);
  const [vendida] = ventaId ? await consultar("select origen, descuento_usd, cajero, total_usd, tasa, por_entregar, clave_pos, fecha from ventas where id = ?", [ventaId]) : [null];
  const pagosDeCaja = ventaId ? await consultar("select metodo, moneda, monto, tasa, monto_usd, referencia, fecha from pagos where venta_id = ? order by id", [ventaId]) : [];
  comprobar(
    `confirmar la venta la guarda entregada con su descuento, su cajero y la tasa de la nota (${r.ms} ms)`,
    r.destino.includes("formato=ticket") && r.destino.includes(`vendida=${clave}`) && r.destino.includes("Venta registrada") && r.destino.includes("Cobrados " + usd("20,00")) && vendida?.origen === "pos" &&
      cerca(Number(vendida.descuento_usd), 1.65) && cerca(Number(vendida.total_usd), 20) && vendida.cajero === "Carlos (prueba)" && Number(vendida.por_entregar) === 0 && vendida.clave_pos === clave && cerca(Number(vendida.tasa), Number(tasa)) && vendida.fecha === hoyVet,
    `${r.destino} ${JSON.stringify(vendida)}`,
  );
  comprobar(
    "y los dos pagos quedan unidos a la venta, con la fecha de la nota: el de bolívares a la tasa, con su referencia",
    pagosDeCaja.length === 2 && pagosDeCaja[0].metodo === "efectivo_usd" && pagosDeCaja[0].moneda === "USD" && cerca(Number(pagosDeCaja[0].monto_usd), 10) && pagosDeCaja[0].fecha === hoyVet &&
      pagosDeCaja[1].metodo === "pago_movil" && pagosDeCaja[1].moneda === "VES" && cerca(Number(pagosDeCaja[1].monto), 10 * Number(tasa)) && cerca(Number(pagosDeCaja[1].monto_usd), 10) && pagosDeCaja[1].referencia === "1234",
    JSON.stringify(pagosDeCaja),
  );
  comprobar("la venta pagada entera no cambia el saldo del cliente", cerca(await saldoDe(cliente.id), saldoInicial), `${await saldoDe(cliente.id)} vs ${saldoInicial}`);
  comprobar("la foto de la nota firmada queda guardada con la venta", (await consultar("select count(*) as n from adjuntos where venta_id = ?", [ventaId]))[0].n == 1);
  const ticket = await pagina(r.destino);
  const textoTicket = legible(ticket.html);
  comprobar(
    "el ticket dice fecha, número, cliente, cajero, líneas, descuento, total en USD y Bs, cómo pagó y que no es factura; y ofrece «Nueva venta»",
    ticket.status === 200 && ticket.html.includes("size: 80mm") && textoTicket.includes("VILLA REAL") && textoTicket.includes(numeroDeNota(ventaId)) && textoTicket.includes(cliente.nombre) &&
      textoTicket.includes("Carlos (prueba)") && textoTicket.includes("Descuento") && textoTicket.includes("TOTAL USD") && textoTicket.includes("TOTAL Bs") && textoTicket.includes("Efectivo en dólares") &&
      textoTicket.includes("Pago móvil") && textoTicket.includes("Gracias por su compra") && textoTicket.includes("No es una factura fiscal") && ticket.html.includes(`/admin/ventas?vendida=${clave}`),
  );
  const fichaDespues = legible((await pagina(ficha)).html);
  comprobar("la venta y sus dos abonos salen en la ficha del cliente, con la referencia del pago móvil", fichaDespues.includes(`/admin/ventas/${ventaId}/nota`) && fichaDespues.includes("Pago móvil") && fichaDespues.includes("1234"));
  const partesDelHistorial = {
    historial: fichaDespues.includes('id="historial"'),
    venta: fichaDespues.includes(`id="venta-${ventaId}"`),
    detalle: fichaDespues.includes("Ver detalle") && fichaDespues.includes("Mozzarella"),
    aplicado: fichaDespues.includes("Se aplicó a") && /la nota N\.º \d{6} \(USD/.test(fichaDespues),
    caja: fichaDespues.includes(`Cobrado con la <a href="#venta-${ventaId}">nota ${numeroDeNota(ventaId)}</a>`),
    foto: fichaDespues.includes("Con foto de la nota") && fichaDespues.includes('loading="lazy"'),
  };
  comprobar(
    "historial: la venta con su detalle y su foto, y cada abono dice a qué nota fue y con qué venta se cobró en la caja",
    Object.values(partesDelHistorial).every(Boolean),
    JSON.stringify(partesDelHistorial),
  );
  const soloAbonos = legible((await pagina(`${ficha}?ver=abonos`)).html);
  comprobar(
    "historial: el filtro «Abonos» deja solo los abonos",
    /aria-current="true"[^>]*>Abonos /.test(soloAbonos) && /Abono<\/span> N\.º/.test(soloAbonos) && !soloAbonos.includes(`id="venta-${ventaId}"`),
  );
  comprobar("Ventas la marca como de la caja", (await pagina("/admin/ventas")).html.includes("· caja"));
  r = await mandar({});
  comprobar("la misma venta dos veces es una sola: vuelve a su nota", r.destino.includes("ya estaba registrada") && r.destino.includes(`/admin/ventas/${ventaId}/nota`) && (await consultar("select count(*) as n from ventas where clave_pos = ?", [clave]))[0].n == 1, r.destino);

  r = await mandar({ lineas: [mozzarella(2.2), huevos], modo: "credito", pagos: [] });
  const conLaMismaClave = idDe(r.destino);
  comprobar("la misma clave con otro carrito (el navegador volvió atrás) es una venta nueva, no «ya estaba»", Boolean(conLaMismaClave) && conLaMismaClave !== ventaId && r.destino.includes("Venta registrada"), r.destino);
  // Se borra en el momento: lo que sigue cuenta con el inventario y el saldo tal como estaban.
  if (conLaMismaClave) await enviar(`/admin/ventas/${conLaMismaClave}/eliminar`, 'name="id"', { id: String(conLaMismaClave) });

  // Paga una parte: lo demás queda en su cuenta.
  r = await mandar({ clave_pos: clave + "-parte", lineas: [mozzarella(3), huevos], pagos: [{ metodo: "efectivo_usd", monto_usd: 5 }], modo: "parte" });
  const parteId = idDe(r.destino);
  comprobar(
    "paga una parte: sale el ticket, lo pagado es un abono y el resto queda en la cuenta del cliente",
    Boolean(parteId) && r.destino.includes("formato=ticket") && r.destino.includes("Cobrados " + usd("5,00")) && r.destino.includes("Quedan " + usd("22,70") + " pendientes en la cuenta de " + cliente.nombre) && cerca(await saldoDe(cliente.id), saldoInicial + 22.7),
    `${r.destino} saldo ${await saldoDe(cliente.id)}`,
  );
  // Queda pendiente entera: sin pagos, a la nota.
  r = await mandar({ clave_pos: clave + "-credito", lineas: [mozzarella(4), huevos], pagos: [], modo: "credito", dias_credito: 15 });
  const creditoId = idDe(r.destino);
  const vence15 = new Date(Date.parse(hoyVet + "T00:00:00Z") + 15 * 86400000).toISOString().slice(0, 10).split("-").reverse().join("/");
  comprobar(
    "los días de crédito de esa nota se guardan con ella y mandan en su vencimiento",
    Boolean(creditoId) && (await consultar("select dias_credito from ventas where id = ?", [creditoId]))[0].dias_credito == 15 && r.destino.includes("vence el " + vence15) && legible((await pagina(`/admin/ventas/${creditoId}/nota`)).html).includes(vence15),
    `${r.destino} ${vence15}`,
  );
  comprobar("sin días escritos, la nota lleva los del cliente", parteId && (await consultar("select dias_credito from ventas where id = ?", [parteId]))[0].dias_credito === null);
  comprobar(
    "queda pendiente: va a la nota (no al ticket), sin pagos, y el saldo del cliente sube el total",
    Boolean(creditoId) && !r.destino.includes("formato=ticket") && r.destino.includes(`vendida=${clave}-credito`) && r.destino.includes("Quedan " + usd("35,40") + " pendientes") &&
      (await consultar("select count(*) as n from pagos where venta_id = ?", [creditoId]))[0].n == 0 && cerca(await saldoDe(cliente.id), saldoInicial + 22.7 + 35.4),
    `${r.destino} saldo ${await saldoDe(cliente.id)}`,
  );
  comprobar("la nota de una venta pendiente ofrece «Nueva venta» con su clave", (await pagina(r.destino)).html.includes(`/admin/ventas?vendida=${clave}-credito`));
  // Repetida hace un momento: se pregunta antes de guardar.
  r = await mandar({ clave_pos: clave + "-repetida", lineas: [mozzarella(4), huevos], pagos: [], modo: "credito" });
  comprobar("la misma venta otra vez (otra clave, hace un momento) pide confirmar", r.destino.includes("venta igual a esta") && r.destino.includes("confirmar=1") && !idDe(r.destino), r.destino);
  // El precio raro confirmado se guarda.
  r = await mandar({ clave_pos: clave + "-raro", lineas: [mozzarella(1, 1), huevos], pagos: [{ metodo: "efectivo_usd", monto_usd: 5.6 }], confirmar: true });
  const raroId = idDe(r.destino);
  comprobar("con «Lo escrito es correcto» marcado, el precio raro se guarda", Boolean(raroId) && r.destino.includes("Venta registrada"), r.destino);

  // Por entregar: con su día previsto, entra en el despacho.
  r = await mandar({ clave_pos: clave + "-despacho", lineas: [mozzarella(2.5), huevos], modo: "credito", pagos: [], entrega: "despacho", entrega_prevista: "" });
  comprobar("por entregar sin día previsto no se guarda", r.destino.includes("día previsto"), r.destino);
  r = await mandar({ clave_pos: clave + "-despacho", lineas: [mozzarella(2.5), huevos], modo: "credito", pagos: [], entrega: "despacho", entrega_prevista: hoyVet });
  const despachoId = idDe(r.destino);
  const [porEntregar] = despachoId ? await consultar("select por_entregar, entrega_prevista from ventas where id = ?", [despachoId]) : [null];
  comprobar("por entregar con su día: queda en el despacho", Boolean(despachoId) && r.destino.includes("en el despacho") && Number(porEntregar?.por_entregar) === 1 && porEntregar.entrega_prevista === hoyVet && (await pagina("/admin/despacho")).html.includes(`/admin/ventas/${despachoId}/nota`), r.destino);

  // Con tarjeta se cobra en bolívares a la tasa del día.
  r = await mandar({ clave_pos: clave + "-tarjeta", descuento_usd: 0, lineas: [mozzarella(1.5), huevos], pagos: [{ metodo: "tarjeta", monto_usd: 17.8 }] });
  const conTarjeta = idDe(r.destino);
  const [pagoTarjeta] = conTarjeta ? await consultar("select metodo, moneda, tasa from pagos where venta_id = ?", [conTarjeta]) : [null];
  comprobar("cobrar con tarjeta (nuevo método) se guarda en bolívares a la tasa", Boolean(conTarjeta) && pagoTarjeta?.metodo === "tarjeta" && pagoTarjeta.moneda === "VES" && cerca(Number(pagoTarjeta.tasa), Number(tasa)), r.destino);

  // El tope del inventario: no se vende más de lo que hay, salvo que se permita en Inventario.
  const muchos = { clave_pos: clave + "-tope", descuento_usd: 0, lineas: [mozzarella(999, 1)], pagos: [{ metodo: "efectivo_usd", monto_usd: 999 }], confirmar: true };
  r = await mandar(muchos);
  comprobar("vender más de lo que hay no se guarda, y dice qué hacer", r.destino.includes("la venta lleva 999 kg") && r.destino.includes("Permitir vender sin existencia"), r.destino);
  r = await enviar("/admin/inventario", 'name="permitir"', { permitir: "1" });
  comprobar("en Inventario se puede permitir vender sin existencia", r.destino.includes("puede vender aunque el inventario diga que no hay"), r.destino);
  // De contado en el local: no se deja nada pendiente, y la venta se guarda con «Local» delante del cajero.
  r = await mandar({ clave_pos: clave + "-local-credito", local: true, lineas: [mozzarella(2), huevos], modo: "credito", pagos: [] });
  comprobar("el contado en el local no se deja pendiente", r.destino.includes("Contado en el local") && !idDe(r.destino), r.destino);
  r = await mandar({ clave_pos: clave + "-local", local: true, descuento_usd: 0, lineas: [mozzarella(3.5)], pagos: [{ metodo: "efectivo_usd", monto_usd: 26.95 }] });
  const deLocal = idDe(r.destino);
  comprobar(
    "el contado en el local se guarda con «Local» delante del cajero",
    Boolean(deLocal) && (await consultar("select cajero from ventas where id = ?", [deLocal]))[0].cajero === "Local · Carlos (prueba)",
    r.destino,
  );

  r = await mandar(muchos);
  const sinTope = idDe(r.destino);
  comprobar("permitido, se guarda igual", Boolean(sinTope) && r.destino.includes("Venta registrada"), r.destino);
  await enviar("/admin/inventario", 'name="permitir"', { permitir: "0" });

  // Borrar una venta de la caja se lleva sus pagos: el saldo vuelve a donde estaba.
  const eliminar = await pagina(`/admin/ventas/${ventaId}/eliminar`);
  comprobar("la pantalla de eliminar avisa de los pagos que se van con la venta", eliminar.html.includes("los 2 pagos que se cobraron") && eliminar.html.includes("como antes de la venta"));
  r = await enviar(`/admin/ventas/${ventaId}/eliminar`, 'name="id"', { id: String(ventaId) });
  comprobar(
    "eliminar la venta de la caja borra también sus pagos",
    r.destino.includes("con los 2 pagos que se cobraron") && (await consultar("select count(*) as n from pagos where venta_id = ?", [ventaId]))[0].n == 0 && (await consultar("select count(*) as n from ventas where id = ?", [ventaId]))[0].n == 0,
    r.destino,
  );
  for (const id of [parteId, creditoId, raroId, despachoId, conTarjeta, sinTope].filter(Boolean)) await enviar(`/admin/ventas/${id}/eliminar`, 'name="id"', { id: String(id) });
  comprobar("borradas las ventas de la prueba, el saldo del cliente es el de antes", cerca(await saldoDe(cliente.id), saldoInicial), `${await saldoDe(cliente.id)} vs ${saldoInicial}`);
  const [precioEspecial] = await consultar("select id from precios_especiales where cliente_id = ? and producto_id = 2", [cliente.id]);
  r = await enviar(ficha, `name="id" value="${precioEspecial.id}"`, { id: String(precioEspecial.id), cliente_id: String(cliente.id) }, cookie, {}, ">Quitar<");
  comprobar("quitar el precio especial", r.destino.includes("Precio especial quitado") && (await consultar("select count(*) as n from precios_especiales where cliente_id = ?", [cliente.id]))[0].n == 0, r.destino);
  await enviar("/admin/codigos", 'name="clave" value="2"', { clave: "2", codigo_barras: "", sku: "", volver_a: "/admin/codigos" });
}

/**
 * «He olvidado la clave»: el enlace de un solo uso (aquí sale por la consola
 * del servidor), la clave nueva, que la de antes deja de valer y que las
 * sesiones de antes caducan. Al final se vuelve a la clave de .env.local.
 */
/** El costo del día en cada venta y el Reparto del mes: la ganancia de lo cobrado, por puntos. Solo en local. */
async function probarReparto() {
  const hoyVet = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
  const mes = hoyVet.slice(0, 7);
  const [antes] = await consultar("select costo_usd from productos where id = 2");
  escribirEnLocal("update productos set costo_usd = 7.6 where id = 2");
  const [mostrador] = await consultar("select id from clientes where nombre = 'Mostrador' and telefono = ''");
  const venta = JSON.stringify({
    clave_pos: `reparto-${Date.now()}`,
    cliente_id: mostrador.id,
    fecha: hoyVet,
    cajero: "",
    descuento_usd: 0,
    nota: "",
    modo: "ahora",
    entrega: "ahora",
    entrega_prevista: "",
    confirmar: true,
    confirmar_nota: true,
    // A más del doble de la lista (con «lo escrito es correcto»): así deja ganancia aunque otras ventas de la prueba se hicieran por debajo del costo.
    lineas: [{ clave: "2", producto_id: 2, variante_id: null, nombre: "Mozzarella", unidad: "kg", cantidad: 1, precio_usd: 30, piezas: null }],
    pagos: [{ metodo: "efectivo_usd", monto_usd: 30 }],
  });
  let r = await enviar("/admin/ventas", 'name="venta"', { venta, foto: fotoFirmada() });
  const ventaId = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  const [linea] = ventaId ? await consultar("select costo_unitario_usd from venta_lineas where venta_id = ?", [ventaId]) : [];
  comprobar("la venta guarda el costo del día de cada línea (la mozzarella, a 7,60)", cerca(Number(linea?.costo_unitario_usd), 7.6), `${r.destino} ${JSON.stringify(linea)}`);
  escribirEnLocal("update productos set costo_usd = ? where id = 2", [antes.costo_usd]);
  const [luego] = ventaId ? await consultar("select costo_unitario_usd from venta_lineas where venta_id = ?", [ventaId]) : [];
  comprobar("si el costo cambia después, la venta sigue con el de su día", cerca(Number(luego?.costo_unitario_usd), 7.6), JSON.stringify(luego));

  const p = await pagina(`/admin/reparto?mes=${mes}`);
  const texto = legible(p.html);
  comprobar(
    `el reparto del mes: lo vendido, lo cobrado, la ganancia, lo de cada uno y el resumen para WhatsApp (${p.ms} ms)`,
    p.status === 200 && texto.includes("Ganancia de lo cobrado") && texto.includes("Lo que le toca a cada uno") && texto.includes("Mi hermano") && p.html.includes("https://wa.me/?text="),
    String(p.status),
  );
  comprobar("lo que deja cada producto, con el costo de su día", texto.includes("Lo que deja cada producto") && texto.includes("Mozzarella"));

  r = await enviar(`/admin/reparto?mes=${mes}`, 'name="puntos_0"', { mes, nombre_0: "Papá", puntos_0: "" });
  comprobar("unas partes a medias no se guardan y dicen qué falta", r.destino.includes("le faltan los puntos"), r.destino);
  r = await enviar(`/admin/reparto?mes=${mes}`, 'name="puntos_0"', { mes, nombre_0: "Fondo de previsión", puntos_0: "2", nombre_1: "Yo", puntos_1: "6", nombre_2: "Mi hermano", puntos_2: "2" });
  comprobar("las partes se guardan, con sus puntos de cada 10", r.destino.includes("Partes guardadas") && r.destino.includes("Mi hermano, 2 de 10"), r.destino);
  const conPartes = legible((await pagina(`/admin/reparto?mes=${mes}`)).html);
  comprobar("el resumen dice lo de cada uno con sus puntos", conPartes.includes("Mi hermano (2 de 10)") && conPartes.includes("Yo (6 de 10)"), conPartes.match(/<pre[^>]*>([\s\S]*?)<\/pre>/)?.[1] ?? "sin mensaje");

  r = await enviar(`/admin/reparto?mes=${mes}`, 'name="concepto"', { mes, concepto: "Comisión de prueba", monto_usd: "0,50" });
  comprobar("lo que se paga antes de repartir se anota en su mes", r.destino.includes("Anotado: Comisión de prueba"), r.destino);
  const [descuento] = await consultar("select id, mes, monto_usd from reparto_descuentos where concepto = 'Comisión de prueba'");
  const conDescuento = legible((await pagina(`/admin/reparto?mes=${mes}`)).html);
  comprobar("y el reparto lo resta antes de repartir", descuento?.mes === mes && cerca(Number(descuento?.monto_usd), 0.5) && conDescuento.includes("Después de restar") && conDescuento.includes("Comisión de prueba"));
  r = await enviar(`/admin/reparto?mes=${mes}`, `name="id" value="${descuento?.id}"`, { id: String(descuento?.id), mes });
  comprobar("y se quita", r.destino.includes("Quitado") && (await consultar("select count(*) as n from reparto_descuentos"))[0].n === 0, r.destino);
}

async function probarListaDeCompra() {
  let p = await pagina("/admin/compra");
  comprobar(
    `la lista de compra, vacía, con su formulario para agregar (${p.ms} ms)`,
    p.status === 200 && legible(p.html).includes("La lista está vacía") && p.html.includes('name="precio_usd"'),
    String(p.status),
  );
  let r = await enviar("/admin/compra", 'name="precio_usd"', { nombre: "Algo", categoria: "inventado", donde: "", precio_usd: "", nota: "" });
  comprobar("un tipo que no es de la lista no se guarda", r.destino.includes("Elige de qué tipo es") && (await consultar("select count(*) as n from lista_compra"))[0].n === 0, r.destino);
  r = await enviar("/admin/compra", 'name="precio_usd"', { nombre: "Guantes de prueba", categoria: "desechables", donde: "PRODISA", precio_usd: "3,5", nota: "caja de 100" });
  const [a] = await consultar("select id, listo, precio_usd, categoria, donde from lista_compra where nombre = 'Guantes de prueba'");
  comprobar(
    "se agrega a la lista, con su tipo, dónde y precio",
    r.destino.includes("Agregado a la lista") && a?.categoria === "desechables" && a?.donde === "PRODISA" && cerca(Number(a?.precio_usd), 3.5) && Number(a?.listo) === 0,
    `${r.destino} ${JSON.stringify(a)}`,
  );
  p = await pagina("/admin/compra?ver=proveedor");
  comprobar("por proveedor, con su grupo y lo que falta", legible(p.html).includes("PRODISA") && legible(p.html).includes("1 por comprar") && legible(p.html).includes("Faltan 1 de 1"));

  r = await enviar("/admin/compra?solo=faltan", `name="id" value="${a?.id}"`, { id: String(a?.id), grupo: "g-desechables-y-empaques", solo: "faltan" });
  comprobar("tocarlo lo tacha, y vuelve a la lista como estaba", Number((await consultar("select listo from lista_compra where id = ?", [a?.id]))[0]?.listo) === 1 && r.destino.includes("/admin/compra?solo=faltan"), r.destino);
  p = await pagina("/admin/compra?solo=faltan");
  comprobar("«Lo que falta» esconde lo tachado", !legible(p.html).includes("Guantes de prueba") && legible(p.html).includes("No falta nada"));

  r = await enviar("/admin/compra?confirmar=destachar", "Sí, destachar todo", {});
  comprobar("«Destachar todo», después de preguntar, la deja como nueva", r.destino.includes("1 destachados") && Number((await consultar("select listo from lista_compra where id = ?", [a?.id]))[0]?.listo) === 0, r.destino);
  r = await enviar(`/admin/compra?editar=1&quitar=${a?.id}`, "Sí, quitar", { id: String(a?.id), nombre: "Guantes de prueba", editar: "1" });
  comprobar("y se quita, después de preguntar", r.destino.includes("Quitado de la lista: Guantes de prueba") && (await consultar("select count(*) as n from lista_compra"))[0].n === 0, r.destino);
}

async function probarFacturas() {
  let p = await pagina("/admin/facturas");
  comprobar(
    `la pantalla de facturas, con el libro de ventas y los ajustes (${p.ms} ms)`,
    p.status === 200 && p.html.includes("Libro de ventas") && p.html.includes('name="iva_pct"') && p.html.includes('name="facturas_desde"'),
    String(p.status),
  );
  let r = await enviar("/admin/facturas", 'name="iva_pct"', { iva_pct: "16", facturas_desde: "100" });
  comprobar("los ajustes se guardan: la alícuota y desde qué número se numera", r.destino.includes("Ajustes guardados") && (await consultar("select valor from ajustes where clave = 'facturas_desde'"))[0]?.valor === "100", r.destino);
  comprobar("los huevos nacen exentos de IVA y la mozzarella gravada", (await consultar("select iva from productos where id = 3"))[0]?.iva === "exento" && (await consultar("select iva from productos where id = 2"))[0]?.iva === "general");
  comprobar("la ficha del producto dice si lleva IVA", (await pagina("/admin/productos/3")).html.includes('name="iva"'));

  // Un cliente con RIF, y el mostrador, que no lo tiene.
  const [cliente] = await consultar("select id, nombre from clientes where telefono <> '' order by id limit 1");
  escribirEnLocal("update clientes set cedula_rif = 'J-12345678-9' where id = ?", [cliente.id]);
  const [mostrador] = await consultar("select id from clientes where nombre = 'Mostrador' and telefono = ''");
  const hoyVet = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
  const clave = `factura-${Date.now()}`;
  const ventaDeCaja = (cambios) =>
    JSON.stringify({
      clave_pos: clave,
      cliente_id: cliente.id,
      fecha: hoyVet,
      cajero: "",
      descuento_usd: 0,
      nota: "",
      modo: "ahora",
      entrega: "despacho",
      entrega_prevista: hoyVet,
      dias_credito: null,
      confirmar: false,
      confirmar_nota: false,
      facturar: true,
      lineas: [
        { clave: "2", producto_id: 2, variante_id: null, nombre: "Mozzarella", unidad: "kg", cantidad: 2, precio_usd: 7.7, piezas: null },
        { clave: "3", producto_id: 3, variante_id: null, nombre: "Huevos", unidad: "carton", cantidad: 1, precio_usd: 6.25, piezas: null },
      ],
      pagos: [{ metodo: "efectivo_usd", monto_usd: 21.65 }],
      ...cambios,
    });
  const mandar = (cambios) => enviar("/admin/ventas", 'name="venta"', { venta: ventaDeCaja(cambios) });
  const facturaDe = (destino) => Number(destino.match(/\/admin\/facturas\/(\d+)/)?.[1]);
  const ventaDe = (destino) => Number(destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);

  // En la caja, «Emitir factura» en el mostrador pide la cédula y el nombre de quien compra; con un cliente con RIF, sale la factura con su ticket.
  const ventasAntes = Number((await consultar("select count(*) as n from ventas"))[0].n);
  r = await mandar({ cliente_id: mostrador.id, clave_pos: clave + "-m", lineas: [{ clave: "3", producto_id: 3, variante_id: null, nombre: "Huevos", unidad: "carton", cantidad: 1, precio_usd: 6.25, piezas: null }], pagos: [{ metodo: "efectivo_usd", monto_usd: 6.25 }] });
  comprobar(
    "facturar en el mostrador sin la cédula y el nombre de quien compra: la caja los pide y no guarda nada",
    r.destino.includes("cédula (o el RIF) y el nombre de quien compra") && Number((await consultar("select count(*) as n from ventas"))[0].n) === ventasAntes,
    r.destino,
  );
  r = await mandar({ cliente_id: mostrador.id, clave_pos: clave + "-m", comprador: { documento: "J-40806430", nombre: "Alguien" }, lineas: [{ clave: "3", producto_id: 3, variante_id: null, nombre: "Huevos", unidad: "carton", cantidad: 1, precio_usd: 6.25, piezas: null }], pagos: [{ metodo: "efectivo_usd", monto_usd: 6.25 }] });
  comprobar("un RIF sin su último número no vale: la caja lo dice", r.destino.includes("le falta el último número"), r.destino);
  r = await mandar({});
  const facturaId = facturaDe(r.destino);
  const [factura] = facturaId ? await consultar("select * from facturas where id = ?", [facturaId]) : [null];
  const ventaId = factura ? Number(factura.venta_id) : 0;
  comprobar(
    `la caja guarda la venta y emite su factura, numerada desde el 100, con el IVA desglosado (${r.ms} ms)`,
    r.destino.includes("formato=ticket") && r.destino.includes("Factura N.º 000100 emitida") && factura?.tipo === "factura" && Number(factura?.numero) === 100 && factura?.estado === "emitida" &&
      cerca(Number(factura.exento_usd), 6.25) && cerca(Number(factura.base_imponible_usd), 13.28) && cerca(Number(factura.iva_usd), 2.12) && cerca(Number(factura.total_usd), 21.65) && Number(factura.iva_pct) === 16 && factura.hora.length >= 4,
    `${r.destino} ${JSON.stringify(factura)}`,
  );
  const lineas = factura ? JSON.parse(factura.lineas) : [];
  const clienteGuardado = factura ? JSON.parse(factura.cliente) : {};
  comprobar("la factura guarda una foto de la venta: las líneas con su IVA, el cliente con su RIF y el emisor", lineas.length === 2 && lineas[1].iva === "exento" && cerca(lineas[0].base_usd, 13.28) && clienteGuardado.cedula_rif === "J-12345678-9" && JSON.parse(factura?.emisor ?? "{}").rif);
  p = await pagina(`/admin/facturas/${facturaId}?formato=ticket`);
  let ticket = legible(p.html);
  comprobar("el ticket de la factura (80 mm)", p.status === 200 && ticket.includes("FACTURA") && ticket.includes("N.º 000100") && ticket.includes("Base imponible") && ticket.includes("Huevos (E)"), String(p.status));
  p = await pagina(`/admin/facturas/${facturaId}`);
  const carta = legible(p.html);
  comprobar(
    "la factura en tamaño carta: número, control pendiente, cliente con RIF, (E) en lo exento, IVA y totales",
    p.status === 200 && carta.includes("N.º 000100") && carta.includes("pendiente de la imprenta digital") && carta.includes("J-12345678-9") && carta.includes("Huevos (E)") && carta.includes("IVA 16 %") && carta.includes(usd("13,28")) && carta.includes(usd("2,12")) && carta.includes(usd("21,65")) && carta.includes("Enviar por WhatsApp"),
    String(p.status),
  );
  const nota = legible((await pagina(`/admin/ventas/${ventaId}/nota`)).html);
  comprobar("la nota de entrega enlaza su factura y ya no ofrece facturar", nota.includes("Factura N.º 000100") && !nota.includes(">Facturar<"));
  comprobar("Ventas enseña la factura de cada venta", (await pagina("/admin/ventas")).html.includes(`/admin/facturas/${facturaId}`));
  // Una venta de mostrador sin factura: su nota sí tiene «Facturar», y con su formulario se prueba a facturar la otra a mano.
  r = await mandar({ cliente_id: mostrador.id, clave_pos: clave + "-m", facturar: false, lineas: [{ clave: "3", producto_id: 3, variante_id: null, nombre: "Huevos", unidad: "carton", cantidad: 1, precio_usd: 6.25, piezas: null }], pagos: [{ metodo: "efectivo_usd", monto_usd: 6.25 }] });
  const ventaMostrador = ventaDe(r.destino);
  comprobar("una venta de mostrador sin pedir factura se guarda como siempre y su nota ofrece «Facturar»", Boolean(ventaMostrador) && (await pagina(`/admin/ventas/${ventaMostrador}/nota`)).html.includes(">Facturar<"), r.destino);
  r = await enviar(`/admin/ventas/${ventaMostrador}/nota`, 'name="venta_id"', { venta_id: String(ventaId), volver_a: `/admin/ventas/${ventaId}/nota`, formato: "" }, cookie, {}, ">Facturar<");
  comprobar("una venta con factura vigente no se factura dos veces, ni mandando la acción a mano", r.destino.includes("ya tiene la factura"), `${r.status} ${r.destino}`);

  // El número de control, cuando llega de la imprenta digital.
  r = await enviar(`/admin/facturas/${facturaId}`, 'name="numero_control"', { id: String(facturaId), numero_control: "00-00000123", volver_a: `/admin/facturas/${facturaId}` });
  comprobar("el número de control se anota en la factura", r.destino.includes("00-00000123 guardado") && (await pagina(`/admin/facturas/${facturaId}`)).html.includes("N.º de control 00-00000123"), r.destino);

  // El libro de ventas del mes.
  const respuesta = await fetch(`${base}/admin/facturas/libro?mes=${hoyVet.slice(0, 7)}`, { headers: { cookie } });
  const libro = Buffer.from(await respuesta.arrayBuffer()).toString("utf8");
  comprobar("el libro de ventas lleva la factura con su control, su RIF, su base y su IVA", respuesta.status === 200 && libro.includes("Fecha;Tipo;N.º;N.º de control;") && libro.includes("Factura;000100;00-00000123;") && libro.includes("J-12345678-9") && libro.includes("13,28") && libro.includes("2,12"), libro.slice(0, 300));

  // Mientras tenga factura, la venta no se borra; se anula con una nota de crédito.
  r = await enviar(`/admin/ventas/${ventaId}/eliminar`, 'name="id"', { id: String(ventaId) });
  comprobar("una venta con factura emitida no se borra: hay que anularla antes", r.destino.includes("anúlala primero") && (await consultar("select count(*) as n from ventas where id = ?", [ventaId]))[0].n === 1, r.destino);
  comprobar("la pantalla de anular explica y pide el motivo", (await pagina(`/admin/facturas/${facturaId}/anular`)).html.includes('name="motivo"'));
  r = await enviar(`/admin/facturas/${facturaId}/anular`, 'name="motivo"', { id: String(facturaId), motivo: "Prueba automática" });
  const notaCreditoId = facturaDe(r.destino);
  const [nc] = notaCreditoId ? await consultar("select tipo, numero, factura_id, total_usd, motivo from facturas where id = ?", [notaCreditoId]) : [null];
  comprobar(
    "anular emite una nota de crédito por el mismo importe y deja la factura anulada",
    r.destino.includes("anulada con la nota de crédito N.º 000001") && nc?.tipo === "nota_credito" && Number(nc.numero) === 1 && Number(nc.factura_id) === facturaId && cerca(Number(nc.total_usd), 21.65) && nc.motivo === "Prueba automática" &&
      (await consultar("select estado from facturas where id = ?", [facturaId]))[0].estado === "anulada",
    `${r.destino} ${JSON.stringify(nc)}`,
  );
  p = await pagina(`/admin/facturas/${notaCreditoId}`);
  comprobar("la nota de crédito dice qué factura anula", p.html.includes("NOTA DE CRÉDITO") && legible(p.html).includes("Anula la factura N.º 000100"));
  comprobar("la factura anulada lo enseña, con su sello", (await pagina(`/admin/facturas/${facturaId}`)).html.includes("ANULADA"));
  comprobar("el libro lleva la nota de crédito en negativo", (await (await fetch(`${base}/admin/facturas/libro?mes=${hoyVet.slice(0, 7)}`, { headers: { cookie } })).text()).includes("Nota de crédito;000001;;") );
  comprobar("la lista del mes enseña las dos", legible((await pagina("/admin/facturas")).html).includes("Nota de crédito N.º 000001"));

  // Anulada, la venta se puede facturar otra vez (con el número que sigue) y, anulada esa, borrar.
  // Dos toques a la vez en «Facturar» (o dos teléfonos): una sola factura, y sin gastar un número.
  const dosFacturas = await enviarDosVeces(`/admin/ventas/${ventaId}/nota`, 'name="venta_id"', { venta_id: String(ventaId), volver_a: `/admin/ventas/${ventaId}/nota`, formato: "" }, ">Facturar<");
  r = dosFacturas.find((x) => x.destino.includes("emitida")) ?? dosFacturas[0];
  const segunda = facturaDe(r.destino);
  comprobar("desde la nota se vuelve a facturar, con el número que sigue", r.destino.includes("Factura N.º 000101 emitida") && Number((await consultar("select numero from facturas where id = ?", [segunda]))[0]?.numero) === 101, r.destino);
  comprobar(
    "dos «Facturar» a la vez de la misma venta hacen una sola factura",
    dosFacturas.filter((x) => x.destino.includes("emitida")).length === 1 && Number((await consultar("select count(*) as n from facturas where venta_id = ? and tipo = 'factura' and estado = 'emitida'", [ventaId]))[0].n) === 1,
    dosFacturas.map((x) => x.destino).join(" | "),
  );
  const dosAnulaciones = await enviarDosVeces(`/admin/facturas/${segunda}/anular`, 'name="motivo"', { id: String(segunda), motivo: "" });
  r = dosAnulaciones.find((x) => x.destino.includes("nota de crédito N.º")) ?? dosAnulaciones[0];
  comprobar("la segunda nota de crédito sigue su propia numeración", r.destino.includes("nota de crédito N.º 000002"), r.destino);
  comprobar(
    "anular dos veces a la vez la misma factura deja una sola nota de crédito",
    Number((await consultar("select count(*) as n from facturas where tipo = 'nota_credito' and factura_id = ?", [segunda]))[0].n) === 1,
    dosAnulaciones.map((x) => x.destino).join(" | "),
  );
  comprobar("los ajustes ya no dejan cambiar desde qué número se numera", (await enviar("/admin/facturas", 'name="iva_pct"', { iva_pct: "16", facturas_desde: "5" })).destino.includes("numeración sigue sola"));

  // En el mostrador, la nota pide la cédula y el nombre de quien compra; sin ellos no hay factura.
  const facturarNota = (id, campos) => enviar(`/admin/ventas/${id}/nota`, 'name="venta_id"', { venta_id: String(id), volver_a: "", formato: "", ...campos }, cookie, {}, ">Facturar<");
  comprobar("la nota de una venta de mostrador pide la cédula y el nombre para facturar", Boolean(ventaMostrador) && (await pagina(`/admin/ventas/${ventaMostrador}/nota`)).html.includes('name="nombre_comprador"'));
  r = ventaMostrador ? await facturarNota(ventaMostrador, { documento: "", nombre_comprador: "" }) : { destino: "" };
  comprobar("facturar en el mostrador sin la cédula y el nombre no emite nada y lo dice", r.destino.startsWith(`/admin/ventas/${ventaMostrador}/nota?error=`) && r.destino.includes("nombre de quien compra"), r.destino);
  r = ventaMostrador ? await facturarNota(ventaMostrador, { documento: "v-12.345.678", nombre_comprador: "  Ana   Pérez " }) : { destino: "" };
  const facturaMostrador = facturaDe(r.destino);
  const [deMostrador] = facturaMostrador ? await consultar("select cliente from facturas where id = ?", [facturaMostrador]) : [null];
  const compradorEnFactura = deMostrador ? JSON.parse(deMostrador.cliente) : {};
  comprobar(
    "con la cédula y el nombre, la factura del mostrador sale a nombre de quien compra, con su cédula como va en la factura",
    r.destino.includes("Factura N.º 000102 emitida") && compradorEnFactura.nombre === "Ana Pérez" && compradorEnFactura.cedula_rif === "V-12345678",
    `${r.destino} ${JSON.stringify(compradorEnFactura)}`,
  );
  comprobar(
    "quien compró con factura queda guardado, y la caja lo reconoce por su cédula",
    (await consultar("select nombre from compradores where clave = 'V-12345678'"))[0]?.nombre === "Ana Pérez" && (await pagina("/admin/ventas")).html.includes("Ana Pérez"),
  );

  // En la caja: el mostrador, entregado en el momento sin foto de nota, con la cédula de alguien que ya compró y su factura.
  r = await mandar({
    cliente_id: mostrador.id,
    clave_pos: clave + "-c",
    entrega: "ahora",
    entrega_prevista: "",
    // Es igual a la venta de mostrador de arriba (los mismos huevos): la caja preguntaría si es repetida.
    confirmar: true,
    comprador: { documento: "12345678", nombre: "Ana Pérez" },
    lineas: [{ clave: "3", producto_id: 3, variante_id: null, nombre: "Huevos", unidad: "carton", cantidad: 1, precio_usd: 6.25, piezas: null }],
    pagos: [{ metodo: "efectivo_usd", monto_usd: 6.25 }],
  });
  const facturaCaja = facturaDe(r.destino);
  const [deCaja] = facturaCaja ? await consultar("select cliente, venta_id from facturas where id = ?", [facturaCaja]) : [null];
  comprobar(
    "en el mostrador se vende y se factura en la caja sin foto de nota (paga y se lo lleva), a nombre de quien compra",
    r.destino.includes("Entregada en el mostrador") && r.destino.includes("Factura N.º 000103 emitida") && JSON.parse(deCaja?.cliente ?? "{}").cedula_rif === "V-12345678",
    r.destino,
  );
  const ventaCaja = deCaja ? Number(deCaja.venta_id) : 0;

  // Los números de control de los que faltan, de una vez.
  p = await pagina("/admin/facturas/control");
  comprobar(
    "«Números de control» enseña los documentos que los esperan, cada uno con su casilla",
    p.status === 200 && p.html.includes(`name="control_${facturaCaja}"`) && p.html.includes('name="desde"') && !p.html.includes(`name="control_${facturaId}"`),
    String(p.status),
  );
  comprobar("Facturas enlaza la pantalla de los números de control", (await pagina("/admin/facturas")).html.includes("/admin/facturas/control"));
  r = await enviar("/admin/facturas/control", `name="control_${facturaCaja}"`, { [`control_${facturaCaja}`]: "00-00000123" });
  comprobar(
    "un número de control que ya tiene otra factura no se guarda, y dice cuál",
    r.destino.includes("ya lo tiene la factura N.º 000100") && (await consultar("select numero_control from facturas where id = ?", [facturaCaja]))[0].numero_control === "",
    r.destino,
  );
  r = await enviar(`/admin/facturas/${facturaCaja}`, 'name="numero_control"', { id: String(facturaCaja), numero_control: "00-00000123", volver_a: `/admin/facturas/${facturaCaja}` });
  comprobar("tampoco desde la factura", r.destino.includes("ya lo tiene la factura N.º 000100"), r.destino);
  r = await enviar("/admin/facturas/control", `name="control_${facturaCaja}"`, { [`control_${facturaCaja}`]: " 00-00000200 " });
  comprobar("uno escrito a mano se guarda, y los vacíos siguen pendientes", r.destino.includes("Número de control guardado") && (await consultar("select numero_control from facturas where id = ?", [facturaCaja]))[0].numero_control === "00-00000200", r.destino);
  const faltan = await consultar("select id from facturas where numero_control = '' order by fecha, hora, id");
  r = await enviar("/admin/facturas/control", 'name="desde"', { desde: "00-00000998" });
  const puestos = await consultar(`select numero_control from facturas where id in (${faltan.map(() => "?").join(", ") || "0"}) order by fecha, hora, id`, faltan.map((f) => f.id));
  comprobar(
    "«Ponerlos seguidos» da a cada uno el siguiente, en el orden en que se emitieron, con sus ceros",
    faltan.length >= 2 && r.destino.includes(`${faltan.length} números de control guardados`) && puestos[0].numero_control === "00-00000998" && puestos[2]?.numero_control === "00-00001000",
    `${r.destino} ${JSON.stringify(puestos)}`,
  );
  comprobar("sin pendientes, la pantalla lo dice", legible((await pagina("/admin/facturas/control")).html).includes("Todos los documentos tienen su número de control"));

  // Se limpia: las facturas de prueba se anulan, las ventas se borran (ya sin factura vigente) y las existencias vuelven.
  for (const f of [facturaMostrador, facturaCaja]) if (f) await enviar(`/admin/facturas/${f}/anular`, 'name="motivo"', { id: String(f), motivo: "Prueba automática" });
  for (const id of [ventaId, ventaMostrador, ventaCaja]) if (id) await enviar(`/admin/ventas/${id}/eliminar`, 'name="id"', { id: String(id) });
  comprobar("las ventas de la prueba se borran al terminar", (await consultar("select count(*) as n from ventas where id in (?, ?, ?)", [ventaId, ventaMostrador || 0, ventaCaja || 0]))[0].n === 0);
  escribirEnLocal("update clientes set cedula_rif = '' where id = ?", [cliente.id]);
  escribirEnLocal("delete from compradores where clave = 'V-12345678'");
}

async function probarLibroDeCompras() {
  const hoyVet = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
  const mes = hoyVet.slice(0, 7);
  let p = await pagina("/admin/facturas/compras");
  comprobar(`el libro de compras abre, con su formulario (${p.ms} ms)`, p.status === 200 && p.html.includes('name="total_bs"') && p.html.includes("Libro de compras (Excel)"));
  comprobar("Facturas enlaza el libro de compras", (await pagina("/admin/facturas")).html.includes("/admin/facturas/compras"));
  const anotar = (campos) =>
    enviar("/admin/facturas/compras", 'name="total_bs"', { fecha: hoyVet, proveedor: "El Drago de prueba", rif: "j408064308", numero: "A-123", numero_control: "00-123", exento_bs: "", base_bs: "1.000,00", iva_bs: "160,00", total_bs: "1.160,00", tasa: "", nota: "", ...campos });
  let r = await anotar({ total_bs: "1.300,00" });
  comprobar("si lo exento, la base y el IVA no suman el total, no se anota y lo dice", r.destino.includes("suman 1.160,00"), r.destino);
  r = await anotar({});
  let compras = await consultar("select * from facturas_compra where numero = 'A-123'");
  comprobar("la factura se anota, con el RIF del proveedor escrito como va en el libro", r.destino.includes("Anotada") && compras.length === 1 && compras[0].rif === "J-40806430-8" && cerca(Number(compras[0].iva_bs), 160), `${r.destino} ${JSON.stringify(compras)}`);
  r = await anotar({ numero_control: "00-124" });
  compras = await consultar("select * from facturas_compra where numero = 'A-123'");
  comprobar("la misma factura anotada otra vez se corrige, no se repite", r.destino.includes("Corregida") && compras.length === 1 && compras[0].numero_control === "00-124", r.destino);

  // Al cargar una factura en la lista del detal con su número, entra sola en el libro, con la base y el IVA de sus líneas.
  r = await enviar("/admin/detal", 'id="lineas"', { proveedor: "Cecosesola de prueba", fecha_compra: hoyVet, tasa_compra: "896,12", categoria: "viveres", lineas: "12 x 500,00 Jugo del libro de prueba 200 ml (G)", numero_factura: "C-9", numero_control: "", rif_proveedor: "" });
  const [delDetal] = await consultar("select * from facturas_compra where numero = 'C-9'");
  comprobar(
    "una factura cargada en el detal con su número entra en el libro de compras: base 6.000, IVA 960, total 6.960",
    r.destino.includes("Entra en el libro de compras") && delDetal?.origen === "detal" && cerca(Number(delDetal.base_bs), 6000) && cerca(Number(delDetal.iva_bs), 960) && cerca(Number(delDetal.total_bs), 6960),
    `${r.destino} ${JSON.stringify(delDetal)}`,
  );

  const respuesta = await fetch(`${base}/admin/facturas/compras/libro?mes=${mes}`, { headers: { cookie } });
  const libro = Buffer.from(await respuesta.arrayBuffer()).toString("utf8");
  comprobar(
    "el libro de compras para Excel lleva cada factura con su RIF, su número, su control, lo exento, la base y el IVA",
    respuesta.status === 200 && libro.includes("Fecha;Proveedor;RIF;") && libro.includes("El Drago de prueba;J-40806430-8;A-123;00-124;1160,00;0,00;1000,00;16;160,00") && libro.includes("Cecosesola de prueba;;C-9;"),
    libro.slice(0, 400),
  );
  p = await pagina(`/admin/facturas/compras?mes=${mes}`);
  comprobar("la pantalla del mes enseña las dos facturas y su IVA", p.html.includes("A-123") && p.html.includes("C-9") && p.html.includes("IVA pagado"));

  // El IVA del mes: el de las ventas menos el de las compras (160 + 960 de las dos de arriba), en Facturas y para Excel.
  const iva = await fetch(`${base}/admin/facturas/iva`, { headers: { cookie } });
  const ivaCsv = Buffer.from(await iva.arrayBuffer()).toString("utf8");
  const filaDelMes = ivaCsv.split("\r\n").find((l) => l.includes(";") && !l.startsWith("﻿Mes") && l.split(";")[8] === "1120,00");
  comprobar("el IVA mes a mes para el contador lleva el crédito fiscal de las compras del mes", iva.status === 200 && ivaCsv.includes("IVA de las compras (crédito) Bs") && Boolean(filaDelMes), ivaCsv.slice(0, 500));
  p = await pagina(`/admin/facturas?mes=${mes}`);
  comprobar("Facturas enseña el IVA del mes y las ventas sin factura", legible(p.html).includes("IVA de las compras") && legible(p.html).includes("sin factura"));
  comprobar("el IVA mes a mes no se descarga sin sesión", (await fetch(`${base}/admin/facturas/iva`, { redirect: "manual" })).status !== 200);

  // Se limpia: las facturas de prueba salen del libro y el jugo de la lista.
  for (const f of await consultar("select id from facturas_compra where numero in ('A-123', 'C-9')")) {
    await enviar(`/admin/facturas/compras?mes=${mes}`, 'title="Quita esta factura del libro', { id: String(f.id), volver_a: `/admin/facturas/compras?mes=${mes}` });
  }
  comprobar("una factura de compra se quita del libro", (await consultar("select count(*) as n from facturas_compra where numero in ('A-123', 'C-9')"))[0].n === 0);
  escribirEnLocal("delete from lista_detal where nombre = 'Jugo del libro de prueba 200 ml'");
}

async function probarCostosUnidos() {
  // Un producto de la lista del detal unido a su artículo de Villa Real: los dos con el mismo costo.
  const hoyVet = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
  const cargar = (costo) => enviar("/admin/detal", 'id="costos_lineas"', { proveedor: "El Drago", fecha_compra: hoyVet, categoria: "charcuteria", unidad: "kg", lineas: `Mozzarella unida de prueba ${costo}` });
  let r = await cargar("6,00");
  const [detal] = await consultar("select id from lista_detal where nombre = 'Mozzarella unida de prueba'");
  comprobar("los costos de prueba entran en la lista del detal", Boolean(detal), r.destino);
  if (!detal) return;
  // La mozzarella del catálogo, con un margen conocido; lo de antes se guarda para dejarla como estaba.
  const [variante] = await consultar("select id, costo_usd, precio_usd from variantes where producto_id = 2 order by id limit 1");
  const [antes] = await consultar("select costo_usd, margen_pct, precio_usd from productos where id = 2");
  escribirEnLocal("update productos set margen_pct = 25 where id = 2");
  const clave = variante ? `2-${variante.id}` : "2";
  const costoYPrecio = async () =>
    variante ? (await consultar("select costo_usd, precio_usd from variantes where id = ?", [variante.id]))[0] : (await consultar("select costo_usd, precio_usd from productos where id = 2"))[0];

  const p = await pagina(`/admin/detal/${detal.id}`);
  comprobar("la ficha del detal ofrece unirlo a su artículo de Villa Real", p.html.includes('name="articulo"') && p.html.includes(`value="${clave}"`));
  r = await enviar(`/admin/detal/${detal.id}`, 'name="articulo"', { id: String(detal.id), articulo: clave });
  let ahora = await costoYPrecio();
  comprobar(
    "al unirlo, el artículo de Villa Real toma el mismo costo y rehace su precio al mayor con su margen (6,00 + 25 % = 7,50)",
    r.destino.includes("tienen el mismo costo") && cerca(Number(ahora.costo_usd), 6) && cerca(Number(ahora.precio_usd), 7.5),
    `${r.destino} ${JSON.stringify(ahora)}`,
  );
  r = await cargar("6,40");
  ahora = await costoYPrecio();
  comprobar(
    "al cargar un costo nuevo en el detal, cambia también en Villa Real, y el aviso lo dice",
    r.destino.includes("En Villa Real, el mismo costo") && cerca(Number(ahora.costo_usd), 6.4) && cerca(Number(ahora.precio_usd), 8),
    `${r.destino} ${JSON.stringify(ahora)}`,
  );
  comprobar("la ficha del producto de Villa Real dice de dónde le viene el costo", (await pagina("/admin/productos/2")).html.includes("Su costo viene de la lista del detal"));
  r = await enviar(`/admin/detal/${detal.id}`, 'name="articulo"', { id: String(detal.id), articulo: "" });
  comprobar("se puede desunir: cada uno vuelve a llevar su costo", r.destino.includes("ya no está unido") && (await consultar("select producto_id from lista_detal where id = ?", [detal.id]))[0].producto_id === null, r.destino);

  // Se deja todo como estaba.
  escribirEnLocal("update productos set costo_usd = ?, margen_pct = ?, precio_usd = ? where id = 2", [antes.costo_usd, antes.margen_pct, antes.precio_usd]);
  if (variante) escribirEnLocal("update variantes set costo_usd = ?, precio_usd = ? where id = ?", [variante.costo_usd, variante.precio_usd, variante.id]);
  escribirEnLocal("delete from lista_detal where id = ?", [detal.id]);
}

async function probarCombosEnLaCaja() {
  // Al abrir la caja, los diecisiete combos del detal entran en su catálogo: ocultos en la web, con el precio del detal de hoy.
  let p = await pagina("/admin/ventas");
  const combos = await consultar("select id, nombre, activo, borrador, sku from productos where combo_detal is not null order by id");
  comprobar(
    "la caja crea los diecisiete combos del detal, ocultos en la web, con su número de SKU",
    combos.length === 17 && combos.every((c) => Number(c.activo) === 0 && Number(c.borrador) === 0) && combos.some((c) => c.sku === "COMBO-3" && c.nombre === "Combo jamón de espalda + mozzarella"),
    JSON.stringify(combos.slice(0, 3)),
  );
  comprobar("la caja ofrece los combos", p.html.includes("Combo jamón de espalda + mozzarella") && p.html.includes("Combos del detal"));
  // Las etiquetas de las bandejas, con el código de barras de su número.
  const etiquetas = await pagina("/admin/combos/etiquetas?c_espalda-mozzarella=3&c_solidario=0");
  comprobar(
    "las etiquetas de las bandejas: las que se pidan de cada combo, con su número y su código de barras",
    etiquetas.status === 200 && (etiquetas.html.match(/Código de barras COMBO-3"/g) ?? []).length === 3 && !etiquetas.html.includes("Código de barras COMBO-10\"") && etiquetas.html.includes("<rect"),
    String(etiquetas.status),
  );
  // Abrir la caja otra vez no los duplica.
  await pagina("/admin/ventas");
  comprobar("abrir la caja otra vez no los duplica", Number((await consultar("select count(*) as n from productos where combo_detal is not null"))[0].n) === 16);
  // No salen en la web al mayor, y no se pueden publicar.
  p = await pagina("/productos?q=combo");
  comprobar("los combos del detal no salen en la web al mayor", p.status === 200 && !p.html.includes("Combo jamón de espalda + mozzarella"));
  const combo = combos.find((c) => c.sku === "COMBO-3");
  const publicar = await enviar(`/admin/productos/${combo.id}`, 'name="activo"', { id: String(combo.id), activo: "1" });
  comprobar(
    "un combo no se publica aunque se pulse «Publicar»: lo dice y sigue oculto",
    publicar.destino.includes("no se publica en la web") && Number((await consultar("select activo from productos where id = ?", [combo.id]))[0].activo) === 0,
    publicar.destino,
  );

  // Se vende en el mostrador como cualquier artículo: al precio que se escriba si su lista no lo tiene, entregado en el momento.
  const [mostrador] = await consultar("select id from clientes where nombre = 'Mostrador' and telefono = ''");
  const hoyVet = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
  const venta = JSON.stringify({
    clave_pos: `combo-${Date.now()}`,
    cliente_id: mostrador.id,
    fecha: hoyVet,
    cajero: "",
    descuento_usd: 0,
    nota: "",
    modo: "ahora",
    entrega: "ahora",
    entrega_prevista: "",
    dias_credito: null,
    confirmar: true,
    confirmar_nota: false,
    facturar: false,
    lineas: [{ clave: String(combo.id), producto_id: combo.id, variante_id: null, nombre: combo.nombre, unidad: "unidad", cantidad: 2, precio_usd: 3.13, piezas: null }],
    pagos: [{ metodo: "efectivo_usd", monto_usd: 6.26 }],
  });
  const r = await enviar("/admin/ventas", 'name="venta"', { venta });
  const ventaId = Number(r.destino.match(/\/admin\/ventas\/(\d+)\/nota/)?.[1]);
  comprobar("un combo se vende en la caja: dos combos, cobrados, con su nota", Boolean(ventaId) && r.destino.includes("Venta registrada"), r.destino);
  if (ventaId) {
    comprobar("la nota nombra el combo", (await pagina(`/admin/ventas/${ventaId}/nota`)).html.includes("Combo jamón de espalda + mozzarella"));
    await enviar(`/admin/ventas/${ventaId}/eliminar`, 'name="id"', { id: String(ventaId) });
  }
}

async function probarListaDetal() {
  const formatoBs = new Intl.NumberFormat("es-VE", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const subirA = (n, paso) => Math.round(Math.ceil(Math.round((n / paso) * 1e6) / 1e6) * paso * 100) / 100;
  const tasaDeHoy = Number((await consultar("select valor from ajustes where clave = 'tasa_bs'"))[0]?.valor);
  const hoyVet = new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);

  let p = await pagina("/admin/detal");
  comprobar(
    `la lista del detal tiene su pantalla, con cargar factura, agregar, reglas y el enlace (${p.ms} ms)`,
    p.status === 200 &&
      p.html.includes('id="lineas"') &&
      p.html.includes('id="costos_lineas"') &&
      p.html.includes('name="margen_mayor_pct"') &&
      p.html.includes("Crear el enlace") &&
      p.html.includes("Lista del detal"),
    String(p.status),
  );

  // Una factura: dos líneas que se entienden (una gravada y otra exenta) y una sin (E) ni (G).
  let r = await enviar("/admin/detal", 'id="lineas"', {
    proveedor: "Cecosesola",
    fecha_compra: hoyVet,
    tasa_compra: "896,12",
    categoria: "viveres",
    lineas: "12 x 447,59 Jugo Natulac Pera 200 ml (G)\n6x Bs 875,00 Maíz de Cotufa El Maizalito 400 g (E)\n6 x 760,00 Sal Bahía 1 kg",
  });
  comprobar(
    "una factura se carga: lo que entiende entra y lo que no, se dice",
    r.destino.includes("Factura cargada") && r.destino.includes("2 productos nuevos") && r.destino.includes("No entendí esta línea") && r.destino.includes("Sal Bahía"),
    r.destino,
  );
  const [jugo] = await consultar("select * from lista_detal where nombre = 'Jugo Natulac Pera 200 ml'");
  comprobar("el producto guarda su costo sin IVA, que es gravado, la tasa y el proveedor", jugo?.costo_bs === 447.59 && jugo.iva === "general" && jugo.tasa_compra === 896.12 && jugo.proveedor === "Cecosesola", JSON.stringify(jugo));

  // El jugo: 447,59 + 16 % = 519,20 Bs, a 896,12 son 0,5794 $, + 20 % = 0,6953 → 0,70 $; en Bs, a la tasa de hoy, de 5 en 5.
  const jugoBs = `Bs ${formatoBs.format(subirA(0.7 * tasaDeHoy, 5))}`;
  p = await pagina("/admin/detal");
  comprobar("la lista dice el precio al detal en dólares (IVA y 20 %, subido al centavo) y en bolívares de hoy (de 5 en 5)", legible(p.html).includes("0,70") && legible(p.html).includes(jugoBs), jugoBs);

  // La misma factura otra vez, con otro precio: no se duplica, toma el costo nuevo.
  r = await enviar("/admin/detal", 'id="lineas"', { proveedor: "Cecosesola", fecha_compra: hoyVet, tasa_compra: "896,12", categoria: "viveres", lineas: "12 x 500,00 jugo natulac pera 200 ml (G)" });
  comprobar(
    "lo que ya está en la lista no se duplica: toma el costo nuevo",
    r.destino.includes("1 con el costo al día") && (await consultar("select count(*) as n, max(costo_bs) as c from lista_detal where nombre = 'Jugo Natulac Pera 200 ml' collate nocase"))[0].c === 500,
    r.destino,
  );

  // Una factura más vieja, cargada tarde: no pisa el costo de hoy; queda como la compra anterior y la lista dice cuánto cambió.
  const haceDias = (n) => new Date(Date.parse(hoyVet) - n * 86400000).toISOString().slice(0, 10);
  r = await enviar("/admin/detal", 'id="lineas"', { proveedor: "Cecosesola", fecha_compra: haceDias(10), tasa_compra: "896,12", categoria: "viveres", lineas: "12 x 400,00 Jugo Natulac Pera 200 ml (G)" });
  const [conAnterior] = await consultar("select costo_bs, fecha_compra, costo_usd_anterior, fecha_compra_anterior from lista_detal where nombre = 'Jugo Natulac Pera 200 ml'");
  comprobar(
    "una factura más vieja no pisa el costo más nuevo: queda como la compra anterior",
    r.destino.includes("compra más nueva") && conAnterior.costo_bs === 500 && conAnterior.fecha_compra === hoyVet && cerca(conAnterior.costo_usd_anterior, (400 * 1.16) / 896.12) && conAnterior.fecha_compra_anterior === haceDias(10),
    `${r.destino} ${JSON.stringify(conAnterior)}`,
  );
  p = await pagina("/admin/detal");
  comprobar("la lista avisa de lo que cambió más de un 10 % de costo, con cuánto", legible(p.html).includes("Un producto cambió de costo") && legible(p.html).includes("+25 %"), "");
  r = await enviar("/admin/detal", 'id="lineas"', { proveedor: "Cecosesola", fecha_compra: haceDias(20), tasa_compra: "896,12", categoria: "viveres", lineas: "12 x 300,00 Jugo Natulac Pera 200 ml (G)" });
  comprobar(
    "una factura más vieja que las dos guardadas no cambia nada",
    r.destino.includes("sin cambio") && cerca((await consultar("select costo_usd_anterior from lista_detal where nombre = 'Jugo Natulac Pera 200 ml'"))[0].costo_usd_anterior, (400 * 1.16) / 896.12),
    r.destino,
  );

  // Las reglas: margen, mayor y redondeo; después se dejan como estaban.
  r = await enviar("/admin/detal", 'name="redondeo_bs"', { margen_pct: "25", margen_mayor_pct: "10", redondeo_bs: "10" });
  const reglas = Object.fromEntries((await consultar("select clave, valor from ajustes where clave like 'detal_%'")).map((f) => [f.clave, f.valor]));
  comprobar("las reglas se guardan: margen al detal, al mayor y redondeo", r.destino.includes("Reglas guardadas") && reglas.detal_margen_pct === "25" && reglas.detal_margen_mayor_pct === "10" && reglas.detal_redondeo_bs === "10", JSON.stringify(reglas));
  p = await pagina("/admin/detal");
  comprobar("con margen al mayor, la lista enseña el precio al mayor", p.html.includes(">Al mayor<"));
  r = await enviar("/admin/detal", 'name="redondeo_bs"', { margen_pct: "20", margen_mayor_pct: "", redondeo_bs: "5" });
  comprobar("sin margen al mayor no hay precio al mayor", (await consultar("select count(*) as n from ajustes where clave = 'detal_margen_mayor_pct'"))[0].n === 0 && !(await pagina("/admin/detal")).html.includes(">Al mayor<"));

  // A mano, con su precio en dólares (la charcutería); y el mismo nombre otra vez manda a su ficha.
  r = await enviar("/admin/detal", 'name="precio_mayor_usd"', { nombre: "Queso amarillo de prueba", categoria: "charcuteria", unidad: "kg", precio_usd: "7,70", precio_mayor_usd: "", costo_bs: "", iva: "general", tasa_compra: "", margen_pct: "" });
  const [queso] = await consultar("select * from lista_detal where nombre = 'Queso amarillo de prueba'");
  comprobar("un producto se agrega a mano con su precio en dólares, por kilo", r.destino.includes("agregado a la lista") && queso?.precio_usd === 7.7 && queso.unidad === "kg" && queso.costo_bs === null, r.destino);
  r = await enviar("/admin/detal", 'name="precio_mayor_usd"', { nombre: "queso AMARILLO de prueba", categoria: "charcuteria", unidad: "kg", precio_usd: "8" });
  comprobar("el mismo nombre otra vez no se duplica: lleva a su ficha", r.destino.startsWith(`/admin/detal/${queso.id}?error=`), r.destino);
  r = await enviar("/admin/detal", 'name="precio_mayor_usd"', { nombre: "Sin precio", categoria: "viveres", unidad: "unidad" });
  comprobar("sin costo ni precio no se agrega", r.destino.includes("error=") && (await consultar("select count(*) as n from lista_detal where nombre = 'Sin precio'"))[0].n === 0, r.destino);
  r = await enviar("/admin/detal", 'name="precio_mayor_usd"', { nombre: "Costo sin IVA elegido", categoria: "charcuteria", unidad: "kg", costo_usd: "5", iva: "" });
  comprobar("con costo hay que decir si se le suma el IVA", r.destino.includes("error=") && r.destino.includes("IVA"), r.destino);
  r = await enviar("/admin/detal", 'name="precio_mayor_usd"', { nombre: "Dos costos", categoria: "charcuteria", unidad: "kg", costo_usd: "5", costo_bs: "4000", iva: "exento" });
  comprobar("el costo va en dólares o en bolívares, no en los dos", r.destino.includes("error=") && r.destino.includes("no los dos"), r.destino);

  // La charcutería: los costos en dólares, como los cobra el proveedor; al detal el costo entre 0,80 y al mayor, más un 10 %.
  p = await pagina("/admin/detal");
  comprobar(
    "las reglas de la charcutería salen puestas: el costo entre 0,80 al detal y más un 10 % al mayor",
    p.html.includes('name="charcuteria_divisor"') && p.html.includes('value="0,80"') && /name="charcuteria_mayor_pct"[^>]*value="10"|value="10"[^>]*name="charcuteria_mayor_pct"/.test(p.html),
    "",
  );
  r = await enviar("/admin/detal", 'id="costos_lineas"', {
    proveedor: "El Drago",
    fecha_compra: haceDias(5),
    categoria: "charcuteria",
    unidad: "kg",
    lineas: "Jamón de espalda de prueba 4,00\nSalchichas de prueba 1 kg 3,10 c/u\nEsto no tiene costo",
  });
  const [jamon] = await consultar("select * from lista_detal where nombre = 'Jamón de espalda de prueba'");
  const [salchichas] = await consultar("select * from lista_detal where nombre = 'Salchichas de prueba 1 kg'");
  comprobar(
    "los costos en dólares se cargan por kilo o por unidad, sin tasa; lo que no se entiende, se dice",
    r.destino.includes("Costos cargados") &&
      r.destino.includes("2 productos nuevos") &&
      r.destino.includes("Esto no tiene costo") &&
      jamon?.costo_usd === 4 &&
      jamon.costo_bs === null &&
      jamon.tasa_compra === null &&
      jamon.iva === "exento" &&
      jamon.unidad === "kg" &&
      jamon.categoria === "charcuteria" &&
      salchichas?.unidad === "unidad",
    `${r.destino} ${JSON.stringify(jamon)}`,
  );
  r = await enviar("/admin/detal", 'id="costos_lineas"', { proveedor: "El Drago", fecha_compra: hoyVet, categoria: "charcuteria", unidad: "kg", lineas: "jamón de espalda de prueba $5,20" });
  const [jamonHoy] = await consultar("select costo_usd, costo_usd_anterior, fecha_compra_anterior from lista_detal where id = ?", [jamon.id]);
  comprobar(
    "un costo nuevo en dólares pone al día el que había y guarda el anterior",
    r.destino.includes("1 con el costo al día") && jamonHoy.costo_usd === 5.2 && jamonHoy.costo_usd_anterior === 4 && jamonHoy.fecha_compra_anterior === haceDias(5),
    `${r.destino} ${JSON.stringify(jamonHoy)}`,
  );
  // 5,20 entre 0,80 = 6,50 al detal; 5,20 más un 10 % = 5,72 al mayor.
  const jamonBs = `Bs ${formatoBs.format(subirA(6.5 * tasaDeHoy, 5))}`;
  const jamonMayorBs = `Bs ${formatoBs.format(subirA(5.72 * tasaDeHoy, 5))}`;
  p = await pagina("/admin/detal");
  comprobar(
    "la charcutería: al detal el costo entre 0,80 y al mayor el costo más un 10 %, y avisa de lo que subió",
    legible(p.html).includes("6,50") && legible(p.html).includes(jamonBs) && legible(p.html).includes("5,72") && p.html.includes(">Al mayor<") && legible(p.html).includes("+30 %"),
    `${jamonBs} ${jamonMayorBs}`,
  );
  p = await pagina(`/admin/detal/${jamon.id}`);
  comprobar("la ficha de la charcutería dice de dónde sale cada precio", legible(p.html).includes("entre 0,80") && legible(p.html).includes("más el 10 %") && p.html.includes('name="costo_usd"'));
  r = await enviar("/admin/detal", 'name="redondeo_bs"', { margen_pct: "20", margen_mayor_pct: "", charcuteria_divisor: "3", charcuteria_mayor_pct: "10", redondeo_bs: "5" });
  comprobar("un divisor que no tiene sentido no se guarda", r.destino.includes("error=") && r.destino.includes("0,80"), r.destino);
  r = await enviar("/admin/detal", 'name="redondeo_bs"', { margen_pct: "20", margen_mayor_pct: "", charcuteria_divisor: "0,75", charcuteria_mayor_pct: "", redondeo_bs: "5" });
  let reglasCharcuteria = Object.fromEntries((await consultar("select clave, valor from ajustes where clave like 'detal_charcuteria%'")).map((f) => [f.clave, f.valor]));
  p = await pagina("/admin/detal");
  comprobar(
    "las reglas de la charcutería se cambian: otro divisor y, vacío, sin precio al mayor",
    r.destino.includes("Reglas guardadas") &&
      reglasCharcuteria.detal_charcuteria_divisor === "0.75" &&
      reglasCharcuteria.detal_charcuteria_mayor_pct === "" &&
      legible(p.html).includes("6,94") &&
      !p.html.includes(">Al mayor<"),
    JSON.stringify(reglasCharcuteria),
  );
  r = await enviar("/admin/detal", 'name="redondeo_bs"', { margen_pct: "20", margen_mayor_pct: "", charcuteria_divisor: "80", charcuteria_mayor_pct: "10", redondeo_bs: "5" });
  reglasCharcuteria = Object.fromEntries((await consultar("select clave, valor from ajustes where clave like 'detal_charcuteria%'")).map((f) => [f.clave, f.valor]));
  comprobar("el divisor se puede escribir como 80 y queda 0,80", reglasCharcuteria.detal_charcuteria_divisor === "0.8" && reglasCharcuteria.detal_charcuteria_mayor_pct === "10", JSON.stringify(reglasCharcuteria));

  // La ficha: sus cuentas de hoy y cambiar el margen propio.
  p = await pagina(`/admin/detal/${jugo.id}`);
  comprobar("cada producto tiene su ficha con su precio de hoy", p.status === 200 && p.html.includes("Su precio de hoy") && p.html.includes('name="margen_pct"'));
  r = await enviar(`/admin/detal/${jugo.id}`, 'name="precio_mayor_usd"', {
    id: String(jugo.id),
    nombre: "Jugo Natulac Pera 200 ml",
    categoria: "viveres",
    unidad: "unidad",
    costo_bs: "447,59",
    iva: "general",
    tasa_compra: "896,12",
    fecha_compra: hoyVet,
    margen_pct: "30",
    precio_usd: "",
    precio_mayor_usd: "",
    proveedor: "Cecosesola",
  });
  comprobar("la ficha guarda un margen propio y el costo", r.destino.includes("Guardado") && (await consultar("select margen_pct, costo_bs from lista_detal where id = ?", [jugo.id]))[0].margen_pct === 30, r.destino);

  // El enlace de la familia: sin clave, solo la lista, con los bolívares de hoy y sin costos.
  r = await enviar("/admin/detal", ">Crear el enlace<", {});
  const enlace = (await consultar("select valor from ajustes where clave = 'enlace_lista_detal'"))[0]?.valor;
  comprobar("se crea el enlace de la lista", r.destino.includes("Enlace creado") && /^[a-z2-9]{14}$/.test(enlace ?? ""), r.destino);
  // Con 30 %: 0,5794 × 1,3 = 0,7532 → 0,76 $.
  const jugoBs30 = `Bs ${formatoBs.format(subirA(0.76 * tasaDeHoy, 5))}`;
  let lista = await pagina(`/lista/${enlace}`, "");
  comprobar(
    "con el enlace, sin sesión, se ve la lista en bolívares de hoy y en dólares",
    lista.status === 200 && legible(lista.html).includes("Lista de precios") && legible(lista.html).includes(jugoBs30) && legible(lista.html).includes("0,76") && legible(lista.html).includes("Queso amarillo de prueba"),
    `${lista.status} ${jugoBs30}`,
  );
  r = await fetch(`${base}/lista/${enlace}/manifest.webmanifest`);
  const manifiestoLista = r.status === 200 ? await r.json().catch(() => ({})) : {};
  comprobar(
    "la lista es su propia app: su manifiesto abre en la lista, no en la portada, y la página lo enlaza",
    manifiestoLista.short_name === "Precios" &&
      manifiestoLista.start_url === `/lista/${enlace}` &&
      manifiestoLista.scope === `/lista/${enlace}` &&
      manifiestoLista.display === "standalone" &&
      lista.html.includes(`href="/lista/${enlace}/manifest.webmanifest"`) &&
      !lista.html.includes('href="/manifest.webmanifest"') &&
      lista.html.includes('name="apple-mobile-web-app-title" content="Precios"'),
    `${r.status} ${JSON.stringify(manifiestoLista).slice(0, 120)}`,
  );
  comprobar(
    "la lista se filtra mientras se escribe: cada fila lleva su texto y cada categoría se puede esconder",
    lista.html.includes('id="productos"') && /data-busca="Jugo Natulac[^"]*"/.test(lista.html) && lista.html.includes("data-grupo"),
  );
  comprobar("con un enlace que no es el de la lista no hay manifiesto", (await fetch(`${base}/lista/abcdefghjkmnpq/manifest.webmanifest`)).status === 404);
  comprobar(
    "la lista de la familia no enseña costos ni proveedores",
    !lista.html.includes("447,59") && !lista.html.includes("Cecosesola") && !lista.html.includes("El Drago") && !legible(lista.html).includes("5,20") && lista.html.includes("noindex"),
  );
  comprobar(
    "la lista de la familia enseña la charcutería al detal, sin el precio al mayor, y las pestañas de la charcutería y del mayor",
    legible(lista.html).includes(jamonBs) &&
      /USD\s6,50/.test(legible(lista.html)) &&
      !/USD\s5,72/.test(legible(lista.html)) &&
      lista.html.includes("precio=mayor") &&
      lista.html.includes("precio=charcuteria"),
    jamonBs,
  );
  lista = await pagina(`/lista/${enlace}?precio=mayor`, "");
  // (Los dólares van con su «USD»: la tasa de la prueba, 36,50, también dice «6,50».)
  const enLaDelMayor = ["Precios al mayor", /USD\s5,72/, jamonMayorBs, /USD\s6,50/, "Jugo Natulac"].map((t) => (typeof t === "string" ? legible(lista.html).includes(t) : t.test(legible(lista.html))));
  comprobar("la lista al mayor enseña solo lo que tiene precio al mayor, con ese precio", enLaDelMayor.join() === "true,true,true,false,false", `${jamonMayorBs} ${enLaDelMayor.join()}`);
  lista = await pagina(`/lista/${enlace}?precio=charcuteria`, "");
  const enLaCharcuteria = [/<h1[^>]*>Charcutería<\/h1>/, jamonBs, /USD\s6,50/, jamonMayorBs, /USD\s5,72/, "Jugo Natulac", 'name="precio" value="charcuteria"'].map((t) =>
    typeof t === "string" ? legible(lista.html).includes(t) || lista.html.includes(t) : t.test(legible(lista.html)) || t.test(lista.html),
  );
  comprobar(
    "la charcutería aparte enseña cada producto con su precio al detal y al mayor, y nada más; el buscador se queda en ella",
    enLaCharcuteria.join() === "true,true,true,true,true,false,true",
    enLaCharcuteria.join(),
  );
  // Los combos del detal, desglosados: con los productos del combo 3 en la lista, su pestaña.
  for (const [nombre, costo] of [
    ["Jamón de espalda Drago", "4,90"],
    ["Mozzarella", "7,60"],
  ]) {
    await enviar("/admin/detal", 'name="precio_mayor_usd"', { nombre, categoria: "charcuteria", unidad: "kg", costo_usd: costo, iva: "exento" });
  }
  comprobar("la lista de la familia tiene la pestaña de los combos", (await pagina(`/lista/${enlace}`, "")).html.includes("precio=combos"));
  lista = await pagina(`/lista/${enlace}?precio=combos`, "");
  // 4,90 ÷ 0,80 = 6,13 y 7,60 ÷ 0,80 = 9,50 el kilo; 200 g de cada uno: 1,226 + 1,90 = 3,126 → 3,13.
  const comboBs = `Bs ${formatoBs.format(subirA(3.13 * tasaDeHoy, 5))}`;
  const textoCombos = legible(lista.html);
  const enLosCombos = [
    /<h1[^>]*>Combos<\/h1>/.test(lista.html),
    textoCombos.includes("Combo jamón de espalda + mozzarella"),
    textoCombos.includes(comboBs),
    /USD\s3,13/.test(textoCombos),
    /200 g(<[^>]*>)*\s*Jamón de espalda Drago(<[^>]*>)*\s*·\s*USD\s6,13 el kilo/.test(textoCombos),
    /USD\s1,23/.test(textoCombos),
    /USD\s9,50 el kilo/.test(textoCombos),
    textoCombos.includes("Especiales") && textoCombos.includes("Combo perrero"),
    textoCombos.includes("Falta el precio de:"),
    !textoCombos.includes("4,90") && !textoCombos.includes("7,60"),
    lista.html.includes('name="precio" value="combos"'),
  ];
  comprobar("la pestaña de los combos: cada uno con lo que lleva, a cuánto está cada producto y lo que pone, y su precio de hoy, sin costos", enLosCombos.every(Boolean), `${comboBs} ${enLosCombos.join()}`);
  lista = await pagina(`/lista/${enlace}?precio=combos&q=perrero`, "");
  comprobar(
    "en los combos se busca por el nombre del combo o lo que lleva",
    legible(lista.html).includes("Combo perrero") && !legible(lista.html).includes("Combo jamón de espalda + mozzarella") && /data-busca="11 Combo perrero"/.test(lista.html),
  );
  lista = await pagina(`/lista/${enlace}?q=jugo`, "");
  comprobar("en la lista de la familia se busca sin tildes", legible(lista.html).includes("Jugo Natulac") && !legible(lista.html).includes("Maíz de Cotufa"));
  comprobar("un enlace que no es el de la lista da 404", (await pagina("/lista/abcdefghjkmnpq", "")).status === 404 && (await pagina("/lista/nada", "")).status === 404);

  // Esconder, quitar (con confirmación) y renovar el enlace.
  r = await enviar(`/admin/detal/${jugo.id}`, 'name="mostrar"', { id: String(jugo.id), mostrar: "0" });
  comprobar("un producto escondido no sale en la lista de la familia", r.destino.includes("Escondido") && !legible((await pagina(`/lista/${enlace}`, "")).html).includes("Jugo Natulac"), r.destino);
  r = await enviar(`/admin/detal/${jugo.id}`, 'name="confirmar"', { id: String(jugo.id) });
  comprobar("quitar sin marcar la casilla no quita nada", r.destino.includes("error=") && (await consultar("select count(*) as n from lista_detal where id = ?", [jugo.id]))[0].n === 1, r.destino);
  for (const f of await consultar("select id from lista_detal")) await enviar(`/admin/detal/${f.id}`, 'name="confirmar"', { id: String(f.id), confirmar: "si" });
  comprobar("con la casilla marcada, se quita", (await consultar("select count(*) as n from lista_detal"))[0].n === 0);
  r = await enviar("/admin/detal", 'name="renovar"', { renovar: "1" });
  comprobar(
    "al renovar el enlace, el anterior deja de funcionar, también su app",
    r.destino.includes("Enlace renovado") && (await pagina(`/lista/${enlace}`, "")).status === 404 && (await fetch(`${base}/lista/${enlace}/manifest.webmanifest`)).status === 404,
    r.destino,
  );
}

async function probarRecuperacion() {
  const olvide = await pagina("/admin/entrar/olvide", "");
  comprobar("«He olvidado la clave» tiene su pantalla, sin sesión", olvide.status === 200 && olvide.html.includes("Mandarme el enlace"));
  comprobar("la entrada enlaza con ella", (await pagina("/admin/entrar", "")).html.includes("/admin/entrar/olvide"));
  const desde = salidaServidor.length;
  let r = await enviar("/admin/entrar/olvide", 'name="pedir"', {}, "");
  await new Promise((espera) => setTimeout(espera, 500));
  const enlace = salidaServidor.slice(desde).match(/\[recuperacion\] (\S+)/)?.[1] ?? "";
  comprobar("pedirlo manda el enlace (aquí, a la consola) y lo dice", r.destino.includes("Enlace enviado") && enlace.includes("/admin/entrar/nueva?clave="), r.destino + " " + enlace);
  r = await enviar("/admin/entrar/olvide", 'name="pedir"', {}, "");
  comprobar("pedir otro enseguida no manda dos: pide esperar", r.destino.includes("hace un momento"), r.destino);
  const secreto = new URL(enlace).searchParams.get("clave") ?? "";
  comprobar("un enlace inventado no vale", (await pagina("/admin/entrar/nueva?clave=nada", "")).html.includes("ya no vale"));
  const nueva = await pagina(`/admin/entrar/nueva?clave=${secreto}`, "");
  comprobar("el enlace abre la pantalla de la clave nueva", nueva.status === 200 && nueva.html.includes('name="otra_vez"'), String(nueva.status));
  r = await enviar(`/admin/entrar/nueva?clave=${secreto}`, 'name="otra_vez"', { enlace: secreto, clave: "corta", otra_vez: "corta" }, "");
  comprobar("una clave corta no se acepta", r.destino.includes("al menos 8"), r.destino);
  r = await enviar(`/admin/entrar/nueva?clave=${secreto}`, 'name="otra_vez"', { enlace: secreto, clave: "clave-nueva-123", otra_vez: "clave-nueva-124" }, "");
  comprobar("dos claves distintas no se aceptan", r.destino.includes("no coinciden"), r.destino);
  r = await enviar(`/admin/entrar/nueva?clave=${secreto}`, 'name="otra_vez"', { enlace: secreto, clave: "clave-nueva-123", otra_vez: "clave-nueva-123" }, "");
  comprobar("la clave nueva se guarda y manda a entrar", r.destino.includes("Clave cambiada"), r.destino);
  comprobar("el enlace ya usado no vale más", (await pagina(`/admin/entrar/nueva?clave=${secreto}`, "")).html.includes("ya no vale"));
  const vieja = await enviar("/admin/entrar", 'name="clave"', { clave: env.ADMIN_CLAVE }, "");
  comprobar("la clave de antes ya no entra", vieja.destino.includes("no es correcta"), vieja.destino);
  const buena = await enviar("/admin/entrar", 'name="clave"', { clave: "clave-nueva-123" }, "");
  const galleta = buena.galleta.split(";")[0];
  comprobar(
    "la nueva entra, y la sesión de antes caducó",
    buena.destino.endsWith("/admin") && (await pagina("/admin", galleta)).status === 200 && (await pagina("/admin")).status !== 200,
    `${buena.destino} ${(await pagina("/admin")).status}`,
  );
  // Se vuelve a la clave de .env.local para lo que sigue (el servidor la recuerda unos segundos).
  escribirEnLocal("delete from ajustes where clave in ('clave_panel', 'recuperacion')");
  await new Promise((espera) => setTimeout(espera, 11000));
  comprobar("quitado el ajuste, vuelve a valer la clave de .env.local", (await pagina("/admin")).status === 200);
}

// ---------- Principal ----------

try {
  console.log(enProduccion ? `Probando ${base}, solo mirando` : "Probando en local con una base temporal");
  if (!enProduccion) await arrancarServidor();

  const web = await pagina("/", "");
  comprobar(
    `web pública (${web.ms} ms): «Todo para tu burger & pizzería», con sus categorías y sus productos`,
    web.status === 200 && /Todo para tu\s*<span>burger &amp; pizzer[ií]a<\/span>/.test(legible(web.html)) && web.html.includes("wa.me/584246343236") &&
      web.html.includes("Productos destacados") && web.html.includes('href="/productos"'),
  );

  const primera = web.html.match(/href="(\/producto\/\d+[a-z0-9-]*)"/)?.[1];
  const detalle = primera ? await pagina(primera, "") : null;
  comprobar("la página de un producto abre desde la portada", Boolean(detalle) && detalle.status === 200 && detalle.html.includes("Cómo comprar") && detalle.html.includes('aria-label="Estás en"'), String(primera));
  comprobar("la portada se presenta como proveedor para burger y pizza", !web.html.includes("Quesos y huevos") && legible(web.html).includes("Tu proveedor para burger &amp; pizza"));
  // Las páginas de la vitrina: todos los productos, cada familia, las ofertas y el carrito. Solo leer.
  const todos = await pagina("/productos", "");
  comprobar(
    "la página de todos los productos, con el buscador y las familias",
    todos.status === 200 && todos.html.includes('name="q"') && todos.html.includes('href="/categoria/') && (todos.html.match(/href="\/producto\/\d+-[a-z0-9-]+"/g) ?? []).length > 0,
  );
  const primeraFamilia = web.html.match(/href="(\/categoria\/[a-z0-9-]+)"/)?.[1];
  const deLaFamilia = primeraFamilia ? await pagina(primeraFamilia, "") : null;
  comprobar("una categoría abre desde la portada, con sus productos", Boolean(deLaFamilia) && deLaFamilia.status === 200 && deLaFamilia.html.includes('href="/producto/'), String(primeraFamilia));
  comprobar("una categoría que no existe da 404", (await pagina("/categoria/no-existe-esta", "")).status === 404);
  const ofertasWeb = await pagina("/ofertas", "");
  comprobar("la página de ofertas abre, con combos o diciendo que no hay", ofertasWeb.status === 200 && legible(ofertasWeb.html).includes("Ofertas y combos"));
  const carritoWeb = await pagina("/carrito", "");
  comprobar("la página del carrito abre y los buscadores no la guardan", carritoWeb.status === 200 && carritoWeb.html.includes("Tu pedido") && /<meta name="robots" content="noindex/.test(carritoWeb.html));
  const unaClave = todos.html.match(/href="\/producto\/(\d+)-/)?.[1] ?? "1";
  const respuestaCarrito = await fetch(base + `/api/carrito?claves=${unaClave},${encodeURIComponent("<script>")},99999999`);
  const datosCarrito = await respuestaCarrito.json().catch(() => ({}));
  comprobar(
    "el carrito pide los precios de hoy a la web, y lo raro lo descarta",
    respuestaCarrito.status === 200 && Array.isArray(datosCarrito.productos) && datosCarrito.productos.every((p) => p.clave === unaClave) && "tasa" in datosCarrito,
    JSON.stringify(datosCarrito).slice(0, 300),
  );
  // La página de una marca, si hay alguna publicada: se llega desde la de su producto.
  let rutaDeMarca = null;
  for (const ruta of [...new Set(web.html.match(/\/producto\/\d+[a-z0-9-]*/g) ?? [])]) {
    rutaDeMarca = (await pagina(ruta, "")).html.match(/href="(\/producto\/\d+[a-z0-9-]*\/\d+[a-z0-9-]*)"/)?.[1] ?? null;
    if (rutaDeMarca) break;
  }
  if (rutaDeMarca) {
    const deMarca = await pagina(rutaDeMarca, "");
    comprobar(
      "la página de una marca abre desde la de su producto, con su precio y su botón de pedir",
      deMarca.status === 200 && deMarca.html.includes(">Pedir por WhatsApp<") && deMarca.html.includes("Cómo comprar") && deMarca.html.includes('rel="canonical"'),
      rutaDeMarca,
    );
  }
  comprobar("una cuenta de cliente inventada da 404", (await pagina("/cuenta/abcdefghjkmnpq", "")).status === 404 && (await pagina("/cuenta/nada", "")).status === 404);

  await probarPresentacion(web);
  await probarEntrada();
  if (enProduccion) {
    await probarSinEscribir();
  } else {
    await probarPrecios();
    await probarNegocio();
    await probarResenas();
    await probarProveedores();
    await probarCartera();
    await probarInventario();
    await probarCatalogo();
    await probarAvisos();
    await probarCaja();
    await probarReparto();
    await probarListaDeCompra();
    await probarFacturas();
    await probarListaDetal();
    await probarCombosEnLaCaja();
    await probarCostosUnidos();
    await probarLibroDeCompras();
    await probarVitrina();
    await probarDelivery();
    await probarPedidosWeb();
    await probarBanco();
    await probarTareaDiaria();
    await probarRecuperacion();
    await probarFreno();
  }

  console.log(fallos === 0 ? "\nTODO OK" : `\n${fallos} FALLOS`);
} catch (error) {
  console.error("ERROR:", error instanceof Error ? error.message : error);
  if (salidaServidor) console.error(salidaServidor.slice(-1500));
  fallos++;
} finally {
  if (servidor) {
    servidor.kill();
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(servidor.pid), "/T", "/F"], { stdio: "ignore" });
  }
  setTimeout(() => {
    try {
      fs.rmSync(carpetaTemporal, { recursive: true, force: true });
    } catch {
      // En Windows el archivo puede seguir cogido un momento; el sistema lo limpia.
    }
    process.exit(fallos ? 1 : 0);
  }, 1500);
}
