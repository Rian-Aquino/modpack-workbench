import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import i18n from '../i18n';

/** Quick toasts in the corner of the screen (instead of alert()). */
export const notifyError = (message: string, title = i18n.t('common.somethingWentWrong')) => notifications.show({ color: 'red', title, message });
export const notifyOk = (message: string, title?: string) => notifications.show({ color: 'grass', title, message });

/** Confirmation dialog (instead of confirm()). */
export function confirmAction({ title, message, confirmLabel, danger, onConfirm }: { title: string; message: string; confirmLabel?: string; danger?: boolean; onConfirm: () => unknown }) {
  modals.openConfirmModal({
    title,
    children: message,
    labels: { confirm: confirmLabel ?? i18n.t('common.confirm'), cancel: i18n.t('common.cancel') },
    confirmProps: { color: danger ? 'red' : undefined },
    onConfirm: () => void onConfirm(),
  });
}
