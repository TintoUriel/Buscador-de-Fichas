// Modo ejemplo (solo admin): clientes inventados, sin repetidos, todo en memoria.
// No se guarda nada en GitHub.

import { Store, newId } from './store.js';

export class DemoStore extends Store {
  constructor(records) {
    super({ owner: 'ejemplo', repo: 'ejemplo' }, { d: null, a: { demo: true } });
    for (const r of records) this.records.set(r.id, r);
    this.remote = { head: 'ejemplo', tree: null, files: {} };
    this.status = 'demo';
  }

  setStatus() {
    this.status = 'demo';
    this.emit('status');
  }

  async loadLocal() {}
  async pull() { return false; }
  async sync() { return true; }
  async push() { return true; }
  async enableAdmin() {}
  async forgetAdminData() {}
  async destroyLocal() {}
  async writeConfig() { throw new Error('En el modo ejemplo no se cambia la configuración.'); }

  async saveMany(list) {
    const now = Date.now();
    for (const rec of list) {
      rec.mod = now;
      delete rec.stub;
      this.records.set(rec.id, rec);
    }
    this.emit('change');
    return true;
  }
}

const DAY = 86400000;
const ago = (days) => Date.now() - days * DAY;

function ficha({ nombre, tel, mail, dir, dni, notas = [] }) {
  const lines = [`Nombre: ${nombre}`, `Teléfono: ${tel}`];
  if (mail) lines.push(`Email: ${mail}`);
  if (dir) lines.push(`Dirección: ${dir}`);
  if (dni) lines.push(`DNI: ${dni}`);
  if (notas.length) lines.push('', 'Notas:', ...notas.map((n) => `• ${n}`));
  return lines.join('\n');
}

const CLIENTES = [
  { nombre: 'Lucía Fernández', tel: '11 4567-8901', mail: 'lucia.fernandez@example.com', dir: 'Av. Corrientes 1234, 3° B, CABA', dni: '32.456.789', notas: ['Prefiere que la contacten por WhatsApp.', 'Factura A — CUIT 27-32456789-4.', 'Último pedido: 12/08/2026.'], dias: 12 },
  { nombre: 'Martín Gómez', tel: '11 2345-6789', mail: 'mgomez@example.com', dir: 'Calle 50 n° 820, La Plata', dni: '28.901.234', notas: ['Paga por transferencia.', 'Pide presupuesto antes de cada trabajo.'], dias: 40 },
  { nombre: 'Sofía Rodríguez', tel: '351 555-0101', mail: 'sofi.rodriguez@example.com', dir: 'Bv. San Juan 455, Córdoba', notas: ['Clienta desde 2019.', 'Cumpleaños: 3 de mayo.'], dias: 5 },
  { nombre: 'Diego Martínez', tel: '341 444-2020', dir: 'Pellegrini 1500, Rosario', dni: '25.678.901', notas: ['Atender solo a la mañana.'], dias: 90 },
  { nombre: 'Valentina López', tel: '11 3030-4040', mail: 'vale.lopez@example.com', dir: 'Thames 2100, Palermo, CABA', notas: ['Tiene dos locales: Palermo y Belgrano.', 'Contacto en Belgrano: Ramiro (11 3030-5050).'], dias: 2 },
  { nombre: 'Juan Carlos Pereyra', tel: '261 400-1234', dir: 'San Martín 900, Mendoza', dni: '20.345.678', notas: ['Cuenta corriente: hasta $500.000.', 'Avisar con 48 h para entregas.'], dias: 150 },
  { nombre: 'Carolina Sosa', tel: '11 6060-7070', mail: 'caro.sosa@example.com', notas: ['Pidió que no le manden mails promocionales.'], dias: 30 },
  { nombre: 'Natalia Acosta', tel: '223 480-9090', dir: 'Güemes 2800, Mar del Plata', notas: ['Temporada alta: diciembre a marzo.'], dias: 60 },
  { nombre: 'Gabriela Medina', tel: '381 420-3344', mail: 'gmedina@example.com', dir: '24 de Septiembre 600, Tucumán', dni: '30.112.233', notas: ['Recomendada por Lucía Fernández.'], dias: 20 },
  { nombre: 'Ricardo Herrera', tel: '11 5151-6262', dir: 'Taller: Av. Mitre 3300, Avellaneda', notas: ['Retira los pedidos él mismo.', 'Pago en efectivo.'], dias: 75 },
];

export function demoRecords() {
  const extra = [
    { nombre: 'Federico Romero', tel: '11 7878-1212', mail: 'fede.romero@example.com', dir: 'Av. Rivadavia 6000, Caballito, CABA', notas: ['Prefiere llamadas después de las 17 h.'], dias: 8 },
    { nombre: 'Pablo Benítez', tel: '11 9090-3434', dir: 'Lavalle 700, CABA', notas: ['Mayorista: 10 % de descuento.'], dias: 15 },
  ];
  return [...CLIENTES, ...extra].map((c) => ({
    id: newId(), nombre: c.nombre, texto: ficha(c), editado: ago(c.dias),
    archivo: `${c.nombre}.docx`, oculto: false, dupDe: null, mod: ago(c.dias),
  }));
}
