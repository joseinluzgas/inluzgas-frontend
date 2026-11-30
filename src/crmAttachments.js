const maxBytes = 10 * 1024 * 1024;
export const tiposAdjuntos = '.xlsx,.xls,.png,.jpg,.jpeg,.webp,.bmp';
const cupsPattern = /\bES\s*(?:\d\s*){16}[A-Z]\s*[A-Z](?:\s*[0-9][A-Z])?\b/gi;
const datePattern = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{4})\b/g;
const normalizar = valor => String(valor ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');

export function validarAdjunto(archivo) {
  if (!/\.(xlsx|xls|png|jpe?g|webp|bmp)$/i.test(archivo.name)) return 'Formato no compatible.';
  if (!archivo.size) return 'El archivo está vacío.';
  if (archivo.size > maxBytes) return 'El límite por archivo es de 10 MB.';
  return '';
}

export function datosEnTexto(texto) {
  const cups = [...new Set((texto.match(cupsPattern) || []).map(c => c.replace(/\s/g, '').toUpperCase().slice(0, 20)))];
  const fechas = [...new Set((texto.match(datePattern) || []).map(fecha => {
    const [a,b,c] = fecha.split(/[./-]/);
    const iso = a.length === 4 ? fecha : `${c}-${b.padStart(2, '0')}-${a.padStart(2, '0')}`;
    const valor = new Date(`${iso}T00:00:00Z`);
    return Number.isFinite(+valor) && valor.toISOString().slice(0, 10) === iso ? iso : '';
  }).filter(Boolean))].sort();
  return { cups, fechas };
}

export function resumirHojas(hojas) {
  const cups = new Set(), fechas = new Set(), nombres = new Set();
  const resumen = [];
  for (const {nombre, filas} of hojas) {
    const cabecera = filas.findIndex((fila, i) => i < 15 && fila.some(celda => /^(cliente|nombre(?: completo| del cliente)?|razon social|titular|datos)$/.test(normalizar(celda))));
    const columnasNombre = cabecera < 0 ? [] : filas[cabecera].flatMap((celda, i) => /^(cliente|nombre(?: completo| del cliente)?|razon social|titular|datos)$/.test(normalizar(celda)) ? [i] : []);
    for (const [i, fila] of filas.entries()) {
      for (const celda of fila) {
        const texto = celda instanceof Date && Number.isFinite(+celda) ? celda.toISOString().slice(0, 10) : String(celda ?? '');
        const extraido = datosEnTexto(texto);
        extraido.cups.forEach(c => cups.add(c));
        extraido.fechas.forEach(f => fechas.add(f));
      }
      if (i > cabecera) for (const columna of columnasNombre) {
        const valor = normalizar(fila[columna]);
        if (valor.length > 3) nombres.add(valor);
      }
    }
    resumen.push(`${nombre} · ${filas.length} filas con contenido`);
  }
  return { cups:[...cups], fechas:[...fechas].sort(), nombres:[...nombres], resumen };
}

export async function leerAdjunto(archivo, informar) {
  const error = validarAdjunto(archivo);
  if (error) throw new Error(error);
  if (/\.xlsx?$/i.test(archivo.name)) {
    const { read, utils } = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
    const libro = read(await archivo.arrayBuffer(), { cellDates: true });
    return resumirHojas(libro.SheetNames.map(nombre => ({ nombre, filas: utils.sheet_to_json(libro.Sheets[nombre], { header: 1, blankrows: false }) })));
  }
  const imagen = await createImageBitmap(archivo);
  const lienzo = document.createElement('canvas');
  try {
    const escala = Math.min(1, 3000 / Math.max(imagen.width, imagen.height));
    lienzo.width = Math.max(1, Math.round(imagen.width * escala));
    lienzo.height = Math.max(1, Math.round(imagen.height * escala));
    const contexto = lienzo.getContext('2d', { alpha:false });
    contexto.fillStyle = '#fff';
    contexto.fillRect(0, 0, lienzo.width, lienzo.height);
    contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  } finally {
    imagen.close();
  }
  const png = await new Promise((resolve,reject) => lienzo.toBlob(blob => blob ? resolve(blob) : reject(new Error('Imagen ilegible')), 'image/png'));
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('spa', 1, { logger: progreso => {
    if (progreso.status === 'recognizing text') informar(Math.round(progreso.progress * 100));
  }});
  try {
    const {data} = await worker.recognize(png);
    const texto = data.text.trim();
    return { ...datosEnTexto(texto), nombres:[], resumen:[texto ? 'Texto reconocido en la imagen' : 'No se detectó texto legible'], texto:texto.slice(0, 1400) };
  } finally {
    await worker.terminate();
  }
}

export function cruzarAdjuntos(adjuntos, contratos, clientes, nombreCliente, estadoContrato, soloRenovaciones = false) {
  const cups = new Set(adjuntos.flatMap(a => a.cups));
  const nombres = new Set(adjuntos.flatMap(a => a.nombres));
  const idsPorNombre = new Map();
  for (const cliente of clientes) {
    const nombre = normalizar(cliente.razon_social);
    if (nombres.has(nombre)) idsPorNombre.set(nombre, idsPorNombre.has(nombre) ? null : cliente.id);
  }
  const clienteIds = new Set([...idsPorNombre.values()].filter(Boolean));
  const resultados = contratos.filter(ct => {
    if (soloRenovaciones && !ct.fecha_renovacion) return false;
    const clave = ct.cups?.replace(/\s/g,'').toUpperCase().slice(0,20);
    return cups.has(clave) || clienteIds.has(ct.cliente_id);
  });
  if (soloRenovaciones) resultados.sort((a,b) => a.fecha_renovacion.localeCompare(b.fecha_renovacion));
  return {
    texto: resultados.length ? `${resultados.length} contratos localizados en el CRM${resultados.length > 30 ? ' · se muestran 30' : ''}.` : 'No se localizaron contratos por CUPS o nombre exacto.',
    filas: resultados.slice(0,30).map(ct => ({tipo:'contrato', id:ct.id, nombre:nombreCliente(ct.cliente_id), detalle:ct.cups, estado:estadoContrato(ct), fecha:ct.fecha_renovacion})),
  };
}
