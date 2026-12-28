import { CabDialog } from "@/features/cabinet/CabDialog";
import { CabTheme } from "@/features/cabinet/CabShell";

/** Подтверждение удаления: отмена и красная кнопка действия. */
export default function ConfirmDialog({ title, text, testId, onCancel, onConfirm }: {
  title: string;
  text: string;
  testId: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <CabTheme>
      <CabDialog title={title} description={text} onClose={onCancel} testId={testId}>
        <div className="cab-row cab-end">
          <button type="button" className="cab-btn" onClick={onCancel} data-testid={`${testId}-no`}>Отмена</button>
          <button type="button" className="cab-btn cab-danger" onClick={onConfirm} data-testid={`${testId}-yes`}>Удалить</button>
        </div>
      </CabDialog>
    </CabTheme>
  );
}
