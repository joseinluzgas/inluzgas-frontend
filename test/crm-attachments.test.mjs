import test from 'node:test';
import assert from 'node:assert/strict';
import { cruzarAdjuntos, datosEnTexto, resumirHojas, validarAdjunto } from '../src/crmAttachments.js';

const cups = 'ES0021000009186004KP';

test('recupera CUPS con espacios y sufijo, y distingue las fechas inválidas', () => {
  const lectura = datosEnTexto(`CUPS: ES 0021 0000 0918 6004 K P 0F. Fechas: 2/12/2026 y 31/02/2026.`);
  assert.deepEqual(lectura, { cups:[cups], fechas:['2026-12-02'] });
});

test('lee fechas de Excel y nombres bajo una columna de titular', () => {
  const lectura = resumirHojas([
    { nombre:'Hoja 1', filas:[['Cartera'], ['Titular', 'CUPS', 'Fecha'], ['Álvaro Ruiz', cups, new Date('2026-12-02')]] },
    { nombre:'Hoja 2', filas:[['CUPS'], [cups]] },
  ]);
  assert.deepEqual(lectura.cups, [cups]);
  assert.deepEqual(lectura.fechas, ['2026-12-02']);
  assert.deepEqual(lectura.nombres, ['alvaro ruiz']);
  assert.equal(lectura.resumen.length, 2);
});

test('cruza solo con los contratos visibles y no usa nombres ambiguos', () => {
  const datos = [{cups:[cups],nombres:['alvaro ruiz','maria leon']}];
  const clientes = [{id:1,razon_social:'Álvaro Ruiz'},{id:2,razon_social:'Álvaro Ruiz'},{id:3,razon_social:'María León'}];
  const contratos = [
    {id:'cups verificado',cliente_id:1,cups,fecha_renovacion:'2026-12-02'},
    {id:'ambigua',cliente_id:2,cups:'otro',fecha_renovacion:'2026-12-03'},
    {id:'nombre único',cliente_id:3,cups:'otro'},
  ];
  assert.deepEqual(cruzarAdjuntos(datos,contratos,clientes,()=>'',()=>'',true).filas.map(x=>x.id),['cups verificado']);
  assert.deepEqual(cruzarAdjuntos(datos,contratos,clientes,()=>'',()=>'').filas.map(x=>x.id),['cups verificado','nombre único']);
});

test('acepta Excel e imágenes y detecta adjuntos vacíos, incompatibles o demasiado grandes', () => {
  assert.equal(validarAdjunto({name:'cartera.XLS',size:1}), '');
  assert.equal(validarAdjunto({name:'captura.png',size:1}), '');
  assert.match(validarAdjunto({name:'cartera.xls',size:0}), /vacío/);
  assert.match(validarAdjunto({name:'cartera.pdf',size:1}), /compatible/);
  assert.match(validarAdjunto({name:'captura.png',size:11*1024*1024}), /10 MB/);
});
