// Settings and fixed content. The client id is public by design (Google OAuth web client, no secret).
export const CLIENT_ID = '181624984633-ljorra3q0duqk2j3elm2jnh64ve88ql0.apps.googleusercontent.com';
export const SCOPE = 'https://www.googleapis.com/auth/drive.file'; // only files this app created
export const FOLDER = '코롱이 노트';
export const DB = 'kolong-note'; // IndexedDB on this device
// one collection: entries by date, one Drive file per month ("2026-12.json")
export const COLLECTIONS = [{ name: 'entries', re: /^\d{4}-\d{2}$/, fileOf: d => d.slice(0, 7) }];
export const PHOTO_FOLDER = '사진';
export const PHOTO_MAX = 3;        // per day
export const PHOTO_EDGE = 1600;    // longest side in px after shrinking

// Korong is always the original artwork, never redrawn.
const SPRITES = ['love', 'default', 'tired', 'sulky', 'mung', 'surprised', 'front', 'lying', 'main', 'main-hearts', 'curious'];
export const SP = Object.fromEntries(SPRITES.map(n => [n, `sprites/${n}.webp`]));

export const MOODS = [['love', '좋아'], ['default', '그냥저냥'], ['tired', '피곤해'], ['sulky', '삐졌어'], ['mung', '멍…'], ['surprised', '깜짝!']];
export const SAYS = { love: '좋은 하루였구나!', default: '오늘도 잘 보냈어', tired: '오늘 고생 많았어', sulky: '누가 그랬어? 혼내줄게', mung: '멍~ 그런 날도 있지', surprised: '헉, 무슨 일이야?' };
