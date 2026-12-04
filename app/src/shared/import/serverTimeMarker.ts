// A plain stand-in for Firestore's serverTimestamp() in a planned write.
// An import plans its writes before the first one and keeps them in its log
// (importLog.ts), and Firestore takes only plain data there (it refuses
// serverTimestamp() inside an array). Whoever commits the write puts the
// server's time in its place.
//
// Pure.

export const SERVER_TIME = { __write: 'serverTime' } as const;
