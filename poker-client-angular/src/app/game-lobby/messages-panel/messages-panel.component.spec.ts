import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MessagesPanelComponent } from './messages-panel.component';
import { ClientGameMessage, UserMessageEvent } from '../../game/game-events';

function showdownMsg(message: string): ClientGameMessage {
  return {
    eventType: 'game-message',
    timestamp: '2026-05-09T00:00:01Z',
    gameId: 'g1',
    message,
    kind: 'showdown',
  };
}

function actionMsg(message: string): ClientGameMessage {
  return {
    eventType: 'game-message',
    timestamp: '2026-05-09T00:00:01Z',
    gameId: 'g1',
    message,
    kind: 'action',
  };
}

function plainInfoMsg(message: string): ClientGameMessage {
  return {
    eventType: 'game-message',
    timestamp: '2026-05-09T00:00:01Z',
    gameId: 'g1',
    message,
  };
}

function chatMsg(senderId: string, senderName: string, message: string): ClientGameMessage {
  return {
    eventType: 'game-message',
    timestamp: '2026-05-09T00:00:01Z',
    gameId: 'g1',
    message,
    kind: 'chat',
    senderId,
    senderName,
  };
}

describe('MessagesPanelComponent', () => {
  let fixture: ComponentFixture<MessagesPanelComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MessagesPanelComponent] });
    fixture = TestBed.createComponent(MessagesPanelComponent);
  });

  function render(messages: (ClientGameMessage | UserMessageEvent)[]): HTMLElement {
    fixture.componentInstance.messages = messages;
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it('renders showdown messages with the showdown-row class and a WINNER prefix', () => {
    const el = render([showdownMsg('Alice won $0.50 (Pair of Aces)')]);
    const row = el.querySelector('.showdown-row');
    expect(row).not.toBeNull();
    expect(row!.textContent).toContain('WINNER');
    expect(row!.textContent).toContain('Alice won $0.50 (Pair of Aces)');
  });

  it('renders action messages with the action-row class and no special prefix', () => {
    const el = render([actionMsg('Bob folds')]);
    const row = el.querySelector('.action-row');
    expect(row).not.toBeNull();
    expect(row!.textContent).not.toContain('WINNER');
  });

  it('renders plain info messages without showdown or action classes', () => {
    const el = render([plainInfoMsg('Hand #1 started')]);
    expect(el.querySelector('.showdown-row')).toBeNull();
    expect(el.querySelector('.action-row')).toBeNull();
  });

  describe('chat', () => {
    function type(el: HTMLElement, text: string): void {
      const input = el.querySelector<HTMLInputElement>('.chat-form input')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    function submit(el: HTMLElement): void {
      el.querySelector<HTMLFormElement>('.chat-form')!.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
    }

    it('renders a chat message with the name of the player who said it', () => {
      const el = render([chatMsg('bob', 'Bob', 'nice hand')]);
      const row = el.querySelector('.chat-row');
      expect(row).not.toBeNull();
      expect(row!.textContent).toContain('Bob:');
      expect(row!.textContent).toContain('nice hand');
    });

    it('labels the local player\'s own messages "You"', () => {
      fixture.componentInstance.currentUserId = 'alice';
      const el = render([chatMsg('alice', 'Alice', 'hello')]);
      expect(el.querySelector('.chat-row')!.textContent).toContain('You:');
    });

    it('shows markup in a message as text, never as HTML', () => {
      const el = render([chatMsg('bob', 'Bob', '<img src=x onerror=alert(1)>')]);
      const row = el.querySelector('.chat-row')!;
      expect(row.querySelector('img')).toBeNull();
      expect(row.textContent).toContain('<img src=x onerror=alert(1)>');
    });

    it('emits the trimmed text and clears the box on submit', async () => {
      const sent: string[] = [];
      fixture.componentInstance.sendChat.subscribe((m) => sent.push(m));
      const el = render([]);
      await fixture.whenStable();

      type(el, '  good game  ');
      submit(el);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(sent).toEqual(['good game']);
      expect(fixture.componentInstance.draft).toBe('');
    });

    it('sends nothing when the box is blank', async () => {
      const sent: string[] = [];
      fixture.componentInstance.sendChat.subscribe((m) => sent.push(m));
      const el = render([]);
      await fixture.whenStable();

      type(el, '   ');
      submit(el);

      expect(sent).toEqual([]);
      expect(el.querySelector<HTMLButtonElement>('.chat-form button')!.disabled).toBe(true);
    });
  });
});
