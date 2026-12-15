import type {
  ConfirmDialogInputConfig,
  ConfirmDialogProps,
} from '../components/common/ConfirmDialog';

type BaseDialogOptions = Omit<
  ConfirmDialogProps,
  'open' | 'busy' | 'onConfirm' | 'onCancel' | 'hideCancel' | 'input'
>;

export type AppConfirmOptions = BaseDialogOptions;

export type AppPromptOptions = BaseDialogOptions & {
  input: ConfirmDialogInputConfig;
};

export type AppAlertOptions = BaseDialogOptions;

export type DialogQueueItem =
  | {
      id: number;
      mode: 'confirm';
      options: AppConfirmOptions;
      resolve: (confirmed: boolean) => void;
    }
  | {
      id: number;
      mode: 'prompt';
      options: AppPromptOptions;
      resolve: (value: string | null) => void;
    }
  | {
      id: number;
      mode: 'alert';
      options: AppAlertOptions;
      resolve: () => void;
    };

type DialogListener = (current: DialogQueueItem | null) => void;

const queue: DialogQueueItem[] = [];
const listeners = new Set<DialogListener>();
let nextId = 1;

function notify() {
  const current = queue[0] ?? null;
  listeners.forEach((listener) => listener(current));
}

export function subscribeAppDialog(listener: DialogListener): () => void {
  listeners.add(listener);
  listener(queue[0] ?? null);
  return () => {
    listeners.delete(listener);
  };
}

export function settleCurrentDialog(value?: string | boolean | null): void {
  const active = queue.shift();
  if (!active) return;

  if (active.mode === 'confirm') {
    active.resolve(Boolean(value));
  } else if (active.mode === 'prompt') {
    active.resolve(typeof value === 'string' ? value : null);
  } else {
    active.resolve();
  }

  notify();
}

export function appConfirm(options: AppConfirmOptions): Promise<boolean> {
  if (listeners.size === 0) {
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    queue.push({ id: nextId++, mode: 'confirm', options, resolve });
    if (queue.length === 1) notify();
  });
}

export function appPrompt(options: AppPromptOptions): Promise<string | null> {
  if (listeners.size === 0) {
    return Promise.resolve(null);
  }
  return new Promise<string | null>((resolve) => {
    queue.push({ id: nextId++, mode: 'prompt', options, resolve });
    if (queue.length === 1) notify();
  });
}

export function appAlert(options: AppAlertOptions): Promise<void> {
  if (listeners.size === 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    queue.push({ id: nextId++, mode: 'alert', options, resolve });
    if (queue.length === 1) notify();
  });
}
