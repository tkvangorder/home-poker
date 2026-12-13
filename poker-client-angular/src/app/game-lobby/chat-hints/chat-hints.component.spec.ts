import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChatHintsComponent, CHAT_HINT_MS, MAX_CHAT_HINTS } from './chat-hints.component';
import { ClientGameMessage } from '../../game/game-events';

function chat(senderId: string, senderName: string, message: string): ClientGameMessage {
  return {
    eventType: 'game-message',
    timestamp: '2026-12-12T00:00:01Z',
    gameId: 'g1',
    message,
    kind: 'chat',
    senderId,
    senderName,
  };
}

function info(message: string): ClientGameMessage {
  return { eventType: 'game-message', timestamp: '2026-12-12T00:00:01Z', gameId: 'g1', message };
}

describe('ChatHintsComponent', () => {
  let fixture: ComponentFixture<ChatHintsComponent>;

  beforeEach(() => {
    jest.useFakeTimers();
    TestBed.configureTestingModule({ imports: [ChatHintsComponent] });
    fixture = TestBed.createComponent(ChatHintsComponent);
    fixture.componentRef.setInput('currentUserId', 'me');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /** Replace the message log, as the lobby does each time a message arrives. */
  function setLog(messages: ClientGameMessage[]): void {
    fixture.componentRef.setInput('messages', messages);
    fixture.detectChanges();
  }

  function hintTexts(): string[] {
    const hints: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('.chat-hint');
    return Array.from(hints).map((el) => el.textContent!.replace(/\s+/g, ' ').trim());
  }

  it('shows what another player says, then removes it after five seconds', () => {
    setLog([]);
    setLog([chat('fred', 'Fred', 'asdfa')]);
    expect(hintTexts()).toEqual(['Fred says “asdfa”']);

    jest.advanceTimersByTime(CHAT_HINT_MS - 1);
    fixture.detectChanges();
    expect(hintTexts()).toHaveLength(1);

    jest.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(hintTexts()).toEqual([]);
  });

  it('does not hint messages that were already in the log when the table appeared', () => {
    setLog([chat('fred', 'Fred', 'old news')]);
    expect(hintTexts()).toEqual([]);
  });

  it('hints the local player\'s own message as "You said"', () => {
    setLog([]);
    setLog([chat('me', 'Me', 'hello')]);
    expect(hintTexts()).toEqual(['You said \u201chello\u201d']);
  });

  it('does not hint messages that are not chat', () => {
    setLog([]);
    setLog([info('Hand #2 started')]);
    expect(hintTexts()).toEqual([]);
  });

  it('gives each message its own five seconds', () => {
    setLog([]);
    const first = chat('fred', 'Fred', 'one');
    setLog([first]);
    jest.advanceTimersByTime(3000);
    setLog([first, chat('gina', 'Gina', 'two')]);
    expect(hintTexts()).toHaveLength(2);

    jest.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(hintTexts()).toEqual(['Gina says “two”']);
  });

  it('keeps only the newest hints when many arrive at once', () => {
    setLog([]);
    const burst = Array.from({ length: MAX_CHAT_HINTS + 2 }, (_, i) => chat('fred', 'Fred', `m${i}`));
    setLog(burst);
    expect(hintTexts()).toEqual(['m2', 'm3', 'm4'].map((m) => `Fred says “${m}”`));
  });

  it('shows markup in a message as text, never as HTML', () => {
    setLog([]);
    setLog([chat('fred', 'Fred', '<img src=x onerror=alert(1)>')]);
    expect(fixture.nativeElement.querySelector('.chat-hint img')).toBeNull();
    expect(hintTexts()[0]).toContain('<img src=x onerror=alert(1)>');
  });
});
