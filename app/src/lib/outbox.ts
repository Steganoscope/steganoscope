// Hands what was picked or shared to the broadcast screen.
import { router } from 'expo-router';
import type { Content } from './engine.ts';

let next: Content | null = null;

export function send(content: Content) {
  next = content;
  if (router.canDismiss()) router.dismissAll();
  router.push('/broadcast');
}

export const outgoing = () => next;
