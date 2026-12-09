import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { OrderEditorComponent } from './order-editor.component';
import { ApiShopService } from 'bellum-gens-common/services';
import { DeliveryMethod, OrderStatus, PaymentMethod, ShopOrder } from 'bellum-gens-common/models';

const shopOrder = (overrides: Partial<ShopOrder> = {}): ShopOrder => ({
  id: 'order-1',
  orderSequence: 1,
  orderNumber: 'BG-2026-000001',
  email: 'test@example.com',
  firstName: 'John',
  lastName: 'Doe',
  phoneNumber: '+359 888 123 456',
  city: 'Sofia',
  streetAddress: 'bul. Vitosha 1',
  postalCode: '1000',
  country: 'BG',
  language: 'bg',
  deliveryMethod: DeliveryMethod.Courier,
  subtotal: 30,
  discountTotal: 0,
  shippingCost: 6,
  total: 36,
  currency: 'EUR',
  status: OrderStatus.Paid,
  paymentMethod: PaymentMethod.Revolut,
  orderDate: '2026-09-04T10:00:00Z',
  expiresOn: '2026-09-04T11:00:00Z',
  items: [],
  payments: [],
  ...overrides
});

describe('OrderEditorComponent', () => {
  let fixture: ComponentFixture<OrderEditorComponent>;
  let component: OrderEditorComponent;
  let httpMock: HttpTestingController;
  let api: ApiShopService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OrderEditorComponent, NoopAnimationsModule],
      providers: [provideHttpClient(withXhr(), withInterceptorsFromDi()), provideHttpClientTesting()]
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    api = TestBed.inject(ApiShopService);
    fixture = TestBed.createComponent(OrderEditorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
  });

  const orderUrl = (id = 'order-1') => `${api['_apiEndpoint']}/shopadmin/orders/${id}`;
  const field = (id: string) => document.getElementById(id) as HTMLInputElement | null;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('opens with the order loaded into a labelled form', async () => {
    component.open(shopOrder({ trackingNumber: 'SPD1', adminNote: 'Call first' }));
    await render();

    expect(component.dialog().isOpen).toBe(true);
    expect(component.form.getRawValue()).toEqual({
      status: OrderStatus.Paid, notify: true, email: 'test@example.com', firstName: 'John', lastName: 'Doe',
      phoneNumber: '+359 888 123 456', city: 'Sofia', streetAddress: 'bul. Vitosha 1', postalCode: '1000',
      trackingNumber: 'SPD1', adminNote: 'Call first'
    });
    const inputs = ['orderEditEmail', 'orderEditFirstName', 'orderEditLastName', 'orderEditPhone', 'orderEditStreet', 'orderEditCity',
      'orderEditPostalCode', 'orderEditTracking', 'orderEditNote'].map(field);
    expect(inputs.every(input => !!input?.labels?.length)).toBe(true);
  });

  it('only offers the email option once the status changes', async () => {
    component.open(shopOrder());
    await render();
    expect(component.statusChanged()).toBe(false);
    expect(document.querySelector('igx-checkbox')).toBeNull();

    component.form.controls.status.setValue(OrderStatus.Shipped);
    await render();

    expect(component.statusChanged()).toBe(true);
    expect(document.querySelector('igx-checkbox')?.textContent).toContain('Email the customer about the new status');
  });

  it('saves the trimmed details, clears empty ones and closes with the saved order', async () => {
    const saved: ShopOrder[] = [];
    component.saved.subscribe(order => saved.push(order));
    component.open(shopOrder({ trackingNumber: 'SPD1' }));
    await render();
    component.form.patchValue({ email: 'new@example.com', firstName: ' Johnny ', trackingNumber: '  ', status: OrderStatus.Shipped, notify: false });

    component.save();

    const req = httpMock.expectOne(orderUrl());
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      email: 'new@example.com', firstName: 'Johnny', lastName: 'Doe', phoneNumber: '+359 888 123 456',
      city: 'Sofia', streetAddress: 'bul. Vitosha 1', postalCode: '1000', trackingNumber: null, adminNote: null,
      status: OrderStatus.Shipped, notify: false
    });
    const updated = shopOrder({ email: 'new@example.com', status: OrderStatus.Shipped });
    req.flush(updated);
    await render();

    expect(saved).toEqual([updated]);
    expect(component.dialog().isOpen).toBe(false);
  });

  it('leaves out a status the admin did not change, so one set meanwhile is kept', async () => {
    component.open(shopOrder({ status: OrderStatus.AwaitingPayment }));
    await render();
    component.form.patchValue({ phoneNumber: '+359 888 654 321' });

    component.save();

    const req = httpMock.expectOne(orderUrl());
    expect(req.request.body).not.toHaveProperty('status');
    expect(req.request.body).not.toHaveProperty('notify');
    expect(req.request.body).toEqual(expect.objectContaining({ phoneNumber: '+359 888 654 321' }));
    req.flush(shopOrder({ phoneNumber: '+359 888 654 321' }));
  });

  it('saves an older order whose contact details checkout would refuse today, until they are changed', async () => {
    component.open(shopOrder({ email: 'Old@Example.Info', phoneNumber: '0888 123 456' }));
    await render();
    component.form.patchValue({ trackingNumber: 'SPD1' });

    component.save();

    const req = httpMock.expectOne(orderUrl());
    expect(req.request.body).toEqual(expect.objectContaining({ email: 'Old@Example.Info', phoneNumber: '0888 123 456', trackingNumber: 'SPD1' }));
    req.flush(shopOrder({ trackingNumber: 'SPD1' }));
    await render();

    component.open(shopOrder({ email: 'Old@Example.Info', phoneNumber: '0888 123 456' }));
    await render();
    component.form.patchValue({ phoneNumber: '0888 123 457', email: 'Older@Example.Info' });
    component.save();

    httpMock.expectNone(orderUrl());
    expect(component.form.controls.phoneNumber.invalid).toBe(true);
    expect(component.form.controls.email.invalid).toBe(true);
  });

  it('stays open when the server refuses the edit', async () => {
    component.open(shopOrder());
    await render();
    component.form.controls.status.setValue(OrderStatus.Cancelled);

    component.save();
    httpMock.expectOne(orderUrl()).flush('Refund it instead.', { status: 400, statusText: 'Bad Request' });
    await render();

    expect(component.dialog().isOpen).toBe(true);
    expect(component.saving()).toBe(false);
  });

  it('requires a four digit postal code and an address for courier delivery', async () => {
    component.open(shopOrder());
    await render();
    component.form.patchValue({ postalCode: '12', streetAddress: '' });

    component.save();
    await render();

    httpMock.expectNone(orderUrl());
    expect(component.form.controls.postalCode.invalid).toBe(true);
    expect(component.form.controls.streetAddress.invalid).toBe(true);
  });

  it('refuses blank required fields and contact details checkout would refuse, and says why', async () => {
    component.open(shopOrder());
    await render();
    component.form.patchValue({ firstName: '   ', streetAddress: '  ', city: ' ', email: 'john@localhost', phoneNumber: 'abc' });

    component.save();
    await render();

    httpMock.expectNone(orderUrl());
    const errors = [
      ['orderEditFirstName', 'Enter the first name'],
      ['orderEditStreet', 'Enter the street address'],
      ['orderEditCity', 'Enter the city'],
      ['orderEditEmail', 'Enter a valid email address'],
      ['orderEditPhone', 'Enter the phone number with its country code']
    ];
    for (const [id, message] of errors) {
      const describedBy = field(id)!.getAttribute('aria-describedby');
      expect(describedBy).toBe(`${id}Error`);
      expect(document.getElementById(describedBy!)!.textContent).toContain(message);
    }
    expect(field('orderEditLastName')!.getAttribute('aria-describedby')).toBeNull();
  });

  it('does not let the answer to an earlier save close the order opened since', async () => {
    const saved: ShopOrder[] = [];
    component.saved.subscribe(order => saved.push(order));
    component.open(shopOrder());
    await render();
    component.save();
    component.dialog().close();
    await render();

    component.open(shopOrder({ id: 'order-2', orderNumber: 'BG-2026-000002' }));
    await render();
    expect(component.dialog().isOpen).toBe(true);
    expect(component.saving()).toBe(false);

    httpMock.expectOne(orderUrl()).flush(shopOrder({ lastName: 'Smith' }));
    await render();

    // The grid still takes the saved order
    expect(saved.map(o => o.lastName)).toEqual(['Smith']);
    expect(component.dialog().isOpen).toBe(true);
    expect(component.order()!.id).toBe('order-2');
  });

  it('has no address to edit for an order picked up at an event', async () => {
    component.open(shopOrder({ deliveryMethod: DeliveryMethod.EventPickup, city: null, streetAddress: null, postalCode: null }));
    await render();

    expect(field('orderEditCity')).toBeNull();
    component.save();

    const req = httpMock.expectOne(orderUrl());
    expect(req.request.body).toEqual(expect.objectContaining({ city: null, streetAddress: null, postalCode: null }));
    req.flush(shopOrder());
  });

  it('keeps the status of a refunded order', async () => {
    component.open(shopOrder({ status: OrderStatus.Refunded }));
    await render();

    expect(component.statuses()).toEqual([OrderStatus.Refunded]);
    expect(component.form.controls.status.disabled).toBe(true);
    // A screen reader announces why the status cannot change.
    const statusInput = () => document.querySelector('igx-select input[role="combobox"]')!;
    expect(statusInput().getAttribute('aria-describedby')).toBe('orderEditStatusHint');
    expect(document.getElementById('orderEditStatusHint')!.textContent).toContain('A refunded order keeps its status.');

    component.open(shopOrder());
    await render();
    expect(component.form.controls.status.enabled).toBe(true);
    expect(statusInput().hasAttribute('aria-describedby')).toBe(false);
  });
});
