// Short lines for the bottom bar (#93), one at a time, changing every minute.
// Written for Borderless; kept plain and honest rather than hype.

import { h } from './dom.ts';
import { itemAt } from './sure.ts';

export const LINES = [
  'One good application beats ten rushed ones.',
  'Silence from a company is about their inbox, not your worth.',
  'Every “no” narrows the search. Keep going.',
  'You only need one yes.',
  'Rejection is data, not a verdict.',
  'Tailor the first three lines of your résumé. That’s what gets read.',
  'Small steps count. One application is progress.',
  'Your next job is reading applications right now.',
  'Take the break. Tired eyes miss good roles.',
  'Follow up after a week. Politely is enough.',
  'The skills that got you here still work.',
  'Write down one thing you did well today.',
  'A short, specific note to a hiring manager goes a long way.',
  'Hiring is slow. Slow is not no.',
  'Apply early: new roles get read first.',
  'You are not behind. You are in progress.',
  'Show what you built, not just what you know.',
  'Ask for feedback after an interview. Some will answer.',
  'Keep a list of wins to read before interviews.',
  'Rest is part of the search.',
  'Practice the story of your best project out loud.',
  'Done for today is a valid state.',
  'Every interview, even a bad one, makes the next one easier.',
  'Your network is bigger than it feels. Send one message.',
  'Consistency beats intensity.',
];

export function motivationLine({ every = 60_000 } = {}) {
  let i = Math.floor(Math.random() * LINES.length);
  const el = h('span', { class: 'motive', 'aria-live': 'off', title: 'Click for another line' }, LINES[i]);
  const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const next = () => {
    i = (i + 1 + Math.floor(Math.random() * (LINES.length - 1))) % LINES.length;
    if (still()) { el.textContent = itemAt(LINES, i); return; }
    el.classList.add('fade');
    setTimeout(() => { el.textContent = itemAt(LINES, i); el.classList.remove('fade'); }, 250);
  };
  el.addEventListener('click', next);
  // Hidden when Focus is quiet or encouragement is off (#157): then it does not change either.
  setInterval(() => { if (document.visibilityState === 'visible' && !el.hidden) next(); }, every);
  return el;
}
