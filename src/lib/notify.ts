import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';

/** Avisos rápidos no canto da tela (no lugar dos alert()). */
export const notifyError = (message: string, title = 'Algo deu errado') => notifications.show({ color: 'red', title, message });
export const notifyOk = (message: string, title?: string) => notifications.show({ color: 'grass', title, message });

/** Janela de confirmação (no lugar do confirm()). */
export function confirmAction({ title, message, confirmLabel = 'Confirmar', danger, onConfirm }: { title: string; message: string; confirmLabel?: string; danger?: boolean; onConfirm: () => unknown }) {
  modals.openConfirmModal({
    title,
    children: message,
    labels: { confirm: confirmLabel, cancel: 'Cancelar' },
    confirmProps: { color: danger ? 'red' : undefined },
    onConfirm: () => void onConfirm(),
  });
}
