import { Component, afterRenderEffect, computed, inject, output, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { IgxDialogActionsDirective, IgxDialogComponent, IgxDialogTitleDirective } from '@infragistics/igniteui-angular/dialog';
import { IGX_INPUT_GROUP_DIRECTIVES } from '@infragistics/igniteui-angular/input-group';
import { IGX_SELECT_DIRECTIVES, IgxSelectComponent } from '@infragistics/igniteui-angular/select';
import { IgxCheckboxComponent } from '@infragistics/igniteui-angular/checkbox';
import { IgxButtonDirective, IgxRippleDirective } from '@infragistics/igniteui-angular/directives';
import { ApiShopService } from 'bellum-gens-common/services';
import {
  DeliveryMethod,
  EMAIL_REGEX,
  NOT_BLANK_PATTERN,
  ORDER_STATUS_NAMES,
  OrderStatus,
  OrderUpdate,
  PHONE_NUMBER_PATTERN,
  POSTAL_CODE_PATTERN,
  ShopOrder,
  adminOrderStatuses
} from 'bellum-gens-common/models';

/**
 * Admin dialog that edits an order: its status, the customer's contact and delivery details, the tracking number and the
 * admin note. The items and amounts stay as the customer ordered them. A status change emails the customer unless the
 * admin turns that off, e.g. when correcting a mistake.
 */
@Component({
  selector: 'bg-order-editor',
  imports: [
    ReactiveFormsModule,
    IgxDialogComponent,
    IgxDialogTitleDirective,
    IgxDialogActionsDirective,
    IGX_INPUT_GROUP_DIRECTIVES,
    IGX_SELECT_DIRECTIVES,
    IgxCheckboxComponent,
    IgxButtonDirective,
    IgxRippleDirective
  ],
  templateUrl: './order-editor.component.html',
  styleUrl: './order-editor.component.scss'
})
export class OrderEditorComponent {
  private shopApi = inject(ApiShopService);
  private fb = inject(NonNullableFormBuilder);

  /** The order as the server saved it. */
  public saved = output<ShopOrder>();

  public dialog = viewChild.required(IgxDialogComponent);
  private statusSelect = viewChild.required(IgxSelectComponent);

  public order = signal<ShopOrder | null>(null);
  public saving = signal(false);
  public statusNames = ORDER_STATUS_NAMES;
  public readonly refunded = OrderStatus.Refunded;

  /** Opening the dialog starts a new session, so the answer to an earlier save cannot close the order opened since. */
  private session = 0;

  // The same rules checkout applies, so the edit leaves contact details the courier and the emails can use. The email and
  // phone formats are checked only once changed: orders placed before checkout enforced them keep their details as they
  // are, and can still be edited otherwise.
  public form = this.fb.group({
    status: [OrderStatus.Paid],
    notify: [true],
    email: ['', [Validators.required, this.unlessSaved('email', Validators.pattern(EMAIL_REGEX)), Validators.maxLength(256)]],
    firstName: ['', [Validators.required, Validators.pattern(NOT_BLANK_PATTERN), Validators.maxLength(100)]],
    lastName: ['', [Validators.required, Validators.pattern(NOT_BLANK_PATTERN), Validators.maxLength(100)]],
    phoneNumber: ['', [Validators.required, this.unlessSaved('phoneNumber', Validators.pattern(PHONE_NUMBER_PATTERN))]],
    city: [''],
    streetAddress: [''],
    postalCode: [''],
    trackingNumber: ['', Validators.maxLength(100)],
    adminNote: ['', Validators.maxLength(1000)]
  });

  public statuses = computed(() => {
    const order = this.order();
    return order ? adminOrderStatuses(order) : [];
  });
  /** An order picked up at an event has no delivery address. */
  public courier = computed(() => this.order()?.deliveryMethod === DeliveryMethod.Courier);

  private status = toSignal(this.form.controls.status.valueChanges, { initialValue: this.form.controls.status.value });
  public statusChanged = computed(() => {
    const order = this.order();
    return !!order && this.status() !== order.status;
  });

  /**
   * Links the hint that explains why the status cannot change to the select's input, which a screen reader announces.
   * The select renders that input itself and has no input for its description.
   */
  private describeStatus = afterRenderEffect({
    write: () => {
      const input = this.statusSelect().input.nativeElement;
      if (this.order()?.status === OrderStatus.Refunded) {
        input.setAttribute('aria-describedby', 'orderEditStatusHint');
      } else {
        input.removeAttribute('aria-describedby');
      }
    }
  });

  /** Applies `validator` unless the field still holds the value the order was saved with. */
  private unlessSaved(field: 'email' | 'phoneNumber', validator: ValidatorFn): ValidatorFn {
    return control => {
      const saved = this.order()?.[field];
      return saved != null && String(control.value).trim() === saved.trim() ? null : validator(control);
    };
  }

  /** Whether to show the error of a field the admin has left or tried to save. */
  public showError(name: keyof typeof this.form.controls) {
    const control = this.form.controls[name];
    return control.invalid && control.touched;
  }

  public open(order: ShopOrder) {
    this.session++;
    this.saving.set(false);
    this.order.set(order);
    const courier = order.deliveryMethod === DeliveryMethod.Courier;
    const address: [typeof this.form.controls.city, ValidatorFn[]][] = [
      [this.form.controls.city, [Validators.pattern(NOT_BLANK_PATTERN), Validators.maxLength(100)]],
      [this.form.controls.streetAddress, [Validators.pattern(NOT_BLANK_PATTERN), Validators.maxLength(200)]],
      [this.form.controls.postalCode, [Validators.pattern(POSTAL_CODE_PATTERN)]]
    ];
    for (const [control, validators] of address) {
      control.setValidators(courier ? [Validators.required, ...validators] : null);
    }
    this.form.reset({
      status: order.status,
      notify: true,
      email: order.email,
      firstName: order.firstName,
      lastName: order.lastName,
      phoneNumber: order.phoneNumber,
      city: order.city ?? '',
      streetAddress: order.streetAddress ?? '',
      postalCode: order.postalCode ?? '',
      trackingNumber: order.trackingNumber ?? '',
      adminNote: order.adminNote ?? ''
    });
    // Refunds go through the refund action, and a refunded order keeps its status.
    if (order.status === OrderStatus.Refunded) {
      this.form.controls.status.disable();
    } else {
      this.form.controls.status.enable();
    }
    this.dialog().open();
  }

  public save() {
    const order = this.order();
    if (!order) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const raw = this.form.getRawValue();
    const courier = this.courier();
    const update: OrderUpdate = {
      email: raw.email.trim(),
      firstName: raw.firstName.trim(),
      lastName: raw.lastName.trim(),
      phoneNumber: raw.phoneNumber.trim(),
      city: courier ? raw.city.trim() : null,
      streetAddress: courier ? raw.streetAddress.trim() : null,
      postalCode: courier ? raw.postalCode.trim() : null,
      trackingNumber: raw.trackingNumber.trim() || null,
      adminNote: raw.adminNote.trim() || null,
      // Only a status the admin changed is sent, so one the payment webhook or another admin set meanwhile is kept.
      ...(this.statusChanged() ? { status: raw.status, notify: raw.notify } : {})
    };
    const session = this.session;
    const current = () => session === this.session;
    this.saving.set(true);
    this.shopApi.updateOrder(order.id, update).subscribe({
      next: updated => {
        // The grid takes the saved order even when the admin moved on to another one meanwhile.
        this.saved.emit(updated);
        if (current()) {
          this.saving.set(false);
          this.dialog().close();
        }
      },
      // The service shows the server's reason; the dialog stays open so the edit can be corrected.
      error: () => {
        if (current()) {
          this.saving.set(false);
        }
      }
    });
  }
}
