import { OrderStatus, Payment, PaymentMethod, PaymentStatus, adminOrderStatuses, canDeleteOrder } from './shop';

describe('adminOrderStatuses', () => {
  const completed: Payment = {
    id: 'pay-1', orderId: 'o1', provider: 0, amount: 36, currency: 'EUR', status: PaymentStatus.Completed, createdOn: '', updatedOn: ''
  };
  const online = (status: OrderStatus, payments: Payment[] = []) => ({ status, paymentMethod: PaymentMethod.Revolut, payments });
  const cashOnDelivery = (status: OrderStatus) => ({ status, paymentMethod: PaymentMethod.CashOnDelivery, payments: [] });

  it('offers an unpaid online order every status but a refund, its own first', () => {
    expect(adminOrderStatuses(online(OrderStatus.AwaitingPayment))).toEqual([
      OrderStatus.AwaitingPayment, OrderStatus.Paid, OrderStatus.Shipped, OrderStatus.Delivered, OrderStatus.Cancelled
    ]);
  });

  it('confirms rather than pays a cash on delivery order', () => {
    expect(adminOrderStatuses(cashOnDelivery(OrderStatus.Shipped))).toEqual([
      OrderStatus.Shipped, OrderStatus.Confirmed, OrderStatus.Delivered, OrderStatus.Cancelled
    ]);
  });

  it('does not offer to cancel an order paid online, which is refunded instead', () => {
    expect(adminOrderStatuses(online(OrderStatus.Paid, [completed]))).toEqual([OrderStatus.Paid, OrderStatus.Shipped, OrderStatus.Delivered]);
  });

  it('lets a cancelled order holding a late payment be reinstated', () => {
    expect(adminOrderStatuses(online(OrderStatus.Cancelled, [completed]))).toEqual([
      OrderStatus.Cancelled, OrderStatus.Paid, OrderStatus.Shipped, OrderStatus.Delivered
    ]);
  });

  it('keeps a refunded order refunded', () => {
    expect(adminOrderStatuses(online(OrderStatus.Refunded, [completed]))).toEqual([OrderStatus.Refunded]);
  });
});

describe('canDeleteOrder', () => {
  const completed: Payment = {
    id: 'pay-1', orderId: 'o1', provider: 0, amount: 36, currency: 'EUR', status: PaymentStatus.Completed, createdOn: '', updatedOn: ''
  };

  it('keeps an order holding a completed payment until it is refunded', () => {
    expect(canDeleteOrder({ status: OrderStatus.Paid, payments: [completed] })).toBe(false);
    expect(canDeleteOrder({ status: OrderStatus.Cancelled, payments: [completed] })).toBe(false);
    expect(canDeleteOrder({ status: OrderStatus.Refunded, payments: [completed] })).toBe(true);
  });

  it('deletes an order with no completed payment', () => {
    expect(canDeleteOrder({ status: OrderStatus.Delivered, payments: [] })).toBe(true);
    expect(canDeleteOrder({ status: OrderStatus.AwaitingPayment, payments: [{ ...completed, status: PaymentStatus.Failed }] })).toBe(true);
  });
});
