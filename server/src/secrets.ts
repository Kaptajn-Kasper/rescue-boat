import { createHash, randomInt } from 'node:crypto';

// Only letters and digits: apps may cut a link at other signs
const LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const random = (length: number) =>
  Array.from({ length }, () => LETTERS[randomInt(LETTERS.length)]).join('');

/** About 130 random bits: impossible to guess, so a plain hash is enough to store it safely. */
export const newSecret = () => random(22);

/** Short, as it is part of the link. */
export const newId = () => random(10);

export const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');
