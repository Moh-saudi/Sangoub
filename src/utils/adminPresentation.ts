import type { OrderStatus } from '../types';
export const adminOrderStatus: Record<OrderStatus,string> = {
 pending:'جديد',received:'جديد',preparing:'قيد التحضير',ready:'جاهز للاستلام',assigned:'معيّن لمندوب',picked_up:'تم الاستلام من المتجر',with_courier:'في الطريق',delivered:'تم التسليم',cancelled:'ملغى',
};
