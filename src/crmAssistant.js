export const ejemplosAsistente = [
  "Busca cliente Ana María Herrero",
  "Estado del contrato de Ana María Herrero",
  "Renovaciones de diciembre",
  "Contratos con vencimiento la primera semana de diciembre",
  "Tickets abiertos",
  "Crea un ticket para Ana María Herrero: Revisar factura",
  "Alta de contrato para Ana María Herrero",
  "Renueva el contrato de Ana María Herrero",
];

const meses = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const ordenSemanas = ['primera', 'segunda', 'tercera', 'cuarta', 'quinta'];
const normalizar = (texto = '') => String(texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const coincide = (texto, consulta) => normalizar(consulta).split(/\s+/).every(palabra => normalizar(texto).includes(palabra));
const limpiar = texto => texto.trim().replace(/[?!.]+$/, '').trim();
const mensaje = texto => ({ texto });
const accion = (texto, etiqueta, modal) => ({ texto, accion: { etiqueta, modal } });
const listar = (filas, entidad, preparar) => ({
  texto: filas.length ? `Encontré ${filas.length} ${entidad}.${filas.length > 30 ? ' Muestro los primeros 30.' : ''}` : `No encontré ${entidad} para esa búsqueda.`,
  filas: filas.slice(0, 30).map(preparar),
});

export function resolverPeticion(peticion, datos) {
  const original = limpiar(peticion);
  const texto = normalizar(original).replace(/^[¿¡]+/, '')
    .replace(/^(?:por favor[,]?\s+)?(?:(?:puedes|podrias|quiero que)\s+)?/, '')
    .replace(/^(?:muestrame|mostrar|dime|dame|busca(?:me|r)?|consulta(?:r)?|lista(?:r)?|ver|revisa(?:r)?)\s+/, '');
  const { clientes, contratos, tickets, nombreCliente, estadoContrato, elegibleRenovacion } = datos;
  const clienteCoincide = (cliente, consulta) => coincide(cliente.razon_social, consulta) ||
    [cliente.nif, cliente.cif].some(doc => doc && normalizar(doc) === normalizar(consulta));
  const buscarClientes = consulta => clientes.filter(cliente => clienteCoincide(cliente, consulta));
  const buscarContratos = consulta => {
    const cups = consulta.match(/\bES\d{16}[A-Z]{2}(?:\d[A-Z])?\b/i)?.[0]?.slice(0, 20).toUpperCase();
    if (cups) return contratos.filter(ct => ct.cups?.replace(/\s/g, '').toUpperCase().slice(0, 20) === cups);
    return contratos.filter(ct => coincide(nombreCliente(ct.cliente_id), consulta));
  };
  const filaContrato = ct => ({ tipo: 'contrato', id: ct.id, nombre: nombreCliente(ct.cliente_id), detalle: ct.cups,
    estado: estadoContrato(ct), fecha: ct.fecha_renovacion });

  if (/\b(?:borra(?:r|me)?|elimina(?:r|me)?|cancela(?:r|me)?|reasigna(?:r|me)?)\b/.test(texto)) {
    return mensaje('Este asistente todavía no ejecuta borrados, cancelaciones ni reasignaciones. Puedes gestionar esas operaciones desde la ficha correspondiente.');
  }
  if (/^(?:actualiz\w* (?:los )?estados|sincroniz\w*(?: (?:estados|contratos|cartera|integraciones))?)$/.test(texto)) {
    return datos.puedeSincronizar
      ? { texto: 'Puedes ejecutar la actualización de las integraciones configuradas. El CRM te pedirá confirmación y mostrará el progreso.', accion: { etiqueta: 'Actualizar estados', sincronizar: true } }
      : mensaje('Tu rol no tiene permiso para actualizar las integraciones.');
  }

  const alta = texto.match(/^(?:(?:crea\w*|alta(?: de)?|registra\w*|abre|nuevo|nueva)\s+(?:un[ao]?\s+)?)(cliente|contrato|ticket)\b(.*)$/);
  if (alta) {
    const entidad = alta[1];
    const modal = `nuevo${entidad[0].toUpperCase()}${entidad.slice(1)}`;
    const resto = original.slice(original.length - alta[2].length).trim().replace(/^(?:para|a nombre de|de)\s+/i, '');
    if (entidad === 'cliente' || !resto) {
      return accion(`He preparado el formulario de ${entidad}. Revisa los campos y guarda cuando esté completo.`, `Abrir formulario de ${entidad}`, { t: modal, abiertoDesdeAsistente: true, nombreInicial: resto });
    }
    const separador = resto.indexOf(':');
    const consulta = separador < 0 ? resto : resto.slice(0, separador).trim();
    const asunto = separador < 0 ? '' : resto.slice(separador + 1).trim();
    return listar(buscarClientes(consulta), 'clientes', cliente => ({
      tipo: 'cliente', id: cliente.id, nombre: cliente.razon_social,
      accion: { etiqueta: `Preparar ${entidad}`, modal: { t: modal, clienteId: cliente.id, asunto, abiertoDesdeAsistente: true } },
    }));
  }

  const renovar = texto.match(/^renuev\w* (?:el )?(?:contrato )?(?:de )?(.+)$/) || texto.match(/^renovar (?:el )?(?:contrato )?(?:de )?(.+)$/);
  if (renovar) {
    return listar(buscarContratos(renovar[1]).filter(elegibleRenovacion), 'contratos renovables', ct => ({
      ...filaContrato(ct), accion: { etiqueta: 'Preparar renovación', modal: { t: 'renovar', ct, modo: 'misma' } },
    }));
  }

  if (/^(?:las )?renovaciones\b|^(?:los )?(?:contratos? (?:con (?:vencimiento|renovacion)|que (?:se )?(?:vence[n]?|caduca[n]?|renueva[n]?))|vencimientos?)\b/.test(texto)) {
    const mes = meses.findIndex(nombre => new RegExp(`\\b${nombre}\\b`).test(texto));
    const ano = texto.match(/\b20\d{2}\b/)?.[0];
    const semana = texto.match(/\b(primera|segunda|tercera|cuarta|quinta) semana\b/)?.[1];
    if (semana) {
      if (mes < 0) return mensaje('Indica el mes de la semana que quieres consultar.');
      const primerDia = ordenSemanas.indexOf(semana) * 7 + 1;
      const anoActual = Number(datos.hoy.slice(0, 4));
      const mesISO = String(mes + 1).padStart(2, '0');
      const finDeSemana = year => Math.min(primerDia + 6, new Date(Date.UTC(year, mes + 1, 0)).getUTCDate());
      const fechaISO = (year, day) => `${year}-${mesISO}-${String(day).padStart(2, '0')}`;
      const anoPeriodo = ano ? Number(ano) : anoActual + Number(fechaISO(anoActual, finDeSemana(anoActual)) < datos.hoy);
      const ultimoDia = finDeSemana(anoPeriodo);
      if (primerDia > ultimoDia) return mensaje(`No hay quinta semana en ${meses[mes]} de ${anoPeriodo}.`);
      const desde = fechaISO(anoPeriodo, primerDia);
      const hasta = fechaISO(anoPeriodo, ultimoDia);
      const filas = contratos.filter(ct => elegibleRenovacion(ct) && ct.fecha_renovacion >= desde && ct.fecha_renovacion <= hasta)
        .sort((a, b) => a.fecha_renovacion.localeCompare(b.fecha_renovacion));
      const periodo = `del ${primerDia} al ${ultimoDia} de ${meses[mes]} de ${anoPeriodo}`;
      return filas.length ? listar(filas, `contratos con renovación ${periodo}`, filaContrato)
        : mensaje(`No encontré contratos con renovación ${periodo}.`);
    }
    const dias = texto.match(/\b(\d{1,3}) dias?\b/)?.[1];
    const vencidas = /\bvencid[ao]s?\b/.test(texto);
    const limite = new Date(`${datos.hoy}T00:00:00Z`);
    limite.setUTCDate(limite.getUTCDate() + Number(dias || 30) * (vencidas ? -1 : 1));
    const fechaLimite = limite.toISOString().slice(0, 10);
    const filas = contratos.filter(ct => {
      if (!elegibleRenovacion(ct)) return false;
      const fecha = ct.fecha_renovacion;
      if (ano && !fecha.startsWith(ano)) return false;
      if (mes >= 0 && Number(fecha.slice(5, 7)) !== mes + 1) return false;
      if (vencidas && (fecha >= datos.hoy || (dias && fecha < fechaLimite))) return false;
      if (!vencidas && (dias || (mes < 0 && !ano))) return fecha >= datos.hoy && fecha <= fechaLimite;
      return true;
    }).sort((a, b) => a.fecha_renovacion.localeCompare(b.fecha_renovacion));
    const periodo = mes >= 0 ? `de ${meses[mes]} (${ano || 'todos los años'})` : ano ? `de ${ano}` : vencidas ? 'vencidas' : `en los próximos ${dias || 30} días`;
    return listar(filas, `renovaciones ${periodo}`, filaContrato);
  }

  const peticionTicket = texto.match(/^(?:los )?tickets?(?:\s+(.*))?$/);
  if (peticionTicket) {
    const filtro = peticionTicket[1] || '';
    const estado = { abierto: 'abierto', abiertos: 'abierto', cerrado: 'cerrado', cerrados: 'cerrado', 'en curso': 'en_curso' }[filtro];
    return listar(tickets.filter(t => estado ? t.estado === estado : coincide(`${t.asunto} ${nombreCliente(t.cliente_id)} ${t.cliente_texto || ''}`, filtro)), 'tickets', t => ({
      tipo: 'ticket', id: t.id, nombre: t.asunto, estado: t.estado,
    }));
  }

  const peticionContrato = texto.match(/^(?:(?:los )?contratos?(?: (?:de|para))?|estado(?: del contrato)?(?: de)?|cups(?: de)?)\s+(.+)$/);
  if (peticionContrato || /^es\d{16}[a-z]{2}(?:\d[a-z])?$/.test(texto)) {
    return listar(buscarContratos(peticionContrato?.[1] || texto), 'contratos', filaContrato);
  }
  const peticionCliente = texto.match(/^(?:al |el )?clientes?\s+(.+)$/);
  if (peticionCliente) {
    return listar(buscarClientes(peticionCliente[1]), 'clientes', c => ({ tipo: 'cliente', id: c.id, nombre: c.razon_social }));
  }
  return mensaje('Prueba con una búsqueda de cliente, un CUPS, renovaciones por mes, tickets o una petición de alta.');
}
