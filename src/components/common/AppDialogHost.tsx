import { useEffect, useState } from 'react';
import {
  settleCurrentDialog,
  subscribeAppDialog,
  type DialogQueueItem,
} from '../../lib/appDialog';
import { ConfirmDialog } from './ConfirmDialog';

export function AppDialogHost() {
  const [active, setActive] = useState<DialogQueueItem | null>(null);

  useEffect(() => subscribeAppDialog(setActive), []);

  if (!active) return null;

  const opts = active.options;

  return (
    <ConfirmDialog
      key={active.id}
      open
      tone={opts.tone}
      icon={opts.icon}
      eyebrow={opts.eyebrow}
      title={opts.title}
      entityName={opts.entityName}
      description={opts.description}
      bullets={opts.bullets}
      input={active.mode === 'prompt' ? active.options.input : undefined}
      confirmLabel={opts.confirmLabel}
      cancelLabel={opts.cancelLabel}
      hideCancel={active.mode === 'alert'}
      onConfirm={(val) => {
        if (active.mode === 'prompt') {
          settleCurrentDialog(val ?? '');
        } else if (active.mode === 'confirm') {
          settleCurrentDialog(true);
        } else {
          settleCurrentDialog();
        }
      }}
      onCancel={() => {
        if (active.mode === 'prompt') {
          settleCurrentDialog(null);
        } else if (active.mode === 'confirm') {
          settleCurrentDialog(false);
        } else {
          settleCurrentDialog();
        }
      }}
    />
  );
}
