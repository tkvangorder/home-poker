import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BuyInDialogComponent } from './buy-in-dialog.component';

describe('BuyInDialogComponent', () => {
  let fixture: ComponentFixture<BuyInDialogComponent>;
  let component: BuyInDialogComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [BuyInDialogComponent] }).compileComponents();
    fixture = TestBed.createComponent(BuyInDialogComponent);
    component = fixture.componentInstance;
  });

  function setMax(cents: number): void {
    fixture.componentRef.setInput('maxBuyIn', cents);
    fixture.detectChanges();
  }

  it('starts at the maximum buy-in once it is known', () => {
    fixture.detectChanges();
    expect(component.amount).toBeNull();
    setMax(10000);
    expect(component.amount).toBe(100);
    expect(component.problem).toBeNull();
    expect(component.submitLabel).toBe('Buy in for $100');
  });

  it('keeps an amount the player typed when the maximum arrives late', () => {
    fixture.detectChanges();
    component.amount = 40;
    component.onAmountInput();
    setMax(10000);
    expect(component.amount).toBe(40);
  });

  it('rejects an empty, zero or over-the-maximum amount', () => {
    setMax(10000);
    component.amount = null;
    expect(component.problem).toContain('Enter');
    component.amount = 0;
    expect(component.problem).toContain('Enter');
    component.amount = 150;
    expect(component.problem).toContain('$100');
  });

  it('emits the chosen amount once, even on a double click', () => {
    jest.useFakeTimers();
    setMax(10000);
    const emitted: number[] = [];
    component.buyIn.subscribe((v) => emitted.push(v));
    component.setShare(0.5);
    component.submit();
    component.submit();
    expect(emitted).toEqual([50]);
    jest.runAllTimers();
    jest.useRealTimers();
  });

  it('does not emit an invalid amount', () => {
    setMax(10000);
    const spy = jest.fn();
    component.buyIn.subscribe(spy);
    component.amount = 500;
    component.submit();
    expect(spy).not.toHaveBeenCalled();
  });

  it('lets the player watch instead, including with Escape', () => {
    fixture.detectChanges();
    const spy = jest.fn();
    component.watch.subscribe(spy);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('words the dialog for a rebuy', () => {
    fixture.componentRef.setInput('reason', 'rebuy');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('out of chips');
  });

  it('shows a busted player how long the table will hold their seat', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-12T12:00:00Z'));
    try {
      fixture.componentRef.setInput('reason', 'rebuy');
      fixture.componentRef.setInput('rebuyDeadline', '2026-12-12T12:00:30Z');
      fixture.detectChanges();

      const text: string = fixture.nativeElement.textContent;
      expect(text).toContain('holding the next hand for you');
      expect(text).toContain('30s');
      expect(text).toContain('give up your seat');
    } finally {
      fixture.destroy();
      jest.useRealTimers();
    }
  });

  it('shows no countdown when nobody is waiting on the player', () => {
    fixture.componentRef.setInput('reason', 'rebuy');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-countdown')).toBeNull();
    expect(component.explanation).toContain('or stay and watch');
  });

  it('words the dialog for an add-on, with a cancel instead of "just watch"', () => {
    fixture.componentRef.setInput('reason', 'add-on');
    setMax(4000);
    const text: string = fixture.nativeElement.textContent;
    expect(text).toContain('Add-on');
    expect(text).toContain('Cancel');
    expect(text).not.toContain('Just watch');
    expect(component.submitLabel).toBe('Add $40');
    component.amount = 50;
    expect(component.problem).toBe('The most you can add is $40.');
  });
});
