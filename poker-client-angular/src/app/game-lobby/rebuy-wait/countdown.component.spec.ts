import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CountdownComponent } from './countdown.component';

describe('CountdownComponent', () => {
  let fixture: ComponentFixture<CountdownComponent>;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-12T12:00:00Z'));
    fixture = TestBed.createComponent(CountdownComponent);
  });

  afterEach(() => {
    fixture.destroy();
    jest.useRealTimers();
  });

  function text(): string {
    fixture.detectChanges();
    return fixture.nativeElement.textContent.trim();
  }

  it('counts down to the deadline and stops at zero', () => {
    fixture.componentRef.setInput('deadline', '2026-12-12T12:00:30Z');
    expect(text()).toBe('30s');

    jest.advanceTimersByTime(10_000);
    expect(text()).toBe('20s');

    jest.advanceTimersByTime(60_000);
    expect(text()).toBe('0s');
  });

  it('follows a new deadline', () => {
    fixture.componentRef.setInput('deadline', '2026-12-12T12:00:30Z');
    expect(text()).toBe('30s');
    fixture.componentRef.setInput('deadline', '2026-12-12T12:00:45Z');
    expect(text()).toBe('45s');
  });
});
