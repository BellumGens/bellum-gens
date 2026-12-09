import { OrderStatus, Payment, PaymentMethod, PaymentStatus, adminOrderStatuses, canDeleteOrder, paymentInProgress } from './shop';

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

  it('does not offer to cancel an order the customer may still be paying', () => {
    for (const status of [PaymentStatus.Pending, PaymentStatus.Authorised]) {
      expect(adminOrderStatuses(online(OrderStatus.AwaitingPayment, [{ ...completed, status }]))).toEqual([
        OrderStatus.AwaitingPayment, OrderStatus.Paid, OrderStatus.Shipped, OrderStatus.Delivered
      ]);
    }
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

  it('keeps an order the customer may still be paying, and deletes it once the payment window cancelled it', () => {
    for (const status of [PaymentStatus.Pending, PaymentStatus.Authorised]) {
      expect(canDeleteOrder({ status: OrderStatus.AwaitingPayment, payments: [{ ...completed, status }] })).toBe(false);
      expect(canDeleteOrder({ status: OrderStatus.Cancelled, payments: [{ ...completed, status }] })).toBe(true);
    }
  });
});

describe('paymentInProgress', () => {
  const pending: Payment = {
    id: 'pay-1', orderId: 'o1', provider: 0, amount: 36, currency: 'EUR', status: PaymentStatus.Pending, createdOn: '', updatedOn: ''
  };

  it('is true only while an order awaiting payment holds a pending or authorised payment', () => {
    expect(paymentInProgress({ status: OrderStatus.AwaitingPayment, payments: [pending] })).toBe(true);
    expect(paymentInProgress({ status: OrderStatus.AwaitingPayment, payments: [{ ...pending, status: PaymentStatus.Authorised }] })).toBe(true);
    expect(paymentInProgress({ status: OrderStatus.AwaitingPayment, payments: [{ ...pending, status: PaymentStatus.Failed }] })).toBe(false);
    expect(paymentInProgress({ status: OrderStatus.AwaitingPayment, payments: [] })).toBe(false);
    expect(paymentInProgress({ status: OrderStatus.Cancelled, payments: [pending] })).toBe(false);
  });
});
