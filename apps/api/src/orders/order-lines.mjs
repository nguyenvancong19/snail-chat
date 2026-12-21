export function orderItems(order){
  return order.items?.length?order.items:[{sku:order.sku,name:order.product_name??order.sku,
    quantity:order.quantity,unit_price:order.unit_price}];
}

export const orderTotal=(order)=>orderItems(order).reduce((sum,line)=>sum+line.unit_price*line.quantity,0);
