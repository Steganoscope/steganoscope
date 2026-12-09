// Hands what was picked or shared to the broadcast screen.
import { router } from 'expo-router';
import type { Content } from './engine.ts';
import { checkShowable } from './shared.ts';

let next: Content | null = null;

export function send(content: Content) {
  checkShowable(content.name, content.mime);
  next = content;
  if (router.canDismiss()) router.dismissAll();
  router.push('/broadcast');
}

export const outgoing = () => next;
