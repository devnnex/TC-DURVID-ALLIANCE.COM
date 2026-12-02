import {describe,it,expect} from 'vitest';
import {eventNotification} from '../scripts/stock-notification-worker';
describe('Aviso al jefe por pedido agendado',()=>{
 it('incluye cliente, productos, cantidades, valor y entrega con fecha legible',()=>{
  const entry={kind:'gcobarf-order-scheduled',customerName:'Ana Pérez',deliveryDate:'2026-12-04',deliveryTime:'09:30',items:[{name:'Pollo',quantity:3},{name:'Res',quantity:2}],total:50000,at:'2026-12-01T16:00:00Z'};
  const event={id:'order',business_id:'b',location_id:'l',slug:'gcobarf',business_name:'GCoBarF'};
  const payload=eventNotification(entry,event);expect(payload).toMatchObject({type:'gcobarf-order-scheduled',branch:'gcobarf',title:'Nuevo pedido · Ana Pérez'});
  for(const value of ['Ana Pérez','3 × Pollo','2 × Res','50.000','2026','09:30'])expect(payload.body).toContain(value);
  expect(payload.id).toBe(eventNotification(entry,event).id);expect(payload.body).not.toContain('undefined');
 });
});
