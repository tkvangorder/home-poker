import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { UserPictureService } from './user-picture.service';

describe('UserPictureService', () => {
  let service: UserPictureService;
  let http: HttpTestingController;
  let urls: number;

  beforeEach(() => {
    urls = 0;
    // jsdom has no object URLs.
    URL.createObjectURL = jest.fn(() => `blob:picture-${++urls}`);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(UserPictureService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function observed(userId: string): Array<string | null> {
    const seen: Array<string | null> = [];
    service.observe(userId).subscribe((url) => seen.push(url));
    return seen;
  }

  const image = () => new Blob(['abc'], { type: 'image/jpeg' });

  it('learns who has a picture in one request, and downloads only those files', () => {
    const alice = observed('alice');
    const bob = observed('bob');
    const carol = observed('carol');

    http.expectOne('/users/pictures').flush({ alice: 'file-1' });
    http.expectOne('/files/file-1').flush(image());

    expect(alice).toEqual([null, 'blob:picture-1']);
    expect(bob).toEqual([null]);
    expect(carol).toEqual([null]);
  });

  it('downloads a picture once, however many places show it', () => {
    observed('alice');
    observed('alice');
    http.expectOne('/users/pictures').flush({ alice: 'file-1' });
    http.expectOne('/files/file-1').flush(image());
  });

  it('gives null when the picture file cannot be fetched', () => {
    const seen = observed('alice');
    http.expectOne('/users/pictures').flush({ alice: 'file-1' });
    http.expectOne('/files/file-1').flush(null, { status: 400, statusText: 'Bad Request' });
    expect(seen).toEqual([null]);
  });

  it('keeps what it knows when asking who has a picture fails', () => {
    const seen = observed('alice');
    http.expectOne('/users/pictures').flush({ alice: 'file-1' });
    http.expectOne('/files/file-1').flush(image());

    service.refresh();
    http.expectOne('/users/pictures').flush(null, { status: 500, statusText: 'Server Error' });
    expect(seen).toEqual([null, 'blob:picture-1']);
  });

  it('refresh picks up a picture someone changed, and leaves unchanged ones alone', () => {
    const alice = observed('alice');
    const bob = observed('bob');
    http.expectOne('/users/pictures').flush({ alice: 'file-1', bob: 'file-2' });
    http.expectOne('/files/file-1').flush(image());
    http.expectOne('/files/file-2').flush(image());

    service.refresh();
    http.expectOne('/users/pictures').flush({ alice: 'file-3', bob: 'file-2' });
    http.expectOne('/files/file-3').flush(image());

    expect(alice).toEqual([null, 'blob:picture-1', 'blob:picture-3']);
    expect(bob).toEqual([null, 'blob:picture-2']);
  });

  it('takes the game socket\'s answer for a game\'s players and keeps what it knows about everyone else', () => {
    const me = observed('me');
    const alice = observed('alice');
    const bob = observed('bob');
    http.expectOne('/users/pictures').flush({ me: 'file-1', bob: 'file-2' });
    http.expectOne('/files/file-1').flush(image());
    http.expectOne('/files/file-2').flush(image());

    // The game has alice and bob. Alice has a picture now; bob has removed his. "me" is not playing.
    service.updatePictureFileIds({ alice: 'file-3' }, ['alice', 'bob']);
    http.expectOne('/files/file-3').flush(image());

    expect(me).toEqual([null, 'blob:picture-1']);
    expect(alice).toEqual([null, 'blob:picture-3']);
    expect(bob).toEqual([null, 'blob:picture-2', null]);
  });

  it('shows an uploaded picture straight away, without downloading it back', () => {
    const seen = observed('alice');
    http.expectOne('/users/pictures').flush({});

    service.upload('alice', image()).subscribe();
    const put = http.expectOne({ method: 'PUT', url: '/users/alice/picture' });
    expect((put.request.body as FormData).get('file')).toBeTruthy();
    put.flush({ fileId: 'file-9' });

    expect(seen).toEqual([null, 'blob:picture-1']);
  });

  it('goes back to no picture after removing it', () => {
    const seen = observed('alice');
    http.expectOne('/users/pictures').flush({ alice: 'file-1' });
    http.expectOne('/files/file-1').flush(image());

    service.remove('alice').subscribe();
    http.expectOne({ method: 'DELETE', url: '/users/alice/picture' }).flush(null);
    expect(seen).toEqual([null, 'blob:picture-1', null]);
  });
});
