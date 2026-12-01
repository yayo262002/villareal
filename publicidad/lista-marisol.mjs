// La lista de precios de Marisol, la vendedora, en PDF y en JPG (diseño en publicidad/lista-marisol.html), desde su texto:
//
//   node publicidad/lista-marisol.mjs                                    la más nueva de listas/marisol/
//   node publicidad/lista-marisol.mjs listas/marisol/lista-marisol-2026-12-01.txt
//
// El texto es el de siempre: «VILLA REAL · AL MAYOR — Lista de precios del 01/12/2026» en la primera línea, una línea por
// producto («Queso gouda · Mi Vallecito · el kilo · $13,56») y al final la nota. El PDF y el JPG quedan junto al texto, con
// su mismo nombre. Los precios no van al repositorio: lista-marisol-datos.js está en .gitignore.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const carpeta = path.join(aqui, "..", "listas", "marisol");
const texto =
  process.argv[2] ??
  path.join(
    carpeta,
    fs
      .readdirSync(carpeta)
      .filter((f) => /^lista-marisol-\d{4}-\d{2}-\d{2}\.txt$/.test(f))
      .sort()
      .at(-1),
  );

const lineas = fs.readFileSync(texto, "utf8").split(/\r?\n/).map((l) => l.trim());
const fecha = lineas[0].match(/(\d{2}\/\d{2}\/\d{4})/)?.[1];
if (!fecha) throw new Error(`La primera línea de ${texto} no dice la fecha.`);
const productos = [];
let nota = "Piezas completas y bolsas cerradas · Precios sujetos a cambios";
for (const linea of lineas.slice(1)) {
  const partes = linea.split(" · ");
  if (partes.length === 4 && /^\$\d/.test(partes[3])) {
    const [nombre, marca, unidad, precio] = partes;
    productos.push({ nombre, marca, porKilo: /kilo/i.test(unidad), precio: precio.slice(1) });
  } else if (/^Piezas|^Precios/.test(linea)) {
    nota = linea.replace(/\.\s*/g, " · ").replace(/ · $/, "");
  }
}
if (productos.length === 0) throw new Error(`No hay productos en ${texto}.`);

fs.writeFileSync(path.join(aqui, "lista-marisol-datos.js"), `// Lo escribe publicidad/lista-marisol.mjs. No va al repositorio.\nglobalThis.LISTA_MARISOL = ${JSON.stringify({ fecha, nota, productos }, null, 1)};\n`);
execFileSync(process.execPath, [path.join(aqui, "generar.mjs"), "lista-marisol"], { stdio: "inherit" });

const base = texto.replace(/\.txt$/, "");
for (const ext of ["pdf", "jpg"]) fs.renameSync(path.join(aqui, `lista-marisol.${ext}`), `${base}.${ext}`);
console.log(`${productos.length} productos → ${path.relative(process.cwd(), base)}.pdf y .jpg`);
