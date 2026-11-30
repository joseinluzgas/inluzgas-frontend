import assert from 'node:assert/strict';
import test from 'node:test';
import { resolverPeticion } from '../src/crmAssistant.js';

const clientes = [{ id: 'a', razon_social: 'Ana María Herrero' }, { id: 'b', razon_social: 'Otra Ana María' }];
const contratos = [
  { id: 'luz', cups: 'ES0021000009186004KP', cliente_id: 'a', estado: 'activado', fecha_renovacion: '2026-11-30' },
  { id: 'gas', cups: 'ES0221080046012355HS', cliente_id: 'a', estado: 'activado', fecha_renovacion: '2026-12-01' },
  { id: 'baja', cliente_id: 'b', estado: 'baja', fecha_renovacion: '2026-12-02' },
  { id: 'anterior', cliente_id: 'b', estado: 'activado', fecha_renovacion: '2025-12-20' },
];
const datos = {
  clientes, contratos, hoy: '2026-11-30', puedeSincronizar: false,
  tickets: [{ id: 't1', cliente_id: 'a', asunto: 'Factura', estado: 'abierto' }],
  nombreCliente: id => clientes.find(c => c.id === id)?.razon_social || 'Sin cliente',
  estadoContrato: ct => ct.estado,
  elegibleRenovacion: ct => ct.estado === 'activado' && Boolean(ct.fecha_renovacion),
};

test('identifica clientes por nombre y contratos por CUPS, incluso con sufijo', () => {
  assert.deepEqual(resolverPeticion('¿Puedes buscar al cliente Ana Maria Herrero?', datos).filas.map(f => f.id), ['a']);
  assert.deepEqual(resolverPeticion('Estado del contrato ES0021000009186004KP0F', datos).filas.map(f => f.id), ['luz']);
});

test('consulta renovaciones por mes y año o fecha relativa, excluyendo bajas', () => {
  assert.deepEqual(resolverPeticion('Renovaciones de diciembre 2026', datos).filas.map(f => f.id), ['gas']);
  assert.deepEqual(resolverPeticion('Renovaciones de diciembre', datos).filas.map(f => f.id), ['anterior', 'gas']);
  assert.deepEqual(resolverPeticion('Renovaciones próximos 1 días', datos).filas.map(f => f.id), ['luz', 'gas']);
});

test('interpreta la primera semana de diciembre como un intervalo de renovación del 1 al 7', () => {
  const cartera = [...contratos,
    { ...contratos[1], id: 'fin', fecha_renovacion: '2026-12-07' },
    { ...contratos[1], id: 'fuera', fecha_renovacion: '2026-12-08' },
    { ...contratos[1], id: 'otro año', fecha_renovacion: '2027-12-01' },
  ];
  const consulta = 'Contratos con vencimiento la primera semana de diciembre';
  const respuesta = resolverPeticion(consulta, { ...datos, contratos: cartera });
  assert.deepEqual(respuesta.filas.map(f => f.id), ['gas', 'fin']);
  assert.match(respuesta.texto, /del 1 al 7 de diciembre de 2026/);
  assert.deepEqual(resolverPeticion(consulta + ' de 2027', { ...datos, contratos: cartera }).filas.map(f => f.id), ['otro año']);
  assert.deepEqual(resolverPeticion('Contratos que vencen la primera semana de diciembre', { ...datos, contratos: cartera, hoy: '2026-12-08' }).filas.map(f => f.id), ['otro año']);
});

test('prepara los formularios de alta sin elegir entre clientes o contratos ambiguos', () => {
  const respuesta = resolverPeticion('Crea un ticket para Ana María: Revisar Factura', datos);
  assert.equal(respuesta.filas.length, 2);
  assert.equal(respuesta.filas[0].accion.modal.asunto, 'Revisar Factura');
  assert.equal(respuesta.filas[0].accion.modal.clienteId, 'a');
  assert.equal(resolverPeticion('Alta de cliente Taller Sol', datos).accion.modal.nombreInicial, 'Taller Sol');
  assert.equal(resolverPeticion('Alta de contrato sin coincidencia', datos).filas.length, 0);
  assert.equal(resolverPeticion('Renueva el contrato de Ana María Herrero', datos).filas.length, 2);
});

test('usa tickets visibles y solo ofrece sincronización a los roles autorizados', () => {
  assert.equal(resolverPeticion('Tickets abiertos', datos).filas[0].id, 't1');
  assert.equal(resolverPeticion('Actualizar estados', datos).accion, undefined);
  assert.equal(resolverPeticion('Actualizar estados', { ...datos, puedeSincronizar: true }).accion.sincronizar, true);
  assert.equal(resolverPeticion('Borra todos los contratos', datos).accion, undefined);
});
