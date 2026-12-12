import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, of, throwError } from 'rxjs';

import { ProfilePictureComponent } from './profile-picture.component';
import { UserService } from '../../user/user-service';
import { UserPictureService } from '../../user/user-picture.service';

describe('ProfilePictureComponent', () => {
  let fixture: ComponentFixture<ProfilePictureComponent>;
  let cmp: ProfilePictureComponent;
  let picture$: BehaviorSubject<string | null>;
  let pictures: { observe: jest.Mock; upload: jest.Mock; remove: jest.Mock };

  beforeEach(async () => {
    picture$ = new BehaviorSubject<string | null>(null);
    pictures = {
      observe: jest.fn(() => picture$.asObservable()),
      upload: jest.fn(() => of(undefined)),
      remove: jest.fn(() => of(undefined)),
    };
    await TestBed.configureTestingModule({
      imports: [ProfilePictureComponent],
      providers: [
        { provide: UserService, useValue: { getCurrentUser: () => ({ id: 'alice', alias: 'ace' }) } },
        { provide: UserPictureService, useValue: pictures },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ProfilePictureComponent);
    cmp = fixture.componentInstance;
    cmp.prepare = async (file) => file;
    fixture.detectChanges();
  });

  function chooser(file: File): HTMLInputElement {
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [file] });
    return input;
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  it('shows the initial and offers to choose a picture when there is none', () => {
    expect(pictures.observe).toHaveBeenCalledWith('alice');
    expect(text()).toContain('A');
    expect(text()).toContain('Choose picture');
    expect(text()).not.toContain('Remove');
  });

  it('shows the picture and offers to change or remove it when there is one', () => {
    picture$.next('blob:pic');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('img')?.getAttribute('src')).toBe('blob:pic');
    expect(text()).toContain('Change picture');
    expect(text()).toContain('Remove');
  });

  it('uploads the chosen file for the signed-in user', async () => {
    const file = new File(['x'], 'me.png', { type: 'image/png' });
    await cmp.onFileChosen(chooser(file));
    expect(pictures.upload).toHaveBeenCalledWith('alice', file);
    expect(cmp.busy).toBe(false);
    expect(cmp.error).toBe('');
  });

  it('says so when the file is not a usable image', async () => {
    cmp.prepare = () => Promise.reject(new Error('That file is not an image the browser can read.'));
    await cmp.onFileChosen(chooser(new File(['x'], 'notes.txt')));
    expect(pictures.upload).not.toHaveBeenCalled();
    expect(cmp.error).toContain('not an image');
    expect(cmp.busy).toBe(false);
  });

  it('says so when the server rejects the picture', async () => {
    pictures.upload.mockReturnValue(throwError(() => ({ message: 'Too large' })));
    await cmp.onFileChosen(chooser(new File(['x'], 'me.png')));
    expect(cmp.error).toBe('Too large');
  });

  it('removes the picture', () => {
    cmp.remove();
    expect(pictures.remove).toHaveBeenCalledWith('alice');
  });
});
